"""
houdini_tools.py — houdini21 チュートリアル生成用 hou モジュールラッパー

tutorial_agent.py のエージェントループから呼ばれるツール群。
Anthropic tool-use 形式のスキーマ（HOUDINI_TOOLS）と、それを実行する
HoudiniToolExecutor を提供する。

安全設計（docs/design/content-generation.md §2.6）:
  ・全ノード操作は /obj/ai_tutorial_<timestamp> サンドボックスサブネット内に限定
  ・サンドボックス外パスの指定は実行前に拒否し、監査ログに記録
  ・全ツール呼び出しを JSONL 監査ログ（logs/tutorial_agent/）に追記
  ・hou 操作は hdefereval で Houdini メインスレッドにディスパッチ
    （QThread から呼んでもクラッシュしない）

このモジュール自体は import 時に hou を要求しない（テスト用に差し替え可能）。
"""

from __future__ import annotations

from prompt_store import T  # 指示文の本文はサーバーにある（2026-12-01。prompt_store.py）
import base64
import datetime
import difflib
import json
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Callable

import display_isolation
import tutorial_review
from doc_tools import DOC_TOOL_NAMES, DocToolError


# ─── Anthropic tool-use スキーマ ─────────────────────────────────────────────────
# ツール定義はエージェントループの固定部分としてプロンプトキャッシュされるため、
# description は多少長くても2回目以降のコストにはほぼ影響しない。

HOUDINI_TOOLS: list[dict] = [
    {
        "name": "create_node",
        "description": (
            T("tool.create_node")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node_type": {
                    "type": "string",
                    "description": T("tool.create_node.node_type"),
                },
                "name": {
                    "type": "string",
                    "description": T("tool.create_node.name"),
                },
                "parent": {
                    "type": "string",
                    "description": T("tool.create_node.parent"),
                },
                "purpose": {
                    "type": "string",
                    "description": T("tool.create_node.purpose"),
                },
            },
            "required": ["node_type"],
        },
    },
    {
        "name": "set_parameter",
        "description": (
            T("tool.set_parameter")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {
                    "type": "string",
                    "description": T("tool.set_parameter.node"),
                },
                "parm": {
                    "type": "string",
                    "description": T("tool.set_parameter.parm"),
                },
                "value": {
                    "type": ["string", "number", "boolean"],
                    "description": T("tool.set_parameter.value"),
                },
                "expression": {
                    "type": "string",
                    "description": (
                        T("tool.set_parameter.expression")
                    ),
                },
                "keyframes": {
                    "type": "array",
                    "description": T("tool.set_parameter.keyframes"),
                    "items": {
                        "type": "object",
                        "properties": {
                            "frame": {"type": "number"},
                            "value": {"type": "number"},
                        },
                        "required": ["frame", "value"],
                    },
                },
                "purpose": {
                    "type": "string",
                    "description": T("tool.set_parameter.purpose"),
                },
                "interpolation": {
                    "type": "string",
                    "enum": ["bezier", "linear", "constant", "ease"],
                    "description": T("tool.set_parameter.interpolation"),
                },
                "ramp": {
                    "type": "array",
                    "description": (
                        T("tool.set_parameter.ramp")
                    ),
                    "items": {
                        "type": "object",
                        "properties": {
                            "pos": {"type": "number"},
                            "value": {"type": ["number", "array"], "items": {"type": "number"}},
                        },
                        "required": ["pos", "value"],
                    },
                },
            },
            "required": ["node", "parm"],
        },
    },
    {
        "name": "connect_nodes",
        "description": (
            T("tool.connect_nodes")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "from_node": {
                    "type": "string",
                    "description": T("tool.connect_nodes.from_node"),
                },
                "to_node": {
                    "type": "string",
                    "description": T("tool.connect_nodes.to_node"),
                },
                "input_index": {
                    "type": "integer",
                    "description": T("tool.connect_nodes.input_index"),
                },
                "output_index": {
                    "type": "integer",
                    "description": T("tool.connect_nodes.output_index"),
                },
                "input_name": {
                    "type": "string",
                    "description": T("tool.connect_nodes.input_name"),
                },
                "output_name": {
                    "type": "string",
                    "description": T("tool.connect_nodes.output_name"),
                },
                "purpose": {
                    "type": "string",
                    "description": T("tool.connect_nodes.purpose"),
                },
            },
            "required": ["from_node", "to_node"],
        },
    },
    {
        "name": "cook_node",
        "description": (
            T("tool.cook_node")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {
                    "type": "string",
                    "description": T("tool.cook_node.node"),
                },
            },
            "required": ["node"],
        },
    },
    {
        "name": "list_available_node_types",
        "description": (
            T("tool.list_available_node_types")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "category": {
                    "type": "string",
                    "description": T("tool.list_available_node_types.category"),
                },
                "filter": {
                    "type": "string",
                    "description": T("tool.list_available_node_types.filter"),
                },
            },
            "required": ["category"],
        },
    },
    {
        "name": "get_node_info",
        "description": (
            T("tool.get_node_info")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {
                    "type": "string",
                    "description": T("tool.get_node_info.node"),
                },
            },
            "required": ["node"],
        },
    },
    {
        "name": "inspect_geometry",
        "description": (
            T("tool.inspect_geometry")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {
                    "type": "string",
                    "description": T("tool.inspect_geometry.node"),
                },
                "frame": {
                    "type": "number",
                    "description": T("tool.inspect_geometry.frame"),
                },
            },
            "required": ["node"],
        },
    },
    {
        "name": "delete_node",
        "description": T("tool.delete_node"),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {
                    "type": "string",
                    "description": T("tool.delete_node.node"),
                },
            },
            "required": ["node"],
        },
    },
    {
        "name": "get_parm_schema",
        "description": (
            T("tool.get_parm_schema")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {"type": "string", "description": T("tool.get_parm_schema.node")},
                "filter": {"type": "string", "description": T("tool.get_parm_schema.filter")},
                "limit": {"type": "integer", "description": T("tool.get_parm_schema.limit")},
            },
            "required": ["node"],
        },
    },
    {
        "name": "try_parameter",
        "description": (
            T("tool.try_parameter")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {"type": "string", "description": T("tool.try_parameter.node")},
                "parm": {"type": "string", "description": T("tool.try_parameter.parm")},
                "values": {
                    "type": "array",
                    "description": T("tool.try_parameter.values"),
                    "items": {},
                },
                "observe": {"type": "string", "description": T("tool.try_parameter.observe")},
            },
            "required": ["node", "parm", "values"],
        },
    },
    {
        "name": "validate_network",
        "description": (
            T("tool.validate_network")
        ),
        "input_schema": {"type": "object", "properties": {}},
    },
    {
        "name": "view_viewport",
        "description": (
            T("tool.view_viewport")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {"type": "string", "description": T("tool.view_viewport.node")},
                "frame": {"type": "number", "description": T("tool.view_viewport.frame")},
            },
        },
    },
    {
        "name": "promote_parameter",
        "description": (
            T("tool.promote_parameter")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {"type": "string", "description": T("tool.promote_parameter.node")},
                "parm": {"type": "string", "description": T("tool.promote_parameter.parm")},
                "to": {"type": "string", "description": T("tool.promote_parameter.to")},
                "name": {"type": "string", "description": T("tool.promote_parameter.name")},
                "label": {"type": "string", "description": T("tool.promote_parameter.label")},
            },
            "required": ["node", "parm"],
        },
    },
    {
        "name": "layout_network",
        "description": (
            T("tool.layout_network")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {"type": "string", "description": T("tool.layout_network.node")},
                "recursive": {"type": "boolean", "description": T("tool.layout_network.recursive")},
                "groups": {
                    "type": "array",
                    "description": T("tool.layout_network.groups"),
                    "items": {
                        "type": "object",
                        "properties": {
                            "label": {"type": "string", "description": T("tool.layout_network.groups.items.label")},
                            "nodes": {"type": "array", "items": {"type": "string"}},
                        },
                        "required": ["nodes"],
                    },
                },
            },
        },
    },
    {
        "name": "press_button",
        "description": (
            T("tool.press_button")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "node": {"type": "string", "description": T("tool.press_button.node")},
                "parm": {"type": "string", "description": T("tool.press_button.parm")},
            },
            "required": ["node", "parm"],
        },
    },
    {
        "name": "finish_tutorial",
        "description": (
            T("tool.finish_tutorial")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "title": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.title"),
                },
                "slug": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.slug"),
                },
                "overview": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.overview"),
                },
                "steps": {
                    "type": "string",
                    "description": (
                        T("tool.finish_tutorial.steps")
                    ),
                },
                "pitfalls": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.pitfalls"),
                },
                "next_steps": {
                    "type": "string",
                    "description": (
                        T("tool.finish_tutorial.next_steps")
                    ),
                },
                "prerequisites": {
                    "type": "string",
                    "description": (
                        T("tool.finish_tutorial.prerequisites")
                    ),
                },
                "use_cases": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.use_cases"),
                },
                "roadmap": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.roadmap"),
                },
                "tips": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.tips"),
                },
                "challenge": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.challenge"),
                },
                "learn": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.learn"),
                },
                "concepts": {
                    "type": "string",
                    "description": (
                        T("tool.finish_tutorial.concepts")
                    ),
                },
                "experiments": {
                    "type": "string",
                    "description": (
                        T("tool.finish_tutorial.experiments")
                    ),
                },
                "polish": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.polish"),
                },
                "next_lesson": {
                    "type": "string",
                    "description": T("tool.finish_tutorial.next_lesson"),
                },
                "sources_used": {
                    "type": "array",
                    "items": {"type": "integer"},
                    "description": (
                        T("tool.finish_tutorial.sources_used")
                    ),
                },
            },
            "required": ["title", "slug", "overview", "steps"],
        },
    },
    {
        "name": "confirm_tutorial",
        "description": (
            T("tool.confirm_tutorial")
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "looks_correct": {
                    "type": "boolean",
                    "description": T("tool.confirm_tutorial.looks_correct"),
                },
                "note": {
                    "type": "string",
                    "description": T("tool.confirm_tutorial.note"),
                },
            },
            "required": ["looks_correct"],
        },
    },
]


# ─── メインスレッドディスパッチ ─────────────────────────────────────────────────

def _run_in_main_thread(fn: Callable[[], Any]) -> Any:
    """
    hou 操作を Houdini のメインスレッドで実行する。
    hou のノード操作は UI スレッド以外から呼ぶと不安定なため、
    QThread（TutorialWorker）から呼ばれる場合は hdefereval 経由でディスパッチする。
    hdefereval が無い環境（テスト・スタンドアロン）ではそのまま実行する。
    """
    try:
        import hdefereval
        return hdefereval.executeInMainThreadWithResult(fn)
    except ImportError:
        return fn()


def _json_safe(value) -> Any:
    """パラメータ値を JSON 化可能な型に変換する（hou.Ramp 等は文字列化）。"""
    if isinstance(value, (int, float, str, bool)) or value is None:
        return value
    return str(value)


# ─── ツール実行エンジン ─────────────────────────────────────────────────────────

_ESCAPED_NEWLINE = chr(92) + "n"  # 文字の「バックスラッシュ + n」


def normalize_escaped_newlines(text: str) -> str:
    """モデルが、改行を「バックスラッシュ + n」の 2 文字で送ってきたとき（二重のエスケープ）、本当の改行に直す（2026-11-18）。

    実機の記録（energy-effect-layer-design_20261118.md）で、手順の本文が 1 行のまま、「バックスラッシュ + n」が 119 個、
    そのまま画面・動画・Guide に出ていた。直すのは、「本当の改行がほとんど無いのに、2 文字の改行が 3 個以上ある」ときだけ
    （VEX の printf("..\\n") のように、コードの中に正当に入っているものを、壊さないため）。"""
    if not isinstance(text, str) or _ESCAPED_NEWLINE not in text:
        return text
    literal = text.count(_ESCAPED_NEWLINE)
    real = text.count("\n")
    if literal >= 3 and real <= max(2, literal // 10):
        return text.replace(_ESCAPED_NEWLINE, "\n")
    return text


class SandboxViolation(Exception):
    """サンドボックス外のノードパスが指定されたときに送出される。"""


class HoudiniToolExecutor:
    """
    HOUDINI_TOOLS の実行エンジン。

    サンドボックス保証:
      ・コンストラクタで /obj 直下に ai_tutorial_<timestamp> サブネットを作成
      ・全ツールのノードパスは _resolve() でサンドボックス内に解決され、
        外を指すパス（絶対パス・'..' を含むパス）は SandboxViolation として拒否
      ・拒否を含む全呼び出しが JSONL 監査ログに残る（安全性の事後検証用）

    hou_module 引数はテスト用のフック。省略時は import hou する。
    """

    SANDBOX_PREFIX = "ai_tutorial_"

    # 実行後にスクリーンショットを撮る価値があるツール（グラフ/シーンの見た目を
    # 変えるもの）。list_available_node_types/get_node_info は読み取り専用。
    # finish_tutorial/confirm_tutorial は別枠（_capture_finish_screenshot）で
    # ビューポート単体の確認用スクリーンショットを撮るため対象外。
    _SCREENSHOT_WORTHY_TOOLS = frozenset(
        {"create_node", "set_parameter", "connect_nodes", "cook_node", "delete_node"}
    )

    # ノードタイプ名にこれらの文字列が含まれていれば「シミュレーションノード」と
    # みなす（pyro/fire/煙/クロス/パーティクル/流体/剛体等）。cook_node は単一フレーム
    # 評価では時間発展する挙動を検証できないため、これらは複数フレーム評価する。
    _SIMULATION_TYPE_HINTS = (
        "pyrosolver", "dopnet", "dynamics", "vellum", "cloth",
        "particle", "popnet", "popsolver", "flip", "rbdsolver", "grains",
    )
    _SIM_COOK_FRAME_COUNT = 10  # シミュレーション検証のため現在フレームから何フレーム進めるか

    # validate_network が cook に使ってよい合計秒数（2026-11-22）。実機の記録（Vellum + File Cache のネットワーク）で、
    # validate_network 1回が6264秒かかった（ほかのツールは1回10秒未満。通常の validate_network は0.2秒未満）。
    # 超えたら、残りのノードの cook を省略して、その旨を結果に書く（「エラーなし」と誤解させない）。
    # 注意: 実行中の cook 1回は途中で止められない。これは「ノードごとの cook の合計」の上限で、1ノードが何時間も
    # 固まる場合は、そのノードの終了を待つしかない（ノードごとの秒数は step_log / 監査ログに残る）。
    _VALIDATE_COOK_BUDGET_S = 60.0
    _VALIDATE_SLOW_NOTE_S = 1.0       # この秒数以上かかったノードは、結果にも書く
    _VALIDATE_LIST_MAX = 8            # 結果に名前を並べるノード数の上限
    _VALIDATE_LOG_TOP = 20            # step_log / 監査ログに残す、遅かったノードの数

    # best_unconfirmed_draft() が下書きを「プレースホルダー水準」とみなして棄却する
    # 閾値（title+overview+steps+pitfalls+next_stepsの合計文字数）。実機で、モデルが
    # confirm_tutorialを一度も呼ばずに生成を終え、しかも最後のfinish_tutorial呼び出しが
    # title="テスト"のようなプレースホルダー内容だった事例を確認した（2026-09-13）。
    _MIN_DRAFT_CONTENT_CHARS = 80

    def __init__(
        self,
        log_dir: Path | None = None,
        hou_module=None,
        screenshot_dir: Path | None = None,
    ) -> None:
        if hou_module is None:
            import hou as hou_module  # Houdini 内でのみ成功する
        self._hou = hou_module

        timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        self._sandbox_name = f"{self.SANDBOX_PREFIX}{timestamp}"
        self._sandbox = _run_in_main_thread(self._create_sandbox)
        self.sandbox_path: str = self._sandbox.path()

        self.finish_data: dict | None = None  # confirm_tutorial(looks_correct=true) 確定後にセットされる
        # finish_tutorial の入力の「下書き」。confirm_tutorial が呼ばれるまでの一時保持。
        # 見た目の自己確認（視覚的自己検証ステップ）を経てから finish_data に格上げされる。
        self._pending_finish: dict | None = None
        # finish_tutorial の全呼び出し履歴（2026-09-13追加）。confirm_tutorialが一度も
        # 呼ばれないまま生成が打ち切られた場合のフォールバック選定（best_unconfirmed_draft）
        # に使う。_pending_finishは直近1件しか持たないため、「最後の下書きがたまたま
        # プレースホルダーだった」場合に以前の良い下書きへ戻れるよう、全件を残す。
        self._finish_drafts: list[dict] = []
        # 直前の finish_tutorial 呼び出しで撮ったビューポート画像（base64 PNG）。
        # tutorial_agent.py 側がこれを読み、その1回だけ tool_result に画像として添付する。
        self.last_screenshot_b64: str | None = None
        self.last_screenshot_frame: float | None = None  # 自己確認の画像を撮ったフレーム（エージェントが、画像に添えて伝える）
        self.step_log: list[dict] = []        # Markdown 組み立て用の全呼び出し履歴
        # 題材と必須条件（tutorial_agent が生成の開始時に差し込む）。題材別の達成基準の確認（finish_tutorial）に使う。
        self.topic: str = ""
        self.requirements: str = ""
        # search_docs / get_doc の呼び先（doc_tools.DocClient）。tutorial_agent が生成の開始時に差し込む。
        # None のときは、この2つのツールは「使えない」と返す。
        self.doc_client = None
        # 各ステップ実行直後に撮ったビューポート/ネットワークエディタの
        # スクリーンショット一覧（動画生成側で手順ごとの画面を見せるため）。
        # {"step": int, "tool": str, "viewport": str|None, "network": str|None}
        self.step_screenshots: list[dict] = []
        # 最後に connect_nodes で「末端（出力先の無いノード）」になったノードのパス。
        # finish_tutorial 直前にここへ表示フラグを戻し、見た目の自己確認画像が
        # 途中の cook_node で表示を切り替えた中間ノードにならないようにする。
        self._display_candidate_path: str | None = None
        # 直近の set_parameter が変えた内容（旧値→新値）と、同じノードへの連続した
        # set_parameter を1枚のパラメータカードにまとめるための状態（動画用）。
        self._last_parm_change: dict | None = None
        self._param_group: dict | None = None
        self._connect_group: dict | None = None  # 連続した connect_nodes を1ステップにまとめるための状態
        self._long_clips = 0  # 撮った、約10秒のクリップの数
        self._lock = threading.Lock()

        # スクリーンショット保存先。渡された screenshot_dir の下に
        # このサンドボックス専用のサブフォルダを作る（ログと同じ方針で、
        # 作成に失敗しても生成自体は止めない）。
        self._screenshot_dir: Path | None = None
        # press_button が書き出してよい唯一のフォルダ（画像の保存先の隣）。画像の保存先が無い環境では None（press_button は使えない）
        self._cache_dir = (Path(screenshot_dir).parent / "cache" / self._sandbox_name) if screenshot_dir is not None else None
        if screenshot_dir is not None:
            try:
                resolved = Path(screenshot_dir) / self._sandbox_name
                resolved.mkdir(parents=True, exist_ok=True)
                self._screenshot_dir = resolved
            except OSError:
                self._screenshot_dir = None

        # 監査ログ（JSONL）。書き込み不能でも生成自体は止めない
        self._log_path: Path | None = None
        if log_dir is not None:
            try:
                log_dir.mkdir(parents=True, exist_ok=True)
                self._log_path = log_dir / f"{self._sandbox_name}.jsonl"
                self._append_audit({"event": "sandbox_created", "path": self.sandbox_path})
            except OSError:
                self._log_path = None

    # ── サンドボックス管理 ──────────────────────────────────────────────────────

    def _create_sandbox(self):
        obj = self._hou.node("/obj")
        sandbox = obj.createNode("subnet", self._sandbox_name)
        sandbox.setComment("AI生成チュートリアル用サンドボックス（tutorial_agent）")
        sandbox.moveToGoodPosition()
        # 利用者のほかのオブジェクト・前の生成のサンドボックスの表示を切る（ビューポート画像・動画の素材に、関係ないものが映らないように。
        # 切った状態は display_isolation が覚えていて、Guide の「表示を元に戻す」で戻せる）
        display_isolation.isolate(self._hou, [sandbox.path()])
        display_isolation.show(self._hou, sandbox.path())
        return sandbox

    def destroy_sandbox(self) -> None:
        """ユーザーが明示的に「削除」を選んだ場合のみ呼ばれる。"""
        def _destroy():
            node = self._hou.node(self.sandbox_path)
            if node is not None:
                node.destroy()
        _run_in_main_thread(_destroy)
        self._append_audit({"event": "sandbox_destroyed", "path": self.sandbox_path})

    def _resolve(self, rel_path: str):
        """
        サンドボックス相対パスをノードに解決する。
        サンドボックス外を指すパスは SandboxViolation。
        絶対パスはサンドボックス配下を指している場合のみ許可する。
        """
        rel_path = (rel_path or "").strip()
        if not rel_path:
            raise SandboxViolation("ノードパスが空です")
        if ".." in rel_path.split("/"):
            raise SandboxViolation(f"'..' を含むパスは許可されません: {rel_path}")

        if rel_path.startswith("/"):
            # 絶対パス: サンドボックス自身か配下のみ許可
            if rel_path != self.sandbox_path and not rel_path.startswith(self.sandbox_path + "/"):
                raise SandboxViolation(
                    f"サンドボックス外のパスは操作できません: {rel_path}"
                )
            full_path = rel_path
        else:
            full_path = f"{self.sandbox_path}/{rel_path}"

        node = self._hou.node(full_path)
        if node is None:
            raise ValueError(f"ノードが見つかりません: {full_path}")
        # シンボリックな別名等でサンドボックス外に解決された場合も拒否する
        real = node.path()
        if real != self.sandbox_path and not real.startswith(self.sandbox_path + "/"):
            raise SandboxViolation(f"サンドボックス外のノードです: {real}")
        return node

    def _rel(self, node) -> str:
        """ノードのサンドボックス相対パスを返す（ログ・応答の表記用）。"""
        path = node.path()
        if path.startswith(self.sandbox_path + "/"):
            return path[len(self.sandbox_path) + 1:]
        return path

    # ── 監査ログ ────────────────────────────────────────────────────────────────

    def _append_audit(self, record: dict) -> None:
        record = {"ts": datetime.datetime.now().isoformat(), **record}
        if self._log_path is None:
            return
        try:
            with self._lock, open(self._log_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(record, ensure_ascii=False) + "\n")
        except OSError:
            pass  # ログ書き込み失敗で生成を止めない

    # ── ツールディスパッチ ──────────────────────────────────────────────────────

    def execute(self, tool_name: str, tool_input: dict) -> tuple[str, bool]:
        """
        ツールを実行して (結果テキスト, is_error) を返す。
        例外はすべて捕捉して結果テキストに変換する（エージェントの自己修正材料になる）。
        SandboxViolation は監査ログに violation として記録する。
        """
        handler = getattr(self, f"_tool_{tool_name}", None)
        self.__dict__.pop("_step_extra", None)  # 前のツールの付帯情報を持ち越さない
        started = time.monotonic()
        marks: dict = {}
        if tool_name in DOC_TOOL_NAMES:
            # ネットワーク呼び出しなので、Houdiniのメインスレッドには載せない（画面が固まる）。hou も触らない。
            result, is_error = self._run_doc_tool(tool_name, tool_input)
        elif handler is None:
            result, is_error = f"未知のツールです: {tool_name}", True
        else:
            def run_handler():
                marks["start"] = time.monotonic()  # メインスレッドで、実際に動き始めた時刻（待ちと、本体の時間を分けるため）
                return handler(tool_input)

            try:
                result, is_error = _run_in_main_thread(run_handler), False
            except SandboxViolation as exc:
                result, is_error = f"[サンドボックス違反] {exc}", True
                self._append_audit({
                    "event": "sandbox_violation",
                    "tool": tool_name, "input": tool_input, "error": str(exc),
                })
            except Exception as exc:
                result, is_error = f"エラー: {exc}", True

        tool_seconds = time.monotonic() - started
        # メインスレッドの空きを待った時間（2026-11-25）。Houdini が別の処理（再生・cook・ダイアログ）で塞がっていると、ここが伸びる。
        # 「止まった」とき、ツールが遅いのか、Houdini が塞がっていたのかを分ける
        wait_seconds = max(0.0, marks["start"] - started) if "start" in marks else 0.0
        # 各段階の所要時間（2026-11-17）。以前は、監査ログの時刻の差から推測するしかなく、ツールのあとの画面の撮影
        # （cook_node のクリップなど）の時間が、次のツール呼び出しの時間に混ざって見えていた。ツール本体と撮影を分けて測る。
        entry = {
            "tool": tool_name, "input": tool_input,
            "result": result, "is_error": is_error,
            "elapsed_s": round(tool_seconds, 2),
        }
        if wait_seconds >= 0.5:
            entry["wait_s"] = round(wait_seconds, 2)
        # ツールが残した付帯情報（validate_network のノードごとの cook 秒数など）。遅いノードを後から特定するために、
        # step_log と監査ログへ載せる
        entry.update(self.__dict__.pop("_step_extra", None) or {})
        self.step_log.append(entry)
        self._append_audit({"event": "tool_call", **entry})

        capture_seconds = 0.0
        capture_started = time.monotonic()
        if not is_error and (tool_name in self._SCREENSHOT_WORTHY_TOOLS or tool_name == "finish_tutorial"):
            # 撮影の始まりも残す（2026-11-25。11/24 に、ツールのあとで止まった生成が 3 回あった。終わりの記録だけだと、撮影で止まったのか分からない）
            self._append_audit({"event": "capture_start", "tool": tool_name})
        if not is_error and tool_name in self._SCREENSHOT_WORTHY_TOOLS:
            self._capture_step_screenshot(tool_name, tool_input, result)
        if not is_error and tool_name == "finish_tutorial":
            self._capture_finish_screenshot()
        capture_seconds = time.monotonic() - capture_started
        self._record_timing(tool_name, tool_seconds, capture_seconds)
        if capture_seconds >= 0.5:
            self._append_audit({"event": "capture", "tool": tool_name, "elapsed_s": round(capture_seconds, 2)})

        return result, is_error

    def _record_timing(self, tool_name: str, tool_seconds: float, capture_seconds: float) -> None:
        """ツールごとの所要時間（本体・撮影）の合計と回数。生成の指標（timing_summary）に使う。"""
        table = self.__dict__.setdefault("_timing", {})
        row = table.setdefault(tool_name, {"calls": 0, "tool_s": 0.0, "capture_s": 0.0})
        row["calls"] += 1
        row["tool_s"] += tool_seconds
        row["capture_s"] += capture_seconds

    def timing_summary(self) -> dict:
        """{"tool_seconds": ツール本体の合計, "capture_seconds": 撮影の合計, "slowest": "名前:秒, ..."（上位3つ）}。"""
        table = self.__dict__.get("_timing", {})
        tool_total = sum(r["tool_s"] for r in table.values())
        capture_total = sum(r["capture_s"] for r in table.values())
        ranked = sorted(table.items(), key=lambda kv: kv[1]["tool_s"] + kv[1]["capture_s"], reverse=True)[:3]
        slowest = ", ".join(f"{name}:{row['tool_s'] + row['capture_s']:.0f}s" for name, row in ranked if row["tool_s"] + row["capture_s"] >= 1)
        return {"tool_seconds": round(tool_total, 1), "capture_seconds": round(capture_total, 1), "slowest": slowest}

    def _run_doc_tool(self, tool_name: str, args: dict) -> tuple[str, bool]:
        """search_docs / get_doc。失敗はエラー文にして返す（モデルは手元の知識と他のツールで続けられる）。"""
        client = self.doc_client
        if client is None:
            return "ドキュメント検索は、この環境では使えません。list_available_node_types / get_node_info で続けてください", True
        try:
            if tool_name == "search_docs":
                return client.search(args.get("query", ""), args.get("limit")), False
            return client.get(args.get("file", ""), args.get("offset")), False
        except DocToolError as exc:
            return f"エラー: {exc}", True
        except Exception as exc:  # noqa: BLE001 -- 想定外の形の応答でも、生成は止めない
            return f"エラー: ドキュメントの取得に失敗しました（{str(exc)[:120]}）", True

    def log_event(self, record: dict) -> None:
        """呼び出し側（tutorial_agent.py）が生成の経過を監査ログ（JSONL）へ残すための公開口。"""
        self._append_audit(record)

    # ── ビューポート表示フラグの管理 ────────────────────────────────────────────

    def _show_in_viewport(self, node) -> None:
        """
        SOP の display/render フラグをこのノードへ移し、ビューポートにこのノードの結果を映す。

        2026-09-26追加（実機ログで判明）: createNode()で作ったSOPは最初の1個にしか表示
        フラグが付かず、その後に作ったノード・接続した末端ノードは表示されないままだった。
        そのためビューポート画像（動画素材・finish_tutorial直後の自己確認画像）が
        最初のノード（球）のまま変わらず、モデルが「意図した見た目にならない」と判断しても
        直す手段（フラグを設定するツール）が無く、confirm_tutorial に辿り着けず打ち切りに
        なっていた。システムプロンプトは「ディスプレイフラグは不要」と案内していたので、
        その約束をここで実際に成立させる。SOP以外（DOP/VOP等）にはフラグの意味が違うため触らない。
        """
        try:
            if node.type().category().name() != "Sop":
                return
        except Exception:  # noqa: BLE001
            return
        for setter_name in ("setDisplayFlag", "setRenderFlag"):
            setter = getattr(node, setter_name, None)
            if setter is None:
                continue
            try:
                setter(True)
            except Exception:  # noqa: BLE001 -- 表示切替の失敗で生成を止めない
                pass

    def _show_step_result(self, node) -> None:
        """
        create_node / set_parameter の直後に、その手順の結果をビューポートに映す（2026-11-18）。

        原因: 表示フラグを動かすのは、末端ノードへの接続・cook の成功・view_viewport だけだった。そのため、ノードを作る・
        値を変える手順のビューポート画像（動画の素材）は、最初に作ったノード（球）のまま変わらなかった
        （実機の記録で、57 枚のうち 15 枚が同じ画像だった）。
        入力が要るのに、まだつながっていないノードは、映しても空なので、いまの表示のままにする。
        """
        try:
            if node.type().category().name() != "Sop":
                return
            try:
                needs_input = int(node.type().minNumInputs()) > 0
            except Exception:  # noqa: BLE001 -- 取れないときは、映す
                needs_input = False
            if needs_input and not any(node.inputs()):
                return
        except Exception:  # noqa: BLE001
            return
        self._show_in_viewport(node)

    def _prepare_viewport(self, tool_name: str, focus_path: str | None) -> None:
        """撮影の直前に、サンドボックス以外の表示を切り、手順で触ったノードの結果を映す（どちらも、失敗しても撮影は続ける）。"""
        try:
            display_isolation.isolate(self._hou, [self.sandbox_path])
            if tool_name in ("create_node", "set_parameter") and focus_path:
                node = self._hou.node(focus_path)
                if node is not None:
                    self._show_step_result(node)
        except Exception:  # noqa: BLE001
            pass

    def _restore_final_display(self) -> None:
        """最後に接続した末端ノードへ表示フラグを戻す（finish_tutorial直後の自己確認画像用）。"""
        if not self._display_candidate_path:
            return
        node = self._hou.node(self._display_candidate_path)
        if node is not None:
            self._show_in_viewport(node)

    @property
    def pending_finish(self) -> dict | None:
        """finish_tutorialは呼ばれたがconfirm_tutorialでまだ確定していない下書き（無ければNone）。"""
        return self._pending_finish

    def _capture_finish_screenshot(self) -> None:
        """
        finish_tutorial 呼び出し直後にビューポートを撮影し、base64 PNG として保持する
        （視覚的自己検証ステップ）。tutorial_agent.py 側がこれを読み、その回の tool_result に
        画像として添付してClaude自身に見た目を確認させ、confirm_tutorial で最終確定させる。
        撮影に失敗しても生成は止めない（last_screenshot_b64がNoneのままになるだけで、
        その場合Claudeは画像無しでconfirm_tutorialを判断することになる）。
        """
        self.last_screenshot_b64 = None
        if self._screenshot_dir is None:
            return
        try:
            import screen_capture
        except ImportError:
            return

        def _capture():
            path = self._screenshot_dir / "finish_check.png"
            log_path = self._screenshot_dir / "capture.log"
            # 途中のcook_nodeで表示を中間ノードへ切り替えていても、自己確認画像は
            # 必ず最終（末端）ノードの結果を映す。
            self._restore_final_display()
            # 時間で変わる題材（燃える・流れる）は、頭のフレームでは何も起きていない（2026-11-06: 紙が燃える題材で、
            # 自己確認の画像が燃える前の紙だった）。動くときは、再生範囲の真ん中のフレームで撮る。撮ったあとは元のフレームへ戻す。
            show_frame = self._mid_frame_if_animated(screen_capture, log_path)
            original_frame = self._hou.frame()
            try:
                if show_frame is not None:
                    self._hou.setFrame(show_frame)
                ok = screen_capture.capture_viewport(path, log_path=log_path, frame_path=self.sandbox_path)
            finally:
                if show_frame is not None:
                    self._hou.setFrame(original_frame)
            if ok:
                self.last_screenshot_frame = show_frame if show_frame is not None else original_frame
                try:
                    self.last_screenshot_b64 = base64.b64encode(path.read_bytes()).decode("ascii")
                except OSError:
                    pass

        try:
            _run_in_main_thread(_capture)
        except Exception:  # noqa: BLE001 -- best-effort, never raise
            pass

    def _mid_frame_if_animated(self, sc, log_path) -> float | None:
        """表示中のジオメトリが時間で変わるなら、再生範囲の真ん中のフレーム。動かない・判定できないときは None（今のフレームのまま）。"""
        try:
            start, end = sc.playback_range()
            if sc.scene_is_animated(self.sandbox_path, start, end, log_path):
                return float(round((start + end) / 2.0))
        except Exception as exc:  # noqa: BLE001 -- 判定できなくても、今のフレームで撮る
            sc._log(f"mid-frame check failed: {exc!r}", log_path)
        return None

    def _step_focus_path(self, tool_name: str, tool_input: dict, tool_result: str) -> str | None:
        """
        このツール呼び出しが触ったノードの絶対パスを返す（無ければNone）。
        ネットワーク画面の撮影対象（そのノードが属するネットワーク）と強調表示に使う。
        delete_node は対象が既に消えているためNone（呼び出し側は親パスを別途求める）。
        """
        rel: str | None = None
        if tool_name == "create_node":
            match = re.match(r"作成しました: (\S+?)（", tool_result)
            rel = match.group(1) if match else None
        elif tool_name == "connect_nodes":
            rel = tool_input.get("to_node")
        elif tool_name in ("set_parameter", "cook_node"):
            rel = tool_input.get("node")
        if not rel:
            return None
        try:
            return self._resolve(rel).path()
        except Exception:  # noqa: BLE001
            return None

    def _step_network_path(self, tool_name: str, tool_input: dict, focus_path: str | None) -> str:
        """撮影するネットワーク（＝ノードを内包するコンテナ）のパス。特定できなければサンドボックス。"""
        if focus_path and "/" in focus_path:
            return focus_path.rsplit("/", 1)[0]
        if tool_name == "delete_node":
            rel = (tool_input.get("node") or "").strip()
            if "/" in rel:
                return f"{self.sandbox_path}/{rel.rsplit('/', 1)[0]}"
        return self.sandbox_path

    @staticmethod
    def _leaf(path: str | None) -> str:
        return (path or "").rstrip("/").rsplit("/", 1)[-1]

    _LONG_CLIP_MAX = 3  # 1回の生成で撮る、約10秒のクリップの数（撮影に時間がかかるので）
    # True: 途中の cook_node では撮らず、最後の cook_node の1本だけを、最終の状態で撮る（export_step_screenshots）。
    # False: 従来どおり、cook_node のたびに（上限まで）その場で撮る。
    _DEFER_LONG_CLIP = True

    def _capture_final_long_clip(self) -> None:
        """最後の動く cook_node の手順に、約10秒のクリップを、最終の状態で撮って差し替える（無ければ何もしない）。"""
        pending = self.__dict__.pop("_pending_long_clip", None)
        if not pending or self._screenshot_dir is None or getattr(self, "_long_clips", 0) >= self._LONG_CLIP_MAX:
            return
        try:
            import screen_capture as sc
        except ImportError:
            return
        target = next((e for e in self.step_screenshots if e.get("step") == pending["step"] and e.get("tool") == "cook_node"), None)
        if target is None:
            return
        plan, log_path = pending["plan"], self._screenshot_dir / "capture.log"

        def _capture():
            self._restore_final_display()  # 途中の cook で切り替えた表示を、最終の末端ノードへ戻す
            self._long_clips = getattr(self, "_long_clips", 0) + 1
            sc._log(f"final long clip: {plan['frames']} frames step {plan['step']} at {plan['fps']}fps (about {plan['seconds']}s)", log_path)
            return sc.capture_viewport_clip(
                self._screenshot_dir, f"step_{pending['step']:03d}_clip", frame_count=plan["frames"], fps=plan["fps"],
                width=sc.LONG_CLIP_WIDTH, height=sc.LONG_CLIP_HEIGHT, log_path=log_path,
                frame_path=self.sandbox_path, start_frame=plan["start"], frame_step=plan["step"],
            )

        started = time.monotonic()
        try:
            frames, fps = _run_in_main_thread(_capture)
        except Exception:  # noqa: BLE001 -- 撮れなくても、短いクリップのまま続ける
            return
        if frames:
            target["viewport_clip_frames"] = [str(p) for p in frames]
            target["viewport_clip_fps"] = fps
        self._record_timing("final_long_clip", 0.0, time.monotonic() - started)

    def _capture_cook_clip(self, sc, step_index: int, log_path) -> tuple[list, int]:
        """cook_node の手順のクリップ。動くシーンは約10秒（動画で、動く様子を再生する）。動かないシーンは撮らない（静止画のまま）。
        動くか判定できないとき、約10秒のクリップが上限に達したときは、従来の短いクリップ（16コマ）にする。"""
        base = f"step_{step_index:03d}_clip"
        plan = None
        animated = None
        try:
            start, end = sc.playback_range()
            plan = sc.plan_clip(start, end)
            animated = sc.scene_is_animated(self.sandbox_path, start, end, log_path)
        except Exception as exc:  # noqa: BLE001 -- 判定に失敗しても、従来どおりの短いクリップは撮る
            sc._log(f"clip planning failed: {exc!r}", log_path)
        if plan is not None and animated is False:
            sc._log("clip skipped: the displayed geometry does not change over the playback range", log_path)
            return [], 0
        if animated is None:
            # 判定できないときの短いクリップは、映すものがあるときだけ（エラーのクックで、空のグリッドを16コマ撮っていた）
            probe = getattr(sc, "_displayed_bounds", None)
            if probe is not None and probe(self.sandbox_path, log_path) is None:
                sc._log("clip skipped: nothing is displayed to film", log_path)
                return [], 0
        if plan is not None and animated and self._DEFER_LONG_CLIP and getattr(self, "_long_clips", 0) < self._LONG_CLIP_MAX:
            # 約10秒のクリップは、組み立ての途中（まだ形が変わる）では撮らず、最後の1本だけを、最終の状態で撮る
            # （2026-11-17）。実機の記録では、cook_node の直後のクリップ撮影が、次のツール呼び出しの所要時間として、
            # 約100秒に見えていた（シミュレーションの全範囲を再生するため）。途中の cook は、従来の短いクリップにする。
            self._pending_long_clip = {"step": step_index, "plan": plan}
            return sc.capture_viewport_clip(self._screenshot_dir, base, log_path=log_path, frame_path=self.sandbox_path)
        if plan is not None and animated and getattr(self, "_long_clips", 0) < self._LONG_CLIP_MAX:
            self._long_clips = getattr(self, "_long_clips", 0) + 1
            sc._log(f"long clip: {plan['frames']} frames step {plan['step']} at {plan['fps']}fps (about {plan['seconds']}s)", log_path)
            frames, fps = sc.capture_viewport_clip(
                self._screenshot_dir, base, frame_count=plan["frames"], fps=plan["fps"],
                width=sc.LONG_CLIP_WIDTH, height=sc.LONG_CLIP_HEIGHT, log_path=log_path,
                frame_path=self.sandbox_path, start_frame=plan["start"], frame_step=plan["step"],
            )
            if frames:
                return frames, fps
        return sc.capture_viewport_clip(self._screenshot_dir, base, log_path=log_path, frame_path=self.sandbox_path)

    # ── ガイド・動画の元になる記録: 目的（purpose）・値の種類（kind）・メニューの表示名（menu_labels） ──────────
    # 2026-11-17: 手順の記録に、目的と、メニュー・チェックボックスの値の言い換えに要る情報が無く、ガイド・動画は、数字のまま
    # 「Run Over を 2 にする」と出していた。生成時（ノードが手元にあるとき）に、guide_mode.parm_value_info で取って、記録に入れる。
    _RECORD_VALUE_CHARS = 300   # 記録（changes）に残す値の長さ（コード以外）。ガイドの parms は、従来どおり 60 文字・前の値 40 文字
    _RECORD_CODE_CHARS = 4000   # コードの値は、全文に近く残す（動画の「コードの全文」用）
    _PURPOSE_CHARS = 60

    @staticmethod
    def _parm_snapshot(node) -> dict:
        out = {}
        try:
            for p in node.parms():
                try:
                    out[p.name()] = p.evalAsString()
                except Exception:  # noqa: BLE001
                    continue
        except Exception:  # noqa: BLE001
            pass
        return out

    def _apply_preset(self, node, parm, before: dict) -> list[str] | None:
        """プリセットのメニューのスクリプトを動かす（pressButton）。変わった欄の名前の一覧を返す。動かせなければ None。"""
        try:
            parm.pressButton()
        except Exception:  # noqa: BLE001 -- 動かせなければ、値を入れただけ（これまでどおり）
            return None
        after = self._parm_snapshot(node)
        return [name for name, value in after.items() if before.get(name) != value and name != parm.name()]

    @staticmethod
    def _menu_info(parm) -> dict:
        """パラメータのテンプレートから、値の言い換えの情報（guide_mode.parm_value_info）。取れなければ {}。"""
        try:
            import guide_mode

            return guide_mode.parm_value_info(parm.parmTemplate())
        except Exception:  # noqa: BLE001 -- 取れなくても、生成は止めない
            return {}

    def _purpose_for(self, tool_name: str, tool_input: dict, node_name: str, node_type: str, node_path: str, node_label: str = "") -> str:
        """手順の目的（短い1文）。モデルが purpose に書いたものを優先し、無ければ、同じノードの前の目的、レッスン設計の段取り（roadmap）の順。"""
        remembered = self.__dict__.setdefault("_node_purposes", {})
        text = " ".join(str(tool_input.get("purpose") or "").split())[: self._PURPOSE_CHARS]
        if tool_name == "connect_nodes":
            node_name = self._leaf(tool_input.get("to_node"))  # 接続は、つなぎ先ノードの目的を使う（node_path も、つなぎ先のもの）
        if text:
            if node_path and tool_name == "create_node":
                remembered[node_path] = text
            return text
        if node_path and node_path in remembered:
            return remembered[node_path]
        squash = lambda t: re.sub(r"[\s_\-]+", "", (t or "").lower())  # noqa: E731
        needle = {squash(node_name), squash((node_type or "").split("::")[0]), squash(node_label)} - {""}
        for hint_node, does in self.__dict__.get("purpose_hints", []):
            key = squash(hint_node)
            if key and any(n in key or key in n for n in needle if len(n) >= 3):
                return " ".join(does.split())[: self._PURPOSE_CHARS]
        return ""

    def _changes_record(self, node, changes: list[dict], where: dict[str, str]) -> list[dict]:
        """動画・ガイドが読む changes: label / name / tab / old / new / code / kind（toggle・menu・other）/ menu_labels。
        メニューは、動画が「番号 → 表示名」で引くので、トークンで持つメニューの値は、番号に直す（元の値は old_raw / new_raw に残す）。"""
        out = []
        for c in changes:
            info = c.get("menu_info") or {}
            kind = info.get("kind") or "other"
            labels = list(info.get("labels") or []) if kind == "menu" else []
            old, new = str(c.get("old") if c.get("old") is not None else ""), str(c.get("new") if c.get("new") is not None else "")
            code = bool(c.get("code"))
            limit = self._RECORD_CODE_CHARS if code else self._RECORD_VALUE_CHARS
            row = {"old_raw": old[:limit], "new_raw": new[:limit]}  # 元の値も、同じ長さで切る（長いコードが、記録に二重に入らないように）
            if kind == "menu":
                items = list(info.get("items") or [])
                # メニューの値は、番号で持つ（トークンで渡された値・読み出された値も、番号に直す）
                old = str(items.index(old)) if old in items and not old.isdigit() else old
                new = str(items.index(new)) if new in items and not new.isdigit() else new
            out.append({
                "label": c.get("label") or c.get("name"), "name": c.get("name"),
                "tab": " › ".join(where.get(c.get("name"), "").split(" > ")) if where.get(c.get("name")) else "",
                "old": old[:limit], "new": new[:limit], "code": code, "kind": kind, "menu_labels": labels,
                "truncated": len(new) > limit or len(old) > limit, **row,
            })
        return out

    def _step_guide(self, tool_name: str, tool_input: dict, focus_path: str | None, changes: list[dict] | None,
                    connections: list[dict] | None = None) -> dict:
        """
        案内モード（guide_mode.py）用の、手順の構造データ。操作するノード（名前・タイプ・表示名）、
        つなぐ元と先、変えるパラメータ（名前・表示名・前後の値・Parm パネルでの場所）。
        取れなければ空の dict（案内は、操作文からの読み取りに切り替わる）。
        """
        guide: dict = {}
        try:
            if tool_name == "connect_nodes":
                guide["from"] = self._leaf(tool_input.get("from_node"))
                guide["to"] = self._leaf(tool_input.get("to_node"))
                guide["input"] = tool_input.get("input_name") or int(tool_input.get("input_index", 0) or 0)  # 省く手順の判定（trial_pruning）で使う
                if connections and len(connections) > 1:
                    guide["connections"] = [{"from": c["from"], "to": c["to"], "input": c.get("input", 0)} for c in connections][:12]
                    guide["connections_total"] = len(connections)  # 記録は12本まで。それより多いときに、画面が「ほか○本」と言えるように
        except Exception:  # noqa: BLE001 -- つなぎ先が取れなくても、生成は止めない
            return guide
        try:
            node = self._hou.node(focus_path) if focus_path else None
            if node is not None:
                node_type = node.type()
                guide.update({
                    "node": node.name(), "node_path": self._rel(node),
                    "node_type": node_type.name(), "node_label": node_type.description(),
                })
                try:  # どの種類のネットワークの中で Tab に出るか（SOP の中では、DOP のノードは出ない。2026-11-26）
                    guide["node_category"] = node_type.category().name()
                except Exception:  # noqa: BLE001
                    pass
                purpose = self._purpose_for(tool_name, tool_input, node.name(), node_type.name(), self._rel(node), node_type.description())
                if purpose:
                    guide["purpose"] = purpose
            elif tool_name == "delete_node":
                guide["node"] = self._leaf(tool_input.get("node"))
            if changes and node is not None:
                rows: list = []
                self._walk_parm_templates(node.parmTemplateGroup().entries(), (), rows)
                where = {template.name(): " > ".join(folders) for folders, template in rows}
                guide["parms"] = [
                    {
                        "name": c["name"], "label": c["label"], "old": str(c.get("old") or "")[:40],
                        "new": "（コード。手順書を見る）" if c.get("code") else str(c["new"])[:60],
                        "where": where.get(c["name"], ""),
                        **self._guide_value_info(c),
                    }
                    for c in changes
                ]
            return guide
        except Exception:  # noqa: BLE001 -- 案内データが取れなくても、生成は止めない（取れた分だけ返す）
            return guide

    @staticmethod
    def _guide_value_info(change: dict) -> dict:
        """ガイドの parms に足す、値の種類とメニューの表示名（guide_view が "_info" を読んで、「Detail (only once) にする」と言う）。"""
        info = change.get("menu_info") or {}
        if not info:
            return {}
        return {"kind": info.get("kind", "other"), "menu_labels": list(info.get("labels") or []), "_info": info}

    def _parm_where(self, node) -> dict[str, str]:
        """{パラメータ名: Parm パネルの場所（タブ > フォルダ）}。"""
        rows: list = []
        self._walk_parm_templates(node.parmTemplateGroup().entries(), (), rows)
        return {template.name(): " > ".join(folders) for folders, template in rows}

    def _step_instruction(self, tool_name: str, tool_input: dict, tool_result: str, focus_path: str | None,
                          changes: list[dict] | None, connections: list[dict] | None = None) -> str:
        """
        このステップで学習者が行う操作を、1〜2文の短い日本語にする。動画のスライド左側の
        文章になる。以前はツールの結果文（「接続しました: A[out:0] → B[in:0]」）をそのまま出して
        いたため、見ても何をすればよいか分からなかった（2026-10-04）。
        """
        node = self._leaf(focus_path) or self._leaf(tool_input.get("node"))
        if tool_name == "create_node":
            name = self._leaf(focus_path) or tool_input.get("name") or tool_input.get("node_type", "")
            try:
                ntype = self._hou.node(focus_path).type()
                desc, tname = ntype.description(), ntype.name()
            except Exception:  # noqa: BLE001
                desc, tname = tool_input.get("node_type", ""), tool_input.get("node_type", "")
            if not tool_input.get("parent"):
                return f"Object レベルに「{desc}」ノードを作り、名前を {name} にする。この中で作業する"
            return f"「{desc}」ノード（{tname}）を作り、名前を {name} にする"
        if tool_name == "connect_nodes" and connections and len(connections) > 1:
            shown = "、".join(f"{c['from']} → {c['to']}" for c in connections[:6])
            more = f" ほか{len(connections) - 6}本" if len(connections) > 6 else ""
            return f"{len(connections)}本のノードをつなぐ: {shown}{more}"
        if tool_name == "connect_nodes":
            src, dst = self._leaf(tool_input.get("from_node")), self._leaf(tool_input.get("to_node"))
            idx = int(tool_input.get("input_index", 0) or 0)
            if tool_input.get("input_name"):
                return f"{src} の出力を、{dst} の「{tool_input['input_name']}」入力につなぐ"
            if idx > 0:
                return f"{src} の出力を、{dst} の{idx + 1}番目の入力につなぐ"
            return f"{src} の出力を、{dst} の入力につなぐ"
        if tool_name == "set_parameter" and changes:
            if len(changes) == 1 and changes[0].get("code"):
                return f"{node} の「{changes[0]['label']}」欄に、次のコードを入力する"
            shown = "、".join(f"{c['label']} を {c['new']}" for c in changes[:3])
            more = f" ほか{len(changes) - 3}件" if len(changes) > 3 else ""
            return f"{node} のパラメータを設定: {shown}{more}"
        if tool_name == "cook_node":
            if "[エラー]" in tool_result:
                return f"{node} を評価（cook）するとエラーが出る。内容を読んで原因を直す"
            return f"{node} を評価（cook）して、エラーが出ないことを確認する"
        if tool_name == "delete_node":
            return f"不要になった {self._leaf(tool_input.get('node'))} を削除する"
        return tool_result

    def _capture_step_screenshot(self, tool_name: str, tool_input: dict, tool_result: str) -> None:
        """
        ツール呼び出し成功直後にビューポート/ネットワークエディタ（set_parameterでは
        パラメータカード）を撮影する（ベストエフォート）。動画生成側で各手順のノード操作を
        個別に見せられるようにするための per-step キャプチャ。

        動画側は Markdown の「### N.」というClaude自身が後から書いた"要約"ステップ番号と、
        この実行単位のステップ番号が全く別物であることを前提に、各ステップの
        "result" テキストを直接そのスライドの説明文として使う（要約番号と実行番号を
        突き合わせようとすると、実機テストで無関係な画面が表示される不具合が確認された）。
        2026-10-04: その "result" を、ツールの結果文ではなく「学習者が行う操作」の短い文章
        （_step_instruction）にした。元のツール結果は "tool_result" に残す。

        同じノードへの連続した set_parameter は1ステップ（1枚のパラメータカード）に
        まとめる。以前は7個のパラメータを設定すると7枚の似たスライドになっていた。
        screen_capture のimport失敗・撮影失敗のいずれでもチュートリアル生成
        そのものは止めない。
        """
        if self._screenshot_dir is None:
            return
        try:
            import screen_capture
        except ImportError:
            return

        def _capture():
            log_path = self._screenshot_dir / "capture.log"
            focus_path = self._step_focus_path(tool_name, tool_input, tool_result)
            container_path = self._step_network_path(tool_name, tool_input, focus_path)

            # ---- 連続する set_parameter / connect_nodes を同じステップにまとめる ----
            changes: list[dict] | None = None
            connections: list[dict] | None = None
            replace_last = False
            step_index = len(self.step_screenshots) + 1
            if tool_name == "connect_nodes":
                # 「ノードをつなぐ」が12回続くと、同じ見出し・3秒のスライドが12枚になった（2026-11-06）。同じネットワークで
                # 連続した接続は1ステップにまとめる（最後の状態の画像1枚）。
                pair = {
                    "from": self._leaf(tool_input.get("from_node")), "to": self._leaf(tool_input.get("to_node")),
                    "input": tool_input.get("input_name") or int(tool_input.get("input_index", 0) or 0),
                }
                cgroup = self._connect_group
                if (
                    cgroup is not None and cgroup["container"] == container_path
                    and self.step_screenshots and self.step_screenshots[-1].get("step") == cgroup["step"]
                ):
                    if pair not in cgroup["pairs"]:
                        cgroup["pairs"].append(pair)
                    step_index = cgroup["step"]
                    replace_last = True
                else:
                    self._connect_group = cgroup = {"step": step_index, "container": container_path, "pairs": [pair]}
                connections = cgroup["pairs"]
            else:
                self._connect_group = None
            change = self._last_parm_change if tool_name == "set_parameter" else None
            if change is not None:
                group = self._param_group
                if (
                    group is not None and group["node"] == change["node_path"]
                    and self.step_screenshots and self.step_screenshots[-1].get("step") == group["step"]
                ):
                    for existing in group["changes"]:
                        if existing["name"] == change["name"]:
                            existing["new"] = change["new"]  # 同じ欄を2回設定したら最新値（旧値は最初のまま）
                            break
                    else:
                        group["changes"].append(change)
                    step_index = group["step"]
                    replace_last = True
                else:
                    self._param_group = group = {"node": change["node_path"], "changes": [change], "step": step_index}
                changes = group["changes"]
            else:
                self._param_group = None

            viewport_path = self._screenshot_dir / f"step_{step_index:03d}_viewport.png"
            network_path = self._screenshot_dir / f"step_{step_index:03d}_network.png"
            # Capture the viewport BEFORE switching pane tabs: flipbook()
            # renders internally regardless of which tab is visually active
            # in a shared pane group, but focus_network_on() below now
            # calls setIsCurrentTab() to bring NetworkEditor to the front
            # (needed for its own capture to show the right content) --
            # doing that first would risk Scene View no longer being the
            # visible tab if the two share a pane group.
            self._prepare_viewport(tool_name, focus_path)
            got_viewport = screen_capture.capture_viewport(viewport_path, log_path=log_path, frame_path=self.sandbox_path, skip_if_empty=True)

            # cook_node re-evaluates the graph, which for simulation nodes
            # (pyro, fire, cloth, particles) plays out over time -- a short
            # multi-frame clip shows that far better than one still frame.
            # Scoped to cook_node only, and kept small/low-res, so this
            # doesn't blow up per-video weight/cost across the whole run.
            clip_frames: list = []
            clip_fps = 0
            if tool_name == "cook_node":
                clip_frames, clip_fps = self._capture_cook_clip(screen_capture, step_index, log_path)

            network_kind = "network"
            network_video = None  # 動画用の、読める大きさの図（実画面が小さいときの代わり）
            if changes:
                # set_parameter: どのパラメータをいくつからいくつに変えたかを見せるカード。
                try:
                    node = self._hou.node(change["node_path"])
                    changed = {c["name"] for c in changes}
                    others = [
                        (p.name(), (self._safe_eval(p)[:24] or "?"))
                        for p in node.parms()
                        if not p.isAtDefault() and p.name() not in changed and p.tuple().name() not in changed
                        and "\n" not in self._safe_eval(p)
                    ][:5]
                    # 実際のパラメータ画面を撮れれば、それに変更点の一覧を添える。撮れなければ従来のカード。
                    method = screen_capture.capture_parameter_screen(
                        network_path, change["node_path"], container_path, node.name(), node.type().description(),
                        changes, others, log_path=log_path,
                    )
                    got_network = bool(method)
                    network_kind = "parameter"
                except Exception as exc:  # noqa: BLE001
                    screen_capture._log(f"parameter card failed: {exc!r}", log_path)
                    got_network = False
            else:
                # ネットワーク画面は「実際に作業しているネットワーク」を映す。以前は常に
                # サンドボックス直下を撮っていたため、作業の実体がgeoノードの中にある
                # 場合（システムプロンプトがそう指示している）、geoの箱1個しか映らなかった。
                screen_capture.focus_network_on(container_path, log_path=log_path)
                got_network = screen_capture.capture_network_editor(
                    network_path,
                    log_path=log_path,
                    container_path=container_path,
                    focus_path=focus_path,
                    callout=tool_result,
                )
                # 実画面を撮れたときは、動画のために、読める大きさで描いた図も 1 枚作る（2026-11-22）。実画面は、ノードが小さく、動画では名前が
                # 読めなかった。Guide・手順書は、これまでどおり実画面を使い、動画だけが、この図を使う（video_factory_bridge.manifest_entries）。
                # 2026-12-01: できるかぎり実際のノード画面を使う（実証実験の要望）。実画面を、ノードのある範囲に切り詰めて使い、
                # 切り詰めても広がりすぎて小さいときだけ、描いた図にする。
                try:
                    if got_network and screen_capture.read_capture_meta(network_path).get("kind") != "node_diagram":
                        video_path = self._screenshot_dir / f"step_{step_index:03d}_network_video.png"
                        if screen_capture.crop_network_for_video(network_path, video_path, log_path=log_path):
                            network_video = str(video_path)
                        elif screen_capture.render_network_diagram(
                            video_path, container_path, focus_path, tool_result, log_path=log_path
                        ):
                            network_video = str(video_path)
                except Exception as exc:  # noqa: BLE001 -- 動画用の追加の図が作れなくても、手順の記録は残す（実画面で代用される）
                    screen_capture._log(f"video diagram failed: {exc!r}", log_path)
            entry = {
                "step": step_index,
                "tool": tool_name,
                "result": self._step_instruction(tool_name, tool_input, tool_result, focus_path, changes, connections),
                "tool_result": tool_result,
                "viewport": str(viewport_path) if got_viewport else None,
                "network": str(network_path) if got_network else None,
                "network_kind": network_kind,
                "network_video": network_video,
                "viewport_clip_frames": [str(p) for p in clip_frames],
                "viewport_clip_fps": clip_fps,
                "guide": self._step_guide(tool_name, tool_input, focus_path, changes, connections),
            }
            entry["purpose"] = str((entry["guide"] or {}).get("purpose") or "")
            if changes and tool_name == "set_parameter":
                try:
                    where_map = self._parm_where(self._hou.node(change["node_path"]))
                    entry["changes"] = self._changes_record(None, changes, where_map)
                except Exception:  # noqa: BLE001 -- 記録できなくても、手順は残す
                    pass
            if replace_last:
                self.step_screenshots[-1] = entry
            else:
                self.step_screenshots.append(entry)

        try:
            _run_in_main_thread(_capture)
        except Exception:  # noqa: BLE001 -- best-effort, never raise
            pass

    # ── 各ツール実装 ────────────────────────────────────────────────────────────

    def _tool_create_node(self, args: dict) -> str:
        parent = self._resolve(args["parent"]) if args.get("parent") else self._sandbox
        name = args.get("name") or None
        if name and not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
            return f"ノード名が不正です（英数字とアンダースコアのみ）: {name}"
        try:
            node = parent.createNode(args["node_type"], name)
        except Exception as exc:
            return (
                f"ノード作成失敗（タイプ名 '{args['node_type']}' が不正な可能性）: {exc}\n"
                "list_available_node_types で正確なタイプ名を確認してください。"
            )
        node.moveToGoodPosition()
        message = f"作成しました: {self._rel(node)}（タイプ: {node.type().name()}）"
        hidden = self._tab_hidden_note(node.type())
        if hidden:
            message += f"\n注意: {hidden}。delete_node で消して、作り直してください"
        if node.type().name() == "dopnet":
            try:
                auto = [c for c in node.children() if c.type().name() == "output"]
            except Exception:  # noqa: BLE001
                auto = []
            if auto:
                message += (f"\n注意: DOP ネットワークの中に、{auto[0].name()}（Output DOP。表示フラグ付き）が自動で置かれました。"
                            f"最後のノード（ソルバー）を、connect_nodes で {self._rel(auto[0])} の入力 0 につないでください"
                            "（つながないと、シミュレーションは空です）")
        return message

    def _tool_set_parameter(self, args: dict) -> str:
        node = self._resolve(args["node"])
        parm_name = args["parm"]

        self._last_parm_change = None
        if args.get("ramp"):
            return self._set_parameter_ramp(node, parm_name, args)
        if args.get("expression") is not None or args.get("keyframes"):
            return self._set_parameter_animation(node, parm_name, args)
        if "value" not in args:
            return "value、expression、keyframes のいずれかを指定してください"
        value = args["value"]
        parm = node.parm(parm_name)
        if parm is not None and self._is_ramp_parm(parm):
            # value を渡すとランプが「点1個」に潰れるのに「ok」と返っていた（2026-10-05に実機で発見）。
            return (
                f"'{parm_name}' はランプパラメータです。value では設定できません。"
                f"ramp 引数でポイントを渡してください（現在: {self._ramp_summary(parm)}）。"
                "例: ramp=[{\"pos\":0,\"value\":1},{\"pos\":1,\"value\":0}]"
            )
        if parm is not None:
            old_value = self._safe_eval(parm)
            menu_info = self._menu_info(parm)
            before = self._parm_snapshot(node) if menu_info.get("preset") else {}
            parm.set(self._coerce_scalar(parm, value))
            applied = self._apply_preset(node, parm, before) if menu_info.get("preset") else None
            self._last_parm_change = {
                "node_path": node.path(), "name": parm_name, "label": self._parm_label(parm),
                "old": old_value, "new": str(value), "code": self._is_code_parm(parm, value),
                "menu_info": menu_info,
            }
            if applied is not None:
                # プリセットのメニュー（Pyro Source の Initialize など）: set() だけでは、ほかの欄が変わらない（見本が、プリセットを
                # 適用しないまま作られていた）。画面で選んだときと同じく、スクリプトを動かす（A21）
                return (f"{self._rel(node)}.{parm_name} = {value}（プリセットのメニュー。画面で選んだときと同じく適用しました。"
                        f"変わった欄: {', '.join(applied[:12]) or 'なし'}。メニューの表示は先頭に戻ります）")
            return f"{self._rel(node)}.{parm_name} = {value}"

        tuple_parm = node.parmTuple(parm_name)
        if tuple_parm is not None:
            components = str(value).split()
            if len(components) != len(tuple_parm):
                return (
                    f"タプル {parm_name} は {len(tuple_parm)} 成分です。"
                    f"空白区切りで {len(tuple_parm)} 個の値を渡してください（受領: {value}）"
                )
            old_value = " ".join(self._safe_eval(p) for p in tuple_parm)
            tuple_parm.set(tuple(float(c) for c in components))
            try:
                tuple_label = tuple_parm.parmTemplate().label() or parm_name
            except Exception:  # noqa: BLE001
                tuple_label = parm_name
            self._last_parm_change = {
                "node_path": node.path(), "name": parm_name, "label": tuple_label,
                "old": old_value, "new": " ".join(components), "code": False,
                "menu_info": {},
            }
            return f"{self._rel(node)}.{parm_name} = ({', '.join(components)})"

        return self._parm_not_found(node, parm_name)

    def _set_parameter_animation(self, node, parm_name: str, args: dict) -> str:
        """
        数値パラメータに式（expression）またはキーフレーム（keyframes）を設定する（2026-10-05追加）。
        以前は set_parameter が固定値しか設定できず、「sin($F*0.2)*3」のような式を渡すと
        「numeric parm to a non-numeric value」で失敗し、アニメーションを一切作れなかった。
        設定後に数フレームを評価して値の変化を返す（モデルが「本当に動くか」を確認できる）。
        """
        hou = self._hou
        parm = node.parm(parm_name)
        if parm is None:
            tuple_parm = node.parmTuple(parm_name)
            if tuple_parm is not None:
                names = ", ".join(p.name() for p in tuple_parm)
                return f"{parm_name} はタプルです。式・キーフレームは成分ごとに設定してください（{names}）"
            return self._parm_not_found(node, parm_name)

        old_value = self._safe_eval(parm)
        expression = args.get("expression")
        keyframes = args.get("keyframes")
        if expression is not None:
            parm.deleteAllKeyframes()
            parm.setExpression(str(expression), hou.exprLanguage.Hscript)
            shown = f"= {expression}"
            summary = f"式 {expression}"
        else:
            interp = {"bezier": "bezier()", "linear": "linear()", "constant": "constant()", "ease": "ease()"}.get(
                str(args.get("interpolation") or "bezier"), "bezier()"
            )
            parm.deleteAllKeyframes()
            ordered = sorted(keyframes, key=lambda k: float(k["frame"]))
            for item in ordered:
                key = hou.Keyframe()
                key.setFrame(float(item["frame"]))
                key.setValue(float(item["value"]))
                key.setExpression(interp, hou.exprLanguage.Hscript)
                parm.setKeyframe(key)
            shown = "キーフレーム " + ", ".join(f"F{float(k['frame']):g}={float(k['value']):g}" for k in ordered)
            summary = f"{len(ordered)}個のキーフレーム（{args.get('interpolation') or 'bezier'}）"

        start = float(ordered[0]["frame"]) if expression is None else float(hou.frame())
        end = float(ordered[-1]["frame"]) if expression is None else start + 24
        samples = []
        for frame in (start, (start + end) / 2, end):
            try:
                samples.append(f"F{frame:g}={parm.evalAtFrame(frame):.4g}")
            except Exception as exc:  # noqa: BLE001
                return f"{self._rel(node)}.{parm_name} に{summary}を設定しましたが、評価でエラー: {exc}"
        # 不正な式（未知の関数・括弧の不整合など）は評価値が黙って0になり、例外にならず
        # node.errors() にだけ出る。0を「正常な値」と誤解させないため、ここで拾って返す。
        try:
            node.cook(force=True)
        except Exception:  # noqa: BLE001
            pass
        problems = [e for e in node.errors() if "expression" in e.lower() or parm_name in e]
        if problems:
            return (
                f"{self._rel(node)}.{parm_name} に{summary}を設定しましたが、式にエラーがあります: "
                f"{' / '.join(problems)}。式を直して設定し直してください（Hscriptの関数: sin, cos, fit, rand, noise など）"
            )
        self._last_parm_change = {
            "node_path": node.path(), "name": parm_name, "label": self._parm_label(parm),
            "old": old_value, "new": shown, "code": False,
        }
        return f"{self._rel(node)}.{parm_name} に{summary}を設定（{', '.join(samples)}）"

    def _is_ramp_parm(self, parm) -> bool:
        try:
            return parm.parmTemplate().type() == self._hou.parmTemplateType.Ramp
        except Exception:  # noqa: BLE001
            return False

    @staticmethod
    def _ramp_summary(parm) -> str:
        try:
            ramp = parm.eval()
            parts = []
            for key, value in zip(ramp.keys(), ramp.values()):
                if isinstance(value, (tuple, list)):
                    shown = "(" + ",".join(f"{c:.2g}" for c in value) + ")"
                else:
                    shown = f"{value:.4g}"
                parts.append(f"{key:.3g}→{shown}")
            return f"{len(parts)}点 " + ", ".join(parts)
        except Exception:  # noqa: BLE001
            return "?"

    def _set_parameter_ramp(self, node, parm_name: str, args: dict) -> str:
        """ランプ（グラデーション・カーブ）パラメータを、ポイントの配列で設定する（2026-10-05追加）。"""
        hou = self._hou
        parm = node.parm(parm_name)
        if parm is None or not self._is_ramp_parm(parm):
            ramps = [p.name() for p in node.parms() if self._is_ramp_parm(p)]
            hint = f"このノードのランプパラメータ: {', '.join(ramps)}" if ramps else "このノードにランプパラメータはありません"
            return f"'{parm_name}' はランプパラメータではありません。{hint}"
        is_color = parm.parmTemplate().parmType() == hou.rampParmType.Color
        basis_map = {
            "linear": hou.rampBasis.Linear, "bezier": hou.rampBasis.Bezier,
            "constant": hou.rampBasis.Constant, "ease": hou.rampBasis.MonotoneCubic,
        }
        basis = basis_map.get(str(args.get("interpolation") or "linear"), hou.rampBasis.Linear)
        points = sorted(args["ramp"], key=lambda p: float(p["pos"]))
        if len(points) < 2:
            return "ランプは2点以上のポイントが必要です"
        keys, values = [], []
        for point in points:
            keys.append(float(point["pos"]))
            value = point["value"]
            if is_color:
                comps = value.split() if isinstance(value, str) else value
                if not isinstance(comps, (list, tuple)) or len(comps) != 3:
                    return f"'{parm_name}' はカラーランプです。value は [r,g,b] の3成分で渡してください"
                values.append(tuple(float(c) for c in comps))
            else:
                if isinstance(value, (list, tuple)):
                    return f"'{parm_name}' は数値ランプです。value は数値で渡してください"
                values.append(float(value))
        old_value = self._ramp_summary(parm)
        parm.set(hou.Ramp((basis,) * len(keys), tuple(keys), tuple(values)))
        new_value = self._ramp_summary(parm)
        self._last_parm_change = {
            "node_path": node.path(), "name": parm_name, "label": self._parm_label(parm),
            "old": old_value, "new": new_value, "code": False,
        }
        return f"{self._rel(node)}.{parm_name} = ランプ {new_value}"

    @staticmethod
    def _port_names(node, kind: str) -> list[str]:
        try:
            return list(node.inputNames() if kind == "in" else node.outputNames())
        except Exception:  # noqa: BLE001
            return []

    @staticmethod
    def _port_label(names: list[str], index: int) -> str:
        """入出力名の表示。input1 / source のような名前に意味が無いものは出さない。"""
        if index < len(names) and names[index] and not re.fullmatch(r"(input|source|output)\d*", names[index]):
            return f" {names[index]}"
        return ""

    def _port_index(self, names: list[str], wanted: str, label: str, node) -> int:
        if wanted in names:
            return names.index(wanted)
        listing = ", ".join(f"{i}:{n}" for i, n in enumerate(names)) or "（名前を取得できません。番号で指定してください）"
        raise ValueError(f"{label}名 '{wanted}' が見つかりません。{node.name()} の{label}: {listing}")

    def _tool_inspect_geometry(self, args: dict) -> str:
        """frame が指定されたら、そのフレームの状態を調べて、元のフレームへ戻す。"""
        frame = args.get("frame")
        if frame is None:
            return self._inspect_geometry_now(args)
        try:
            frame_value = float(frame)
        except (TypeError, ValueError):
            return f"frame は数値で指定してください（受領: {frame}）"
        if not (-1000 <= frame_value <= 100000):
            return f"frame が範囲外です（受領: {frame}）"
        hou = self._hou
        original = hou.frame()
        try:
            hou.setFrame(frame_value)
            text = self._inspect_geometry_now(args)
        finally:
            hou.setFrame(original)
        return f"（フレーム {frame_value:g} の状態。調べたあと元のフレームへ戻しました）\n" + text

    def _inspect_geometry_now(self, args: dict) -> str:
        """cook後の「中身」を数値で返す（2026-10-05追加）。cookの成功だけでは、点が0個・一定値の画像・
        属性の付け忘れなどに気づけなかった。SOP / COP(Copernicus) / LOP に対応。"""
        node = self._resolve(args["node"])
        category = node.type().category().name()
        try:
            node.cook(force=False)
        except Exception:  # noqa: BLE001
            pass
        lines = [f"ノード: {self._rel(node)}（タイプ: {node.type().name()} / カテゴリ: {category}）"]
        lines += [f"  [エラー] {e}" for e in node.errors()]
        if category == "Sop":
            lines += self._inspect_sop(node)
        elif category == "Cop":
            lines += self._inspect_cop(node)
        elif category == "Lop":
            lines += self._inspect_lop(node)
        else:
            lines.append(f"このカテゴリ（{category}）の中身の検査には未対応です（Sop / Cop / Lop に対応）")
        return "\n".join(lines)

    _INSPECT_STAT_LIMIT = 200_000

    @staticmethod
    def _fmt_num(value) -> str:
        if isinstance(value, float):
            return f"{value:.4g}"
        return str(value)

    def _inspect_sop(self, node) -> list[str]:
        import itertools
        from collections import Counter

        hou = self._hou
        geo = node.geometry()
        if geo is None:
            return ["ジオメトリがありません（このノードは何も出力していません）"]
        n_points = geo.intrinsicValue("pointcount")
        n_prims = geo.intrinsicValue("primitivecount")
        n_verts = geo.intrinsicValue("vertexcount")
        lines = [f"点: {n_points} / プリミティブ: {n_prims} / 頂点: {n_verts}"]
        if n_points == 0 and n_prims == 0:
            lines.append("※ ジオメトリが空です（点もプリミティブも0個）。入力の接続・パラメータ・グループ指定を確認してください")
            return lines
        try:
            box = geo.boundingBox()
            size, center = box.sizevec(), box.center()
            lines.append(
                f"バウンディングボックス: サイズ ({size[0]:.4g}, {size[1]:.4g}, {size[2]:.4g}) / "
                f"中心 ({center[0]:.4g}, {center[1]:.4g}, {center[2]:.4g})"
            )
        except Exception:  # noqa: BLE001
            pass
        if n_prims:
            sample = list(itertools.islice(geo.iterPrims(), 20000))
            kinds = Counter(p.type().name() for p in sample)
            note = f"（先頭{len(sample)}件で集計）" if n_prims > len(sample) else ""
            lines.append("プリミティブの種類: " + ", ".join(f"{k} {v}" for k, v in kinds.most_common(6)) + note)

        def describe(attrib, values_fn, count) -> str:
            data_type = attrib.dataType()
            type_name = str(data_type).split(".")[-1].lower()
            size = attrib.size()
            label = f"{attrib.name()}({type_name}{size if size > 1 else ''})"
            if data_type not in (hou.attribData.Float, hou.attribData.Int) or values_fn is None or count == 0:
                return label
            if count * size > self._INSPECT_STAT_LIMIT:
                return label + "[多数のため統計は省略]"
            try:
                values = values_fn(attrib.name())
            except Exception:  # noqa: BLE001
                return label
            if not values:
                return label
            if size == 1:
                return f"{label}[{self._fmt_num(min(values))}〜{self._fmt_num(max(values))}, 平均{sum(values) / len(values):.4g}]"
            comps = [values[i::size] for i in range(min(size, 3))]
            spans = " ".join(f"[{self._fmt_num(min(c))},{self._fmt_num(max(c))}]" for c in comps)
            return f"{label}{spans}"

        for title, attribs, fn, count in (
            ("ポイント属性", geo.pointAttribs(), geo.pointFloatAttribValues, n_points),
            ("プリミティブ属性", geo.primAttribs(), geo.primFloatAttribValues, n_prims),
            ("頂点属性", geo.vertexAttribs(), None, n_verts),
        ):
            shown = []
            for attrib in list(attribs)[:25]:
                if attrib.name() == "P":
                    continue
                fn_for = fn
                if fn is not None and attrib.dataType() == hou.attribData.Int:
                    fn_for = geo.pointIntAttribValues if title == "ポイント属性" else geo.primIntAttribValues
                shown.append(describe(attrib, fn_for, count))
            if shown:
                lines.append(f"{title}: " + ", ".join(shown))
        detail = []
        for attrib in list(geo.globalAttribs())[:12]:
            try:
                value = str(geo.attribValue(attrib.name()))
            except Exception:  # noqa: BLE001
                value = "?"
            detail.append(f"{attrib.name()}={value[:40]}")
        if detail:
            lines.append("ディテール属性: " + ", ".join(detail))
        groups = [g.name() for g in geo.pointGroups()][:10] + [g.name() for g in geo.primGroups()][:10]
        if groups:
            lines.append("グループ: " + ", ".join(groups))
        names = {a.name() for a in geo.pointAttribs()}
        if {"opacity", "scale_0", "rot_0", "f_dc_0"} <= names:
            lines.append("※ 3DGS属性を持つポイントです（GSplatのデータ）。表示・レンダーには bakegsplat での変換が必要です")
        elif "GS_Alpha" in names:
            lines.append("※ bakegsplat 済みのGSplatです（orient / scale / Cd / GS_Alpha）")
        return lines

    def _inspect_cop(self, node) -> list[str]:
        try:
            layer = node.layer()
        except Exception as exc:  # noqa: BLE001
            return [f"レイヤーを取得できませんでした: {exc}"]
        if layer is None:
            return ["レイヤーがありません（このCOPノードは画像を出力していません）"]
        lines = []
        try:
            res = layer.bufferResolution()
            storage = str(layer.storageType()).split(".")[-1]
            lines.append(f"解像度: {res[0]}x{res[1]} / チャンネル数: {layer.channelCount()} / 型: {storage}")
        except Exception:  # noqa: BLE001
            pass
        try:
            lines.append(
                f"値の範囲: 最小 {layer.computeMin()} / 最大 {layer.computeMax()} / 平均 {layer.computeAverage()}"
            )
        except Exception:  # noqa: BLE001
            pass
        try:
            if layer.isConstant():
                lines.append("※ 画像は一定値です（全ピクセルが同じ）。入力の接続やパラメータを確認してください")
        except Exception:  # noqa: BLE001
            pass
        return lines or ["画像の情報を取得できませんでした"]

    def _inspect_lop(self, node) -> list[str]:
        import itertools
        from collections import Counter

        try:
            stage = node.stage()
        except Exception as exc:  # noqa: BLE001
            return [f"ステージを取得できませんでした: {exc}"]
        if stage is None:
            return ["ステージがありません"]
        prims = [(str(p.GetPath()), p.GetTypeName()) for p in itertools.islice(stage.Traverse(), 2000)]
        prims = [p for p in prims if p[0] != "/HoudiniLayerInfo"]
        if not prims:
            return ["ステージにプリムがありません（空です）"]
        kinds = Counter(kind or "（型なし）" for _, kind in prims)
        lines = [f"プリム: {len(prims)}件 / 種類: " + ", ".join(f"{k} {v}" for k, v in kinds.most_common(8))]
        lines += [f"  {path}  [{kind or '型なし'}]" for path, kind in prims[:30]]
        if len(prims) > 30:
            lines.append(f"  …ほか{len(prims) - 30}件")
        return lines

    def _cook_top_static(self, node) -> str:
        """
        TOPノードは cook() しても作業項目が生成されず、実際には何もしていないのに「cook成功」に
        見えていた（2026-10-05に実機で発見）。作業項目を「生成」して数を返す。ただし作業の「実行」
        （pythonscriptの実行・ファイル出力・プロセス起動）は副作用があり、サンドボックスの
        ノードパス制限では防げないため行わない。
        """
        generate_error = None
        try:
            node.generateStaticWorkItems(block=True)
        except Exception as exc:  # noqa: BLE001
            generate_error = repr(exc)
        chain, seen, stack = [], set(), [node]
        while stack:
            current = stack.pop()
            if current.path() in seen:
                continue
            seen.add(current.path())
            chain.append(current)
            stack.extend(i for i in current.inputs() if i is not None)
        counts = []
        total = 0
        for current in reversed(chain):
            try:
                pdg_node = current.getPDGNode()
                n_items = len(pdg_node.workItems) if pdg_node is not None else 0
            except Exception:  # noqa: BLE001
                n_items = 0
            total += n_items
            counts.append(f"  {self._rel(current)}: 作業項目 {n_items}件")
        errors = list(node.errors())
        warnings = list(node.warnings())
        if generate_error and not errors:
            errors = [f"作業項目の生成で例外: {generate_error}"]
        header = f"TOP の作業項目を生成: {self._rel(node)}（生成のみ。作業の実行はしていません）"
        lines = [header] + counts
        lines.append(
            "  ※ 実行（ファイル出力・プロセス起動）は行いません。partition / wait 系の作業項目は実行時に"
            "決まるため0件になることがあります"
        )
        if total == 0 and not errors:
            lines.append("  ※ 作業項目が0件です。上流にジェネレーター（wedge, genericgenerator, filepattern 等）があるか確認してください")
        lines += [f"  [エラー] {e}" for e in errors]
        lines += [f"  [警告] {w}" for w in warnings]
        if not errors:
            lines[0] = f"cook 成功（TOPは作業項目の生成まで）: {self._rel(node)}（エラーなし）"
        return "\n".join(lines)

    @staticmethod
    def _safe_eval(parm) -> str:
        """パラメータの現在値を、表示用の短い文字列にする（取れなければ空）。"""
        try:
            v = parm.eval()
            if isinstance(v, float):
                return f"{v:.6g}"
            return str(v)
        except Exception:  # noqa: BLE001
            return ""

    @staticmethod
    def _parm_label(parm) -> str:
        """Houdiniの画面に出る表示名（例: "Size X"、"Divisions Z"）。"""
        try:
            base = parm.parmTemplate().label() or parm.name()
            if len(parm.tuple()) > 1:
                index = parm.componentIndex()
                base += " " + ("XYZW"[index] if index < 4 else str(index + 1))
            return base
        except Exception:  # noqa: BLE001
            return parm.name()

    @staticmethod
    def _is_code_parm(parm, value) -> bool:
        """VEX等のコード欄（複数行の文字列、または snippet 系）かどうか。"""
        return "\n" in str(value) or parm.name() in ("snippet", "python", "code")

    @staticmethod
    def _coerce_scalar(parm, value):
        """パラメータのテンプレート型に合わせて値を変換する。"""
        try:
            import hou
            data_type = parm.parmTemplate().dataType()
            if data_type == hou.parmData.Int:
                return int(float(value))
            if data_type == hou.parmData.Float:
                return float(value)
            return str(value)
        except Exception:
            return value  # 型情報が取れない場合はそのまま渡す（hou 側で変換）

    def _tool_connect_nodes(self, args: dict) -> str:
        src = self._resolve(args["from_node"])
        dst = self._resolve(args["to_node"])
        input_index = int(args.get("input_index", 0))
        output_index = int(args.get("output_index", 0))
        in_names = self._port_names(dst, "in")
        out_names = self._port_names(src, "out")
        if args.get("input_name"):
            input_index = self._port_index(in_names, str(args["input_name"]), "入力", dst)
        if args.get("output_name"):
            output_index = self._port_index(out_names, str(args["output_name"]), "出力", src)
        dst.setInput(input_index, src, output_index)
        self._auto_layout(dst.parent())  # 接続のたびに整列（交差・重なりを減らす）
        # 接続先が末端（出力先が無いノード）なら、それがこのグラフの「今の結果」なので
        # ビューポートに映す（_show_in_viewport参照）。
        if not dst.outputs():
            self._display_candidate_path = dst.path()
            self._show_in_viewport(dst)
        # 入出力名も返す。番号だけの接続は、意図と違う入力（例: pos のつもりで type）へつないでも
        # cook が通ってしまうため、何につないだかをモデルが見て気づけるようにする。
        return (
            f"接続しました: {self._rel(src)}[out:{output_index}{self._port_label(out_names, output_index)}] → "
            f"{self._rel(dst)}[in:{input_index}{self._port_label(in_names, input_index)}]"
        )

    def _simulation_type_hint(self, node) -> str | None:
        """
        pyro/fire/クロス/パーティクル/流体/剛体等のシミュレーション系ノードなら、
        一致した _SIMULATION_TYPE_HINTS の文字列を返す（そうでなければNone）。
        単一フレームのcookでは時間発展する挙動を検証できないため複数フレーム評価する。
        2026-09-20追加: 以前はbool（一致したかどうか）だけを返していたが、動画生成の
        クリップ撮影が「なぜ発生した/しなかったか」を後から追いにくいという指摘が
        あったため、判定根拠（どのヒント文字列に一致したか）自体を呼び出し元
        （_tool_cook_nodeのsim_note）へ伝えられるようにした。
        """
        type_name = node.type().name().lower()
        for hint in self._SIMULATION_TYPE_HINTS:
            if hint in type_name:
                return hint
        return None

    def _cook_simulation_frames(self, node) -> tuple[int, str | None]:
        """
        現在のグローバルフレームから _SIM_COOK_FRAME_COUNT フレーム分、順番に
        フレームを進めながらcookする（シミュレーションは前のフレームの結果に
        依存するため、途中のフレームを飛ばさず1フレームずつ進める必要がある）。
        呼び出し前のフレームは必ず復元する（ユーザーの作業状態を変えないため）。
        戻り値: (実際に評価したフレーム数, 最後に発生した例外のrepr文字列。無ければNone)。
        例外を投げたフレームがあってもnode.errors()に反映されるとは限らないため
        （_tool_cook_node参照）、握りつぶさず呼び出し元へ伝える。
        """
        hou = self._hou
        original_frame = hou.frame()
        evaluated = 0
        last_exception: str | None = None
        try:
            start = int(original_frame)
            for f in range(start, start + self._SIM_COOK_FRAME_COUNT):
                hou.setFrame(f)
                try:
                    node.cook(force=True)
                except Exception as exc:
                    last_exception = repr(exc)
                evaluated += 1
        finally:
            hou.setFrame(original_frame)
        return evaluated, last_exception

    def _tool_cook_node(self, args: dict) -> str:
        node = self._resolve(args["node"])
        try:
            is_top = node.type().category().name() == "Top"
        except Exception:  # noqa: BLE001 -- カテゴリが取れないノードは通常のcookへ
            is_top = False
        if is_top:
            return self._cook_top_static(node)
        sim_hint = self._simulation_type_hint(node)
        is_sim = sim_hint is not None
        frames_evaluated = 0
        cook_exception: str | None = None
        if is_sim:
            frames_evaluated, cook_exception = self._cook_simulation_frames(node)
        else:
            try:
                node.cook(force=True)
            except Exception as exc:
                cook_exception = repr(exc)  # 詳細は下のガードで扱う（errors()が空の場合の保険）
            # 式・キーフレームで時間とともに変わるノード（アニメーション）は、1フレームだけでは
            # 動きの途中で出るエラーを見逃すため、シミュレーションと同様に複数フレーム評価する。
            try:
                if not cook_exception and node.isTimeDependent():
                    frames_evaluated, cook_exception = self._cook_simulation_frames(node)
                    sim_hint, is_sim = "time-dependent", True
            except Exception:  # noqa: BLE001
                pass
        errors = list(node.errors())
        warnings = list(node.warnings())
        if cook_exception and not errors:
            # node.cook()の失敗は通常node.errors()にも反映されるが、稀にerrors()が
            # 空のまま例外だけが飛ぶケースがあり得る。その場合に例外を握りつぶして
            # 「cook成功（エラー・警告なし）」と誤報しないよう、合成のエラー行として
            # 追加する（2026-09-20、リファクタリング時に発見）。
            errors = [f"cook()が例外を送出しました（このノードのerrors()には反映されていません）: {cook_exception}"]
        if is_sim and sim_hint == "time-dependent":
            sim_note = f"（時間とともに変化するノードなので{frames_evaluated}フレーム分evaluateして確認しました）"
        elif is_sim:
            sim_note = (
                f"（シミュレーションノード「{sim_hint}」と判定したため{frames_evaluated}"
                f"フレーム分evaluateして確認しました）"
            )
        else:
            sim_note = ""
        if not errors:
            # cookしたノードの結果を動画のビューポート素材（cook_node回は動画側が
            # ビューポート画像を優先する）に映すため、表示を一時的にこのノードへ切り替える。
            # finish_tutorial 直前に末端ノードへ戻す（_restore_final_display）。
            self._show_in_viewport(node)
        if not errors and not warnings:
            return f"cook 成功: {self._rel(node)}（エラー・警告なし）{sim_note}"
        lines = [f"cook 結果: {self._rel(node)}{sim_note}"]
        for e in errors:
            lines.append(f"  [エラー] {e}")
        for w in warnings:
            lines.append(f"  [警告] {w}")
        return "\n".join(lines)

    def _tool_list_available_node_types(self, args: dict) -> str:
        category_map = {
            "sop": "sopNodeTypeCategory",
            "object": "objNodeTypeCategory",
            "obj": "objNodeTypeCategory",
            "dop": "dopNodeTypeCategory",
            "vop": "vopNodeTypeCategory",
            "cop2": "cop2NodeTypeCategory",  # 旧COP（copnet ではなく cop2net の中身）
            # Copernicus（H20.5以降の新COP）。`copnet` で作れるのはこちら。以前はこの一覧が
            # 無く、「cop2」で旧COPの名前（Copernicusに存在しない `noise` 等）を返していた。
            "cop": "copNodeTypeCategory",
            "top": "topNodeTypeCategory",
            "lop": "lopNodeTypeCategory",
            "chop": "chopNodeTypeCategory",
        }
        cat_key = args["category"].lower()
        getter_name = category_map.get(cat_key)
        if getter_name is None:
            return f"未知のカテゴリです: {args['category']}（Sop/Object/Dop/Vop/Cop/Cop2/Top/Lop/Chop。copnet の中身は Cop）"
        category = getattr(self._hou, getter_name)()

        keyword = (args.get("filter") or "").lower()
        matches = []
        for type_name, node_type in category.nodeTypes().items():
            desc = node_type.description()
            if keyword and keyword not in type_name.lower() and keyword not in desc.lower():
                continue
            matches.append(f"{type_name}  —  {desc}")
        if not matches:
            return f"'{args.get('filter', '')}' に一致するノードタイプがありません"
        matches.sort()
        shown = matches[:40]
        suffix = f"\n（他 {len(matches) - 40} 件省略。filter で絞り込んでください）" if len(matches) > 40 else ""
        return "\n".join(shown) + suffix

    def _tool_get_node_info(self, args: dict) -> str:
        node = self._resolve(args["node"])
        lines = [f"ノード: {self._rel(node)}（タイプ: {node.type().name()}）"]

        changed = [
            f"  {p.name()} = {p.eval()}"
            for p in node.parms() if not p.isAtDefault()
        ]
        lines.append("デフォルトから変更されたパラメータ:")
        lines.extend(changed[:30] or ["  （なし）"])

        in_names = self._port_names(node, "in")
        connected = list(node.inputs())
        inputs = []
        for i in range(min(max(len(in_names), len(connected)), 16)):
            name = f' "{in_names[i]}"' if i < len(in_names) and in_names[i] else ""
            inp = connected[i] if i < len(connected) else None
            inputs.append(f"  in[{i}]{name} ← {self._rel(inp)}" if inp else f"  in[{i}]{name} ← （未接続）")
        lines.append("入力接続（番号と名前。connect_nodes は input_name でも指定できる）:")
        lines.extend(inputs or ["  （入力なし）"])
        out_names = self._port_names(node, "out")
        if len(out_names) > 1:
            lines.append("出力: " + ", ".join(f"out[{i}] {n}" for i, n in enumerate(out_names[:16])))

        errors = list(node.errors())
        warnings = list(node.warnings())
        if errors or warnings:
            lines.append("エラー/警告:")
            lines.extend(f"  [エラー] {e}" for e in errors)
            lines.extend(f"  [警告] {w}" for w in warnings)

        parm_names = ", ".join(p.name() for p in node.parms()[:60])
        lines.append(f"利用可能なパラメータ名（先頭60件）: {parm_names}")
        return "\n".join(lines)

    # ── get_parm_schema / try_parameter / validate_network（2026-10-31） ─────────────

    _SCHEMA_DEFAULT_LIMIT = 40
    _SCHEMA_MAX_LIMIT = 100
    _SCHEMA_SKIPPED_TYPES = frozenset({"Label", "Separator", "Button"})
    _TRY_MIN_VALUES = 2
    _TRY_MAX_VALUES = 5

    @staticmethod
    def _template_type_name(template) -> str:
        """parmTemplate().type() の名前（"Float" / "Folder" など）。取れなければ空。"""
        try:
            kind = template.type()
            return str(kind.name()) if hasattr(kind, "name") else str(kind).split(".")[-1]
        except Exception:  # noqa: BLE001
            return ""

    def _walk_parm_templates(self, templates, folders: tuple, rows: list) -> None:
        """フォルダ（Parm パネルのタブ・折りたたみ）をたどり、(置き場所, テンプレート) を平らに集める。"""
        for template in templates:
            type_name = self._template_type_name(template)
            if type_name in ("Folder", "FolderSet"):
                label = ""
                if type_name == "Folder":
                    try:
                        label = (template.label() or "").strip()
                    except Exception:  # noqa: BLE001
                        label = ""
                inner = folders + ((label,) if label else ())
                try:
                    self._walk_parm_templates(template.parmTemplates(), inner, rows)
                except Exception:  # noqa: BLE001
                    pass
                continue
            if type_name in self._SCHEMA_SKIPPED_TYPES:
                continue
            try:
                if template.isHidden():
                    continue
            except Exception:  # noqa: BLE001
                pass
            rows.append((folders, template))

    @staticmethod
    def _fmt_value(value) -> str:
        if isinstance(value, float):
            return f"{value:.6g}"
        if isinstance(value, (tuple, list)):
            if len(value) == 1:  # hou の defaultValue() は、1成分でもタプルで返る
                return HoudiniToolExecutor._fmt_value(value[0])
            return "(" + ", ".join(HoudiniToolExecutor._fmt_value(v) for v in value) + ")"
        text = str(value)
        return text if len(text) <= 60 else text[:57] + "..."

    def _format_parm_schema(self, node, folders: tuple, template) -> str:
        type_name = self._template_type_name(template)
        kind = {"Float": "float", "Int": "int", "String": "string", "Toggle": "toggle", "Menu": "menu",
                "Ramp": "ramp", "Data": "data"}.get(type_name, type_name.lower() or "?")
        try:
            components = int(template.numComponents())
        except Exception:  # noqa: BLE001
            components = 1
        if components > 1:
            kind += str(components)
        name = template.name()
        try:
            label = template.label() or name
        except Exception:  # noqa: BLE001
            label = name
        parts = [f"{name}  『{label}』 {kind}"]
        if folders:
            parts.append("場所: " + " > ".join(folders))
        try:
            parts.append("既定 " + self._fmt_value(template.defaultValue()))
        except Exception:  # noqa: BLE001
            pass
        if type_name in ("Float", "Int"):
            try:
                parts.append(f"範囲 {self._fmt_value(template.minValue())}〜{self._fmt_value(template.maxValue())}")
            except Exception:  # noqa: BLE001
                pass
        try:
            items, labels = list(template.menuItems()), list(template.menuLabels())
            if items and len(items) <= 30:
                shown = ", ".join(f"{i}={lab}" if lab and lab != str(i) else f"{i}" for i, lab in zip(items, labels or items))
                parts.append("選択肢 " + shown)
        except Exception:  # noqa: BLE001
            pass
        try:
            if type_name == "Ramp":
                parts.append("設定は set_parameter の ramp 引数")
            else:
                tup = node.parmTuple(name)
                members = list(tup) if tup is not None else ([node.parm(name)] if node.parm(name) is not None else [])
                if members:
                    values = [self._safe_eval(p) for p in members]
                    parts.append("現在 " + (values[0] if len(values) == 1 else "(" + ", ".join(values) + ")"))
        except Exception:  # noqa: BLE001
            pass
        return "  " + " / ".join(parts)

    @staticmethod
    def _similar_parm_names(node, wanted: str, limit: int = 8) -> list[str]:
        """wanted に近いパラメータ名（部分一致と、つづりの近さ）。名前の当て推量が外れたとき、1回で正しい名前に辿り着けるようにする
        （実機の記録では、source_volume1 などの名前を探して get_parm_schema を連続で呼び、反復を消費していた）。"""
        try:
            names = [p.name() for p in node.parms()]
        except Exception:  # noqa: BLE001
            return []
        key = (wanted or "").strip().lower()
        if not key:
            return []
        picked = [n for n in names if key in n.lower() or (len(n) >= 3 and n.lower() in key)]
        lowered = {n.lower(): n for n in names}
        for close in difflib.get_close_matches(key, list(lowered), n=limit, cutoff=0.55):
            if lowered[close] not in picked:
                picked.append(lowered[close])
        return picked[:limit]

    def _parm_not_found(self, node, parm_name: str) -> str:
        """パラメータ名が無いときの返答。近い名前を先に出す（全件ではなく、先頭40件だけ見せても、当てにならないため）。"""
        available = ", ".join(p.name() for p in node.parms()[:40])
        near = self._similar_parm_names(node, parm_name)
        hint = f"近い名前: {', '.join(near)}。" if near else ""
        return f"パラメータ '{parm_name}' が見つかりません。{hint}利用可能なパラメータ（先頭40件）: {available}"

    def _near_hint(self, node, wanted: str) -> str:
        near = self._similar_parm_names(node, wanted)
        return f"。近い名前: {', '.join(near)}" if near else ""

    def _tool_get_parm_schema(self, args: dict) -> str:
        node = self._resolve(args["node"])
        keyword = (args.get("filter") or "").strip().lower()
        try:
            limit = max(1, min(self._SCHEMA_MAX_LIMIT, int(args.get("limit") or self._SCHEMA_DEFAULT_LIMIT)))
        except (TypeError, ValueError):
            limit = self._SCHEMA_DEFAULT_LIMIT
        rows: list = []
        self._walk_parm_templates(node.parmTemplateGroup().entries(), (), rows)
        total = len(rows)
        if keyword:
            def hit(template) -> bool:
                try:
                    return keyword in template.name().lower() or keyword in (template.label() or "").lower()
                except Exception:  # noqa: BLE001
                    return False
            rows = [r for r in rows if hit(r[1])]
        head = f"ノード: {self._rel(node)}（タイプ: {node.type().name()}）"
        if not rows:
            if keyword:
                return head + f"\n'{args.get('filter')}' に一致するパラメータがありません（全 {total} 件）{self._near_hint(node, keyword)}"
            return head + "\nパラメータがありません"
        scope = f"（'{args.get('filter')}' に一致 {len(rows)} 件 / 全 {total} 件）" if keyword else f"（全 {total} 件）"
        lines = [head, f"パラメータの仕様{scope}:"]
        lines += [self._format_parm_schema(node, folders, template) for folders, template in rows[:limit]]
        if len(rows) > limit:
            lines.append(f"（他 {len(rows) - limit} 件省略。filter で絞り込んでください）")
        return "\n".join(lines)

    def _observe_summary(self, node) -> str:
        """try_parameter の1行ぶんの観測: cook して、エラー、または SOP の点数・プリミティブ数・サイズ。"""
        cook_error = ""
        try:
            node.cook(force=True)
        except Exception as exc:  # noqa: BLE001
            cook_error = repr(exc)
        errors = list(node.errors())
        if errors or cook_error:
            return "エラー: " + " / ".join(errors or [cook_error])[:160]
        if node.type().category().name() != "Sop":
            return "cook 成功（エラーなし）"
        geo = node.geometry()
        if geo is None:
            return "ジオメトリなし"
        text = f"点 {geo.intrinsicValue('pointcount')} / プリミティブ {geo.intrinsicValue('primitivecount')}"
        try:
            size = geo.boundingBox().sizevec()
            text += f" / サイズ ({size[0]:.4g}, {size[1]:.4g}, {size[2]:.4g})"
        except Exception:  # noqa: BLE001
            pass
        return text

    def _raw_value(self, parm):
        """元へ戻すための値。文字列は、展開前の値（$HIP/… のまま）。展開後の値で戻すと、パスの書き方が変わってしまう。"""
        try:
            if parm.parmTemplate().dataType() == self._hou.parmData.String:
                return parm.unexpandedString()
        except Exception:  # noqa: BLE001 -- 取れなければ評価値
            pass
        return parm.eval()

    def _tool_try_parameter(self, args: dict) -> str:
        node = self._resolve(args["node"])
        parm_name = args["parm"]
        values = args.get("values")
        if not isinstance(values, list) or not (self._TRY_MIN_VALUES <= len(values) <= self._TRY_MAX_VALUES):
            return f"values は {self._TRY_MIN_VALUES}〜{self._TRY_MAX_VALUES} 個の配列で渡してください（例: [10, 100, 1000]）"
        observe = self._resolve(args["observe"]) if args.get("observe") else node
        for target in (node, observe):
            hint = self._simulation_type_hint(target)
            if hint:
                return (
                    f"{self._rel(target)} はシミュレーション系（{hint}）で、値ごとの cook が重いため try_parameter は使えません。"
                    "set_parameter で値を変え、cook_node で確かめる実験を1回だけ行ってください"
                )
        parm = node.parm(parm_name)
        tuple_parm = None if parm is not None else node.parmTuple(parm_name)
        if parm is None and tuple_parm is None:
            return self._parm_not_found(node, parm_name)
        targets = list(tuple_parm) if tuple_parm is not None else [parm]
        if parm is not None and self._is_ramp_parm(parm):
            return f"'{parm_name}' はランプです。try_parameter では扱えません（set_parameter の ramp 引数で設定してください）"
        if any(p.keyframes() for p in targets):
            return f"'{parm_name}' には式かキーフレームが付いているため、元の値に戻せません。try_parameter は使えません"

        original = tuple(self._raw_value(p) for p in targets) if tuple_parm is not None else self._raw_value(parm)
        lines = []
        try:
            for value in values:
                if tuple_parm is not None:
                    parts = str(value).split()
                    if len(parts) != len(tuple_parm):
                        lines.append(
                            f"  値={value} → エラー: {parm_name} は {len(tuple_parm)} 成分です。"
                            f"空白区切りで {len(tuple_parm)} 個渡してください"
                        )
                        continue
                    tuple_parm.set(tuple(float(c) for c in parts))
                else:
                    parm.set(self._coerce_scalar(parm, value))
                lines.append(f"  値={value} → {self._observe_summary(observe)}")
        finally:
            # どの途中の失敗でも、必ず元の値へ戻す（実験で本体の組み立てを壊さない）
            try:
                if tuple_parm is not None:
                    tuple_parm.set(original)
                else:
                    parm.set(original)
                observe.cook(force=True)
            except Exception:  # noqa: BLE001
                pass
        header = (
            f"try_parameter: {self._rel(node)}.{parm_name}（結果を見たノード: {self._rel(observe)} / "
            f"元の値 {self._fmt_value(original)}。実験のあと元の値へ戻しました）"
        )
        return "\n".join([header] + lines)

    def _is_inside_locked_asset(self, node) -> bool:
        """ロックされたデジタルアセット（HeightField Erode・Vellum Solver など）の内部のノードか。
        内部のノードは、アセットの部品で、単独で cook すると、前提の入力が無くてエラーになり、GPU（OpenCL）のメモリも使い切る
        （2026-11-23 の実機: COP の HeightField Erode の内部を cook して「The OpenCL device has run out of memory」。
        hython 22.0.506 で再現: サンドボックスの 207 ノードのうち、ユーザーが作ったのは 5 個で、残りの 202 個が内部）。"""
        try:
            return bool(node.isInsideLockedHDA())
        except Exception:  # noqa: BLE001 -- この API が無い版・偽物のノードでは、親をたどって確かめる
            pass
        try:
            parent = node.parent()
            for _ in range(64):  # 深さの上限（循環などで止まらなくならないため）
                if parent is None:
                    return False
                if self._is_locked_asset(parent):
                    return True
                parent = parent.parent()
        except Exception:  # noqa: BLE001
            return False
        return False

    def _tool_validate_network(self, args: dict) -> str:
        root = self._hou.node(self.sandbox_path)
        all_children = list(root.allSubChildren())
        # アセットの内部は、cook も、エラー・警告の報告もしない（ユーザーが直せない場所で、cook が重く、GPU のメモリも使う）。
        # アセットそのもの（ユーザーが作ったノード）のエラー・警告は、これまでどおり報告する（内部の失敗は、多くの場合、アセットのエラーとして出る）。
        children = [node for node in all_children if not self._is_inside_locked_asset(node)]
        inner_count = len(all_children) - len(children)
        if not children:
            return "検証NG: サンドボックスにノードがありません"
        timings, skipped, budget_used = self._cook_for_validation(children)
        issues: list[str] = []
        for node in children:
            for message in node.errors():
                issues.append(f"[エラー] {self._rel(node)}: {message}")
            for message in node.warnings():
                issues.append(f"[警告] {self._rel(node)}: {message}")
        parents: dict[str, list] = {}
        for node in children:
            parent = node.parent()
            if parent is None or node.type().category().name() != "Sop":
                continue
            # SOPソルバーなど、DOPの中のSOPネットワークは、入力の置き場が末端に見えるので対象外
            if parent.type().category().name() in ("Object", "Sop"):
                parents.setdefault(parent.path(), []).append(node)
        for parent_path, nodes in sorted(parents.items()):
            ends = [n for n in nodes if not n.outputs()]
            if len(ends) >= 2:
                names = ", ".join(self._rel(n) for n in ends)
                where = parent_path[len(self.sandbox_path) + 1:] or parent_path
                issues.append(
                    f"[つなぎ] {where} の中で末端が{len(ends)}個あります（{names}）。"
                    "表示されるのは1つだけです。Merge で1本にまとめるか、不要なノードは delete_node で消してください"
                )
        issues += self._structure_issues(children)
        notes = self._validation_notes(timings, skipped, budget_used)
        if inner_count:
            notes += (
                f"\n  [対象外] ロックされたアセットの内部のノード {inner_count} 個は、cook も検証もしていません"
                "（アセットの部品なので。個別に cook すると、エラーになったり、GPU のメモリを使い切ることがあります）"
            )
        if issues:
            return f"検証NG: {len(issues)} 件\n" + "\n".join(f"  {line}" for line in issues[:30]) + notes
        if skipped:
            # 「エラー・警告なし」と読まれないように、OK とは言わない
            return (
                f"検証未完了: ノード {len(children)} 個のうち {len(skipped)} 個は cook していないため、エラー・警告が無いとは言えません"
                f"（cook 済みのノードにエラー・警告はなく、末端は各ネットワークで1つです）" + notes
            )
        return f"検証OK: ノード {len(children)} 個、エラー・警告なし、末端は各ネットワークで1つです" + notes

    @staticmethod
    def _tab_hidden_note(node_type) -> str:
        """Tab メニューに出ないノードの種類なら、その説明（代わりの種類が分かれば、それも）。出るなら空文字。
        （2026-11-25。実証実験の Pyro の見本が smokeobject・sourcevolume で作られ、学習者が同じノードを作れずに止まった）"""
        try:
            hidden = bool(node_type.hidden())
            deprecated = bool(node_type.deprecated())
        except Exception:  # noqa: BLE001 -- 調べられない種類（偽の hou など）は、出るものとして扱う
            return ""
        if not (hidden or deprecated):
            return ""
        instead = ""
        try:
            new = (node_type.deprecationInfo() or {}).get("new_type") if deprecated else None
            if new is not None:
                instead = f"代わりに {new.name()}（{new.description()}）を使ってください"
        except Exception:  # noqa: BLE001
            instead = ""
        why = "古い（非推奨の）ノードで、" if deprecated else ""
        return (f"{node_type.name()} は、{why}Houdini の Tab メニューに出ません。学習者は、手順書のとおりに作れません。"
                + (instead or "Tab メニューに出るノードで作り直してください"))

    def _display_in_the_middle(self, container) -> str:
        """SOP・COP のネットワーク（geo・copnet など）で、表示フラグが、途中のノード（出力の先があるノード）に付いていれば、その説明。
        （2026-11-25 の品質確認: COP の Pyro で、表示がソース（pyro_sourceshape）に残り、煙のシミュレーションが映らなかった）"""
        try:
            definition = getattr(container.type(), "definition", lambda: None)()
        except Exception:  # noqa: BLE001
            definition = None
        if definition is not None:
            return ""  # デジタルアセット（RBD Bullet Solver・COP の Pyro の部品など）の中は、Houdini 付属の作り。学習者が組むネットワークだけを見る
        try:
            shown = container.displayNode() if hasattr(container, "displayNode") else None
            kids = list(container.children()) if shown is not None else []
        except Exception:  # noqa: BLE001
            return ""
        if shown is None or not kids or shown.type().category().name() not in ("Sop", "Cop"):
            return ""
        try:
            downstream = [o for o in shown.outputs() if o.parent() is not None and o.parent().path() == container.path()]
        except Exception:  # noqa: BLE001
            return ""
        if not downstream:
            return ""
        ends = [k for k in kids if not k.outputs() and k.path() != shown.path()]
        names = "、".join(self._rel(k) for k in ends[:4]) or "最後のノード"
        return (f"[表示] {self._rel(container)}: 表示フラグが、途中のノード {self._rel(shown)} に付いています（この先に {len(downstream)} 本つながっている）。"
                f"結果が映るように、最後のノード（{names}）を cook_node して、表示を移してください")

    def _structure_issues(self, nodes: list) -> list[str]:
        """手順書が足りなくなる作りを見つける（2026-11-25。実証実験の A14）。
          ・Tab メニューに出ない（非推奨の）ノード
          ・DOP ネットワークで、表示フラグの付いた Output DOP（作ると自動で置かれる file_output）に、何もつながっていない
            （シミュレーションが空になる。実証実験の見本の DOP は、11 か所すべてで、ソルバーがつながっていなかった）
          ・DOP ネットワークの末端が複数（ソルバーの出力が、どこにもつながっていない）"""
        issues: list[str] = []
        for node in nodes:
            try:
                node_type = node.type()
            except Exception:  # noqa: BLE001
                continue
            note = self._tab_hidden_note(node_type)
            if note:
                issues.append(f"[Tab に出ない] {self._rel(node)}: {note}（delete_node で消して、作り直す）")
            mid = self._display_in_the_middle(node)
            if mid:
                issues.append(mid)
            if node_type.name() != "dopnet":
                continue
            try:
                kids = list(node.children())
                shown = node.displayNode() if hasattr(node, "displayNode") else None
            except Exception:  # noqa: BLE001
                continue
            if not kids:
                continue
            where = self._rel(node)
            ends = [k for k in kids if not k.outputs()]
            if shown is not None and shown.type().name() == "output" and not any(getattr(shown, "inputs", lambda: [])()):
                feed = [k for k in ends if k.path() != shown.path()]  # hou のノードは、呼ぶたびに別のオブジェクト（is では比べられない）
                names = "、".join(self._rel(k) for k in feed) or "最後のノード（ソルバー）"
                issues.append(
                    f"[シミュレーション] {where}: 表示フラグの付いた {shown.name()}（Output DOP。DOP ネットワークを作ると自動で置かれる）に、"
                    f"何もつながっていません。このままでは、シミュレーションは空です。{names} を connect_nodes で {self._rel(shown)} の入力 0 に"
                    "つないでください（学習者の手順書にも、このつなぐ手順が載ります）"
                )
            elif len(ends) >= 2:
                names = "、".join(self._rel(k) for k in ends)
                issues.append(
                    f"[つなぎ] {where} の中で末端が{len(ends)}個あります（{names}）。表示フラグの付いた 1 つだけが計算されます。"
                    "ソルバーの出力を、Output DOP（file_output）か、表示フラグの付いたノードへつなぐか、不要なノードは delete_node で消してください"
                )
        return issues

    def _cook_for_validation(self, children: list) -> tuple[list[tuple[str, float]], list, float]:
        """
        validate_network の cook。合計 _VALIDATE_COOK_BUDGET_S 秒を超えたら、残りのノードは cook せずに省略する。
        戻り値: ([(ノードの相対パス, cook にかかった秒数), ...], 省略したノードのリスト, 使った合計秒数)。
        ロックされたアセット（Vellum など）の内部ノードまで allSubChildren に入るため、浅い階層（ユーザーが作ったノード）から
        先に cook する。予算が尽きたとき、省略されるのは深い階層（アセットの内部）のほうになる。
        """
        targets = [
            node for node in children
            if node.type().category().name() in ("Sop", "Cop") and self._simulation_type_hint(node) is None
        ]
        targets.sort(key=lambda node: node.path().count("/"))  # 安定ソート: 同じ深さでは、元の順序のまま
        budget = self._VALIDATE_COOK_BUDGET_S
        started = time.monotonic()
        timings: list[tuple[str, float]] = []
        skipped: list = []
        for node in targets:
            if time.monotonic() - started >= budget:
                skipped.append(node)
                continue
            node_started = time.monotonic()
            try:
                node.cook(force=False)
            except Exception:  # noqa: BLE001 -- 失敗は errors() に出る
                pass
            seconds = time.monotonic() - node_started
            timings.append((self._rel(node), seconds))
            if seconds >= self._VALIDATE_SLOW_NOTE_S:
                # 遅い cook は、その場で監査ログに残す（検証全体が終わる前に、どのノードかを辿れるように）
                self._append_audit({"event": "slow_cook", "tool": "validate_network", "node": self._rel(node), "elapsed_s": round(seconds, 2)})
        used = time.monotonic() - started
        slowest = sorted(timings, key=lambda row: row[1], reverse=True)[:self._VALIDATE_LOG_TOP]
        self.__dict__["_step_extra"] = {
            "cook_budget_s": budget,
            "cook_total_s": round(used, 2),
            "cooked": len(timings),
            "cook_seconds": {name: round(seconds, 2) for name, seconds in slowest},
            "cook_skipped": [self._rel(node) for node in skipped],
        }
        return timings, skipped, used

    def _validation_notes(self, timings: list[tuple[str, float]], skipped: list, used: float) -> str:
        """validate_network の結果に足す、cook の時間と省略の説明。何も言うことが無ければ空文字。"""
        lines: list[str] = []
        if skipped:
            names = ", ".join(self._rel(node) for node in skipped[: self._VALIDATE_LIST_MAX])
            more = len(skipped) - self._VALIDATE_LIST_MAX
            tail = f" ほか {more} 個" if more > 0 else ""
            lines.append(
                f"[未検証] cook の合計が上限（{self._VALIDATE_COOK_BUDGET_S:.0f}秒）を超えたため（{used:.0f}秒使用）、"
                f"{len(skipped)} 個のノードは cook していません: {names}{tail}。"
                "これらのエラー・警告は未確認です。必要なら cook_node で個別に確かめてください（重いノードは、先に1つずつ）"
            )
        slow = sorted((row for row in timings if row[1] >= self._VALIDATE_SLOW_NOTE_S), key=lambda row: row[1], reverse=True)
        if slow:
            listed = ", ".join(f"{name} {seconds:.1f}秒" for name, seconds in slow[: self._VALIDATE_LIST_MAX])
            lines.append(f"[cook時間] 1秒以上かかったノード: {listed}")
        return "".join(f"\n  {line}" for line in lines)

    # ── view_viewport / promote_parameter / layout_network / press_button（2026-10-31） ──

    _VIEW_MAX_CALLS = 8
    _VIEW_WIDTH = 960
    _VIEW_HEIGHT = 540
    _PRESS_ALLOWED = frozenset({"execute", "generate", "bake", "build"})
    _PRESS_MAX_CALLS = 10
    _CACHE_MAX_BYTES = 500 * 1024 * 1024
    _PROMOTE_REFUSED_TYPES = frozenset({"Ramp", "Folder", "FolderSet", "Button", "Label", "Separator", "Data"})
    _cache_dir: Path | None = None  # press_button が書いてよい唯一のフォルダ（__init__ で決める。無ければ press_button は使えない）

    @property
    def cache_dir(self) -> Path | None:
        """press_button で書き出してよいフォルダ（システムプロンプトでモデルに伝える）。無ければ None。"""
        return self._cache_dir

    def _tool_view_viewport(self, args: dict) -> str:
        self.last_screenshot_b64 = None
        if self._screenshot_dir is None:
            return "ビューポートを撮影できません（この環境には画像の保存先がありません）。inspect_geometry の数値で確かめてください"
        used = sum(1 for e in self.step_log if e.get("tool") == "view_viewport")
        if used >= self._VIEW_MAX_CALLS:
            return f"view_viewport は1回の生成で{self._VIEW_MAX_CALLS}回までです。以降は inspect_geometry の数値で確かめてください"
        try:
            import screen_capture
        except ImportError:
            return "ビューポートを撮影できません（撮影モジュールが読み込めません）"
        hou = self._hou
        node = self._resolve(args["node"]) if args.get("node") else None
        if node is not None:
            self._show_in_viewport(node)
        original_frame = None
        frame = args.get("frame")
        try:
            if frame is not None:
                original_frame = hou.frame()
                hou.setFrame(float(frame))
            path = self._screenshot_dir / "view_check.png"
            try:
                path.unlink()
            except OSError:
                pass
            ok = screen_capture.capture_viewport(
                path, self._VIEW_WIDTH, self._VIEW_HEIGHT,
                log_path=self._screenshot_dir / "capture.log", frame_path=self.sandbox_path,
            )
        finally:
            if original_frame is not None:
                hou.setFrame(original_frame)
        if not ok:
            return "ビューポートの撮影に失敗しました（ビューポートのペインが無い環境かもしれません）。inspect_geometry の数値で確かめてください"
        try:
            self.last_screenshot_b64 = base64.b64encode(path.read_bytes()).decode("ascii")
        except OSError:
            return "撮影した画像を読み込めませんでした。inspect_geometry の数値で確かめてください"
        where = f"ノード {self._rel(node)}" if node is not None else "今の表示"
        when = f"フレーム {float(frame):g}" if frame is not None else "今のフレーム"
        return f"ビューポートを撮影しました（{where} / {when}）。続く画像で、狙いどおりの見た目かを確かめてください"

    def _tool_promote_parameter(self, args: dict) -> str:
        hou = self._hou
        node = self._resolve(args["node"])
        parm_name = args["parm"]
        dest = self._resolve(args["to"]) if args.get("to") else node.parent()
        if dest is None or not node.path().startswith(dest.path() + "/"):
            return f"昇格先は node の祖先（親・その上のコンテナ）にしてください（node: {self._rel(node)}）"
        parm = node.parm(parm_name)
        source = node.parmTuple(parm_name)
        if source is None and parm is not None:
            source = parm.tuple()
        if source is None:
            return self._parm_not_found(node, parm_name)
        members = list(source)
        template = source.parmTemplate()
        type_name = self._template_type_name(template)
        if type_name in self._PROMOTE_REFUSED_TYPES:
            return f"'{source.name()}' は {type_name} 型で、昇格できません（数値・文字列・トグル・メニューが対象です）"
        if any(p.keyframes() for p in members):
            return f"'{source.name()}' には式かキーフレームが付いているため、昇格できません（先に固定値にしてください）"
        new_name = (args.get("name") or source.name()).strip()
        if dest.parmTuple(new_name) is not None:
            return f"{self._rel(dest)} には '{new_name}' が既にあります。name で別の名前を指定してください"

        values = tuple(self._raw_value(p) for p in members)
        new_template = template.clone()
        new_template.setName(new_name)
        label = (args.get("label") or "").strip()
        if label:
            new_template.setLabel(label)
        group = dest.parmTemplateGroup()
        group.append(new_template)
        dest.setParmTemplateGroup(group)
        promoted = dest.parmTuple(new_name)
        promoted.set(values)  # 今の値を引き継ぐ（式に置き換える前に）

        rel = node.relativePathTo(dest)
        fn = "chs" if type_name == "String" else "ch"
        for member, target in zip(members, list(promoted)):
            member.setExpression(f'{fn}("{rel}/{target.name()}")', hou.exprLanguage.Hscript)
        shown_label = new_template.label() or new_name
        return (
            f"昇格しました: {self._rel(node)}.{source.name()} → {self._rel(dest)}.{new_name}"
            f"（{self._rel(dest)} の Parm パネルの『{shown_label}』。値 {self._fmt_value(values)} を引き継ぎ、"
            f"元は {fn}(\"{rel}/…\") で参照）"
        )

    _AUTO_LAYOUT_MAX_CHILDREN = 60  # これより多いコンテナは、接続のたびの自動整列をしない（遅くなるため）

    def _layout_targets(self, root, recursive: bool) -> list:
        """整列するコンテナの一覧。ロックされたデジタルアセット（pyrosolver など）の中身は、部品なので対象にしない
        （以前は allSubChildren で、アセットの内側の90か所まで整列していた。9秒かかり、書き換えられない場所でエラーにもなり得た）。"""
        if self._is_locked_asset(root):
            return []  # ロックされたアセットそのものを指定されても、中身は書き換えられない
        targets = [root]
        if recursive:
            def walk(node) -> None:
                for child in node.children():
                    if self._is_locked_asset(child):
                        continue
                    if child.children():
                        targets.append(child)
                        walk(child)

            walk(root)
        return targets

    def _auto_layout(self, container) -> None:
        """接続のたびに、そのコンテナを整列する（ノードの重なり・線の交差を、組み立ての途中から減らす）。失敗しても生成は止めない。"""
        if not getattr(self, "_auto_layout_enabled", True) or container is None:
            return
        try:
            if self._is_locked_asset(container) or len(container.children()) > self._AUTO_LAYOUT_MAX_CHILDREN:
                return
            container.layoutChildren()
        except Exception:  # noqa: BLE001
            pass

    @staticmethod
    def _count_overlaps(container) -> int:
        """ノードの四角が重なっている組の数（整列したあとの確認用。取れなければ0）。"""
        try:
            boxes = []
            for node in container.children():
                x, y = node.position()
                w, h = node.size()
                boxes.append((x, y, x + w, y + h))
            count = 0
            for i, a in enumerate(boxes):
                for b in boxes[i + 1:]:
                    if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                        count += 1
            return count
        except Exception:  # noqa: BLE001
            return 0

    @staticmethod
    def components_of(paths: list[str], edges: list[tuple[str, str]]) -> list[list[str]]:
        """つながっているノードのまとまり（無向）。paths の順を保つ。ネットワークボックスの自動分けに使う。"""
        parent = {p: p for p in paths}

        def find(x: str) -> str:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        for a, b in edges:
            if a in parent and b in parent:
                parent[find(a)] = find(b)
        groups: dict[str, list[str]] = {}
        for p in paths:
            groups.setdefault(find(p), []).append(p)
        return list(groups.values())

    def _child_name_of(self, container, ref: str) -> str:
        """ref（ノード名、またはパス）が container の直下のノードを指すなら、その名前。別の親のノードなら ""。
        （以前は、パスの最後の名前だけを使っていたので、別の親にある同名のノードを、取り違えていた）"""
        ref = ref.strip()
        if "/" not in ref:
            return ref
        parent_part, leaf = ref.rstrip("/").rsplit("/", 1)
        container_path = container.path().rstrip("/")
        sandbox = self.sandbox_path.rstrip("/")
        parent_part = parent_part.rstrip("/")
        if parent_part in (container_path, self._rel(container)) or f"{sandbox}/{parent_part}" == container_path:
            return leaf
        return ""

    _BOX_COLORS = ((0.45, 0.62, 0.85), (0.55, 0.78, 0.55), (0.9, 0.7, 0.4), (0.78, 0.55, 0.78), (0.85, 0.55, 0.55))

    def _make_network_boxes(self, container, groups: list[dict] | None) -> int:
        """ノードのまとまり（ネットワークボックス）を作る。groups は [{"label": 名前, "nodes": [コンテナ内のノード名, ...]}]。
        groups が無いときは、つながり合ったまとまりが2つ以上あるときだけ、まとまりごとに作る。作った数を返す。"""
        hou = self._hou
        if not hasattr(container, "createNetworkBox"):
            return 0
        children = {c.name(): c for c in container.children()}
        plan: list[tuple[str, list]] = []
        if groups:
            for group in groups:
                if not isinstance(group, dict):
                    continue
                listed = group.get("nodes")
                if not isinstance(listed, (list, tuple)):
                    continue
                names = [self._child_name_of(container, str(n)) for n in listed]
                members = [children[n] for n in names if n in children]
                if len(members) >= 2:
                    plan.append((str(group.get("label") or "").strip()[:40], members))
        elif len(children) >= 6:
            edges = []
            for child in container.children():
                try:
                    for src in child.inputs():
                        if src is not None:
                            edges.append((src.name(), child.name()))
                except Exception:  # noqa: BLE001
                    continue
            comps = [c for c in self.components_of(list(children), edges) if len(c) >= 2]
            if len(comps) >= 2:
                for comp in comps:
                    plan.append((f"{comp[0]} → {comp[-1]}", [children[n] for n in comp]))
        if not plan:
            return 0
        try:
            for old in list(container.networkBoxes()):
                old.destroy()  # サンドボックスの中は、この生成のもの。作り直して、二重にしない
        except Exception:  # noqa: BLE001
            pass
        made = 0
        for index, (label, members) in enumerate(plan):
            try:
                box = container.createNetworkBox()
                if label:
                    box.setComment(label)
                for member in members:
                    box.addNode(member)
                box.fitAroundContents()
                try:
                    box.setColor(hou.Color(self._BOX_COLORS[index % len(self._BOX_COLORS)]))
                except Exception:  # noqa: BLE001
                    pass
                made += 1
            except Exception:  # noqa: BLE001 -- 1つの失敗で、残りを止めない
                continue
        return made

    def _tool_layout_network(self, args: dict) -> str:
        target = self._resolve(args["node"]) if args.get("node") else self._hou.node(self.sandbox_path)
        containers = self._layout_targets(target, bool(args.get("recursive", True)))
        laid_out = []
        for container in containers:
            if not container.children():
                continue
            try:
                container.layoutChildren()
            except Exception:  # noqa: BLE001 -- 書き換えられない場所（ロックされたアセットなど）があっても、残りは整列する
                continue
            laid_out.append(self._rel(container) if container.path() != self.sandbox_path else "（サンドボックス）")
        if not laid_out:
            return "整列するノードがありません（ロックされたアセットの中は対象外です）"
        boxes = 0
        groups = args.get("groups")
        if isinstance(groups, list) and groups:
            boxes += self._make_network_boxes(target, groups)
        elif args.get("boxes", True):
            for container in containers:
                if container.children():
                    boxes += self._make_network_boxes(container, None)
        overlaps = sum(self._count_overlaps(c) for c in containers if c.children())
        text = f"整列しました: {len(laid_out)} か所（{', '.join(laid_out[:8])}{' ほか' if len(laid_out) > 8 else ''}）"
        if boxes:
            text += f" / ネットワークボックス {boxes} 個"
        if overlaps:
            text += f" / ノードの重なりが {overlaps} 組残っています（名前や位置を確かめてください）"
        return text

    @staticmethod
    def _inside_dir(root: Path, value: str) -> bool:
        """value（ファイルのパス）が root の下にあるか。.. や別名を解決して比べる。"""
        import os

        try:
            base = os.path.normcase(str(root.resolve()))
            target = os.path.normcase(str(Path(value).resolve()))
        except (OSError, ValueError):
            return False
        return target == base or target.startswith(base + os.sep)

    @staticmethod
    def _dir_stats(root: Path) -> tuple[int, int]:
        """(ファイル数, 合計バイト数)。"""
        count = size = 0
        if root.is_dir():
            for path in root.rglob("*"):
                if path.is_file():
                    count += 1
                    try:
                        size += path.stat().st_size
                    except OSError:
                        pass
        return count, size

    def _tool_press_button(self, args: dict) -> str:
        node = self._resolve(args["node"])
        name = args["parm"]
        buttons = [p for p in node.parms() if self._template_type_name(p.parmTemplate()) == "Button"]
        button_names = [p.name() for p in buttons]
        if name not in button_names:
            listing = ", ".join(button_names[:20]) or "（なし）"
            return f"'{name}' はボタンではありません。{self._rel(node)} のボタン: {listing}"
        if name not in self._PRESS_ALLOWED:
            return (
                f"'{name}' は押せません。押せるボタンは {' / '.join(sorted(self._PRESS_ALLOWED))} だけです"
                f"（{self._rel(node)} のボタン: {', '.join(button_names[:20])}）"
            )
        cache = self._cache_dir
        if cache is None:
            return "press_button は、この環境では使えません（書き出し先のフォルダがありません）"
        used = sum(1 for e in self.step_log if e.get("tool") == "press_button")
        if used >= self._PRESS_MAX_CALLS:
            return f"press_button は1回の生成で{self._PRESS_MAX_CALLS}回までです"

        outside = []
        for parm in node.parms():
            template = parm.parmTemplate()
            if self._template_type_name(template) != "String":
                continue
            try:
                is_file = template.stringType() == self._hou.stringParmType.FileReference
            except Exception:  # noqa: BLE001
                is_file = False
            value = str(parm.eval()).strip() if is_file else ""
            if value and not self._inside_dir(cache, value):
                outside.append(f"{parm.name()} = {value}")
        if outside:
            return (
                f"書き出し先が許可されたフォルダの外です。{self._rel(node)} のファイル指定を、"
                f"{cache.as_posix()}/ の下（例: {cache.as_posix()}/name.$F4.bgeo.sc）に変えてから押してください: "
                + " / ".join(outside)
            )

        cache.mkdir(parents=True, exist_ok=True)
        files_before, bytes_before = self._dir_stats(cache)
        self._append_audit({"event": "press_button", "node": node.path(), "parm": name, "cache_dir": str(cache)})
        next(p for p in buttons if p.name() == name).pressButton()
        files_after, bytes_after = self._dir_stats(cache)
        lines = [
            f"ボタンを押しました: {self._rel(node)}.{name}"
            f"（書き出し先 {cache.as_posix()}/ に、ファイルが {files_after - files_before} 個増え、"
            f"{(bytes_after - bytes_before) / 1024:.0f} KB 書き込まれました）"
        ]
        lines += [f"  [エラー] {e}" for e in node.errors()]
        lines += [f"  [警告] {w}" for w in node.warnings()]
        if bytes_after > self._CACHE_MAX_BYTES:
            lines.append(f"  ※ 書き出し先の合計が {self._CACHE_MAX_BYTES // (1024 * 1024)} MB を超えました。範囲やフレーム数を減らしてください")
        return "\n".join(lines)

    def _tool_delete_node(self, args: dict) -> str:
        node = self._resolve(args["node"])
        if node.path() == self.sandbox_path:
            raise SandboxViolation("サンドボックス自体は削除できません")
        rel = self._rel(node)
        node.destroy()
        return f"削除しました: {rel}"

    def _tool_finish_tutorial(self, args: dict) -> str:
        # ここでは即座にfinish_dataを確定しない（下書きとして保持するのみ）。
        # 視覚的自己検証ステップ: この直後にビューポート画像が見せられるので、
        # それを確認したうえでconfirm_tutorialを呼んで初めてfinish_dataが確定する。
        draft = {k: normalize_escaped_newlines(v) if isinstance(v, str) else v for k, v in args.items()}
        self._pending_finish = draft
        self._finish_drafts.append(draft)
        # 品質ゲート（2026-10-20）: レッスン用の項目（考え方・確認ポイント・実験・仕上げ・次のレッスン）が
        # 抜けていれば、書き足させる。最初の2回の提出だけ（無限ループ・予算の浪費を避ける）。
        gap_messages: list[str] = []
        if len(self._finish_drafts) <= 2:
            gap = tutorial_review.finish_gap_message(draft)
            if gap:
                gap_messages.append(gap)
        # 手順書の抜け・題材の達成基準（2026-11-17）。初回の提出だけで、まとめて1回だけ返す（反復と時間を増やしすぎないため）。
        # 抜けが残ったまま提出されても、手順書には、記録から書き出した補足が自動で付く（tutorial_agent.generate）。
        if len(self._finish_drafts) == 1:
            try:
                gaps = tutorial_review.fidelity_gaps(str(draft.get("steps") or ""), self.step_log)
                # 既定は、書き間違い（作られていないノード）だけ書き直させる。抜けは、記録から自動で補足する（速さのため）。
                # 環境変数 RAG_TUTORIAL_STRICT_STEPS=1 なら、抜けも書き直させる（モデルの文章で説明させたいとき。1回分、時間がかかる）。
                strict = os.environ.get("RAG_TUTORIAL_STRICT_STEPS", "").strip().lower() in ("1", "true", "on", "yes")
                fidelity = tutorial_review.fidelity_message(gaps) if strict else tutorial_review.phantom_message(gaps)
                topic = tutorial_review.topic_gap_message(
                    tutorial_review.topic_unmet(getattr(self, "topic", ""), getattr(self, "requirements", ""), self.step_log)
                )
            except Exception:  # noqa: BLE001 -- 点検の失敗で、提出を止めない
                fidelity, topic = "", ""
            gap_messages += [m for m in (fidelity, topic) if m]
        # 手順書が足りなくなる作り（シミュレーションの出力のつなぎ忘れ・Tab に出ないノード）は、確定させない（2026-11-25、A14）。
        # 直す手順が記録に入ると、学習者の手順書にも載る。3 回目の提出までで打ち切る（直せないときに、生成を止めない）
        if len(self._finish_drafts) <= 3:
            try:
                root = self._hou.node(self.sandbox_path)
                nodes = [n for n in root.allSubChildren() if not self._is_inside_locked_asset(n)] if root is not None else []
                structure = self._structure_issues(nodes)
            except Exception:  # noqa: BLE001 -- 点検の失敗で、提出を止めない
                structure = []
            if structure:
                gap_messages.append(
                    "【手順書が足りなくなる作り】学習者が手順書のとおりに作っても、結果が出ない・作れないところがあります。直してください:\n"
                    + "\n".join(f"  {line}" for line in structure[:10])
                )
        if gap_messages:
            return (
                "チュートリアル内容を受け付けましたが、まだ確定していません。\n" + "\n\n".join(gap_messages)
                + "\nこのあとビューポートの画像が送られます。書き足したうえで、もう一度 finish_tutorial を呼んでください。"
            )
        return (
            "チュートリアル内容を受け付けました（まだ確定していません）。"
            "このあとビューポートの画像が送られるので、意図した見た目になっているか確認し、"
            "問題なければ confirm_tutorial(looks_correct=true) を呼んでください。"
            "問題があれば修正してから、もう一度 finish_tutorial を呼び直してください。"
        )

    def best_unconfirmed_draft(self) -> dict | None:
        """
        confirm_tutorial が一度も呼ばれずに生成が打ち切られた場合のフォールバック用。
        finish_tutorial は複数回呼ばれることがある（見た目の自己確認NGで書き直すケースを
        含む）が、実機で最後の呼び出しだけ title="テスト" のようなプレースホルダー的な
        内容になり、そのままconfirm_tutorialを呼ばずに生成が終わってしまう事例を確認した
        （2026-09-13）。最後の下書きを無条件に採用すると、こういうケースでかえって
        以前のまともな下書きより悪い内容を保存してしまうため、全下書きの中から本文量
        （title+overview+steps+pitfalls+next_stepsの合計文字数）が最大のものを選ぶ。
        どの下書きもプレースホルダー水準（_MIN_DRAFT_CONTENT_CHARS未満）しか無ければ
        Noneを返し、呼び出し元（tutorial_agent.py）は従来通りの汎用フォールバックを使う。
        """
        if not self._finish_drafts:
            return None

        def content_length(draft: dict) -> int:
            fields = ("title", "overview", "steps", "pitfalls", "next_steps",
                      "learn", "concepts", "experiments", "polish", "next_lesson",
                      "prerequisites", "use_cases", "roadmap", "tips", "challenge")
            return sum(len(str(draft.get(f, ""))) for f in fields)

        # 文字数が同点の場合はインデックスが大きい（＝より新しい）方を優先する。
        # 書き直しは通常、cookエラーの修正など前の下書きの改善であるため。
        best_index, best = max(
            enumerate(self._finish_drafts),
            key=lambda pair: (content_length(pair[1]), pair[0]),
        )
        return best if content_length(best) >= self._MIN_DRAFT_CONTENT_CHARS else None

    # confirm_tutorial の note が「見えない」ことを述べているかの判定語。
    _PROBLEM_NOTE_RE = re.compile(
        r"見えて(?:い)?(?:ま)?(?:せ)?ん|見えない|見えず|見えにくい|映って(?:い)?(?:ま)?(?:せ)?ん|映らない|"
        r"表示されて(?:い)?(?:ま)?(?:せ)?ん|表示されない|枠のみ|枠だけ|中身は?見え|何も(?:ない|見え|映)|空っぽ|崩れ|"
        # 2026-11-17: 見えてはいるが、題材らしい形になっていない場合。炎の竜巻で、note に「細い柱状で、竜巻らしい広がりは弱い」と書きながら
        # looks_correct=true で確定した。形の不足も、見えない問題と同じく、直してから確定する。
        r"らしくな|らしさ.{0,6}(?:弱|足り|不足|乏)|広がり.{0,6}(?:弱|足り|不足|乏)|不十分|物足りな|貧弱|細すぎ|薄すぎ|小さすぎ|"
        r"not visible|nothing (?:is )?(?:visible|shown)|invisible|only the bounding"
        , re.IGNORECASE,
    )
    # 否定の否定（「見えない問題はありません」等）で誤って差し戻さないための打ち消し語。
    _PROBLEM_NOTE_NEGATION_RE = re.compile(r"問題(?:は)?(?:あり|な)(?:ま)?(?:せ)?ん|問題なし|問題ない|見えないことはない")
    _MAX_CONFIRM_CONTRADICTIONS = 2

    @classmethod
    def note_reports_problem(cls, note: object) -> bool:
        text = note if isinstance(note, str) else ""
        return bool(cls._PROBLEM_NOTE_RE.search(text)) and not cls._PROBLEM_NOTE_NEGATION_RE.search(text)

    def _tool_confirm_tutorial(self, args: dict) -> str:
        if self._pending_finish is None:
            return "finish_tutorial をまだ呼んでいません。先に finish_tutorial を呼んでください。"
        if args.get("looks_correct", False):
            # 2026-10-21: 実機で、note に「ボリュームの枠のみが見えており、煙の中身は見えていません」と
            # 自分で書きながら looks_correct=true で確定し、煙のない動画になった。note が問題を述べているのに
            # 「正しい」と確定するのは矛盾なので、最大2回まで差し戻す（直せない・仕様の場合は、理由を書いて
            # もう一度 confirm_tutorial すれば通る）。
            contradictions = getattr(self, "_confirm_contradictions", 0)
            if contradictions < self._MAX_CONFIRM_CONTRADICTIONS and self.note_reports_problem(args.get("note")):
                self._confirm_contradictions = contradictions + 1
                return (
                    "note には見た目の問題（見えない・映っていない・題材らしい形になっていない等）が書かれていますが、looks_correct=true になっています。"
                    "動画とチュートリアルの最初の画面になるので、問題を残したまま確定しないでください。形が足りないとき（例: 竜巻が細い柱にしか見えない）は、"
                    "題材別の達成基準（半径・回転の強さ・ソースの太さ・解像度）を直し、frame を進めて撮り直してください。\n"
                    "- 直せる場合: 見える形にしてから、finish_tutorial → confirm_tutorial をやり直す。"
                    "（例: ボリュームはビューポートで枠だけに見えることがある。メッシュにする（isooffset）、ポイントに変える、"
                    "可視化用のノードを足す、など。ノード名が不確かなら list_available_node_types で確認する）\n"
                    "- 仕様で見えない・どうしても直せない場合: その理由を note と pitfalls に具体的に書き、"
                    "もう一度 confirm_tutorial(looks_correct=true) を呼ぶ。"
                )
            self.finish_data = self._pending_finish
            self._pending_finish = None
            return "確認しました。チュートリアル生成を完了します。"
        self._pending_finish = None
        return "了解しました。見た目の問題を修正してから、もう一度 finish_tutorial を呼んでください。"

    # ── NodeGraphAsset エクスポート ─────────────────────────────────────────────

    def export_node_graph(self) -> dict:
        """
        サンドボックス内のノード構成を NodeGraphAsset 互換 JSON に変換する。
        Node-Management（Blender版）の nodes/edges/params/position スキーマに合わせる。
        ネストしたサブネットも parent フィールド付きで再帰的に含める。
        """
        def _export():
            nodes: list[dict] = []
            edges: list[dict] = []

            def visit(parent, parent_id: str | None):
                for child in parent.children():
                    node_id = self._rel(child)
                    pos = child.position()
                    params, omitted = self._graph_params(child)
                    entry = {
                        "id": node_id,
                        "kind": child.type().name(),
                        "label": child.name(),
                        # Houdini のネットワーク座標は y が上向きなので反転して保存
                        "position": [round(pos[0], 3), round(-pos[1], 3)],
                        "params": params,
                    }
                    if omitted:
                        entry["params_omitted"] = omitted
                    if parent_id:
                        entry["parent"] = parent_id
                    nodes.append(entry)

                    for connection in child.inputConnections():
                        src = connection.inputNode()
                        if src is None:
                            continue
                        edges.append({
                            "source": self._rel(src),
                            "sourceOutput": connection.outputIndex(),
                            "target": node_id,
                            "targetInput": connection.inputIndex(),
                        })
                    # ロックされたデジタルアセット（Karma のライト・レンダ設定など）の中身は、部品であって、
                    # チュートリアルの構成ではない。含めると321ノード・346KBになり、手順書も動画も読めなくなった（2026-11-06）。
                    if child.children() and not self._is_locked_asset(child):
                        visit(child, node_id)

            visit(self._sandbox, None)
            return {
                "version": 1,
                "app": "houdini",
                "sandbox": self.sandbox_path,
                "created": datetime.datetime.now().isoformat(),
                "nodes": nodes,
                "edges": edges,
            }

        graph = _run_in_main_thread(_export)
        self._append_audit({
            "event": "graph_exported",
            "node_count": len(graph["nodes"]),
            "edge_count": len(graph["edges"]),
        })
        return graph

    _GRAPH_MAX_PARMS = 40          # 1ノードあたり記録する「既定値でないパラメータ」の上限
    _GRAPH_MAX_VALUE_CHARS = 300   # 1つの値の文字数の上限（長いコードなどは切る）

    @staticmethod
    def _is_locked_asset(node) -> bool:
        """ロックされたデジタルアセットのインスタンスか。取れなければ False（従来どおり中身も数える）。"""
        try:
            return bool(node.isLockedHDA())
        except Exception:  # noqa: BLE001
            return False

    def _graph_params(self, node) -> tuple[dict, int]:
        """(既定値でないパラメータ（上限つき）, 上限で省いた数)。"""
        params: dict = {}
        omitted = 0
        for p in node.parms():
            try:
                if p.isAtDefault():
                    continue
                if len(params) >= self._GRAPH_MAX_PARMS:
                    omitted += 1
                    continue
                value = _json_safe(p.eval())
            except Exception:  # noqa: BLE001 -- 読めないパラメータは飛ばす
                continue
            if isinstance(value, str) and len(value) > self._GRAPH_MAX_VALUE_CHARS:
                value = value[: self._GRAPH_MAX_VALUE_CHARS] + "…"
            params[p.name()] = value
        return params, omitted

    def export_step_screenshots(self) -> list[dict]:
        """
        _capture_step_screenshot() が蓄積した per-step スクリーンショット一覧を
        返す（新しい順ではなく、実行順のまま）。動画側の --houdini-screenshots
        マニフェストはこれをそのままJSON化したもの。
        """
        self._capture_final_long_clip()  # 最後の動く cook の約10秒クリップ（途中では撮らずに、ここで1本だけ撮る）
        return list(self.step_screenshots)
