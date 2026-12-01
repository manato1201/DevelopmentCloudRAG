"""
cloud_records.py — Cloudflare Worker への小さな送信（2026-12-01）

  request_budget(...)       … トークンの追加を申請する（/me/budget/request）。管理者が管理画面で承認すると、使った分が戻る。
  my_budget_requests(...)   … 自分の申請の状態（/me/budget/requests）。
  build_record_payload(...) … 保存したチュートリアル（本文・条件・指標）を、管理画面で読めるように送るボディ。
  upload_record(...)        … それを送る（/tutorial-records/submit）。同じ tutorialKey は上書き。
  is_budget_error(text)     … 生成の失敗が「予算切れ」かどうか（申請ボタンを出すため）。

どれもベストエフォート。送れなくても、ローカルの保存や生成は失敗にしない。
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from pathlib import Path

_HTTP_USER_AGENT = "HoudiniTutorialAgent/1.0 (+cloudflare-rag-poc)"
MAX_MARKDOWN = 300_000  # Worker 側（tutorialRecords.ts）と同じ
_METRIC_KEYS = (
    "iterations", "cost_usd", "cook_calls", "cook_errors", "tool_calls", "node_count", "elapsed_seconds",
    "completed", "input_tokens", "output_tokens", "cache_read_tokens", "cache_creation_tokens", "domain",
    "reference_images", "has_requirements", "has_target_model", "lesson_design", "model", "houdini_version",
)


def _post(cf_url: str, cf_api_key: str, path: str, body: dict, timeout: int = 15) -> tuple[bool, dict | str]:
    if not cf_url or not cf_api_key:
        return False, "APIキーが未設定です（右上のメニュー（≡）→「接続・アカウント」で入力）"
    request = urllib.request.Request(
        f"{cf_url.rstrip('/')}{path}",
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {cf_api_key}", "User-Agent": _HTTP_USER_AGENT},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.loads(response.read().decode("utf-8") or "{}")
        return True, data if isinstance(data, dict) else {}
    except urllib.error.HTTPError as exc:
        try:
            message = json.loads(exc.read().decode("utf-8")).get("error", "")
        except Exception:  # noqa: BLE001
            message = ""
        return False, f"HTTP {exc.code}" + (f": {message}" if message else "")
    except Exception as exc:  # noqa: BLE001 -- 送れなくても、呼び出し元を止めない
        return False, str(exc)


# ─── トークンの追加申請 ───────────────────────────────────────────────────────────

_BUDGET_WORDS = ("利用上限", "利用の上限", "予算", "budget", "429")


def is_budget_error(text: str) -> bool:
    low = str(text or "").lower()
    return any(w in low for w in _BUDGET_WORDS)


def request_budget(cf_url: str, cf_api_key: str, budget_type: str = "claude", amount: int | None = None, reason: str = "") -> tuple[bool, str]:
    """追加を申請する。戻り値は (送れたか, 画面に出す文)。"""
    body: dict = {"budgetType": budget_type, "reason": reason.strip()[:500]}
    if amount:
        body["amount"] = int(amount)
    ok, data = _post(cf_url, cf_api_key, "/me/budget/request", body)
    if not ok:
        return False, f"申請を送れませんでした（{data}）"
    if not isinstance(data, dict):
        return False, "申請の返事を読めませんでした"
    amount_text = f"{int(data.get('amount') or 0):,}"
    if data.get("updated"):
        return True, f"申請を書き換えました（{amount_text} トークン）。管理者の承認を待っています"
    return True, f"追加を申請しました（{amount_text} トークン）。管理者が承認すると、使える量が戻ります"


def my_budget_requests(cf_url: str, cf_api_key: str) -> list[dict]:
    ok, data = _post(cf_url, cf_api_key, "/me/budget/requests", {})
    return list(data.get("requests") or []) if ok and isinstance(data, dict) else []


def pending_request(cf_url: str, cf_api_key: str, budget_type: str = "claude") -> dict | None:
    """未処理の申請（あれば 1 件）。"""
    for item in my_budget_requests(cf_url, cf_api_key):
        if item.get("budgetType") == budget_type and item.get("status") == "pending":
            return item
    return None


# ─── 生成したチュートリアルの記録 ─────────────────────────────────────────────────

def build_record_payload(md_path: Path, *, topic: str = "", requirements: str = "", source_mode: str = "",
                         level: str = "", completed: bool = True, metrics: dict | None = None) -> dict | None:
    """保存した .md から、送るボディを作る。読めなければ None。"""
    try:
        markdown = Path(md_path).read_text(encoding="utf-8")
    except OSError:
        return None
    if not markdown.strip():
        return None
    import tutorial_feedback

    frontmatter = tutorial_feedback.read_frontmatter(Path(md_path))
    metrics = dict(metrics if metrics is not None else tutorial_feedback.read_metrics(Path(md_path)))
    return {
        "tutorialKey": Path(md_path).stem,
        "title": frontmatter.get("title", "") or Path(md_path).stem,
        "topic": topic or frontmatter.get("topic", ""),
        "requirements": requirements,
        "level": level or frontmatter.get("difficulty", ""),
        "model": str(metrics.get("model") or ""),
        "sourceMode": source_mode,
        "houdiniVersion": str(metrics.get("houdini_version") or ""),
        "completed": bool(completed),
        "markdown": markdown[:MAX_MARKDOWN],
        "metrics": {k: metrics[k] for k in _METRIC_KEYS if k in metrics and isinstance(metrics[k], (int, float, str, bool))},
    }


def upload_record(cf_url: str, cf_api_key: str, payload: dict) -> tuple[bool, str]:
    ok, data = _post(cf_url, cf_api_key, "/tutorial-records/submit", payload, timeout=30)
    return (True, "記録を Cloudflare に送りました") if ok else (False, f"記録を送れませんでした（{data}）")
