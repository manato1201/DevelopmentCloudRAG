"""
token_usage.py — houdini21チュートリアル生成のトークン消費量トラッキング＆可視化

表示するゲージは2種類ある:
  ① Claudeトークン残量（サーバー管理・実際に強制される上限）
     Cloudflare Worker の /me/budget が返す、そのAPIキーの実際の残高/上限
     （tutorial_agent.py が生成の最後に取得する）をそのまま表示する。この値は
     Worker の token_budgets（budget_type='claude'）が唯一の正であり、
     Houdini側ではローカルに上限を計算・改ざんできない。
     直近の値は logs/houdini_claude_quota_cache.json にキャッシュし、Houdini
     再起動直後もパネルが空にならないようにするだけで、判定には使わない
     （実際の許可/拒否は毎回Cloudflare側が判定する）。
  ② ローカル生成ログ（このHoudiniでの累積、参考値）
     tutorial_agent.py が計測した usage を logs/houdini_token_usage.jsonl に
     追記し、このHoudiniからの累積トークン数・コストを表示する。これは
     ユーザー自身の目安であり、上限の強制には一切使わない。

ウィジェット単体で import できるよう、Anthropic SDK 等への依存はない
（PySide6 のみ）。
"""

from __future__ import annotations

import datetime
import json
import time
from pathlib import Path
from typing import Optional

from PySide6.QtCore import QRectF, Qt
from PySide6.QtGui import QColor, QFont, QPainter, QPen
from PySide6.QtWidgets import QHBoxLayout, QLabel, QSizePolicy, QVBoxLayout, QWidget

from panel_actions import COLOR_MUTED, COLOR_TEXT, px, type_qss
from panel_motion import Spring

_LOG_RELATIVE_PATH = Path("logs") / "houdini_token_usage.jsonl"
_QUOTA_CACHE_RELATIVE_PATH = Path("logs") / "houdini_claude_quota_cache.json"


# ─── 永続化: ローカル生成ログ（参考値） ─────────────────────────────────────────────

def _log_path(bridge_dir: str) -> Optional[Path]:
    if not bridge_dir:
        return None
    return Path(bridge_dir) / _LOG_RELATIVE_PATH


def record_usage(bridge_dir: str, topic: str, result) -> None:
    """
    TutorialResult（tutorial_agent.py）を1レコードとしてJSONLに追記する。
    bridge_dir が未設定の場合は何もしない（設定前でも生成自体は失敗させない）。
    """
    path = _log_path(bridge_dir)
    if path is None:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    record = {
        "ts": time.time(),
        "topic": topic,
        "input_tokens": result.input_tokens,
        "output_tokens": result.output_tokens,
        "cache_write_tokens": result.cache_write_tokens,
        "cache_read_tokens": result.cache_read_tokens,
        "total_tokens": result.total_tokens,
        "cost_usd": result.cost_usd,
        "completed": result.completed,
        # 2026-09-20追加: トピック入力時の「過去の生成の平均コスト・所要時間」見積もり
        # （average_recent()参照）用。elapsed_secondsが無い古いレコード（この変更より前に
        # 記録されたもの）はaverage_recent()側でgetattr相当のデフォルト0扱いになるため、
        # 後方互換のためのマイグレーション処理は不要。
        "elapsed_seconds": getattr(result, "elapsed_seconds", 0.0),
    }
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")


_ESTIMATE_RECENT_LIMIT = 20  # 直近何件を「最近の実績」として平均計算に使うか


def average_recent(bridge_dir: str, limit: int = _ESTIMATE_RECENT_LIMIT) -> Optional[dict]:
    """
    直近limit件の生成実績から、平均コスト・平均所要時間・完了率を計算する
    （2026-09-20追加、トピック入力欄の「過去の生成実績」見積もり表示用）。
    トピックごとの類似度マッチングまでは行わず、このHoudiniでの直近の実績全体を
    「次の生成もだいたいこれくらい」という目安として使う（トピックが違えば
    コストも変わるが、類似度判定を作り込むより「大体の相場感」を素早く示す方を
    優先した）。ログが無ければNoneを返す（呼び出し側は見積もりを表示しない）。
    """
    path = _log_path(bridge_dir)
    if path is None or not path.exists():
        return None
    records: list[dict] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                records.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    if not records:
        return None
    recent = records[-limit:]
    count = len(recent)
    return {
        "count": count,
        "avg_cost_usd": sum(r.get("cost_usd", 0.0) for r in recent) / count,
        "avg_elapsed_seconds": sum(r.get("elapsed_seconds", 0.0) for r in recent) / count,
        "avg_tokens": sum(r.get("total_tokens", 0) for r in recent) / count,
        "completed_rate": sum(1 for r in recent if r.get("completed")) / count,
    }


def load_summary(bridge_dir: str) -> dict:
    """
    累積トークン消費量・コスト・生成回数を返す。ログが無ければ全て0。
    """
    summary = {"total_tokens": 0, "total_cost_usd": 0.0, "record_count": 0}
    path = _log_path(bridge_dir)
    if path is None or not path.exists():
        return summary
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue
            summary["total_tokens"] += rec.get("total_tokens", 0)
            summary["total_cost_usd"] += rec.get("cost_usd", 0.0)
            summary["record_count"] += 1
    return summary


# ─── 永続化: サーバー側Claude残高のキャッシュ（表示専用、判定には使わない） ──────────────

def _quota_cache_path(bridge_dir: str) -> Optional[Path]:
    if not bridge_dir:
        return None
    return Path(bridge_dir) / _QUOTA_CACHE_RELATIVE_PATH


def save_server_quota(
    bridge_dir: str,
    balance: Optional[int],
    capacity: Optional[int],
    reset_interval_hours: Optional[int] = None,
    reset_at: Optional[str] = None,
) -> None:
    path = _quota_cache_path(bridge_dir)
    if path is None:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps({
            "balance": balance,
            "capacity": capacity,
            "reset_interval_hours": reset_interval_hours,
            "reset_at": reset_at,
            "ts": time.time(),
        }, ensure_ascii=False),
        encoding="utf-8",
    )


def load_cached_server_quota(bridge_dir: str) -> Optional[dict]:
    path = _quota_cache_path(bridge_dir)
    if path is None or not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None


def _format_recovery_note(reset_interval_hours: Optional[int], reset_at: Optional[str]) -> str:
    """自動回復タイミングの説明文を作る（自動回復オフなら手動チャージが必要な旨を表示）。"""
    if not reset_interval_hours:
        return "自動回復は設定されていません（管理者にチャージを依頼してください）"
    when = "不明"
    if reset_at:
        try:
            dt = datetime.datetime.fromisoformat(reset_at.replace("Z", "+00:00")).astimezone()
            when = dt.strftime("%Y-%m-%d %H:%M")
        except ValueError:
            when = reset_at
    return f"次回自動回復: {when}（{reset_interval_hours}時間毎）"


# ─── ドーナツゲージ（QPainter直描画） ──────────────────────────────────────────────

def fit_label(label: QLabel) -> QLabel:
    """
    動的に長い文字列が入るQLabelが、パネル全体を横に押し広げないようにする。

    折り返し無しのQLabelは minimumSizeHint().width が「文字列全体の幅」になり、
    「保存しました / 動画生成をバックグラウンドで開始しました（…ログ: 長いファイル名）」
    のような長文が入った瞬間に親レイアウトの最小幅が跳ね上がって、Houdiniのペイン
    （およびその内側のスクロール領域）が横に伸びてしまう（2026-09-26、動画生成ボタンを
    押すとレイアウトが拡大する不具合の原因）。折り返しを有効にし、水平方向の
    sizeHint/minimumSizeHint を無視させ（Ignored）、割り当てられた幅だけを使わせる。
    """
    label.setWordWrap(True)
    label.setMinimumWidth(0)
    label.setSizePolicy(QSizePolicy.Ignored, QSizePolicy.Preferred)
    return label


class DonutGauge(QWidget):
    """
    「残量」を円弧の塗り具合で表す小型ゲージ。中央にパーセント、直下にラベル。
    used/budget が大きいほど円弧が減っていく（budgetを使い切ると0%）。
    値が変わると、円弧がばねで縮み（260/24）、線が一瞬細くなって戻る（520/16）。最初の表示は動かさない（panel_motion.py。2026-11-26）。
    """

    def __init__(self, parent: Optional[QWidget] = None, size: int = 120) -> None:
        super().__init__(parent)
        self._percent = 100.0
        self._shown = False  # 最初の set_percent は、動かさずに合わせる
        self._arc = Spring("meterWidth", 100.0, lambda _v: self.update(), self)
        self._squash = Spring("meterSquash", 1.0, lambda _v: self.update(), self)
        self.setMinimumSize(px(size), px(size))  # 96dpi での大きさ。いまの拡大率に直す

    def set_percent(self, percent: float) -> None:
        value = max(0.0, min(100.0, percent))
        if not self._shown:
            self._shown = True
            self._arc.jump(value)
        elif abs(value - self._percent) >= 0.05:
            self._arc.to(value)
            self._squash.jump(0.7)
            self._squash.to(1.0)
        self._percent = value
        self.update()

    def paintEvent(self, _event) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)

        side = int(min(self.width(), self.height()) * 0.9)
        rect = QRectF(
            (self.width() - side) / 2, (self.height() - side) / 2, side, side
        )

        thick = max(4, side // 10)
        track_pen = QPen(QColor("#3a3f4a"), thick)
        track_pen.setCapStyle(Qt.FlatCap)
        painter.setPen(track_pen)
        painter.drawArc(rect, 0, 360 * 16)

        fill_pen = QPen(QColor("#4a90e2"), max(2.0, thick * self._squash.value))
        fill_pen.setCapStyle(Qt.RoundCap)
        painter.setPen(fill_pen)
        span = int(360 * 16 * (max(0.0, min(100.0, self._arc.value)) / 100.0))  # 数字は目標の値、円弧はばねで追いつく
        painter.drawArc(rect, 90 * 16, -span)

        painter.setPen(QColor("#e6e8ee"))
        font = QFont()
        font.setPixelSize(max(8, int(side * 0.24)))  # ゲージの大きさに比例させる(拡大率が変わっても比率が同じ)
        font.setBold(True)
        painter.setFont(font)
        painter.drawText(rect, Qt.AlignCenter, f"{self._percent:.0f}%")

        painter.end()


class TokenUsageWidget(QWidget):
    """
    Tutorialタブ上部に置くトークン使用量パネル。

    ゲージ本体はCloudflareが報告する「Claudeトークン残高（サーバー管理・実際の上限）」を
    表示する。生成のたびに tutorial_view.py が set_server_quota() を呼んで更新する。
    その下の小さいテキストは、このHoudiniからの累積送信量（ローカル記録・参考値）。

    compact=True のときは、ゲージを小さくして左に置き、文字を右に並べる（縦に場所を取らない）。
    文字の大きさは panel_actions.type_qss の 4 段階（pt）。
    """

    def __init__(self, parent: Optional[QWidget] = None, compact: bool = False) -> None:
        super().__init__(parent)
        self._compact = compact
        self._friendly = False  # 2026-12-01: アーティスト向けの言い方（あと約 N 回分）。設定者には、従来の数字
        self._quota: Optional[tuple] = None  # 最後に表示したサーバー残高（balance, capacity, interval, reset_at）
        self._avg_tokens = 0.0
        self._avg_minutes: Optional[float] = None
        align = Qt.AlignLeft | Qt.AlignVCenter if compact else Qt.AlignCenter
        self._sub_color = COLOR_MUTED

        self._gauge = DonutGauge(size=52 if compact else 120)

        self._label = QLabel("Claudeトークン残量（サーバー管理）")
        self._label.setAlignment(align)
        self._label.setStyleSheet(type_qss("caption", COLOR_MUTED))
        fit_label(self._label)

        self._detail = QLabel("")
        self._detail.setAlignment(align)
        self._detail.setStyleSheet(type_qss("body", COLOR_TEXT) + "font-weight:bold;")
        fit_label(self._detail)

        self._sub = QLabel("")
        self._sub.setAlignment(align)
        self._sub.setStyleSheet(type_qss("caption", self._sub_color))
        fit_label(self._sub)

        self._local_sub = QLabel("")
        self._local_sub.setAlignment(align)
        self._local_sub.setStyleSheet(type_qss("caption", "#64748b"))
        fit_label(self._local_sub)

        # 2026-09-20追加: トピック入力前に「だいたいこれくらいかかる」の目安が分かるように
        # する（実機フィードバック「生成コストの事前見積もりがあると助かる」への対応）。
        self._estimate_label = QLabel("")
        self._estimate_label.setAlignment(align)
        self._estimate_label.setStyleSheet(type_qss("caption", "#7dd3fc"))
        fit_label(self._estimate_label)

        texts = (self._label, self._detail, self._sub, self._local_sub, self._estimate_label)
        if compact:
            layout = QHBoxLayout(self)
            layout.setContentsMargins(0, 0, 0, 0)
            layout.setSpacing(px(10))
            layout.addWidget(self._gauge, alignment=Qt.AlignTop)
            column = QVBoxLayout()
            column.setSpacing(px(1))
            # 2026-12-02: 数字（あと約 N 回分）を 1 行目に、見出し（生成に使える量）を 2 行目に、縦に並べる。
            # 横に並べると、下の長い説明に押されて、数字が潰れて見えなくなることがあった。
            self._detail.setWordWrap(False)
            column.addWidget(self._detail)
            column.addWidget(self._label)
            for label in texts[2:]:
                column.addWidget(label)
            column.addStretch()
            layout.addLayout(column, stretch=1)
        else:
            layout = QVBoxLayout(self)
            layout.setContentsMargins(0, 0, 0, px(4))
            layout.setSpacing(px(2))
            layout.addWidget(self._gauge, alignment=Qt.AlignHCenter)
            for label in texts:
                layout.addWidget(label)

    def _set_sub(self, text: str, color: str) -> None:
        self._sub.setText(text)
        self._sub.setStyleSheet(type_qss("caption", color))

    def set_friendly(self, on: bool) -> None:
        """アーティスト向けの表示にする（あと約 N 回分。ドル・トークン数・累積は出さない）。設定者は従来どおり。"""
        self._friendly = bool(on)
        self._label.setText("生成に使える量" if on else "Claudeトークン残量（サーバー管理）")
        if self._quota is None:
            self._set_unknown()
        else:
            self._render_quota()

    def set_server_quota(
        self,
        balance: Optional[int],
        capacity: Optional[int],
        reset_interval_hours: Optional[int] = None,
        reset_at: Optional[str] = None,
    ) -> None:
        """Cloudflareから返された最新のClaudeトークン残高/上限/回復タイミングを表示する（唯一の正）。"""
        self._quota = (balance, capacity, reset_interval_hours, reset_at)
        self._render_quota()

    def _render_quota(self) -> None:
        if self._quota is None:
            return
        balance, capacity, reset_interval_hours, reset_at = self._quota
        if capacity is None:
            self._gauge.set_percent(100.0)
            self._detail.setText("使い放題" if self._friendly else "無制限")
            self._set_sub("" if self._friendly else "このAPIキーにはClaudeトークン上限が設定されていません", COLOR_MUTED)
            return
        balance = balance or 0
        percent = (balance / capacity * 100.0) if capacity > 0 else 0.0
        self._gauge.set_percent(percent)
        recovery_note = _format_recovery_note(reset_interval_hours, reset_at)
        if self._friendly:
            if balance <= 0:
                self._detail.setText("使い切りました")
            elif self._avg_tokens > 0:
                self._detail.setText(f"あと約 {max(1, int(balance // self._avg_tokens))} 回分")
            else:
                self._detail.setText(f"残り {percent:.0f}%")
        else:
            self._detail.setText(f"{balance:,} / {capacity:,}")
        if percent <= 15:
            self._set_sub(f"残りが少なくなっています。{recovery_note}", "#e07a5f")
        else:
            self._set_sub(recovery_note, COLOR_MUTED)

    def _set_unknown(self) -> None:
        self._quota = None
        self._gauge.set_percent(100.0)
        self._detail.setText("まだ分かりません" if self._friendly else "未取得")
        self._set_sub("1 回作ると、ここに出ます" if self._friendly else "チュートリアルを1回生成すると表示されます", COLOR_MUTED)

    def refresh(self, bridge_dir: str) -> None:
        """
        パネル初期表示・生成後の更新用。サーバー残高はキャッシュ（表示専用、
        判定には使わない）があればそれを表示し、無ければ「未取得」にする。
        ローカル生成ログの累積は下部に小さく参考表示する。
        """
        estimate = average_recent(bridge_dir)
        self._avg_tokens = float(estimate["avg_tokens"]) if estimate else 0.0
        cached = load_cached_server_quota(bridge_dir)
        if cached is not None:
            self.set_server_quota(
                cached.get("balance"),
                cached.get("capacity"),
                cached.get("reset_interval_hours"),
                cached.get("reset_at"),
            )
        else:
            self._set_unknown()

        summary = load_summary(bridge_dir)
        if summary["record_count"] > 0 and not self._friendly:
            self._local_sub.setText(
                f"（このHoudiniでの累積: {summary['total_tokens']:,} トークン / "
                f"${summary['total_cost_usd']:.3f} / 生成{summary['record_count']}回・参考値）"
            )
        else:
            self._local_sub.setText("")

        if estimate is not None:
            minutes = estimate["avg_elapsed_seconds"] / 60
            if self._friendly:
                self._estimate_label.setText(f"1 回に、だいたい {max(1, round(minutes))} 分かかります")
            else:
                self._estimate_label.setText(
                    f"次の生成の目安: 約${estimate['avg_cost_usd']:.2f} / 約{minutes:.1f}分"
                    f"（直近{estimate['count']}回の平均、完了率{estimate['completed_rate']:.0%}）"
                )
        else:
            self._estimate_label.setText("")
