"""
tutorial_agent.py — Houdini チュートリアル自動生成オーケストレーター（検索対象はHoudiniのバージョン別namespace）

docs/design/content-generation.md §2 の設計に基づく:
  ① RAG検索: houdini21 namespace のみから取得（license-compliance のホワイト
     リスト方針。他 namespace は参照しない）。取得先は rag_mode で切り替える:
       - "local": ローカルブリッジ /search（rag_local_bridge.py）
       - "cloudflare": Cloudflare Workers（cloudflare-rag-poc、/search）を呼ぶ。
         サーバー側の namespace 許可制御が唯一のホワイトリストになる
  ② エージェントループ: DEFAULT_MODEL（既定claude-sonnet-5-5、TutorialAgent(model=...)で
     claude-sonnet-5 / claude-opus-5-5 / claude-haiku-4-5に変更可）+ HOUDINI_TOOLS（最大MAX_ITERATIONS回）
     プロンプトキャッシュ: システムプロンプト・ツール定義・RAGコンテキストを
     cache_control で固定
     Claude API呼び出しは常に Cloudflare Workers（cloudflare-rag-poc、/claude/messages）経由。
     生のANTHROPIC_API_KEYはクライアントに持たせず、サーバー側が
     APIキーごとのClaude専用トークン予算を強制する（token_budgets/budget_type='claude'）。
     cf_url/cf_api_key（Settingsタブ）が未設定だと生成を開始できない
  ③ コスト上限: 累積 COST_LIMIT_USD を超えたら自動打ち切り（usage から実測計算。
     ローカル側の推定値であり、実際の課金上限はCloudflare側のトークン予算が強制する）
  ④ 生成完了後 NodeGraphAsset JSON をエクスポート
  ⑤ Markdown はプレビュー用に返すだけ。保存は UI 側（ユーザー確認後）

Anthropic SDK には依存せず urllib のみで API を呼ぶ
（Houdini 同梱 Python に追加パッケージを要求しないため）。
"""

from __future__ import annotations

from prompt_store import T  # 指示文の本文はサーバーにある（2026-12-01。prompt_store.py）
import datetime
import http.client
import json
import os
import re
import time
import unicodedata
import urllib.error
import urllib.request
from pathlib import Path
from typing import Callable

import lesson_design
import tutorial_review
from doc_tools import DOC_TOOLS, DOC_TOOLS_SECTION, DocClient
from houdini_tools import HOUDINI_TOOLS, HoudiniToolExecutor

# ─── 定数 ────────────────────────────────────────────────────────────────────────

DEFAULT_MODEL = "claude-sonnet-5-5"  # 設計判断（§4.1）。既定値。generate()単価/品質に影響するため
                                      # 変更時はTutorialAgent(model=...)で明示的に指定する。2026-11-25 に claude-sonnet-5 から変更
                                      # （effort: medium を送れる。実証実験で sonnet-5 は 1 生成 約2ドル、sonnet-5-5 は同種の題材で 0.2〜0.4 ドル）
# 反復上限（§2.6）。初期値25 → 40 → 80（2026-10-05）。パーティクル・シミュレーション系は、
# dopnetの中のノードが多く、cookのたびに複数フレームを評価して直す往復が増えるため、40回では
# 仕上げの前に打ち切られやすかった。上限を上げても、finish_tutorial / confirm_tutorial に
# 到達すればそこで終わるので、簡単な題材のコストは増えない。コスト上限（下のCOST_LIMIT_USD）は
# 据え置き。反復が増えても、キャッシュ読み取りが主体なので1回あたりは安い
# （Sonnet 5.5で80回のループが概ね$2前後）。
MAX_ITERATIONS = 80
COST_LIMIT_USD = 5.00         # ローカル側の実測コスト打ち切り上限（§2.7）。実際の利用上限は
                               # Cloudflare側のClaudeトークン予算（管理画面で調整）が唯一の正であり、
                               # これはネットワーク断・サーバー未応答時などに暴走を防ぐための
                               # クライアント側のフェイルセーフに過ぎない
# 経過時間の上限（秒。2026-11-22）。以前は反復（API往復）とコストしか上限が無く、ツール1回に何時間かかっても止まらなかった
# （実機の記録: validate_network 1回が6264秒。それ以外の部分は約16分で、API応答の合計は約10分だった）。
# 反復・コストと同じ段階（WRAPUP_*）で仕上げを促し、超えたら打ち切る。0以下なら無効。
# 注意: 確認はAPI呼び出しの前後（ターンの区切り）だけ。ツール1回の実行中は止められない。
WALL_LIMIT_SECONDS = 45 * 60.0
GRACE_ITERATIONS = 5          # 反復上限までこの回数以内になったら仕上げを促す（§2.6打ち切り改善。3→5: 上限を上げたので余裕を持たせる）
GRACE_COST_FRACTION = 0.85    # 累積コストがCOST_LIMIT_USDのこの割合を超えたら仕上げを促す
# 仕上げの促しを3段階にした（2026-11-17）。以前は「残り5回」で1回だけ促していたため、実験の記録（76/80手で促した）では、
# 仕上げ（finish_tutorial の提出 → ビューポート確認 → confirm_tutorial。書き直しがあれば、さらに数回）に回数が足りず、
# 作業が終わっていても打ち切りになりやすかった。反復の6割で「進捗と、仕上げに要る回数」を伝え、8割で「新しい要素を足さない」、
# 残り5回で「今すぐ提出」と段階を踏む。さらに、上限に達しても、ノードを作った後で未確定なら、仕上げ専用の予備を数回だけ足す。
WRAPUP_SOFT_FRACTION = 0.6
WRAPUP_FIRM_FRACTION = 0.8
WRAPUP_SOFT_COST_FRACTION = 0.4
WRAPUP_FIRM_COST_FRACTION = 0.6
FINISH_RESERVE_ITERATIONS = 4  # 反復上限のあとの、仕上げ専用の予備（finish_tutorial と confirm_tutorial の分）。ノードの追加・修正には使わせない
# 1ターンの出力上限。Sonnet 5.5 / Opus 5.5 はthinking（思考）も max_tokens に数えられ、常に有効なため、
# 以前の4096だと思考だけで使い切って、ツール呼び出し（VEXコード等を含む入力）が途中で切れる恐れがある
# （2026-10-05に16000へ。非ストリーミングで使える現実的な上限）。
MAX_TOKENS_PER_TURN = 16000
RAG_NAMESPACES = ["houdini21"]  # 生成機能が参照してよい namespace のホワイトリスト（§5）
RAG_LIMIT = 6
# 生成の途中でドキュメントを引くツール（search_docs / get_doc）を渡すか。既定は渡す。
# 同じ題材を「あり／なし」で比べるときは、環境変数 RAG_TUTORIAL_DOC_TOOLS=0 で外す（指標の doc_tools に記録される）。
def doc_tools_default() -> bool:
    return os.environ.get("RAG_TUTORIAL_DOC_TOOLS", "1").strip().lower() not in ("0", "false", "off", "no")


# 2026-10-04追加: 検索対象のナレッジ（Houdiniのバージョン別namespace）を決める。
# 以前は上の定数（houdini21固定）を使っており、設定画面の「チャットで検索するナレッジ」欄（チャット用）を
# houdini22にしても、チュートリアル生成は常にhoudini21を検索していた（Cloudflareには
# shared:houdini22が8,700チャンク以上あるのに、houdini21は144チャンクだけだった）。
# 設定値 tutorial_rag_namespace が空なら、起動中のHoudiniのメジャーバージョンに合わせる。
# ライセンス方針（生成機能が参照してよいのはHoudini公式ドキュメント系のnamespaceのみ）を
# 保つため、houdini<数字> 以外の値は受け付けず自動判定に戻す。
_RAG_NAME_RE = re.compile(r"^(?:shared:)?(houdini\d+)$")


def detect_houdini_rag_name() -> str:
    """起動中のHoudiniのバージョンから houdini<メジャー> を返す（hou が無ければ houdini21）。"""
    try:
        import hou

        return f"houdini{int(hou.applicationVersion()[0])}"
    except Exception:  # noqa: BLE001 -- hou無し（テスト等）は従来の既定値
        return "houdini21"


def resolve_rag_name(setting: str = "") -> str:
    """設定値（"houdini22" / "shared:houdini22" / 空=自動）を houdini<数字> の形に正規化する。"""
    match = _RAG_NAME_RE.match((setting or "").strip().lower())
    return match.group(1) if match else detect_houdini_rag_name()

# 2026-09-13追加: /claude/messages呼び出しでWorkerに一度も届かないままCloudflare
# エッジ（workers.dev共有ドメインのBot Fight Mode等）に弾かれる事象を実機で確認した
# （Workers Observabilityのイベントログに一切記録が残らないことから、Worker到達前の
# ブロックだと確定）。urllib標準のUser-Agent（"Python-urllib/3.x"）が弾かれやすい
# 一因と考えられるため、一般的なHTTPクライアントらしいUser-Agentを付与し、かつ
# このブロック特有のパターン（401/403だがWorker自身のJSON応答ではない）を検知した
# 場合に限り、短い間隔で自動リトライする（Workerに届いていないためトークン予算の
# 二重消費にはならない）。
_HTTP_USER_AGENT = "HoudiniTutorialAgent/1.0 (+cloudflare-rag-poc)"
_CF_EDGE_BLOCK_RETRIES = 2
_CF_EDGE_BLOCK_BACKOFF_SEC = (2.0, 5.0)

# モデル別単価（USD / 1M tokens）。コスト上限判定の実測計算と、UIに出す生成コストに使う。
# 公式の料金ページ（platform.claude.com/docs/en/about-claude/pricing）で2026-10-05に確認した値。
# dictのkey順がそのままUI（Settingsタブ）の表示順。cache_writeは5分キャッシュの書き込み単価
# （入力の1.25倍）、cache_readはキャッシュ読み取り（通常は入力の0.1倍。Opus 5.5だけ0.05倍）。
# - claude-sonnet-5: $2/$10。発売時は2026-08-31までの導入価格とされ、以前ここでは「9/1から$3/$15に
#   上がる」前提で$3/$15を使っていたが、公式に「$2/$10が標準価格になり値上げは行わない」と改められた。
#   旧値のまま計算するとコスト表示が実際より約1.5倍高く出ていた（2026-10-05修正）。
# - claude-sonnet-5-5: Sonnet 5の後継。単価は同じ$2/$10。ただしキャッシュ読み取りは$0.10（Sonnet 5の半分）。
# - claude-opus-5-5: $4/$20（Opus 5の$5/$25より安い）。キャッシュ読み取りが$0.20と安く、本ツールの
#   ようにキャッシュ読み取りが入力の大半を占める用途では差がさらに縮む。
# - claude-haiku-4-5: $1/$5。
_MODEL_PRICES: dict[str, dict[str, float]] = {
    "claude-sonnet-5": {
        "input": 2.00,
        "output": 10.00,
        "cache_write": 2.50,
        "cache_read": 0.20,
    },
    "claude-sonnet-5-5": {
        "input": 2.00,
        "output": 10.00,
        "cache_write": 2.50,
        "cache_read": 0.10,  # 2026-12-01 修正: Sonnet 5.5 のキャッシュ読みは $0.10（Sonnet 5 は $0.20）。以前は $0.20 で、費用を高く見積もっていた
    },
    "claude-opus-5-5": {
        "input": 4.00,
        "output": 20.00,
        "cache_write": 5.00,
        "cache_read": 0.20,
    },
    "claude-haiku-4-5": {
        "input": 1.00,
        "output": 5.00,
        "cache_write": 1.25,
        "cache_read": 0.10,
    },
}
# モデル別のeffort（思考の深さ）。2026-10-05追加。Sonnet 5.5の既定は"high"だが、公式は多段の
# ツール利用タスク（本ツールのエージェントループ）の出発点として"medium"を勧めている
# （Anthropicの検証では、エージェント系のコーディングで medium が Sonnet 5 の high を上回り、
# コストは5分の1未満）。Opus 5.5は既定が"medium"だが、既定の変更に左右されないよう明示する。
# effortを受け付けないモデル（Haiku 4.5）や、未検証のSonnet 5には送らない（空=モデルの既定）。
# 値を変えて試すときはここだけ直す。Cloudflare Worker（/claude/messages）が中継する。
_MODEL_EFFORT: dict[str, str] = {
    "claude-sonnet-5-5": "medium",
    "claude-opus-5-5": "medium",
}
# 環境変数 RAG_TUTORIAL_EFFORT（low / medium / high）で、effort を上書きできる（2026-11-17。速度を優先して試すときは low。
# effort を受け付けるモデルだけに送る。品質への影響は、生成の指標（lesson_score・cook_errors・confirm_rejections）で比べる）。
_EFFORT_CHOICES = ("low", "medium", "high")


def effort_for(model: str, fast: bool = False) -> str:
    """このモデルに送る effort。受け付けないモデルは空。環境変数があれば、それを優先する。
    高速モード（fast）のときは、low（思考を浅くして、応答の時間を縮める。2026-11-19）。"""
    base = _MODEL_EFFORT.get(model, "")
    if not base:
        return ""
    override = os.environ.get("RAG_TUTORIAL_EFFORT", "").strip().lower()
    if override in _EFFORT_CHOICES:
        return override
    return "low" if fast else base


# 高速モード（2026-11-19）。実証実験は 1 人 90 分で、チュートリアルと動画の生成を、合わせて 5 分以下にしたい。
# 実機の記録（炎のエネルギー）: 生成 368 秒のうち、応答待ちが 272 秒（出力 39k トークンの生成時間）。出力を減らすほど速くなる。
# → effort を low にし、レッスン設計（約 30 秒）を省き、出力（手順書の本文・思考）を短くさせる。品質への影響は、同じ題材で、
#    通常モードと比べて測る（metrics の fast_mode・elapsed_seconds・cook_errors・confirm_rejections・lesson_score）。
FAST_MODE_SECTION = T("tutorial.fast_mode")


class TransientApiError(RuntimeError):
    """リトライしても、API が応答しなかった（5xx・過負荷・通信断・タイムアウト）。生成は、ここまでの途中経過で終わらせる。"""


_API_RETRY_STATUS = frozenset({408, 500, 502, 503, 504, 529})
_API_RETRY_BACKOFF_SEC = (3.0, 8.0)  # HTTP の一時エラーは最大2回、通信断・タイムアウトは1回だけ（サーバーで処理が進んでいる場合の二重消費を抑える）

# UI（Settingsタブ）のモデル選択プルダウンに出す順序・選択肢
AVAILABLE_MODELS: tuple[str, ...] = tuple(_MODEL_PRICES.keys())

# よく使うSopノードタイプの一覧（2026-09-26: Houdini 21.0.700/22.0.429の実機（hython）で全て存在を確認済み。
# 以前は noise::2.0/attribrandomize::2.0/volumetrim/popnet/pythonscript など、どちらの版にも
# 存在しない名前が混ざっており、モデルが存在しないタイプを探し続ける一因になっていた）。
# list_available_node_types の呼び出しを毎回
# しなくても済むように、頻出タイプ名をシステムプロンプトに直接埋め込んでおく
# （過去の実機検証で、序盤のノードタイプ検索だけで反復予算の3割超を消費した
# ことが分かっているため。ここに無い/不確かなタイプは引き続き
# list_available_node_types で確認すること）。
_COMMON_NODE_TYPES_BLOCK = T("tutorial.common_node_types")

# ノードタイプ検索(list_available_node_types)が続いた際に一度だけ差し込むテキスト。
# 「よく使うノードタイプ」に無いタイプ名(例: 電子パーティクル等のPOP系)を探し続けて
# 何も作らずに反復を消費してしまう問題（実機で確認済み）への対策。
_SEARCH_LOOP_NUDGE_TEXT = (
    T("tutorial.nudge.search_loop")
)
_SEARCH_LOOP_NUDGE_THRESHOLD = 3  # 連続してこの回数以上検索したら促す（list_available_node_types だけの連続）
_DOC_LOOP_NUDGE_THRESHOLD = 5     # search_docs / get_doc を含む連続（検索→全文→全文、は普通の流れなので多めに許す）
_LOOKUP_TOOLS = frozenset({"list_available_node_types", "search_docs", "get_doc", "get_parm_schema"})

# ツールを一度も呼ばずに（＝ノードを1つも作らずに）テキストのみで終了しようとした
# 場合に差し込むテキスト。何も作られていないのに「完了」と誤認されるのを防ぐ。
# 実機検証で、抽象的な題材（例:「電子パーティクル」）だと list_available_node_types
# で該当ノードを探し続けた末に1回の救済（旧: 1回だけ）でも心が折れて再度テキストのみで
# 終了し、そのまま「モデルがツールを呼ばず終了しました」でハード打ち切りになる
# ケースが確認された。これは無限ループやデッドロックではなく、単に諦めるタイミングが
# 早すぎる問題だったため、救済回数を2回に増やし、2回目はより具体的に
# 「代替案（基本形状の組み合わせ）で妥協してでも作れ」と指示する内容に変えた。
_EMPTY_HANDED_NUDGE_TEXT = (
    T("tutorial.nudge.empty_handed")
)
_EMPTY_HANDED_NUDGE_TEXT_2 = (
    T("tutorial.nudge.empty_handed_2")
)
_EMPTY_HANDED_MAX_RESCUES = 2  # この回数までは「まだ何も作られていない」を救済する

# 2026-09-13追加: finish_tutorialは呼んだがconfirm_tutorialを呼ばないままテキストのみで
# 終了しようとするケースを実機で確認した（ノードは正しく作成・cookできているのに、
# 視覚的自己検証の最後の一歩だけ忘れる）。ノードが1つも無い場合の救済
# （_EMPTY_HANDED_NUDGE_TEXT）とは別枠で、下書きが残っているのに終了しようとした場合に
# 一度だけ再開を促す。
_UNCONFIRMED_FINISH_NUDGE_TEXT = (
    T("tutorial.nudge.unconfirmed_finish")
)
# 2026-09-26: 1→2回に増やし、2回目は「もう修正は不要、今すぐconfirmだけ呼ぶ」と明示する。
# 実機ログで、1回目の救済の後にモデルが修正を再開してfinish_tutorialを呼び直し（下書きが
# 未確定に戻る）、再びテキストのみで終えて救済回数切れ→打ち切り、という流れを確認した。
_UNCONFIRMED_FINISH_NUDGE_TEXT_2 = (
    T("tutorial.nudge.unconfirmed_finish_2")
)
_UNCONFIRMED_FINISH_MAX_RESCUES = 2

# 2026-09-20追加: リファクタリング時に発見したギャップへの対策。上の2つの救済
# （「何も作らず終了」「finish_tutorial下書きが未確定のまま終了」）は、それぞれ
# 「ノードが1つも無い」「finish_tutorialは呼んだ」を前提にしており、その中間
# ケース——ノードは作成済み（cook成功済みかもしれない）だがfinish_tutorial自体を
# 一度も呼ばずにテキストのみで終了しようとした場合——はどちらにも該当せず
# 無条件でハード打ち切りになっていた。この場合best_unconfirmed_draft()も
# （finish_tutorialが一度も呼ばれていないため）下書きが1件も無く空を返すため、
# 実際にはノードが組み上がっているのにタイトル・概要・手順が汎用フォールバックの
# ままになってしまう。
_UNFINISHED_WORK_NUDGE_TEXT = (
    T("tutorial.nudge.unfinished_work")
)
_UNFINISHED_WORK_MAX_RESCUES = 1

# 2026-11-17: confirm_tutorial(looks_correct=false) のあと、直さずに、テキストだけで終わってしまう打ち切り。
# 実験より前の記録（2026-10-21・2026-10-23）の、10月5日以降の反復上限が80回になってからの未確定2件は、どちらも、反復の途中（25回・36回の時点。
# 上限ではない）で、「ビューポートが真っ白（ボリュームが見えない）」「白黒のノイズだけが映っている（COP）」と書いて、修正に着手せずに止まっていた。
# 以前の救済（_UNFINISHED_WORK_NUDGE_TEXT）は「finish_tutorial をまだ呼んでいません」と言うので、状況と合わず、効かなかった。
_REJECTED_STOP_NUDGE_TEXT = (
    T("tutorial.nudge.rejected_stop")
)
_REJECTED_STOP_NUDGE_TEXT_2 = (
    T("tutorial.nudge.rejected_stop_2")
)
_REJECTED_STOP_MAX_RESCUES = 2

# 打ち切り時のグレースフル終了（§2.6）: 反復/コスト上限が近づいた際に一度だけ差し込む
# ユーザー役テキスト。今の状態のまま仕上げるよう促し、未完成のままハード打ち切りになる
# 事態を減らす。
_GRACE_NUDGE_TEXT = (
    T("tutorial.nudge.grace")
)

_WRAPUP_SOFT_TEXT = (
    T("tutorial.nudge.wrapup_soft")
)
_WRAPUP_FIRM_TEXT = (
    T("tutorial.nudge.wrapup_firm")
)
_WRAPUP_CONFIRM_TEXT = (
    T("tutorial.nudge.wrapup_confirm")
)
_RESERVE_TEXT = (
    T("tutorial.nudge.reserve")
)


# 費用で仕上げに入る額（2026-12-01）。これを超えたら「新しい要素を足さず、仕上げに入る」（段階 2）を促す。
# 以前は COST_LIMIT_USD（$5）の 6 割（$3）まで促さず、重い題材が $1.6〜2 になっていた。環境変数 RAG_TUTORIAL_WRAPUP_USD で変えられる（0 で使わない）。
WRAPUP_TARGET_USD = 1.0


def wrapup_target_usd() -> float:
    raw = os.environ.get("RAG_TUTORIAL_WRAPUP_USD", "").strip()
    try:
        return max(0.0, float(raw)) if raw else WRAPUP_TARGET_USD
    except ValueError:
        return WRAPUP_TARGET_USD


def wrapup_stage(
    iteration: int, max_iterations: int, cost_usd: float, cost_limit: float,
    elapsed_s: float = 0.0, wall_limit: float = 0.0, target_usd: float = 0.0,
) -> int:
    """仕上げを促す段階（0=なし / 1=進捗を伝える / 2=新しい要素を足さない / 3=今すぐ提出）。反復・コスト・経過時間の、進んでいるものできめる。
    経過時間（elapsed_s / wall_limit）は、コストと同じ割合（WRAPUP_*_COST_FRACTION）で段階を上げる。wall_limit が0以下なら使わない。
    純粋な関数（Claude・Houdini不要）。"""
    remaining = max_iterations - iteration
    cost_ratio = (cost_usd / cost_limit) if cost_limit else 0.0
    if wall_limit and wall_limit > 0:
        cost_ratio = max(cost_ratio, elapsed_s / wall_limit)
    if remaining <= GRACE_ITERATIONS or cost_ratio >= GRACE_COST_FRACTION:
        return 3
    if iteration >= max_iterations * WRAPUP_FIRM_FRACTION or cost_ratio >= WRAPUP_FIRM_COST_FRACTION:
        return 2
    if target_usd > 0 and cost_usd >= target_usd:
        return 2  # 費用が仕上げの額を超えた（target_usd。0 なら使わない）
    if iteration >= max_iterations * WRAPUP_SOFT_FRACTION or cost_ratio >= WRAPUP_SOFT_COST_FRACTION:
        return 1
    return 0


# Phase1レベリング（IMPROVEMENT_PLAN.md §Phase1）: 同一トピックを basic→applied→advanced の
# 順で生成する際、各段のシステムプロンプトに差し込む指示文。「どのレベルを生成するか」の決定
# 自体はscore_engine.pyの理解度スコア（呼び出し側）に委ね、tutorial_agent.pyはレベルを受け取って
# 生成するだけに責務を絞る（決定ロジックをここに持ち込まない）。
# 2026-10-20: 3段階を「難しさ」ではなく1つの学習の道すじ（レッスン1→2→3）として定義し直した
# （中身は lesson_design.LESSON_PATH）。キー名（basic/applied/advanced）は互換のため変えない。
_LEVEL_INSTRUCTIONS: dict[str, str] = {
    level: f"{title}。{role}\n\n{lesson_design.explanation_style(level)}" for level, (title, role) in lesson_design.LESSON_PATH.items()
}
_DEFAULT_LEVEL = "basic"
_MAX_LISTED_NODES = 120  # 手順書の「ノード」「接続」の一覧に載せる件数の上限

_SYSTEM_PROMPT_TEMPLATE = T("tutorial.system")



# press_button（キャッシュの書き出し）の保存先。ディスクに書くので、この下に限る（executor.cache_dir）。
_CACHE_SECTION = T("tutorial.cache_section")

_GSPLAT_SECTION = T("tutorial.gsplat_section")

_ANIMATION_SECTION = T("tutorial.animation_section")

_REFERENCE_SECTION = T("tutorial.reference_section")

_MODEL_EXTENSIONS = (
    ".fbx", ".glb", ".gltf", ".usd", ".usda", ".usdc", ".usdz", ".obj", ".bgeo", ".bgeo.sc", ".abc", ".ply",
)


def build_target_model_section(path: str) -> str:
    """ユーザーが選んだ対象モデルを、プロンプトに入れる節にする（無ければ空文字）。"""
    if not path:
        return ""
    p = Path(path)
    name = p.name
    lower = name.lower()
    ext = next((e for e in sorted(_MODEL_EXTENSIONS, key=len, reverse=True) if lower.endswith(e)), p.suffix.lower())
    posix = str(p).replace("\\", "/")
    if ext == ".fbx":
        how = T("tutorial.target_model.how.fbx")
    elif ext in (".glb", ".gltf"):
        how = T("tutorial.target_model.how.gltf")
    elif ext in (".usd", ".usda", ".usdc", ".usdz"):
        how = T("tutorial.target_model.how.usd")
    else:
        how = T("tutorial.target_model.how.file")
    return T("tutorial.target_model_section").format(how=how, name=name, posix=posix)


# 2026-10-21: 公式ドキュメントの検索で、同名のノード（Transform / Merge / Null …）が複数の章（SOP / VOP / APEX …）に
# あるため、トピックから「作業の章」を決めて Worker の /search に context として渡す（その章の結果を先に並べる。
# 除外はしない: 判定が外れても、他の章の結果は残る）。生成は主に SOP の中で行うので、既定は SOP。
_CONTEXT_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("APEX", re.compile(r"\bapex\b|リグ|\brig(ging)?\b|kinefx|スケルトン|\bskelet|ボーン|キャラクター", re.IGNORECASE)),
    ("DOP", re.compile(r"\bdop\b|pyro|パイロ|煙|炎|火|爆発|流体|\bflip\b|剛体|\brbd\b|クロス|\bvellum\b|ベラム|パーティクル|\bpop\b|粒子|シミュレーション", re.IGNORECASE)),
    ("VOP", re.compile(r"\bvop\b|シェーダ|\bshader|マテリアル|\bmaterial", re.IGNORECASE)),
    ("LOP", re.compile(r"\blop\b|solaris|ソラリス|\busd\b|karma", re.IGNORECASE)),
    ("COP", re.compile(r"\bcop2?\b|copernicus|コペルニクス|コンポジット", re.IGNORECASE)),
    ("TOP", re.compile(r"\bpdg\b|\bTOPs?\b|一括処理|バッチ処理")),
    ("CHOP", re.compile(r"\bchop\b|チャンネル", re.IGNORECASE)),
    ("VEX", re.compile(r"\bvex\b|ラングル|wrangle|ベックス", re.IGNORECASE)),
)


def context_hint_for(topic: str, requirements: str = "", target_model: str = "") -> list[str]:
    """トピック・条件・対象モデルから、検索で優先する章（SOP / DOP / APEX …）を決める。SOP が常に入る
    （生成の作業は、geo の中の SOP が中心のため）。判定は、決まったキーワードだけ（LLMは使わない。毎回同じ結果）。"""
    text = "\n".join((topic, requirements, target_model))
    hint = ["SOP"]
    for context, pattern in _CONTEXT_RULES:
        if pattern.search(text) and context not in hint:
            hint.append(context)
    return hint


_GSPLAT_PATTERN = re.compile(r"gaussian|gsplat|splat|3dgs|ガウシアン|スプラット|スプラッド", re.IGNORECASE)
_ANIMATION_PATTERN = re.compile(
    r"animat|アニメ|\brig(ging)?\b|リグ|skelet|スケルトン|kinefx|\bapex\b|キーフレーム|keyframe|モーション|motion|ボーン|\bbones?\b|歩行|歩かせ|歩く|走らせ|キャラクター|\bwalk|\bcharacter",
    re.IGNORECASE,
)


_HOUDINI22_SECTION = T("tutorial.houdini22_section")


def build_houdini22_section(rag_name: str) -> str:
    """Houdini 22 以降で動いているときだけ、新機能の節を足す。"""
    major = None
    try:
        import hou  # Houdini の中でだけ成功する

        major = int(hou.applicationVersion()[0])
    except Exception:  # noqa: BLE001
        match = re.fullmatch(r"houdini(\d+)", rag_name or "")
        major = int(match.group(1)) if match else None
    return _HOUDINI22_SECTION if major is not None and major >= 22 else ""


def build_domain_sections(topic: str, requirements: str, target_model: str) -> str:
    """トピック・条件・対象モデルから、必要な専門知識の節（GSplat / アニメーション・リギング）を選ぶ。"""
    text = f"{topic}\n{requirements}"
    parts = []
    if _GSPLAT_PATTERN.search(text):
        parts.append(_GSPLAT_SECTION)
    if target_model or _ANIMATION_PATTERN.search(text):
        parts.append(_ANIMATION_SECTION)
    return "".join(parts)


def build_requirements_section(requirements: str) -> str:
    requirements = (requirements or "").strip()
    if not requirements:
        return ""
    return T("tutorial.requirements_section").format(requirements=requirements)

# ─── 参考画像（テキスト＋画像での生成、2026-10-05追加） ───────────────────────────────
# テキストのトピックだけだと、ユーザーの求める完成イメージからズレることがある。完成イメージの
# 参考画像（スクショ・写真・ラフ等）を一緒に渡せるようにする。Claudeには画像ブロックとして
# 最初のユーザーメッセージに載せる。Cloudflare は messages をそのまま
# Claudeへ中継するので、追加の対応は要らない。
MAX_REFERENCE_IMAGES = 4
_REFERENCE_IMAGE_MAX_EDGE = 1280  # 長辺。1280x720 ≒ 1,200トークン程度に収まる（大きいほど高コスト）


def load_reference_images(paths: list[str], max_images: int = MAX_REFERENCE_IMAGES) -> tuple[list[dict], list[str]]:
    """
    画像ファイルを Claude の image ブロックに変換する。戻り値は (ブロック一覧, 読み込めたファイル名一覧)。
    長辺を _REFERENCE_IMAGE_MAX_EDGE に縮小し、JPEG（使えなければPNG）に再エンコードしてコストと
    通信量を抑える。透明PNGは白背景に合成する（JPEG化で黒く潰れないように）。読めないファイルは
    黙って飛ばす（生成そのものは止めない）。Qtが無い環境（テスト等）では何も読まない。
    """
    try:
        import base64

        from PySide6.QtCore import QBuffer, QByteArray, QIODevice, Qt
        from PySide6.QtGui import QColor, QImage, QPainter
    except Exception:  # noqa: BLE001
        return [], []

    blocks: list[dict] = []
    names: list[str] = []
    for raw in list(paths)[:max_images]:
        try:
            image = QImage(str(raw))
            if image.isNull():
                continue
            if max(image.width(), image.height()) > _REFERENCE_IMAGE_MAX_EDGE:
                image = image.scaled(
                    _REFERENCE_IMAGE_MAX_EDGE, _REFERENCE_IMAGE_MAX_EDGE,
                    Qt.KeepAspectRatio, Qt.SmoothTransformation,
                )
            flat = QImage(image.size(), QImage.Format_RGB32)
            flat.fill(QColor("white"))
            painter = QPainter(flat)
            painter.drawImage(0, 0, image)
            painter.end()

            data, media_type = QByteArray(), "image/jpeg"
            buffer = QBuffer(data)
            buffer.open(QIODevice.WriteOnly)
            if not flat.save(buffer, "JPEG", 85):  # Houdini同梱のQtにJPEGプラグインが無い場合はPNG
                data, media_type = QByteArray(), "image/png"
                buffer = QBuffer(data)
                buffer.open(QIODevice.WriteOnly)
                if not flat.save(buffer, "PNG"):
                    continue
            blocks.append({
                "type": "image",
                "source": {"type": "base64", "media_type": media_type,
                           "data": base64.b64encode(bytes(data)).decode("ascii")},
            })
            names.append(Path(str(raw)).name)
        except Exception:  # noqa: BLE001 -- 1枚読めなくても残りで続行
            continue
    return blocks, names


def _cited_rate(sources: list[dict], completed: bool) -> float:
    """sources のうち引用された割合。打ち切り（sources_used が尋ねられていない）や空は -1（未計測）。"""
    if not completed or not sources:
        return -1
    return round(sum(1 for s in sources if s.get("cited")) / len(sources), 4)


# ─── 結果オブジェクト ─────────────────────────────────────────────────────────────

class TutorialResult:
    """generate() の戻り値。UI がプレビュー・保存に使う。"""

    def __init__(self) -> None:
        self.markdown: str = ""
        self.graph: dict = {}
        self.title: str = ""
        self.slug: str = "tutorial"
        self.sandbox_path: str = ""
        # Phase1レベリング（basic|applied|advanced）。frontmatterのdifficultyフィールドと
        # build_level_chain() の prior_level_summary 引き継ぎに使う。
        self.level: str = _DEFAULT_LEVEL
        self.rag_name: str = "houdini21"  # 検索したナレッジ（動画のブランド表示・タグに使う）
        self.reference_image_count: int = 0  # 生成に使った参考画像の枚数
        self.requirements: str = ""  # 生成時にユーザーが指定した必須条件
        self.target_model: str = ""  # アニメ・リギング用に選んだ対象モデルのファイル名
        self.next_steps: str = ""  # finish_tutorialのnext_steps（応用・発展のヒント）
        self.pitfalls: str = ""    # finish_tutorialのpitfalls（ハマりポイント）
        # HoudiniToolExecutor.export_step_screenshots() の結果（各ステップ実行
        # 直後に撮ったビューポート/ネットワークエディタのPNGパス一覧）。
        self.step_screenshots: list[dict] = []
        self.pruned_steps: int = 0  # 作って消したノードのため、動画・ガイドから省いた手順の数
        self.cost_usd: float = 0.0
        self.input_tokens: int = 0
        self.output_tokens: int = 0
        self.cache_write_tokens: int = 0
        self.cache_read_tokens: int = 0
        # Cloudflare（/me/budget）が返す、このAPIキーの「実際の」Claudeトークン残高/上限（サーバー側で強制される値）。
        # None = 未取得または無制限キー。
        self.claude_balance: int | None = None
        self.claude_capacity: int | None = None
        # 自動回復の間隔（時間）と次回回復予定時刻（ISO文字列）。null = 自動回復オフ
        # （無制限キー、または管理者が回復間隔を設定していない=手動チャージのみ）。
        self.claude_reset_interval_hours: int | None = None
        self.claude_reset_at: str | None = None
        # 残高の取得に一度でも成功したか（無制限キーはbalance/capacityが両方Noneに
        # なるため、それだけでは「未取得」と「無制限」を区別できない。このフラグで判定する）。
        self.claude_quota_known: bool = False
        self.iterations: int = 0
        # 生成時に自動で記録する品質指標（tutorial_feedback.write_metrics が <名前>_metrics.json に書く）。
        # 人手の評価が無くても、モデル・レベル・領域別の傾向を集計できるようにする（2026-10-05）。
        self.metrics: dict = {}
        self.completed: bool = False   # confirm_tutorial(looks_correct=true) まで到達したか
        self.abort_reason: str = ""    # 打ち切り理由（上限到達など）
        # confirm_tutorialが呼ばれないまま打ち切られ、代わりにbest_unconfirmed_draft()の
        # 下書きをtitle/overview/steps等に採用した場合True（2026-09-13追加）。completed
        # はFalseのままだが、保存内容が汎用フォールバックではなく実際の下書きであることを
        # 示す。_assemble_markdownがこのフラグを見て本文に注意書きを追加する。
        self.used_unconfirmed_draft: bool = False
        # sources[i] に "cited": bool が付与される（finish_tutorial の sources_used で
        # 報告された番号と対応）。RAGが実際にどれだけ生成に寄与したかの研究データ。
        self.sources: list[dict] = []
        # finish_tutorial の sources_used（1始まりの引用番号一覧）をそのまま保持する。
        self.rag_sources_cited: list[int] = []
        # 引用率（cited済みsource数 / 全source数）。sourcesが空ならNone。
        self.rag_extraction_rate: float | None = None
        # 生成の途中でドキュメントを引くツール（search_docs / get_doc）の利用状況（2026-10-31）。
        # sources の先頭 rag_initial_count 件が「最初の検索」、それ以降が途中で引いたページ。
        self.doc_tools_enabled: bool = False
        self.rag_initial_count: int = 0
        self.doc_searches: int = 0
        self.doc_reads: int = 0
        # generate()の壁時計経過秒数（2026-09-20追加）。トピック入力時の「過去の生成の
        # 平均コスト・所要時間」見積もり表示（token_usage.py）用。RAG検索・サンドボックス
        # 作成・エージェントループ・Markdown組み立てまで全体を計測する（ユーザーが実際に
        # 待つ時間の実感に合わせるため、API呼び出し部分だけを計測するより意味がある）。
        self.elapsed_seconds: float = 0.0
        # レッスン設計（lesson_design.design_lesson。作れなければNone）と、生成物の採点（tutorial_review）。
        self.lesson_plan: dict | None = None
        self.lesson_review: dict = {}
        self.api_turns: int = 0              # Claude に送った回数（iterations はツール呼び出しの数で、1回に複数呼ばれる）
        self.steps_appendix: bool = False    # 手順書に、記録から書き出した補足を足したか

    def file_basename(self) -> str:
        date = datetime.datetime.now().strftime("%Y%m%d")
        return f"{self.slug}_{date}"

    @property
    def total_tokens(self) -> int:
        return (
            self.input_tokens + self.output_tokens
            + self.cache_write_tokens + self.cache_read_tokens
        )


# ─── エージェント本体 ─────────────────────────────────────────────────────────────

def usage_cost_for(model: str, usage: dict) -> float:
    """usage（トークン数）から、概算の費用（ドル）。未知のモデルは、既定のモデルの単価。"""
    price = _MODEL_PRICES.get(model) or _MODEL_PRICES[DEFAULT_MODEL]
    usage = usage or {}
    return (
        usage.get("input_tokens", 0) * price["input"]
        + usage.get("output_tokens", 0) * price["output"]
        + usage.get("cache_creation_input_tokens", 0) * price["cache_write"]
        + usage.get("cache_read_input_tokens", 0) * price["cache_read"]
    ) / 1_000_000


class _SkipLessonDesign(Exception):
    """高速モードで、レッスン設計を省く（design_lesson を呼ばないための内部の合図）。"""


class TutorialAgent:
    """
    RAG検索 → エージェントループ → Markdown/JSON 組み立て。

    progress_cb(text) で UI に進行状況を通知する（QThread から Signal 発行される）。
    executor_factory はテスト用フック（省略時は HoudiniToolExecutor を生成）。
    """

    def __init__(
        self,
        bridge_port: int = 8766,
        project_dir: str = "",
        rag_mode: str = "local",
        model: str = DEFAULT_MODEL,
        cf_url: str = "",
        cf_api_key: str = "",
        rag_namespace: str = "",
        reference_images: list[str] | None = None,
        requirements: str = "",
        target_model: str = "",
        progress_cb: Callable[[str], None] | None = None,
        executor_factory: Callable[..., HoudiniToolExecutor] | None = None,
        doc_tools: bool | None = None,
        fast: bool = False,
    ) -> None:
        self._fast = bool(fast)  # 高速モード（FAST_MODE_SECTION）
        self._port = bridge_port
        self._project_dir = project_dir
        self._rag_mode = rag_mode if rag_mode in ("local", "cloudflare") else "local"
        # Claude Messages APIは常にCloudflare（/claude/messages）経由。トークン予算の強制は
        # Cloudflare側のtoken_budgets（budget_type='claude'）が担う。
        self._cf_url = cf_url
        self._cf_api_key = cf_api_key
        # 検索対象のナレッジ（houdini21 / houdini22 ...）。resolve_rag_name参照。
        self._rag_name = resolve_rag_name(rag_namespace)
        # 完成イメージの参考画像（ファイルパス）。generate()の冒頭で読み込む。
        self._reference_paths = list(reference_images or [])
        self._reference_blocks: list[dict] = []
        self._reference_names: list[str] = []
        # 生成時にユーザーが指定する「必須条件」（自由記述）と、アニメ・リギング用の対象モデル
        # （ファイルパス）。どちらもプロンプトに差し込む（build_requirements_section / build_target_model_section）。
        self._requirements = (requirements or "").strip()
        self._target_model = (target_model or "").strip()
        # 未知のモデル名（設定ファイルの旧値・手編集など）はデフォルトにフォールバック
        self._model = model if model in _MODEL_PRICES else DEFAULT_MODEL
        self._progress = progress_cb or (lambda _: None)
        self._executor_factory = executor_factory or HoudiniToolExecutor
        # None = 既定（環境変数 RAG_TUTORIAL_DOC_TOOLS で切り替え。既定は有効）
        self._doc_tools_wanted = doc_tools_default() if doc_tools is None else bool(doc_tools)
        self._doc_client: DocClient | None = None
        self.executor: HoudiniToolExecutor | None = None  # 生成後もサンドボックス削除用に保持

    # ── 公開 API ────────────────────────────────────────────────────────────────

    def set_progress_callback(self, cb: Callable[[str], None]) -> None:
        """
        progress_cb をコンストラクタ後に差し替える（2026-09-20追加）。
        tutorial_view.py の単発生成パスは、TutorialWorker（QThread）が持つ
        Signal.emit を progress_cb に使いたいが、TutorialWorkerの構築には
        TutorialAgentのインスタンスが先に必要という順序上の制約がある。
        以前はこれを self._agent._progress = ... という「プライベート属性への
        外部からの直接代入」で回避していたが、名前が変わればサイレントに壊れる
        脆い書き方だったため、正式な公開APIとして切り出した。
        """
        self._progress = cb or (lambda _: None)

    def generate(
        self,
        topic: str,
        level: str = _DEFAULT_LEVEL,
        prior_level_summary: str = "",
    ) -> TutorialResult:
        """
        level: "basic" | "applied" | "advanced"（IMPROVEMENT_PLAN.md Phase1）。
        どのレベルを生成するかの判断は呼び出し側（UI / score_engine.py）の責務で、
        ここでは受け取ったレベルに応じてプロンプトを差し替えるだけに留める。
        prior_level_summary: 前段（basic→appliedの場合はbasicの結果）の要約。
        basic生成時は空文字を渡す。_summarize_for_next_level() で組み立てる。
        """
        if level not in _LEVEL_INSTRUCTIONS:
            level = _DEFAULT_LEVEL
        start_time = time.monotonic()
        for key in ("_api_seconds", "_api_calls", "_api_max_seconds", "_reserve_used", "_wrapup_stage", "_phase_seconds", "_experiment_gate_used"):
            self.__dict__.pop(key, None)  # 生成ごとの計測を、前の生成から引き継がない
        result = TutorialResult()
        result.level = level
        result.rag_name = self._rag_name
        self._reference_blocks, self._reference_names = load_reference_images(self._reference_paths)
        result.reference_image_count = len(self._reference_blocks)
        result.requirements = self._requirements
        result.target_model = Path(self._target_model).name if self._target_model else ""
        if self._reference_paths:
            if self._reference_blocks:
                self._progress(f"参考画像 {len(self._reference_blocks)} 枚を添えて生成します: {', '.join(self._reference_names)}")
            else:
                self._progress("参考画像を読み込めませんでした（テキストのみで続行）")

        if self._requirements:
            self._progress(f"生成条件を指定して生成します: {self._requirements[:80]}")
        if self._target_model:
            if Path(self._target_model).is_file():
                self._progress(f"対象モデルを使って生成します: {Path(self._target_model).name}")
            else:
                self._progress(f"対象モデルが見つかりません（モデル無しで続行）: {self._target_model}")
                self._target_model = ""

        # Claude APIは必ずCloudflare経由で呼ぶ。生のANTHROPIC_API_KEYをクライアントに持たせない
        # 構成にすることで、APIキーごとのトークン上限をクライアント側から迂回できないようにしている
        # （Cloudflare側はtoken_budgets/budget_type='claude'）。
        if not self._cf_url or not self._cf_api_key:
            raise RuntimeError(
                "Cloudflare の Worker URL / APIキーが未設定です。Settingsタブで設定してください"
                "（チュートリアル生成はClaude APIをCloudflare経由で呼ぶため必須です）。"
            )

        # ① RAG検索（houdini<バージョン> namespace のみ）
        self._progress(f"RAG検索中（{self._rag_name} ナレッジベース / {self._rag_mode} / レベル={level}）...")
        phase_started = time.monotonic()
        rag_texts, result.sources = self._rag_search(topic, level)
        self._note_phase("rag_seconds", time.monotonic() - phase_started)
        # Cloudflare/ローカルブリッジの /search は file / namespace キーで返すが、Markdownの参考欄は
        # title / db を読むため、そのままだと「[1] ⬜ 未引用 （）」と題名が空になっていた。
        for s in result.sources:
            s.setdefault("title", s.get("file", ""))
            s.setdefault("db", s.get("namespace", ""))
        if rag_texts:
            self._progress(f"参考ドキュメント {len(result.sources)} 件を取得しました（{self._rag_name}）")
        else:
            self._progress(
                f"参考ドキュメントが取得できませんでした（コンテキストなしで続行）。検索対象: {self._rag_name}"
            )

        # ② サンドボックス作成
        log_dir = Path(self._project_dir) / "logs" / "tutorial_agent" if self._project_dir else None
        screenshot_dir = (
            Path(self._project_dir) / "logs" / "tutorial_agent" / "screenshots"
            if self._project_dir else None
        )
        self.executor = self._executor_factory(log_dir=log_dir, screenshot_dir=screenshot_dir)
        result.sandbox_path = self.executor.sandbox_path
        self.executor.topic, self.executor.requirements = topic, self._requirements  # 題材別の達成基準の確認に使う
        self._progress(f"サンドボックス作成: {result.sandbox_path}")
        # 生成の途中でドキュメントを引くツール。検索先は最初の検索と同じナレッジに固定する。
        self._doc_client = None
        if self._doc_tools_wanted:
            self._doc_client = DocClient(
                self._cf_url, self._cf_api_key, f"shared:{self._rag_name}", result.sources,
                context_hint=context_hint_for(topic, self._requirements, self._target_model),
            )
            self.executor.doc_client = self._doc_client
        result.doc_tools_enabled = self._doc_client is not None
        result.rag_initial_count = len(result.sources)

        # ③ エージェントループ
        if prior_level_summary:
            self._progress(f"前段の要約をプロンプトに引き継ぎました（{len(prior_level_summary)} 文字）")
        # ③-0 レッスン設計（ノードを組む前に、章立て・確認・実験を決める）。失敗しても設計なしで続ける。
        phase_started = time.monotonic()
        try:
            if self.__dict__.get("_fast", False):
                raise _SkipLessonDesign()
            result.lesson_plan, plan_message, plan_usage = lesson_design.design_lesson(
                self.complete_text, topic, level, self._requirements, rag_texts, prior_level_summary,
                bool(self._reference_blocks), Path(self._target_model).name if self._target_model else "",
            )
        except _SkipLessonDesign:
            result.lesson_plan, plan_message, plan_usage = None, "レッスン設計: 高速モードのため、省きました", {}
        except Exception as exc:  # noqa: BLE001 -- 設計は付加価値。例外で生成を止めない
            result.lesson_plan, plan_message, plan_usage = None, f"レッスン設計: 失敗したため設計なしで続けます（{str(exc)[:60]}）", {}
        self._note_phase("design_seconds", time.monotonic() - phase_started)
        result.cost_usd += self._usage_cost(plan_usage)
        result.input_tokens += plan_usage.get("input_tokens", 0)
        result.output_tokens += plan_usage.get("output_tokens", 0)
        self._progress(plan_message)
        # レッスン設計の「段取り（使うノードと、できること）」を、手順の目的（purpose）の予備にする。モデルが purpose を書かなかったノードに使う。
        if result.lesson_plan:
            self.executor.purpose_hints = [
                (str(r.get("node") or ""), str(r.get("does") or "")) for r in (result.lesson_plan.get("roadmap") or [])
            ]
        system_blocks, tools, messages = self._build_initial_prompt(
            topic, rag_texts, level, prior_level_summary, result.lesson_plan
        )
        loop_started = time.monotonic()
        try:
            self._run_loop(system_blocks, tools, messages, result)
        finally:
            self._note_phase("loop_seconds", time.monotonic() - loop_started)
            result.iterations = self._count_iterations()
            result.api_turns = self.__dict__.get("_api_calls", 0)
            if self._doc_client is not None:
                result.doc_searches = self._doc_client.searches
                result.doc_reads = self._doc_client.reads

        # ④ 成果物組み立て（打ち切りでも途中経過を提示する）
        result.graph = self.executor.export_node_graph()
        result.step_screenshots = self.executor.export_step_screenshots()
        # 作って、あとで消したノードの手順は、動画とガイドから省く（案内・動画は、最終的に残る構成を伝える）。2026-11-06
        try:
            import trial_pruning
            result.step_screenshots, dropped = trial_pruning.prune_failed_trials(result.step_screenshots)
            result.pruned_steps = len(dropped)
            if dropped:
                self._progress(f"手順の記録: 試して消したノードの手順 {len(dropped)} 個を、動画とガイドから省きました")
        except Exception:  # noqa: BLE001 -- 省けなくても、全部の手順のまま続ける
            pass
        result.completed = self.executor.finish_data is not None
        finish = self.executor.finish_data
        if finish is None:
            # confirm_tutorialが一度も呼ばれず打ち切られた場合、以前は無条件に
            # finish={}（＝タイトルはトピック名の汎用フォールバック、概要・手順は
            # 空）になっていた。実機で、モデルが良い下書きを複数回書いた後、最後だけ
            # title="テスト"のようなプレースホルダーで終わってしまい、それまでの
            # 良い下書きが丸ごと捨てられる事例を確認した（2026-09-13）。
            # best_unconfirmed_draft()は全下書きの中から本文量最大のものを選ぶため、
            # このケースでも以前のまともな下書きを拾える。
            finish = self.executor.best_unconfirmed_draft()
            result.used_unconfirmed_draft = finish is not None
        finish = dict(finish or {})
        # モデルが書かなかったレッスン用の項目は、設計で補う（実験は「予想」と明記される）。
        for key, value in lesson_design.fallback_fields(result.lesson_plan).items():
            if len(str(finish.get(key) or "").strip()) < 12:
                finish[key] = value
        step_log = list(self.executor.step_log) if self.executor else []
        result.lesson_review = tutorial_review.review_finish(finish, step_log, topic, self._requirements)
        self._progress(tutorial_review.summarize(result.lesson_review))
        # 手順書で省かれていた操作（ノード・値・コード全文・接続）を、実際の記録から書き足す（2026-11-17。
        # 「省いている箇所に抜け漏れがあり、同じ手順でやってもできない」への対応）。モデルが書いた分は、そのまま残す。
        try:
            appendix = tutorial_review.operation_appendix(tutorial_review.fidelity_gaps(str(finish.get("steps") or ""), step_log))
        except Exception:  # noqa: BLE001 -- 補足を作れなくても、手順書はそのまま使う
            appendix = ""
        if appendix and tutorial_review.APPENDIX_TITLE not in str(finish.get("steps") or ""):  # すでに入っていれば、足さない（二重の補足を防ぐ）
            finish["steps"] = (str(finish.get("steps") or "").rstrip() + "\n\n" + appendix)
            result.steps_appendix = True
            self._progress("手順書で省かれていた操作を、記録から書き足しました（再現に必要な情報）")
        result.title = finish.get("title") or f"Houdiniチュートリアル: {topic}"
        result.slug = self._sanitize_slug(finish.get("slug", ""), topic)
        result.next_steps = finish.get("next_steps", "")
        result.pitfalls = finish.get("pitfalls", "")
        self._apply_rag_attribution(finish, result, result.completed)
        result.markdown = self._assemble_markdown(topic, finish, result)
        result.elapsed_seconds = time.monotonic() - start_time
        result.metrics = self._collect_metrics(result, topic)
        self._fill_claude_quota(result)

        status = "完了" if result.completed else f"打ち切り（{result.abort_reason}）"
        self._progress(
            f"生成{status}: {result.iterations} イテレーション / ${result.cost_usd:.3f} "
            f"/ {result.elapsed_seconds:.0f}秒"
        )
        return result

    def _fill_claude_quota(self, result: TutorialResult) -> None:
        """
        このAPIキーの「実際の」Claudeトークン残高/上限を、Cloudflare の /me/budget から取って結果に入れる
        （サーバー側で強制される値。表示専用で、判定には使わない）。取れなくても生成の結果には影響させない。
        limit が null のキーは無制限（balance/capacity が両方 None になるため、known フラグで区別する）。
        """
        if not self._cf_url or not self._cf_api_key:
            return
        try:
            req = urllib.request.Request(
                f"{self._cf_url.rstrip('/')}/me/budget",
                data=b"{}",
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {self._cf_api_key}",
                    "User-Agent": _HTTP_USER_AGENT,
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                claude = (json.loads(resp.read()) or {}).get("claude") or {}
            result.claude_quota_known = True
            result.claude_balance = claude.get("remaining")
            result.claude_capacity = claude.get("limit")
        except Exception:  # noqa: BLE001 -- 残高の表示だけの取得。失敗しても生成結果は有効
            pass

    def destroy_sandbox(self) -> None:
        if self.executor is not None:
            self.executor.destroy_sandbox()

    @staticmethod
    def _apply_rag_attribution(finish: dict, result: "TutorialResult", completed: bool) -> None:
        """
        finish_tutorial の sources_used（Claudeが実際に参考にしたと報告した番号一覧）を
        result.sources に反映する。RAGがチュートリアル生成にどれだけ実際に寄与したかを
        示す研究データとして使う（Cloud RAGチャットのparseExtractionRate_と同じ考え方の
        Houdini生成版）。

        completed=False（finish_tutorialに到達せず打ち切られた）の場合は、
        sources_used はそもそもモデルに一度も尋ねられていない。この場合まで
        cited_numbers=[] → 抽出率0%として表示すると、「モデルが参考ドキュメントを
        検討した上で1件も使わなかった」ように見えてしまい誤解を招く（実機で
        「引用0とは何か」という混乱として報告された）。打ち切り時は計測不能
        として rag_extraction_rate を None のままにし、_assemble_markdown 側で
        「未計測」であることを明示する。
        """
        if not completed:
            result.rag_sources_cited = []
            result.rag_extraction_rate = None
            return
        cited_raw = finish.get("sources_used")
        cited_numbers = sorted({int(n) for n in cited_raw if isinstance(n, (int, float))}) if isinstance(cited_raw, list) else []
        result.rag_sources_cited = cited_numbers
        cited_set = set(cited_numbers)
        for i, source in enumerate(result.sources, start=1):
            source["cited"] = i in cited_set
        if result.sources:
            result.rag_extraction_rate = sum(1 for s in result.sources if s.get("cited")) / len(result.sources)
        else:
            result.rag_extraction_rate = None

    @staticmethod
    def _summarize_for_next_level(result: "TutorialResult") -> str:
        """
        basic→applied→advanced のレベルチェーン（build_level_chain）で、前段の
        結果を次段のシステムプロンプトへ引き継ぐための短い要約を組み立てる。
        finish_tutorial の生の出力全体を渡すと次段のプロンプトが無駄に長くなる
        （かつプロンプトキャッシュの恩恵も薄い一回限りの追加コンテキストになる）
        ため、steps/pitfalls/next_stepsを圧縮せず「前段で何を作ったか」
        「次段が引き継ぐべき示唆」だけに絞る。打ち切り（completed=False）の場合は
        次段のプロンプトを不必要に複雑にしないよう空文字を返す。
        """
        if not result.completed:
            return ""
        parts = [f"前段（{result.level}）で作成したチュートリアル: {result.title}"]
        if result.pitfalls:
            parts.append(f"前段で遭遇したハマりポイント（同じ轍を踏まないこと）:\n{result.pitfalls}")
        if result.next_steps:
            parts.append(f"前段が示した発展の方向性（このレベルではこれを一段深める）:\n{result.next_steps}")
        return "\n\n".join(parts)

    # ── RAG検索 ─────────────────────────────────────────────────────────────────

    def _rag_search(self, topic: str, level: str = _DEFAULT_LEVEL) -> tuple[list[str], list[dict]]:
        """rag_mode に応じてローカルブリッジ / Cloudflare（cloudflare-rag-poc）
        いずれかから houdini<バージョン> namespace の生チャンクを取得する。"""
        if self._rag_mode == "cloudflare":
            return self._rag_search_cloudflare(topic, level)
        return self._rag_search_local(topic, level)

    def _rag_search_local(self, topic: str, level: str = _DEFAULT_LEVEL) -> tuple[list[str], list[dict]]:
        """
        ローカルブリッジの /search から houdini21 namespace の生チャンクを取得する。
        level（Phase1レベリング）は rag_local_bridge.py の /search に渡し、
        difficulty が一致するドキュメントを優先的に検索対象にする（difficulty未設定の
        ドキュメントは level 指定時も通過するため、後方互換は保たれる）。
        """
        try:
            body = json.dumps({
                "query": topic,
                "limit": RAG_LIMIT,
                "namespaces": [self._rag_name],
                "level": level,
            }, ensure_ascii=False).encode("utf-8")
            req = urllib.request.Request(
                f"http://localhost:{self._port}/search",
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read())
            return data.get("texts", []), data.get("sources", [])
        except Exception as exc:
            self._progress(f"RAG検索エラー（続行します）: {exc}")
            return [], []

    def _rag_search_cloudflare(self, topic: str, level: str = _DEFAULT_LEVEL) -> tuple[list[str], list[dict]]:
        """
        Cloudflare Workers RAG（cloudflare-rag-poc）の /search から
        houdini<バージョン> のnamespace（shared:houdini22 など）の生チャンクを取得する。

        Cloudflare側はnamespaceアクセス制御がAPIキーごとの許可リストで厳格に行われ、
        権限が無くても別のナレッジへ自動で切り替わる挙動は無いため、応答側でのdb二重フィルタは
        不要（サーバー側のnamespaceパラメータそのものが唯一のホワイトリストとして機能する）。
        レスポンス形式は rag_local_bridge.py の /search と同じ {texts, sources} なので、
        そのまま _rag_search_local と同じ扱いでよい。
        """
        if not self._cf_url or not self._cf_api_key:
            self._progress("Cloudflare RAG検索エラー: URL/APIキーが未設定です（続行します）")
            return [], []
        try:
            body = json.dumps({
                "query": topic,
                "limit": RAG_LIMIT,
                "namespaces": [f"shared:{self._rag_name}"],
                "level": level,
                # 作業の章のヒント（同名ノードの章の混同を防ぐ。Worker側は、その章の結果を先に並べるだけで、除外はしない）
                "context": context_hint_for(topic, self._requirements, self._target_model),
            }, ensure_ascii=False).encode("utf-8")
            req = urllib.request.Request(
                f"{self._cf_url.rstrip('/')}/search",
                data=body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {self._cf_api_key}",
                    "User-Agent": _HTTP_USER_AGENT,
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read())
            texts, sources = data.get("texts", []), data.get("sources", [])
            if not sources:
                self._progress(
                    f"Cloudflare RAGの shared:{self._rag_name} から該当ドキュメントが0件でした"
                    "（APIキーにこのnamespaceの権限があるか、ナレッジが同期済みか確認してください）"
                )
            return texts, sources
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            self._progress(f"Cloudflare RAG検索エラー {exc.code}（続行します）: {detail}")
            return [], []
        except Exception as exc:
            self._progress(f"Cloudflare RAG検索エラー（続行します）: {exc}")
            return [], []

    # ── プロンプト構築 ──────────────────────────────────────────────────────────

    def _build_initial_prompt(
        self,
        topic: str,
        rag_texts: list[str],
        level: str = _DEFAULT_LEVEL,
        prior_level_summary: str = "",
        lesson_plan: dict | None = None,
    ) -> tuple[list[dict], list[dict], list[dict]]:
        """
        システム・ツール・初期メッセージを構築する。
        固定部分（システムプロンプト＝RAGコンテキスト込み・ツール定義）に
        cache_control を付け、2回目以降のターンのコストを抑える（§4.2）。

        level/prior_level_summary は Phase1レベリング用。prior_level_summary は
        basic生成時は空文字（該当セクション自体を出さない）、applied/advanced生成時は
        _summarize_for_next_level() が組み立てた前段の要約が入る。
        """
        rag_context = "\n\n".join(rag_texts) if rag_texts else "（参考ドキュメントなし）"
        prior_summary_block = (
            f"## 前段（このトピックの一つ手前のレベル）の要約\n{prior_level_summary}"
            if prior_level_summary else ""
        )
        system_text = _SYSTEM_PROMPT_TEMPLATE.format(
            sandbox_path=self.executor.sandbox_path,
            kb_label=self._rag_name,
            rag_context=rag_context,
            common_node_types=_COMMON_NODE_TYPES_BLOCK,
            level=level,
            level_instruction=_LEVEL_INSTRUCTIONS.get(level, _LEVEL_INSTRUCTIONS[_DEFAULT_LEVEL]),
            prior_level_summary=prior_summary_block,
            lesson_section=lesson_design.plan_section(lesson_plan, level),
            reference_section=_REFERENCE_SECTION if self._reference_blocks else "",
            requirements_section=build_requirements_section(self._requirements),
            domain_sections=build_target_model_section(self._target_model)
            + build_domain_sections(topic, self._requirements, self._target_model)
            + tutorial_review.topic_hint_section(topic, self._requirements)
            + build_houdini22_section(self._rag_name)
            + (DOC_TOOLS_SECTION if self._doc_client is not None else "")
            + (FAST_MODE_SECTION if self.__dict__.get("_fast", False) else "")
            + self._cache_section()
            + self._feedback_sections(topic),
        )
        system_blocks = [{
            "type": "text",
            "text": system_text,
            "cache_control": {"type": "ephemeral"},
        }]

        tools = [dict(t) for t in HOUDINI_TOOLS]
        if self._doc_client is not None:
            tools += [dict(t) for t in DOC_TOOLS]
        tools[-1] = {**tools[-1], "cache_control": {"type": "ephemeral"}}

        if self._reference_blocks:
            content: list[dict] | str = []
            for index, (name, block) in enumerate(zip(self._reference_names, self._reference_blocks), start=1):
                content.append({"type": "text", "text": f"[参考画像 {index}: {name}]"})
                content.append(block)
            content.append({
                "type": "text",
                "text": (
                    f"{self._task_text(topic)}\n\n"
                    "上の画像は、私が求めている完成イメージの参考です。見た目の特徴を読み取って、"
                    "それに近づくようにノードを組んでください。"
                ),
            })
        else:
            content = self._task_text(topic)
        messages = [{"role": "user", "content": content}]
        return system_blocks, tools, messages

    def _cache_section(self) -> str:
        """press_button の保存先の案内。executor が保存先を持つとき（実際のフォルダのパスのとき）だけ。"""
        cache = getattr(self.executor, "cache_dir", None)
        if not isinstance(cache, Path):
            return ""
        return _CACHE_SECTION.format(cache_dir=cache.as_posix())

    def _task_text(self, topic: str) -> str:
        """最初のユーザーメッセージ本文（トピック＋必須条件＋対象モデル）。"""
        text = f"次のトピックのHoudiniチュートリアルを作成してください: {topic}"
        if self._requirements:
            text += f"\n\n必須条件（必ず守ること）: {self._requirements}"
        if self._target_model:
            text += f"\n\n対象モデル: {Path(self._target_model).name}（システムプロンプトの「対象モデル」を参照）"
        return text

    # ── ループ ──────────────────────────────────────────────────────────────────

    def _run_loop(
        self,
        system_blocks: list[dict],
        tools: list[dict],
        messages: list[dict],
        result: TutorialResult,
    ) -> None:
        warned_stage = 0            # 仕上げの促しは、段階ごとに1回だけ出す（wrapup_stage 参照）
        reserve_started = False     # 反復上限のあとの、仕上げ専用の予備に入ったか
        search_nudge_active = False  # 現在の検索連打ストリークで既に促したか（create_nodeで解除）
        empty_handed_rescues = 0    # 何も作らずテキストのみで終了しようとした際の救済回数
        unconfirmed_finish_rescues = 0  # finish_tutorial下書き未確定のまま終了しようとした際の救済回数
        unfinished_work_rescues = 0  # ノードは作成済みだがfinish_tutorial自体を未呼び出しのまま終了しようとした際の救済回数
        rejected_stop_rescues = 0   # confirm_tutorial(false) のあと、直さずに終了しようとした際の救済回数
        cache_marked_content: list | None = None  # ローリングキャッシュ用（下記コメント参照）
        loop_started = time.monotonic()           # 経過時間の上限（WALL_LIMIT_SECONDS）の起点

        def wall_exceeded(iteration: int) -> bool:
            """経過時間の上限を超えたら、理由を記録して True（ターンの区切りでだけ呼ぶ。ツール1回の実行中は止められない）。"""
            elapsed = time.monotonic() - loop_started
            if WALL_LIMIT_SECONDS <= 0 or elapsed <= WALL_LIMIT_SECONDS:
                return False
            result.abort_reason = f"時間上限 {WALL_LIMIT_SECONDS / 60:.0f} 分超過（経過 {elapsed / 60:.0f} 分）"
            self._progress(f"時間上限に達したため打ち切ります（経過 {elapsed / 60:.0f} 分）")
            log_event = getattr(self.executor, "log_event", None)
            if callable(log_event):
                log_event({"event": "wall_limit", "elapsed_s": round(elapsed, 1), "limit_s": WALL_LIMIT_SECONDS, "iteration": iteration})
            return True

        for iteration in range(1, MAX_ITERATIONS + FINISH_RESERVE_ITERATIONS + 1):
            if iteration > MAX_ITERATIONS and not reserve_started:
                # 反復上限に達した。ノードを作ってあって、まだ確定していなければ、仕上げ専用の予備を数回だけ足す
                # （作業は終わっているのに、finish_tutorial → confirm_tutorial の分の回数が無くて打ち切られるのを減らす）。
                if not self._can_use_finish_reserve():
                    break
                reserve_started = True
                self.__dict__["_reserve_used"] = True
                self._progress(f"反復上限に達しました。仕上げのための予備 {FINISH_RESERVE_ITERATIONS} 回に入ります")
            if result.cost_usd > COST_LIMIT_USD:
                # 救済の催促（continue）は、ターン末尾の費用の確認を通らない。上限を超えたまま、続けて呼ばないように、呼ぶ前にも確かめる
                result.abort_reason = f"コスト上限 ${COST_LIMIT_USD:.2f} 超過"
                self._progress(f"コスト上限に達したため打ち切ります（${result.cost_usd:.3f}）")
                return
            if wall_exceeded(iteration):
                return
            # ローリングプロンプトキャッシュ: messages は反復のたびに増え続けるが、
            # cache_control は system_blocks / tools（固定部分）にしか付けていなかった
            # ため、会話履歴そのもの（tool_result・アシスタント応答の蓄積）は毎ターン
            # 通常の入力価格で再送信・再課金されていた。反復が進むほど履歴が
            # 線形に伸びるため、生成1回あたりのコストは反復回数のほぼ2乗で増える
            # ことになり、これが実機で「1生成$3超え」の主因と判明した。
            # ここでは「直前のターンまでの会話」の末尾に cache_control を付け直す
            # ことで、その部分をキャッシュ読み込み価格（通常の入力価格の1/10。Opus 5.5は1/20）で
            # 再利用できるようにする。付け直す際は古い位置のマーカーを外す
            # （Anthropic APIは cache_control breakpoint を最大4つまでしか許可せず、
            # system+toolsで既に2つ使っているため、会話側は1つだけを使い回す）。
            if messages:
                last_content = messages[-1].get("content")
                if isinstance(last_content, list) and last_content:
                    last_content[-1] = {**last_content[-1], "cache_control": {"type": "ephemeral"}}
                    if cache_marked_content is not None and cache_marked_content is not last_content:
                        cache_marked_content[-1] = {
                            k: v for k, v in cache_marked_content[-1].items() if k != "cache_control"
                        }
                    cache_marked_content = last_content

            api_started = time.monotonic()
            try:
                response = self._call_api(system_blocks, tools, messages)
            except TransientApiError as exc:
                # 再試行しても応答が無い。例外で終わらせず、ここまでの途中経過で打ち切る（下書きがあれば、それを使う）
                result.abort_reason = f"Claudeが応答しませんでした（{str(exc)[:80]}）"
                self._progress(f"Claudeが応答しないため打ち切ります（途中経過は保存されます）: {exc}")
                log_event = getattr(self.executor, "log_event", None)
                if callable(log_event):
                    log_event({"event": "api_unavailable", "error": str(exc)[:300], "iteration": iteration})
                return
            self._note_api_call(time.monotonic() - api_started, response.get("usage", {}), iteration)
            usage = response.get("usage", {})
            result.cost_usd += self._usage_cost(usage)
            result.input_tokens += usage.get("input_tokens", 0)
            result.output_tokens += usage.get("output_tokens", 0)
            result.cache_write_tokens += usage.get("cache_creation_input_tokens", 0)
            result.cache_read_tokens += usage.get("cache_read_input_tokens", 0)

            stop_reason = response.get("stop_reason")
            if stop_reason == "refusal":
                # Sonnet 5.5 / Opus 5.5 などは安全分類器が応答を拒否することがある（HTTP 200、
                # stop_reason="refusal"。contentは空や途中まで）。ツール呼び出しが無いので、
                # そのままだと「作業を終えた」と誤認して救済の催促を重ねてしまう。分類つきで打ち切る。
                details = response.get("stop_details") or {}
                category = details.get("category") or "不明"
                result.abort_reason = f"モデルが安全上の理由で応答を拒否しました（分類: {category}）"
                self._progress(f"モデルが応答を拒否したため打ち切ります（分類: {category}）。別のモデルでの再生成を試してください")
                log_event = getattr(self.executor, "log_event", None)
                if log_event is not None:
                    log_event({"event": "refusal", "category": category, "explanation": details.get("explanation"), "iteration": iteration})
                return
            if stop_reason == "max_tokens":
                self._progress("警告: 1ターンの出力上限に達しました（思考や長いコードで使い切った可能性があります）")

            content = response.get("content", [])
            messages.append({"role": "assistant", "content": content})

            tool_uses = [b for b in content if b.get("type") == "tool_use"]
            if not tool_uses:
                # テキストのみの応答 = モデルが作業を終えたと判断。ただし1つも
                # ノードを作らずに終えようとした場合は、誤って「完了」扱いする前に
                # 一度だけ再開を促す（実機で「検索だけして何も作らず終了」する
                # ケースが確認されたための救済措置）。executorが無い場合（テスト等で
                # _run_loopのみを直接動かすケース）は進捗を判定できないため対象外とする。
                if self.executor is not None:
                    has_created_any_node = any(
                        e["tool"] == "create_node" and not e["is_error"]
                        for e in self.executor.step_log
                    )
                    if not has_created_any_node and empty_handed_rescues < _EMPTY_HANDED_MAX_RESCUES:
                        empty_handed_rescues += 1
                        nudge_text = (
                            _EMPTY_HANDED_NUDGE_TEXT if empty_handed_rescues == 1
                            else _EMPTY_HANDED_NUDGE_TEXT_2
                        )
                        messages.append({
                            "role": "user",
                            "content": [{"type": "text", "text": nudge_text}],
                        })
                        self._progress(
                            f"何も作成せず終了しようとしたため、作業開始を促しました"
                            f"（{empty_handed_rescues}/{_EMPTY_HANDED_MAX_RESCUES}）"
                        )
                        continue
                    if (
                        self.executor.pending_finish is not None
                        and unconfirmed_finish_rescues < _UNCONFIRMED_FINISH_MAX_RESCUES
                    ):
                        unconfirmed_finish_rescues += 1
                        nudge_text = (
                            _UNCONFIRMED_FINISH_NUDGE_TEXT if unconfirmed_finish_rescues == 1
                            else _UNCONFIRMED_FINISH_NUDGE_TEXT_2
                        )
                        messages.append({
                            "role": "user",
                            "content": [{"type": "text", "text": nudge_text}],
                        })
                        self._progress(
                            f"finish_tutorialの下書きが未確定のまま終了しようとしたため、"
                            f"confirm_tutorialを促しました（{unconfirmed_finish_rescues}/{_UNCONFIRMED_FINISH_MAX_RESCUES}）"
                        )
                        continue
                    if (
                        has_created_any_node
                        and self.executor.pending_finish is None
                        and rejected_stop_rescues < _REJECTED_STOP_MAX_RESCUES
                        and self._last_confirm_rejected()
                    ):
                        rejected_stop_rescues += 1
                        messages.append({
                            "role": "user",
                            "content": [{"type": "text", "text": (
                                _REJECTED_STOP_NUDGE_TEXT if rejected_stop_rescues == 1 else _REJECTED_STOP_NUDGE_TEXT_2
                            )}],
                        })
                        self._progress(
                            f"見た目の問題を直さずに終了しようとしたため、修正を促しました"
                            f"（{rejected_stop_rescues}/{_REJECTED_STOP_MAX_RESCUES}）"
                        )
                        continue
                    if (
                        has_created_any_node
                        and self.executor.pending_finish is None
                        and unfinished_work_rescues < _UNFINISHED_WORK_MAX_RESCUES
                    ):
                        # ノードは作成済みだが finish_tutorial 自体を一度も呼んでいない
                        # まま終了しようとしたケース（上の2つの救済のどちらにも
                        # 該当しない中間ケース、2026-09-20追加）。
                        unfinished_work_rescues += 1
                        messages.append({
                            "role": "user",
                            "content": [{"type": "text", "text": _UNFINISHED_WORK_NUDGE_TEXT}],
                        })
                        self._progress(
                            f"ノード作成済みだがfinish_tutorial未呼び出しのまま終了しようとしたため、"
                            f"提出を促しました（{unfinished_work_rescues}/{_UNFINISHED_WORK_MAX_RESCUES}）"
                        )
                        continue
                result.abort_reason = "モデルがツールを呼ばず終了しました"
                # 原因調査用: 打ち切り時にモデルが最後に何と言っていたかを残す（2026-09-26追加。
                # 以前は無言で打ち切られ、「なぜ確定せずやめたのか」がログから分からなかった）。
                final_text = " ".join(
                    b.get("text", "") for b in content if b.get("type") == "text"
                ).strip()
                if final_text:
                    self._progress(f"モデルの最後の発言: {' '.join(final_text.split())[:200]}")
                log_event = getattr(self.executor, "log_event", None)
                if log_event is not None:
                    log_event({
                        "event": "ended_without_tool_call",
                        "assistant_text": final_text[:2000],
                        "pending_finish": self.executor.pending_finish is not None,
                        "iteration": iteration,
                    })
                return

            tool_results = []
            for block in tool_uses:
                name, args = block["name"], block.get("input", {})
                label = f"{iteration}/{MAX_ITERATIONS}" if iteration <= MAX_ITERATIONS else f"{iteration}/{MAX_ITERATIONS}+予備"
                self._progress(f"[{label}] {name}({self._short(args)})")
                output, is_error = self.executor.execute(name, args)
                if name == "finish_tutorial" and not is_error:
                    output = self._experiment_gate(args, output)
                # 視覚的自己検証ステップ: finish_tutorial実行直後に撮られたビューポート画像が
                # あれば、その回のtool_resultにテキストと一緒に画像として添付する。Claude自身が
                # 画像を見て見た目を確認したうえでconfirm_tutorialを呼ぶ（houdini_tools.py参照）。
                screenshot_b64 = getattr(self.executor, "last_screenshot_b64", None)
                if name in ("finish_tutorial", "view_viewport") and screenshot_b64:
                    shot_frame = getattr(self.executor, "last_screenshot_frame", None) if name == "finish_tutorial" else None
                    note = f"\n（続く画像は、フレーム {shot_frame:g} のビューポートです）" if shot_frame is not None else ""
                    tool_content: object = [
                        {"type": "text", "text": output + note},
                        {"type": "image", "source": {
                            "type": "base64", "media_type": "image/png", "data": screenshot_b64,
                        }},
                    ]
                    self.executor.last_screenshot_b64 = None  # 使い終わったので消費する
                else:
                    tool_content = output
                tool_results.append({
                    "type": "tool_result",
                    "tool_use_id": block["id"],
                    "content": tool_content,
                    "is_error": is_error,
                })

            # list_available_node_types 連打対策: 直近の呼び出しがこのツールだけで
            # _SEARCH_LOOP_NUDGE_THRESHOLD 回以上続いたら、検索を止めて作成を試すよう
            # 一度だけ促す。create_node が呼ばれたらストリークは解除され、次に別の
            # 検索連打が起きたら再度促せるようにする。
            content_blocks = list(tool_results)
            consecutive_lookups = 0
            only_node_type_lookups = True
            for entry in reversed(self.executor.step_log):
                if entry["tool"] in _LOOKUP_TOOLS:
                    consecutive_lookups += 1
                    if entry["tool"] != "list_available_node_types":
                        only_node_type_lookups = False
                else:
                    break
            nudge_threshold = _SEARCH_LOOP_NUDGE_THRESHOLD if only_node_type_lookups else _DOC_LOOP_NUDGE_THRESHOLD
            if consecutive_lookups == 0:
                search_nudge_active = False
            elif not search_nudge_active and consecutive_lookups >= nudge_threshold:
                content_blocks.append({"type": "text", "text": _SEARCH_LOOP_NUDGE_TEXT})
                search_nudge_active = True
                self._progress("検索が続いているため、作成を促しました")

            # 打ち切りの前の、段階式の「仕上げの促し」（wrapup_stage 参照）。進捗を伝える → 新しい要素を足さない → 今すぐ提出、の順に、
            # 段階が上がったときだけ、1回ずつ出す。ハード打ち切りで未完成のまま終わる代わりに、多少粗くても完結したチュートリアルにする。
            stage = wrapup_stage(
                iteration, MAX_ITERATIONS, result.cost_usd, COST_LIMIT_USD,
                elapsed_s=time.monotonic() - loop_started, wall_limit=WALL_LIMIT_SECONDS, target_usd=wrapup_target_usd(),
            )
            remaining_iterations = max(0, MAX_ITERATIONS - iteration)
            drafted = self.executor.pending_finish is not None
            still_in_progress = self.executor.finish_data is None and not drafted
            if iteration <= MAX_ITERATIONS and stage > warned_stage and self.executor.finish_data is None:
                if drafted and stage >= 2:
                    content_blocks.append({"type": "text", "text": _WRAPUP_CONFIRM_TEXT.format(remaining=remaining_iterations)})
                    self._progress("下書きが未確定のため、confirm_tutorial を促しました")
                elif still_in_progress and stage == 1:
                    content_blocks.append({"type": "text", "text": _WRAPUP_SOFT_TEXT.format(
                        iteration=iteration, limit=MAX_ITERATIONS, remaining=remaining_iterations)})
                    self._progress(f"進捗を伝えました（{iteration}/{MAX_ITERATIONS}）")
                elif still_in_progress and stage == 2:
                    content_blocks.append({"type": "text", "text": _WRAPUP_FIRM_TEXT.format(
                        iteration=iteration, limit=MAX_ITERATIONS, remaining=remaining_iterations)})
                    self._progress("新しい要素を足さず、仕上げに入るよう促しました")
                elif still_in_progress and stage == 3:
                    content_blocks.append({"type": "text", "text": _GRACE_NUDGE_TEXT})
                    self._progress("残り予算が少ないため、仕上げを促しました")
                warned_stage = max(warned_stage, stage)
            elif still_in_progress and iteration >= MAX_ITERATIONS and (reserve_started or self._can_use_finish_reserve()):
                content_blocks.append({"type": "text", "text": _RESERVE_TEXT.format(limit=MAX_ITERATIONS, reserve=FINISH_RESERVE_ITERATIONS)})
            self.__dict__["_wrapup_stage"] = max(self.__dict__.get("_wrapup_stage", 0), warned_stage)
            messages.append({"role": "user", "content": content_blocks})

            if self.executor.finish_data is not None:
                return  # confirm_tutorial(looks_correct=true) で確定済み

            if result.cost_usd > COST_LIMIT_USD:
                result.abort_reason = f"コスト上限 ${COST_LIMIT_USD:.2f} 超過"
                self._progress(f"コスト上限に達したため打ち切ります（${result.cost_usd:.3f}）")
                return

            if wall_exceeded(iteration):
                return

        result.abort_reason = f"反復上限 {MAX_ITERATIONS} 回到達" + ("（仕上げ用の予備も使い切り）" if reserve_started else "")
        self._progress("反復上限に達したため打ち切ります")

    def _call_api(
        self, system_blocks: list[dict],
        tools: list[dict], messages: list[dict],
    ) -> dict:
        """Cloudflare経由でClaude Messages APIを呼ぶ。"""
        return self._call_api_cloudflare(system_blocks, tools, messages)

    def _last_confirm_rejected(self) -> bool:
        """直近の finish_tutorial / confirm_tutorial が、confirm_tutorial(looks_correct=false) か（そのあと何も直していなくてもよい）。"""
        log = getattr(self.executor, "step_log", None)
        if not isinstance(log, list):
            return False
        for e in reversed(log):
            if e.get("tool") == "finish_tutorial":
                return False
            if e.get("tool") == "confirm_tutorial":
                return (e.get("input") or {}).get("looks_correct") is False
        return False

    def _can_use_finish_reserve(self) -> bool:
        """反復上限のあとの予備を使ってよいか: ノードを1つ以上作ってあり、まだ確定していない。"""
        executor = self.executor
        if executor is None or getattr(executor, "finish_data", None) is not None:
            return False
        log = getattr(executor, "step_log", None)
        if not isinstance(log, list):
            return False
        return any(e.get("tool") == "create_node" and not e.get("is_error") for e in log)

    def _note_phase(self, key: str, seconds: float) -> None:
        phases = self.__dict__.setdefault("_phase_seconds", {})
        phases[key] = phases.get(key, 0.0) + seconds

    def _note_api_call(self, seconds: float, usage: dict, iteration: int) -> None:
        """API 呼び出し1回の所要時間を、合計と監査ログに残す（時間の内訳を後から見られるように）。"""
        state = self.__dict__
        state["_api_seconds"] = state.get("_api_seconds", 0.0) + seconds
        state["_api_calls"] = state.get("_api_calls", 0) + 1
        state["_api_max_seconds"] = max(state.get("_api_max_seconds", 0.0), seconds)
        log_event = getattr(getattr(self, "executor", None), "log_event", None)
        if callable(log_event):
            try:
                log_event({
                    "event": "api_call", "iteration": iteration, "elapsed_s": round(seconds, 2),
                    "output_tokens": usage.get("output_tokens", 0), "input_tokens": usage.get("input_tokens", 0),
                    "cache_read_tokens": usage.get("cache_read_input_tokens", 0),
                    "cache_write_tokens": usage.get("cache_creation_input_tokens", 0),
                })
            except Exception:  # noqa: BLE001 -- ログで生成を止めない
                pass

    def complete_text(self, system: str, user: str, max_tokens: int | None = None, effort: str | None = None) -> tuple[str, dict]:
        """
        ツールを使わない、1回きりのテキスト生成（動画の台本づくり: video_script.py。Reference タブの説明）。
        エージェントループと同じ経路（Cloudflare経由・トークン予算の対象）で呼ぶ。
        戻り値: (本文, usage)。API呼び出しの失敗は例外のまま呼び出し元へ出す。
        max_tokens（出力の上限）・effort（思考の深さ low/medium/high）は、この 1 回だけの指定（2026-11-19。短い説明で、費用を抑えるため）。
        """
        self._one_shot = {"max_tokens": max_tokens, "effort": effort}
        try:
            response = self._call_api(
                [{"type": "text", "text": system}], [], [{"role": "user", "content": user}],
            )
        finally:
            self._one_shot = None
        text = "".join(b.get("text", "") for b in (response.get("content") or []) if b.get("type") == "text")
        return text, response.get("usage", {})

    def _call_api_cloudflare(
        self, system_blocks: list[dict],
        tools: list[dict], messages: list[dict],
    ) -> dict:
        """
        Claude Messages API を、Cloudflare Workers（cloudflare-rag-poc、/claude/messages）
        経由で呼ぶ。

        生のANTHROPIC_API_KEYはクライアントに持たせない。Cloudflare側は
        APIキーごとのClaude専用トークン予算（token_budgets, budget_type='claude'）を
        サーバー側で強制する。Cloudflare側はHTTPステータスコード
        （429=予算超過/レート制限、401/403=認証エラー）でエラーを表現するため、
        成功時のレスポンスは生のAnthropic Messageオブジェクトそのもの
        （contentやusageを直接読める）なので、呼び出し元（_run_loop）は
        コードでそのまま読める。
        """
        one_shot = self.__dict__.get("_one_shot") or {}
        request_body = {
            "model": self._model,
            "max_tokens": one_shot.get("max_tokens") or MAX_TOKENS_PER_TURN,
            "system": system_blocks,
            "tools": tools,
            "messages": messages,
        }
        if not tools:
            request_body.pop("tools")  # 教訓の要約など、ツールを使わない呼び出しではtoolsを送らない
        effort = effort_for(self._model, self.__dict__.get("_fast", False))
        if effort and one_shot.get("effort") in _EFFORT_CHOICES and not os.environ.get("RAG_TUTORIAL_EFFORT", "").strip():
            effort = one_shot["effort"]  # その 1 回だけの指定（effort を受け付けるモデルだけ。上の effort_for が、空でないとき）
        if effort:
            request_body["output_config"] = {"effort": effort}
        payload = json.dumps(request_body, ensure_ascii=False).encode("utf-8")

        attempt = 0
        transient_attempts = 0
        while True:
            req = urllib.request.Request(
                f"{self._cf_url.rstrip('/')}/claude/messages",
                data=payload,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {self._cf_api_key}",
                    "User-Agent": _HTTP_USER_AGENT,
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=180) as resp:
                    return json.loads(resp.read())
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", errors="replace")
                # 2026-09-13: 401/403を「APIキーが無効」と即断していたが、実際には
                # 応答本文がJSONではなくCloudflareエッジ自体の遮断ページ（例:
                # "error code: 1010"）であるケースが実機で確認された（Workers
                # Observabilityにイベントが一切残らないことから、認証ロジック
                # （auth.ts）どころかWorker自体に到達する前のブロックだと確定した）。
                # Worker未到達＝トークン予算は消費されていないため、この特定パターン
                # （401/403だがWorker自身のJSON応答ではない）に限り安全に自動リトライ
                # できる。JSON解析に失敗した場合は「APIキーが無効」という誤った案内も
                # しないようにする。
                try:
                    parsed = json.loads(detail)
                    message = parsed.get("error", detail)
                    is_our_json = True
                except (json.JSONDecodeError, AttributeError):
                    message = detail
                    is_our_json = False
                if exc.code == 429:
                    raise RuntimeError(
                        f"Claudeトークンの利用上限またはレート制限に達しています: {message}"
                    ) from exc
                if exc.code in (401, 403):
                    if is_our_json:
                        raise RuntimeError(
                            f"認証エラー: Cloudflare APIキーが無効です。Settingsタブを確認してください: {message}"
                        ) from exc
                    if attempt < _CF_EDGE_BLOCK_RETRIES:
                        wait_sec = _CF_EDGE_BLOCK_BACKOFF_SEC[min(attempt, len(_CF_EDGE_BLOCK_BACKOFF_SEC) - 1)]
                        self._progress(
                            f"Cloudflareのエッジにリクエストが一時的に遮断された可能性があります"
                            f"（{wait_sec:.0f}秒後にリトライします、{attempt + 1}/{_CF_EDGE_BLOCK_RETRIES}回目）"
                        )
                        time.sleep(wait_sec)
                        attempt += 1
                        continue
                    raise RuntimeError(
                        "Cloudflareのセキュリティ機能（Bot Fight Mode／WAF等）にリクエストが"
                        "遮断された可能性があります（APIキー自体は無効でない可能性が高いです）。"
                        "Cloudflareダッシュボードのセキュリティイベントを確認してください。"
                        f" 応答本文の先頭: {message[:200]}"
                    ) from exc
                if exc.code in _API_RETRY_STATUS:
                    # 5xx・過負荷（529）は、少し待てば通ることが多い。以前は1回の失敗で、生成全体が例外で終わり、
                    # それまでの途中経過（ノード・手順）も失われていた（2026-11-17）。
                    if transient_attempts < len(_API_RETRY_BACKOFF_SEC):
                        wait_sec = _API_RETRY_BACKOFF_SEC[transient_attempts]
                        transient_attempts += 1
                        self._progress(f"Claudeが一時的に応答しません（{exc.code}）。{wait_sec:.0f}秒後にリトライします（{transient_attempts}回目）")
                        time.sleep(wait_sec)
                        continue
                    raise TransientApiError(f"Cloudflare Claudeプロキシエラー {exc.code}: {str(message)[:160]}") from exc
                raise RuntimeError(f"Cloudflare Claudeプロキシエラー {exc.code}: {message}") from exc
            except (OSError, http.client.HTTPException) as exc:  # HTTPError は上で処理済み。通信断・タイムアウト（urlopen の timeout=180）
                if transient_attempts < 1:
                    transient_attempts += 1
                    self._progress(f"Claudeとの通信が途切れました（{type(exc).__name__}）。{_API_RETRY_BACKOFF_SEC[0]:.0f}秒後にリトライします")
                    time.sleep(_API_RETRY_BACKOFF_SEC[0])
                    continue
                raise TransientApiError(f"Claudeに接続できませんでした（{type(exc).__name__}: {str(exc)[:120]}）") from exc

    def _usage_cost(self, usage: dict) -> float:
        return usage_cost_for(self._model, usage)

    def _experiment_gate(self, finish_args: dict, output):
        """提出の時点でパラメータ実験が足りなければ、1 度だけ、足してから出し直すよう知らせる（2026-12-01）。
        仕上げを急がせている段階（2 以上）では言わない（時間・予算の内に終えるほうを優先）。"""
        if self.__dict__.get("_experiment_gate_used") or self.__dict__.get("_wrapup_stage", 0) >= 2:
            return output
        missing = tutorial_review.missing_experiments(finish_args, list(getattr(self.executor, "step_log", []) or []))
        if not missing:
            return output
        self.__dict__["_experiment_gate_used"] = True
        self._progress("パラメータ実験が足りないため、足してから出し直すよう知らせました")
        note = ("\n\n[確認] このレッスンには、まだ次が足りません: " + " / ".join(missing)
                + "。confirm_tutorial の前に、try_parameter で値を変えて結果を確かめ、その結果を experiments に書いて、"
                  "もう一度 finish_tutorial を呼んでください。")
        return output + note if isinstance(output, str) else output

    def _feedback_sections(self, topic: str) -> str:
        """
        過去の評価から作るプロンプトの節（2026-10-05）。ユーザーが承認した教訓と、似たトピックで
        高評価だった構成。どちらも無ければ空文字（従来どおりのプロンプト）。評価の仕組みの失敗で
        生成が止まらないよう、例外は握りつぶして空にする。使った件数は指標に残す（後で
        「教訓を入れた生成と入れない生成」を比べるため）。
        """
        self._lessons_used = 0
        self._examples_used = 0
        if not self._project_dir:
            return ""
        try:
            import tutorial_feedback as fb

            lessons = fb.approved_lessons(self._project_dir)
            examples = fb.select_good_examples(Path(self._project_dir) / "localRAG" / "tutorials", topic)
            self._lessons_used, self._examples_used = len(lessons), len(examples)
            if lessons or examples:
                self._progress(f"過去の評価を反映します（教訓 {len(lessons)} 件 / 高評価の参考例 {len(examples)} 件）")
            return fb.build_lessons_section(self._project_dir) + fb.build_examples_section(examples)
        except Exception as exc:  # noqa: BLE001 -- 評価の機能で生成を止めない
            self._progress(f"過去の評価の読み込みに失敗（無視して続行）: {exc}")
            return ""

    def _collect_metrics(self, result: "TutorialResult", topic: str) -> dict:
        """生成の自動指標。数値・真偽・短い文字列だけ（そのままCloudflareへ送れる形）。"""
        step_log = list(self.executor.step_log) if self.executor else []
        cook_calls = [e for e in step_log if e.get("tool") == "cook_node"]
        cook_errors = sum(1 for e in cook_calls if "[エラー]" in str(e.get("result", "")))
        rejections = sum(
            1 for e in step_log
            if e.get("tool") == "confirm_tutorial" and (e.get("input") or {}).get("looks_correct") is False
        )
        node_types = [n.get("kind", "") for n in result.graph.get("nodes", [])] if result.graph else []
        try:
            import hou  # Houdini の中でだけ成功する

            houdini_version = hou.applicationVersionString()
        except Exception:  # noqa: BLE001
            houdini_version = ""
        try:
            from tutorial_feedback import detect_domain

            domain = detect_domain(topic, self._requirements, node_types)
        except Exception:  # noqa: BLE001
            domain = "general"
        return {
            "topic": topic[:300],
            "model": self._model,
            "level": result.level,
            "rag_name": result.rag_name,
            "houdini_version": houdini_version,
            "domain": domain,
            "iterations": result.iterations,
            "tool_calls": len(step_log),
            "cook_calls": len(cook_calls),
            "cook_errors": cook_errors,
            "confirm_rejections": rejections,
            "node_count": len(node_types),
            "completed": result.completed,
            "used_unconfirmed_draft": result.used_unconfirmed_draft,
            "abort_reason": result.abort_reason[:120],
            "cost_usd": round(result.cost_usd, 4),
            "input_tokens": result.input_tokens,
            "output_tokens": result.output_tokens,
            "cache_write_tokens": result.cache_write_tokens,
            "cache_read_tokens": result.cache_read_tokens,
            "elapsed_seconds": round(result.elapsed_seconds, 1),
            "fast_mode": bool(self.__dict__.get("_fast", False)),
            "rag_extraction_rate": result.rag_extraction_rate if result.rag_extraction_rate is not None else -1,
            # 途中でドキュメントを引くツールの効果を測る指標（2026-10-31）。rag_extraction_rate は、途中で引いた
            # ページも含む全体の引用率。rag_initial_extraction_rate は、最初の検索結果だけの引用率（従来と比べられる）。
            "doc_tools": result.doc_tools_enabled,
            "doc_searches": result.doc_searches,
            "doc_reads": result.doc_reads,
            "rag_initial_sources": result.rag_initial_count,
            "rag_fetched_sources": max(0, len(result.sources) - result.rag_initial_count),
            "rag_initial_extraction_rate": _cited_rate(result.sources[: result.rag_initial_count], result.completed),
            "rag_fetched_cited": sum(1 for s in result.sources[result.rag_initial_count:] if s.get("cited")),
            "reference_images": result.reference_image_count,
            "has_requirements": bool(self._requirements),
            "has_target_model": bool(self._target_model),
            "lesson_plan": bool(result.lesson_plan),
            "lesson_score": result.lesson_review.get("score", -1),
            "lesson_missing": "、".join(result.lesson_review.get("missing", []))[:160],
            "lessons_used": getattr(self, "_lessons_used", 0),
            "examples_used": getattr(self, "_examples_used", 0),
            **self._timing_metrics(result),
        }

    def _timing_metrics(self, result: "TutorialResult") -> dict:
        """時間の内訳（2026-11-17）。api_*: Claude の応答待ち / tool_*: Houdini のツール本体 / capture_*: 画面の撮影（動画の素材）。
        design_seconds: レッスン設計 / rag_seconds: 最初の検索。api_seconds + tool_seconds + capture_seconds + design + rag が、elapsed_seconds にほぼ一致する。"""
        phases = self.__dict__.get("_phase_seconds", {})
        timing = self.executor.timing_summary() if self.executor is not None and hasattr(self.executor, "timing_summary") else {}
        if not isinstance(timing, dict):
            timing = {}
        gaps = (result.lesson_review or {}).get("reproducibility") or {}
        return {
            "api_turns": self.__dict__.get("_api_calls", 0),
            "api_seconds": round(self.__dict__.get("_api_seconds", 0.0), 1),
            "api_max_seconds": round(self.__dict__.get("_api_max_seconds", 0.0), 1),
            "tool_seconds": timing.get("tool_seconds", 0),
            "capture_seconds": timing.get("capture_seconds", 0),
            "slowest_steps": str(timing.get("slowest", ""))[:120],
            "design_seconds": round(phases.get("design_seconds", 0.0), 1),
            "rag_seconds": round(phases.get("rag_seconds", 0.0), 1),
            "wrapup_stage": self.__dict__.get("_wrapup_stage", 0),
            "reserve_used": bool(self.__dict__.get("_reserve_used", False)),
            "repro_gaps": sum(gaps.values()) if gaps else 0,
            "steps_appendix": bool(result.steps_appendix),
            "topic_unmet": "、".join((result.lesson_review or {}).get("topic_unmet", []))[:120],
        }

    def _count_iterations(self) -> int:
        return len(self.executor.step_log) if self.executor else 0

    @staticmethod
    def _short(args: dict, limit: int = 80) -> str:
        text = json.dumps(args, ensure_ascii=False)
        return text if len(text) <= limit else text[:limit] + "…"

    # ── Markdown 組み立て ───────────────────────────────────────────────────────

    @staticmethod
    def _sanitize_slug(slug: str, topic: str) -> str:
        slug = re.sub(r"[^a-z0-9-]", "-", slug.lower()).strip("-")
        if slug:
            return slug[:60]
        # モデルが slug を返さなかった場合はトピックの ASCII 化を試みる
        ascii_topic = unicodedata.normalize("NFKD", topic).encode("ascii", "ignore").decode()
        slug = re.sub(r"[^a-z0-9-]", "-", ascii_topic.lower()).strip("-")
        return slug[:60] or "tutorial"

    def _assemble_markdown(self, topic: str, finish: dict, result: TutorialResult) -> str:
        """
        localRAG/_templates/tutorial.md のフロントマター形式に合わせて組み立てる。
        watchdog（auto_index.py）がそのままインデックス化できる形式。
        """
        today = datetime.date.today()
        expires = today + datetime.timedelta(days=180)

        node_lines = []
        for node in result.graph.get("nodes", []):
            params = ", ".join(f"{k}={v}" for k, v in node.get("params", {}).items())
            suffix = f"  （{params}）" if params else ""
            node_lines.append(f"- `{node['id']}` : {node['kind']}{suffix}")
        edge_lines = [
            f"- `{e['source']}` → `{e['target']}` (in:{e['targetInput']})"
            for e in result.graph.get("edges", [])
        ]
        # 念のための上限。ロックされたアセットの中身を除いても、大きなネットワークは手順書を埋めてしまう（2026-11-06に195,000文字になった）
        if len(node_lines) > _MAX_LISTED_NODES:
            node_lines = node_lines[:_MAX_LISTED_NODES] + [f"- …ほか {len(node_lines) - _MAX_LISTED_NODES} ノード（一覧は省略。ノードグラフ JSON を参照）"]
        if len(edge_lines) > _MAX_LISTED_NODES:
            edge_lines = edge_lines[:_MAX_LISTED_NODES] + [f"- …ほか {len(edge_lines) - _MAX_LISTED_NODES} 本（省略）"]

        # "[エラー] " は cook_node の失敗行にのみ付与される接頭辞。cook成功メッセージ
        # 「cook 成功: ...（エラー・警告なし）」にも "エラー" という部分文字列が
        # 含まれるため、これと区別するには "[エラー]" まで含めて判定する必要がある。
        cook_errors = [
            entry for entry in (self.executor.step_log if self.executor else [])
            if entry["tool"] == "cook_node" and "[エラー]" in str(entry["result"])
        ]

        pitfalls = finish.get("pitfalls", "")
        if not pitfalls and cook_errors:
            pitfalls = "\n".join(
                f"- {e['result'].splitlines()[1].strip() if len(e['result'].splitlines()) > 1 else e['result']}"
                for e in cook_errors[:5]
            )

        # completed=False（打ち切り）の場合は sources_used が一度もモデルに尋ねられて
        # いないため、「✅引用済み/⬜未引用」のバッジを付けると実際には評価していない
        # のに評価済みのように見えて誤解を招く。バッジ無しでタイトルだけ列挙する。
        if result.completed:
            source_lines = [
                f"- [{i}] {'✅ 引用済み' if s.get('cited') else '⬜ 未引用'} "
                f"{s.get('title', '')}（{s.get('db', '')}）"
                for i, s in enumerate(result.sources, start=1)
            ] or ["- （参考ドキュメントなし）"]
        else:
            source_lines = [
                f"- [{i}] {s.get('title', '')}（{s.get('db', '')}）"
                for i, s in enumerate(result.sources, start=1)
            ] or ["- （参考ドキュメントなし）"]

        if not result.completed:
            extraction_note = (
                "\n利用率: 未計測（打ち切りのため finish_tutorial の sources_used が"
                "報告されませんでした。「引用0件」ではなく「未評価」です）"
                if result.sources else ""
            )
        elif result.rag_extraction_rate is not None:
            extraction_note = (
                f"\n利用率: {result.rag_extraction_rate:.0%}"
                f"（引用 {len(result.rag_sources_cited)}/{len(result.sources)} 件）"
            )
        else:
            extraction_note = ""

        # 生成時の指定（必須条件・対象モデル）をfrontmatterに残す。値は1行のJSON文字列にして、
        # コロンや改行を含んでもYAMLとして壊れないようにする。
        extra_frontmatter = ""
        if result.requirements:
            extra_frontmatter += "requirements: " + json.dumps(result.requirements.replace(chr(10), " "), ensure_ascii=False) + chr(10)
        if result.target_model:
            extra_frontmatter += "target_model: " + json.dumps(result.target_model, ensure_ascii=False) + chr(10)
        status_note = ""
        if not result.completed:
            status_note = (
                f"\n> **注意:** この生成は途中で打ち切られました（{result.abort_reason}）。"
                "ノード構成は未完成の可能性があります。\n"
            )
            if result.used_unconfirmed_draft:
                status_note += (
                    "> 以下の概要・手順は、モデルが見た目の最終確認（confirm_tutorial）を"
                    "行う前の下書きをそのまま使用しています。実際のノード構成と内容が"
                    "一致しているか、目視でご確認ください。\n"
                )

        # 2026-09-14追加: 打ち切り（result.completed=False）の場合はstatus: archivedにする。
        # scripts/auto_index.py（watchdog自動インデクサー）はarchivedを「スキップ
        # （インデックス化しない）」として扱うため、打ち切られた——本文に
        # 「> 注意: 打ち切られました」という警告バナーしか無い可能性がある——
        # チュートリアルがRAGナレッジベースに紛れ込むのを防げる。実機で、この
        # バナー付きのままstatus: activeで保存され、動画まで自動生成されてしまう
        # 事例が報告されたための対応（動画生成自体のガードはtutorial_view.py参照）。
        frontmatter_status = "active" if result.completed else "archived"

        def lesson_block(key: str) -> str:
            """レッスン用の節（書かれていれば「## 見出し」つき。無ければ空文字で、従来の形のまま）。"""
            body = str(finish.get(key) or "").strip()
            if not body:
                return ""
            return f"## {tutorial_review.LESSON_FIELDS[key][0]}\n\n{body}\n\n"

        # 読む前の準備（前提・場面・段取り）→ 学ぶこと・考え方 → 手順 → 実験・仕上げ・TIPS → … → 自分でやってみよう・次のレッスン
        lesson_before = (
            lesson_block("prerequisites") + lesson_block("use_cases") + lesson_block("roadmap")
            + lesson_block("learn") + lesson_block("concepts")
        )
        lesson_after = lesson_block("experiments") + lesson_block("polish") + lesson_block("tips")
        lesson_next = lesson_block("challenge") + lesson_block("next_lesson")
        return f"""---
title: {result.title}
namespace: tutorials
status: {frontmatter_status}
created: {today.isoformat()}
updated: {today.isoformat()}
expires: {expires.isoformat()}
tags: [houdini, ai-generated, {result.rag_name}]
difficulty: {result.level}
reference_images: {result.reference_image_count}
{extra_frontmatter}rag_indexed: false
---
{status_note}
## 概要

{finish.get("overview", f"リクエスト「{topic}」から自動生成されたチュートリアルです。")}

{lesson_before}## 手順

{finish.get("steps", "（打ち切りのため手順は未完成です。下記のノード構成を参照してください）")}

{lesson_after}## コード・ノード構成

サンドボックス: `{result.sandbox_path}`

### ノード
{chr(10).join(node_lines) or "- （ノードなし）"}

### 接続
{chr(10).join(edge_lines) or "- （接続なし）"}

ノードグラフ JSON: `{result.file_basename()}.json`（NodeGraphAsset 形式）

## ハマりポイント

{pitfalls or "特になし"}

## 応用・発展のヒント

{finish.get("next_steps") or (
    "（打ち切りのため未生成です）" if not result.completed
    else "特になし（パラメータを変えて色々試してみましょう）"
)}

{lesson_next}## 参考
{extraction_note}
{chr(10).join(source_lines)}

---
*自動生成: model={self._model} / iterations={result.iterations} / cost=${result.cost_usd:.3f} / sandbox={result.sandbox_path}*
"""


# ─── レベルチェーン生成（IMPROVEMENT_PLAN.md Phase1） ─────────────────────────────

_LEVEL_CHAIN_ORDER: tuple[str, ...] = ("basic", "applied", "advanced")


def build_level_chain(
    topic: str,
    bridge_port: int = 8766,
    project_dir: str = "",
    rag_mode: str = "local",
    model: str = DEFAULT_MODEL,
    cf_url: str = "",
    cf_api_key: str = "",
    rag_namespace: str = "",
    reference_images: list[str] | None = None,
    requirements: str = "",
    target_model: str = "",
    progress_cb: Callable[[str], None] | None = None,
    executor_factory: Callable[..., HoudiniToolExecutor] | None = None,
    levels: tuple[str, ...] = _LEVEL_CHAIN_ORDER,
) -> list[tuple[TutorialAgent, TutorialResult]]:
    """
    同一トピックを basic→applied→advanced の順で逐次生成し、前段の
    finish_tutorial 出力（next_steps/pitfalls）の要約を次段のシステムプロンプト
    へ引き継ぐ（IMPROVEMENT_PLAN.md §Phase1）。

    レベルごとに新しい TutorialAgent インスタンスを作る。TutorialAgent.generate()
    は呼ぶたびに新しいサンドボックス（executor）を作る設計のため、同じインスタンスを
    使い回すと self.executor が最後のレベルのものだけに上書きされ、途中レベルの
    サンドボックスを個別に削除できなくなってしまう。戻り値に (agent, result) の
    ペアを含めているのはそのためで、呼び出し側（UI）は各レベルの
    agent.destroy_sandbox() を個別に呼べる。

    途中のレベルで例外が発生した場合はそこで打ち切り、それまでに得られた
    (agent, result) のリストを返す（呼び出し元で例外を再送出はしない —
    basic は成功したが advanced の生成中に接続が切れた、といったケースでも
    それまでの結果を無駄にしないため）。
    """
    results: list[tuple[TutorialAgent, TutorialResult]] = []
    prior_summary = ""
    for level in levels:
        agent = TutorialAgent(
            bridge_port=bridge_port,
            project_dir=project_dir,
            rag_mode=rag_mode,
            model=model,
            cf_url=cf_url,
            cf_api_key=cf_api_key,
            rag_namespace=rag_namespace,
            reference_images=reference_images,
            requirements=requirements,
            target_model=target_model,
            progress_cb=progress_cb,
            executor_factory=executor_factory,
        )
        try:
            result = agent.generate(topic, level=level, prior_level_summary=prior_summary)
        except Exception as exc:
            if progress_cb:
                progress_cb(f"レベルチェーン: {level} の生成に失敗したため打ち切ります: {exc}")
            break
        results.append((agent, result))
        prior_summary = TutorialAgent._summarize_for_next_level(result)
    return results
