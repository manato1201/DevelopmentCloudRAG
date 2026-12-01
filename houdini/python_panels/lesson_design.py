"""
lesson_design.py — ノードを組む前に「レッスンの設計」を作る（2026-10-20）

プロの解説（Indyzone / houdini3d / Studio Satsuki 等のチャプター構成）に共通する型:
  「〜とは？」で考え方を先に → 最小構成を作る → 各段階で「こう見えれば正しい」を確認
  → パラメータを動かして効果を見せる → 仕上げ → つまずきやすい点 → 次のレッスン
これまでのエージェントは、いきなりノードを組み始めて、あとから手順を文章にしていた。
そのため文章は「操作の記録」になり、考え方・確認・実験が抜けていた。

ここでは、ツールを使わない1回の呼び出し（TutorialAgent.complete_text）で設計 JSON を作り、
検証して、エージェントのシステムプロンプトに差し込む。失敗しても生成は止めない（設計なしで続ける）。
"""

from __future__ import annotations

from prompt_store import T  # 指示文の本文はサーバーにある（2026-12-01。prompt_store.py）
import json
import re
from typing import Callable

CompleteFn = Callable[[str, str], "tuple[str, dict]"]

PLAN_VERSION = 1
MAX_CONCEPTS = 4
MAX_CHAPTERS = 6
MAX_EXPERIMENTS = 3
MAX_DECISIONS = 3
MAX_ROADMAP = 8
MAX_FIELD_CHARS = 200

# basic → applied → advanced は、1つの学習の道すじ（レッスン1→2→3）。
# 2026-11-01: 水準を一段ずつ引き上げた。以前のレッスン1（「〜とは？」と最小の作り方）は、使う人にとって低すぎたため、
#   旧レッスン2（動かして理解する）を新レッスン1に、旧レッスン3（実務で使える形）を新レッスン2にし、
#   新レッスン3は「設計を判断する（比較・規模・壊れにくさ）」とした。
# キー名（basic/applied/advanced）は、保存済みのファイル・指標との互換のため変えない。
LESSON_PATH: dict[str, tuple[str, str]] = {
    "basic": (
        "レッスン1: 動かして理解する（仕組みとパラメータ）",
        "Houdiniの基本操作（ノードを置く・つなぐ・パラメータを変える）は分かる人が、このトピックの仕組みを、"
        "パラメータを動かして理解することが目的です。"
        "冒頭の「それは何か」は1〜2文にとどめ、4〜8ノードの構成を、1つずつ足しては確かめてください。"
        "効果の大きいパラメータを選んで実際に値を変え、前と後の違いを数値と見た目で見せます。"
        "ノイズの重ね掛け・条件による分岐・ランダム化など、見た目を自分でコントロールする技を1〜2個足します。",
    ),
    "applied": (
        "レッスン2: 実務で使える形にする（再利用・バリエーション・書き出し）",
        "レッスン1の構成を前提に、仕事で再利用できる形にすることが目的です。"
        "調整したいパラメータをまとめる／バリエーションを出せるようにする／"
        "ゲームエンジンなど外部へ渡すときの注意点を入れる、のうち2つ以上を扱ってください。"
        "「なぜその構成にしたか」を、代わりの方法と比べて示します。"
        "VEXや式を使う場合は、1行ずつの解説ではなく「何をするコードか」を先に説明します。",
    ),
    "advanced": (
        "レッスン3: 設計を判断する（比較・規模・壊れにくさ）",
        "レッスン2までの構成を、「なぜそれを選ぶか」を数値で示せる設計にすることが目的です。"
        "次のうち2つ以上を、実際に試して数値で示してください。"
        "①同じ結果を出す別の構成と並べて比べ、選ぶ基準を示す／"
        "②規模（点数・密度・フレーム数）を上げたときに何が重くなるかを測る／"
        "③極端な値・空の入力・シードの違いでも壊れないかを確かめ、壊れる条件を示す／"
        "④HDAやパイプラインに載せるときの設計（公開するパラメータの絞り込み、アトリビュートの取り決め、受け渡しの形式）。"
        "確かめていない性能の話は断定しません。",
    ),
}

# 説明の書き方（2026-10-27、2026-11-01に一段引き上げ）。LESSON_PATH は「何を作るか（構成）」の段階、こちらは「どう説明するか（言葉の難しさ・深さ）」の段階。
# 段階が上がるほど、基本の説明を省き、専門用語をそのまま使い、「なぜその構成か」「他の方法と何が違うか」へ文字数を使う。
EXPLANATION_STYLE: dict[str, str] = {
    "basic": (
        T("lesson.explanation_style.basic")
    ),
    "applied": (
        T("lesson.explanation_style.applied")
    ),
    "advanced": (
        T("lesson.explanation_style.advanced")
    ),
}


def explanation_style(level: str) -> str:
    """段階（basic / applied / advanced）に合わせた、説明の書き方の指示。未知の段階は basic。"""
    return EXPLANATION_STYLE.get(level, EXPLANATION_STYLE["basic"])


_PLAN_TEMPLATE = T("lesson.plan")

_PLAN_READER: dict[str, str] = {
    "basic": T("lesson.reader.basic"),
    "applied": T("lesson.reader.applied"),
    "advanced": T("lesson.reader.advanced"),
}

_PLAN_FLOW: dict[str, str] = {
    "basic": (
        T("lesson.flow.basic")
    ),
    "applied": (
        T("lesson.flow.applied")
    ),
    "advanced": (
        T("lesson.flow.advanced")
    ),
}

_PLAN_DECISIONS: dict[str, str] = {
    "basic": T("lesson.decisions.basic"),
    "applied": T("lesson.decisions.applied"),
    "advanced": T("lesson.decisions.advanced"),
}


def plan_system_prompt(level: str) -> str:
    """設計用のシステムプロンプト。段階（basic / applied / advanced）に合わせて、視聴者・型・判断の数を切り替える。未知の段階は basic。"""
    key = level if level in _PLAN_READER else "basic"
    return (
        _PLAN_TEMPLATE.replace("@@FLOW@@", _PLAN_FLOW[key])
        .replace("@@READER@@", _PLAN_READER[key])
        .replace("@@DECISIONS@@", _PLAN_DECISIONS[key])
    )


PLAN_SYSTEM_PROMPT = plan_system_prompt("basic")  # 互換用（段階を指定しない呼び出し）


# ── 入力・検証 ─────────────────────────────────────────────────────────────

def build_plan_prompt(
    topic: str,
    level: str,
    requirements: str = "",
    rag_texts: list[str] | None = None,
    prior_level_summary: str = "",
    has_reference_images: bool = False,
    target_model_name: str = "",
) -> str:
    title, role = LESSON_PATH.get(level, LESSON_PATH["basic"])
    parts = [f"【トピック】{topic}", f"【このレッスンの位置づけ】{title}\n{role}", explanation_style(level)]
    if requirements:
        parts.append(f"【必須条件（最優先）】{requirements[:600]}")
    if target_model_name:
        parts.append(f"【使うモデル】{target_model_name}（これを読み込んで使うレッスンにすること）")
    if has_reference_images:
        parts.append("【参考画像】完成イメージの参考画像が添付されています（設計では、見た目の目標として扱う）。")
    if prior_level_summary:
        parts.append(f"【前のレッスンの要約（ここまでは説明済み。繰り返さず、一段深める）】\n{prior_level_summary[:1200]}")
    if rag_texts:
        docs = "\n\n".join(f"[{i}] {t[:700]}" for i, t in enumerate(rag_texts[:5], start=1))
        parts.append(f"【参考ドキュメント（抜粋）】\n{docs}")
    parts.append("上のルールに従って、レッスンの設計をJSONで出力してください。")
    return "\n\n".join(parts)


def parse_plan_json(text: str) -> dict | None:
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        data = json.loads(text[start: end + 1])
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


def _s(value: object, limit: int = MAX_FIELD_CHARS) -> str:
    if not isinstance(value, str):
        return ""
    return re.sub(r"\s+", " ", value).strip()[:limit]


def _str_list(raw: object, limit: int, max_items: int) -> list[str]:
    if not isinstance(raw, list):
        return []
    return [t for t in (_s(x, limit) for x in raw) if t][:max_items]


def validate_plan(raw: dict | None) -> dict | None:
    """設計を検証して整える。章が2つ未満など、レッスンとして成り立たないときは None。"""
    if not raw:
        return None
    chapters = []
    for item in (raw.get("chapters") or [])[:MAX_CHAPTERS]:
        if not isinstance(item, dict):
            continue
        chapter = {
            "title": _s(item.get("title"), 40),
            "why": _s(item.get("why")),
            "build": _s(item.get("build")),
            "checkpoint": _s(item.get("checkpoint")),
            "check_with": _s(item.get("check_with"), 30),
        }
        if chapter["title"] and (chapter["build"] or chapter["why"]):
            chapters.append(chapter)
    if len(chapters) < 2:
        return None
    concepts = []
    for item in (raw.get("concepts") or [])[:MAX_CONCEPTS]:
        if isinstance(item, dict) and _s(item.get("term"), 40) and _s(item.get("plain")):
            concepts.append({"term": _s(item.get("term"), 40), "plain": _s(item.get("plain"))})
    experiments = []
    for item in (raw.get("experiments") or [])[:MAX_EXPERIMENTS]:
        if isinstance(item, dict) and _s(item.get("target")) and _s(item.get("effect")):
            experiments.append({
                "target": _s(item.get("target")),
                "change": _s(item.get("change")),
                "effect": _s(item.get("effect")),
            })
    decisions = []
    for item in (raw.get("decisions") or [])[:MAX_DECISIONS]:
        if isinstance(item, dict) and _s(item.get("choice")) and (_s(item.get("alternative")) or _s(item.get("criterion"))):
            decisions.append({
                "choice": _s(item.get("choice")),
                "alternative": _s(item.get("alternative")),
                "criterion": _s(item.get("criterion")),
            })
    roadmap = []
    for item in (raw.get("roadmap") or [])[:MAX_ROADMAP]:
        if isinstance(item, dict) and _s(item.get("node"), 60) and _s(item.get("does")):
            roadmap.append({"node": _s(item.get("node"), 60), "does": _s(item.get("does"))})
    return {
        "version": PLAN_VERSION,
        "goal": _s(raw.get("goal")),
        "learn": _str_list(raw.get("learn"), 60, 4),
        "concepts": concepts,
        "mental_model": _s(raw.get("mental_model"), 400),
        "decisions": decisions,
        "prerequisites": _str_list(raw.get("prerequisites"), 160, 4),
        "use_cases": _str_list(raw.get("use_cases"), 140, 3),
        "roadmap": roadmap,
        "tips": _str_list(raw.get("tips"), 160, 5),
        "challenge": _s(raw.get("challenge"), 300),
        "chapters": chapters,
        "experiments": experiments,
        "polish": _s(raw.get("polish")),
        "mistakes": _str_list(raw.get("mistakes"), 140, 3),
        "next_lesson": _s(raw.get("next_lesson")),
    }


# ── 差し込み・書き戻し ─────────────────────────────────────────────────────

def level_section(level: str) -> tuple[str, str]:
    """(見出し, 指示)。未知のレベルは basic 扱い。"""
    return LESSON_PATH.get(level, LESSON_PATH["basic"])


TEACHING_RULES = T("lesson.teaching_rules")


def plan_section(plan: dict | None, level: str) -> str:
    """システムプロンプトに差し込む節（設計があれば章立てつき。無くても教え方のルールは入る）。"""
    title, role = level_section(level)
    lines = [f"\n## このレッスンの位置づけ\n{title}\n{role}"]
    if plan:
        lines.append("\n## レッスンの設計（この設計に沿って組み立て、教えること。作りながら不都合があれば直してよい）")
        if plan["goal"]:
            lines.append(f"- 完成の姿: {plan['goal']}")
        if plan["learn"]:
            lines.append("- 身につくこと: " + " / ".join(plan["learn"]))
        for c in plan["concepts"]:
            lines.append(f"- 用語「{c['term']}」: {c['plain']}")
        if plan["mental_model"]:
            lines.append(f"- 仕組みのたとえ: {plan['mental_model']}")
        for text in plan.get("prerequisites", []):
            lines.append(f"- 前提条件: {text}")
        for text in plan.get("use_cases", []):
            lines.append(f"- 使う場面: {text}")
        for r in plan.get("roadmap", []):
            lines.append(f"- 段取り（使うノード）: {r['node']} … {r['does']}")
        for d in plan.get("decisions", []):
            lines.append(f"- 設計判断: {d['choice']}（代わりの方法: {d['alternative'] or '—'} / 選ぶ基準: {d['criterion'] or '—'}）")
        for i, ch in enumerate(plan["chapters"], start=1):
            tail = f" → 確認: {ch['checkpoint']}（{ch['check_with']}）" if ch["checkpoint"] else ""
            lines.append(f"- 章{i}「{ch['title']}」: {ch['build']}（理由: {ch['why']}）{tail}")
        for text in plan.get("tips", []):
            lines.append(f"- TIPS: {text}")
        if plan.get("challenge"):
            lines.append(f"- 自分でやってみよう: {plan['challenge']}")
        for e in plan["experiments"]:
            lines.append(f"- 実験の候補: {e['target']} を {e['change']} → {e['effect']}")
        if plan["polish"]:
            lines.append(f"- 仕上げ: {plan['polish']}")
        for m in plan["mistakes"]:
            lines.append(f"- つまずきやすい点: {m}")
        if plan["next_lesson"]:
            lines.append(f"- 次のレッスン: {plan['next_lesson']}")
    lines.append(TEACHING_RULES)
    return "\n".join(lines)


def fallback_fields(plan: dict | None) -> dict[str, str]:
    """モデルが finish_tutorial に書かなかったレッスン用の項目を、設計で補う（確かめていない旨を添える）。"""
    if not plan:
        return {}
    out: dict[str, str] = {}
    if plan["learn"]:
        out["learn"] = "\n".join(f"- {t}" for t in plan["learn"])
    concepts = [f"- **{c['term']}**: {c['plain']}" for c in plan["concepts"]]
    if plan["mental_model"]:
        concepts.append(f"- **仕組みのたとえ**: {plan['mental_model']}")
    for d in plan.get("decisions", []):
        concepts.append(f"- **設計判断**: {d['choice']}（代わりの方法: {d['alternative'] or '—'} / 選ぶ基準: {d['criterion'] or '—'}）")
    if concepts:
        out["concepts"] = "\n".join(concepts)
    if plan["experiments"]:
        out["experiments"] = (
            "（設計段階の予想です。この生成の中では実際に動かして確かめられなかったため、ご自身で試して確認してください）\n"
            + "\n".join(f"- {e['target']}: {e['change']} → {e['effect']}" for e in plan["experiments"])
        )
    if plan["polish"]:
        out["polish"] = plan["polish"]
    if plan["next_lesson"]:
        out["next_lesson"] = plan["next_lesson"]
    if plan.get("prerequisites"):
        out["prerequisites"] = "\n".join(f"- {t}" for t in plan["prerequisites"])
    if plan.get("use_cases"):
        out["use_cases"] = "\n".join(f"- {t}" for t in plan["use_cases"])
    if plan.get("roadmap"):
        out["roadmap"] = "\n".join(f"{i}. **{r['node']}**: {r['does']}" for i, r in enumerate(plan["roadmap"], start=1))
    if plan.get("tips"):
        out["tips"] = "\n".join(f"- {t}" for t in plan["tips"])
    if plan.get("challenge"):
        out["challenge"] = plan["challenge"]
    return out


# ── 入口 ─────────────────────────────────────────────────────────────────

def design_lesson(
    complete: CompleteFn | None,
    topic: str,
    level: str,
    requirements: str = "",
    rag_texts: list[str] | None = None,
    prior_level_summary: str = "",
    has_reference_images: bool = False,
    target_model_name: str = "",
) -> tuple[dict | None, str, dict]:
    """設計を作る。戻り値: (設計 or None, 状態の説明, usage)。例外は投げない（失敗しても生成は続く）。"""
    if complete is None:
        return None, "レッスン設計: Claudeに接続できないため、設計なしで続けます", {}
    prompt = build_plan_prompt(
        topic, level, requirements, rag_texts, prior_level_summary, has_reference_images, target_model_name
    )
    usage: dict = {}
    detail = ""
    for _attempt in (1, 2):
        try:
            text, usage = complete(plan_system_prompt(level), prompt)
        except Exception as exc:  # noqa: BLE001 -- best-effort
            return None, f"レッスン設計: 呼び出しに失敗したため、設計なしで続けます（{str(exc)[:60]}）", usage
        plan = validate_plan(parse_plan_json(text))
        if plan:
            n = len(plan["chapters"])
            return plan, f"レッスン設計: {n}章 / 用語{len(plan['concepts'])}個 / 実験{len(plan['experiments'])}個", usage
        detail = "出力を読み取れなかった"
    return None, f"レッスン設計: {detail}ため、設計なしで続けます", usage
