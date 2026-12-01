"""Claude への指示文の本文（houdini/prompt_pack/*.txt。git に入れない）を、Cloudflare Worker（D1 の prompt_pack）へ送る・確かめる。

使い方（リポジトリのルートで）:
    uv run python scripts/prompt_pack.py check      # コードの T("鍵") が、手元の本文にすべてあるか・サーバーと同じか
    uv run python scripts/prompt_pack.py publish    # 手元の本文をサーバーへ送る（サーバーにだけある古い鍵は消す）

接続先と APIキー（管理者）は、パネルの設定（~/.houdini/rag_chatbot_config.json の cf_url / cf_api_key）か、
環境変数 RAG_CF_URL / RAG_CF_ADMIN_KEY。本文は、パネルの配布物にも git にも入らない（2026-12-01）。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "houdini" / "prompt_pack"
PANELS = ROOT / "houdini" / "python_panels"
CONFIG = Path.home() / ".houdini" / "rag_chatbot_config.json"
KEY_IN_CODE = re.compile(r"""\bT\(\s*["']([A-Za-z0-9_.\-]+)["']\s*\)""")


def local_pack() -> dict[str, str]:
    return {p.stem: p.read_text(encoding="utf-8") for p in sorted(PACK.glob("*.txt"))}


def keys_in_code() -> set[str]:
    keys: set[str] = set()
    for path in PANELS.glob("*.py"):
        keys.update(KEY_IN_CODE.findall(path.read_text(encoding="utf-8")))
    return keys


def connection() -> tuple[str, str]:
    url = os.environ.get("RAG_CF_URL", "")
    key = os.environ.get("RAG_CF_ADMIN_KEY", "")
    if (not url or not key) and CONFIG.exists():
        cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
        url = url or cfg.get("cf_url", "")
        key = key or cfg.get("cf_api_key", "")
    if not url or not key:
        raise SystemExit("接続先（RAG_CF_URL）と管理者の APIキー（RAG_CF_ADMIN_KEY）が必要です")
    return url.rstrip("/"), key


def post(path: str, body: dict) -> dict:
    url, key = connection()
    req = urllib.request.Request(
        url + path, data=json.dumps(body, ensure_ascii=False).encode("utf-8"), method="POST",
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {key}", "User-Agent": "RAGReelPromptPack/1.0"},
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.loads(res.read().decode("utf-8"))


def check(remote: bool) -> int:
    pack = local_pack()
    if not pack:
        print(f"手元に本文がありません: {PACK}")
        return 1
    missing = sorted(keys_in_code() - set(pack))
    print(f"手元の本文: {len(pack)} 個（{sum(len(v) for v in pack.values()):,} 字）")
    if missing:
        print("コードが使うのに、本文が無い鍵:", ", ".join(missing))
    if remote:
        entries = {e["key"]: e for e in post("/admin/prompt-pack/list", {}).get("entries", [])}
        only_local = sorted(set(pack) - set(entries))
        only_remote = sorted(set(entries) - set(pack))
        changed = sorted(k for k in set(pack) & set(entries) if entries[k]["chars"] != len(pack[k]))
        print(f"サーバー: {len(entries)} 個。送っていない: {len(only_local)} / サーバーにだけある: {len(only_remote)} / 長さが違う: {len(changed)}")
        for name, items in (("送っていない", only_local), ("サーバーにだけある", only_remote), ("長さが違う", changed)):
            if items:
                print(f"  {name}: {', '.join(items[:20])}{' …' if len(items) > 20 else ''}")
        if only_local or changed:
            return 1
    return 1 if missing else 0


def publish() -> int:
    pack = local_pack()
    missing = sorted(keys_in_code() - set(pack))
    if missing:
        print("コードが使うのに、本文が無い鍵があります（送りません）:", ", ".join(missing))
        return 1
    digest = hashlib.sha256(json.dumps(pack, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()[:12]
    res = post("/admin/prompt-pack/put", {"entries": pack, "prune": True})
    print(f"送りました: {res.get('written')} 個（消した古い鍵: {res.get('pruned')}、内容の指紋 {digest}）")
    return 0


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=["check", "publish"])
    parser.add_argument("--local", action="store_true", help="check で、サーバーとは比べない")
    args = parser.parse_args(argv)
    return publish() if args.command == "publish" else check(remote=not args.local)


if __name__ == "__main__":
    sys.exit(main())
