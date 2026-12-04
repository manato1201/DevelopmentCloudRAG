// Webチャット画面（既存GAS getChatHtml_相当）。GASは1,700行超のHTMLを内蔵し、
// チャット/グラフ/履歴/管理の4タブ構成だった。このPOCも同じ4タブ構成に揃える
// （2026-08-25、実際のGAS版UIとのスクリーンショット比較を受けて全面刷新）。
import { LIST_SORT_JS } from "./listSort";
import { ASCII_ART_JS } from "./asciiArt";

export function chatUiHtml(): string {
  return /* html */ `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Houdini 学習アシスタント</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js"></script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@200;400;600;700&display=swap" rel="stylesheet">
<style>
  /*
    2026-09-04: 添付のDalaスタイルガイドを元に配色・タイポグラフィを刷新。
    このアプリは情報密度の高い機能的なダッシュボード/チャットツールであり、Dala側は
    余白を大きく取ったマーケティングLPなので、トークン（配色・角丸・トラッキング）と
    「単色アクセント＋ゴーストボタン＋無シャドウのフラットな黒背景」という設計思想は
    忠実に踏襲しつつ、113pxの巨大見出しや粒子群のヒーロービジュアルはこのUIの用途に
    そぐわないため持ち込んでいない。またDalaは英字の大文字トラッキングラベルを多用するが
    本アプリの文言はほぼ日本語（大文字/小文字の概念が無い）のため、text-transform:uppercase
    は適用していない（トラッキング自体は日本語にも効くため、そちらは踏襲）。
    フォームや管理画面のテーブルはDala本来の「枠線ゼロ」を厳密に適用すると実用上
    見分けが付かなくなるため、input/テーブル行の区切りだけは低コントラストな1pxの
    hairlineを残している（可読性・操作性を優先した意図的な逸脱）。
  */
  :root {
    color-scheme: dark;
    --bg: #000000; --panel: #0c0c0e; --border: #242429;
    --text: #ffffff; --muted: #9a9a9a; --muted2: #bdbdbd;
    --accent: #8052ff; --highlight: #ffb829; --teal: #15846e;
    --user-bubble: #130f22; --assistant-bubble: transparent;
    --good: #15846e; --bad: #ff6f5e;
    /* 文字に使う色(2026-11-11)。--accent・--teal は塗りの上の白文字のために暗めなので、文字用を別に持つ(地・パネル・吹き出しの上で 4.5:1 以上)。 */
    --accent-text: #895eff; --teal-text: #168d75;
    --on-bad: #000000; /* --bad の塗りの上の文字(白だと 2.7:1) */
  }
  /* U6: テーマは data-theme="light|dark" で手動指定。未指定（自動）ならOS設定に追従する。 */
  @media (prefers-color-scheme: light) {
    :root:not([data-theme]) {
      color-scheme: light;
      --bg: #ffffff; --panel: #f7f5ff; --border: #e4e1ea;
      --text: #14121a; --muted: #6b6470; --muted2: #6f6875;
      --accent: #6a3ef0; --highlight: #92600c; --teal: #0f6656;
      --user-bubble: #efe9ff; --assistant-bubble: transparent;
      --good: #0f6656; --bad: #c43727;
      --accent-text: #6a3ef0; --teal-text: #0f6656; --on-bad: #ffffff;
    }
  }
  :root[data-theme="light"] {
    color-scheme: light;
    --bg: #ffffff; --panel: #f7f5ff; --border: #e4e1ea;
    --text: #14121a; --muted: #6b6470; --muted2: #6f6875;
    --accent: #6a3ef0; --highlight: #92600c; --teal: #0f6656;
    --user-bubble: #efe9ff; --assistant-bubble: transparent;
    --good: #0f6656; --bad: #c43727;
    --accent-text: #6a3ef0; --teal-text: #0f6656; --on-bad: #ffffff;
  }
  /* U1: 数字は等幅（桁揃え）。追加トークンは2つだけ。 */
  :root { --font-num: tabular-nums; --row-sub: var(--muted); }
  /* 動きの規則(DESIGN.md「動き」)。これから足す動きは、時間とイージングをここから使う(既存の動きは触らない)。
     動かすのは transform と opacity だけ。動きを減らす設定では止める(CSS は @media (prefers-reduced-motion)、JS は matchMedia)。 */
  :root {
    --dur-instant: 120ms; --dur-open: 240ms; --dur-enter: 300ms;
    --ease-out: cubic-bezier(0.16, 1, 0.3, 1); --ease-in: cubic-bezier(0.7, 0, 0.84, 0); --ease-move: cubic-bezier(0.4, 0, 0.2, 1);
  }
  .score-pct, #myBudget, .kpi-card .kpi-value, .kpi-card .kpi-sub, .pager, .ns-count, .answer-foot { font-variant-numeric: var(--font-num); }
  .icon { width: 1em; height: 1em; vertical-align: -.15em; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .answer-foot { font-size: .74rem; color: var(--row-sub); margin-top: .3rem; }
  .empty-state { text-align: center; color: var(--muted); font-size: .88rem; padding: 1.2rem .5rem; }
  .empty-dots { display: inline-flex; gap: 6px; margin-top: .6rem; }
  .empty-dots i { width: 5px; height: 5px; border-radius: 50%; background: var(--muted); }
  @keyframes drift { 0%,100% { transform: translateY(0); opacity: .4; } 50% { transform: translateY(-5px); opacity: 1; } }
  /* ---- UIパーツ・動き（2026-10-11、IMPROVEMENT_DESIGN_2026-10.md 追補）。1画面の動きは2種類まで:
     チャット = タイプライター + ドロワーの出入り。管理 = スクロールスパイ。すべて prefers-reduced-motion で止める。 ---- */
  .thread-bar { display: flex; gap: .5rem; flex-wrap: wrap; margin-bottom: .8rem; }
  .thread-bar input { flex: 1; min-width: 12rem; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: .45rem .7rem; font-family: inherit; }
  .thread-row .thread-title { flex: 1; min-width: 10rem; }
  .ns-bar { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; padding-right: 1.2rem; }
  .ns-presets { display: flex; gap: .4rem; padding-top: .5rem; align-items: center; }
  .ns-presets select { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: .25rem .5rem; font-family: inherit; font-size: .8rem; }
  .ns-chips { display: flex; gap: .4rem; flex-wrap: wrap; padding: .5rem 1.2rem 0; }
  .ns-chip { background: none; border: 1px solid var(--border); border-radius: 999px; color: var(--muted); font-family: inherit; font-size: .78rem; padding: .15rem .7rem; cursor: pointer; }
  .ns-chip[aria-pressed="true"] { color: var(--accent-text); border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); }
  #namespaceFocus { display: none; }
  .count-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 1.15rem; height: 1.15rem; padding: 0 .3rem; margin-left: .4rem; border-radius: 999px; background: var(--bad); color: var(--on-bad); font-size: .68rem; font-weight: 700; font-variant-numeric: var(--font-num); }
  .msg.skeleton { max-width: 70%; }
  .msg.skeleton i { display: block; height: .7rem; border-radius: 6px; background: var(--panel); margin: .55rem 0; }
  .msg.skeleton i:nth-of-type(1) { width: 90%; } .msg.skeleton i:nth-of-type(2) { width: 75%; } .msg.skeleton i:nth-of-type(3) { width: 55%; }
  #drawerBackdrop { position: fixed; inset: 0; background: rgba(0,0,0,.35); z-index: 880; display: none; }
  #drawerBackdrop.open { display: block; }
  #sourceDrawer { position: fixed; top: 0; right: 0; height: 100%; width: min(420px, 100vw); background: var(--bg); border-left: 1px solid var(--border); z-index: 890; display: flex; flex-direction: column; transform: translateX(100%); transition: transform .18s ease-out; visibility: hidden; }
  #sourceDrawer.open { transform: translateX(0); visibility: visible; }
  .drawer-head { display: flex; align-items: flex-start; gap: .6rem; padding: 1rem 1.1rem .6rem; border-bottom: 1px solid var(--border); }
  .drawer-head h3 { margin: 0; flex: 1; font-size: .95rem; word-break: break-all; }
  .drawer-head button { background: none; border: none; color: var(--muted); cursor: pointer; font-size: 1.1rem; }
  #sourceDrawerBody { padding: 1rem 1.1rem; overflow-y: auto; flex: 1; }
  .drawer-meta { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; margin-bottom: .8rem; font-size: .78rem; color: var(--muted); font-variant-numeric: var(--font-num); }
  .drawer-excerpt { white-space: pre-wrap; font-size: .85rem; line-height: 1.7; background: var(--panel); border-radius: 10px; padding: .8rem 1rem; margin: 0; }
  @media (max-width: 720px) {
    #sourceDrawer { top: auto; bottom: 0; width: 100%; height: 70vh; border-left: none; border-top: 1px solid var(--border); border-radius: 14px 14px 0 0; transform: translateY(100%); }
    #sourceDrawer.open { transform: translateY(0); }
  }
  .admin-toc { margin-top: 1rem; padding-top: .8rem; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: .1rem; }
  .admin-toc .toc-title { font-size: .72rem; color: var(--muted); margin-bottom: .3rem; }
  .admin-toc a { color: var(--muted); font-size: .78rem; text-decoration: none; padding: .2rem .5rem; border-left: 2px solid transparent; cursor: pointer; }
  .admin-toc a.current { color: var(--accent-text); border-left-color: var(--accent); }
  @media (max-width: 720px) { .admin-toc { display: none; } }
  @media (prefers-reduced-motion: reduce) { #sourceDrawer { transition: none; } }
  /* ---- 動きの追補（2026-10-23、IMPROVEMENT_DESIGN_2026-10.md「外部リソースの追補 第2弾」Y2。名前は motion-prompt の番号）。
     #125 Pulse = 処理中（回答の枠）／#124 Wiggle = エラー（短く1回）／#137 Push = タブの切り替え（短く1回）。
     どれも、同時には1つだけ（Pulse は回答が出るまで、タイプライターは回答が出てから）。動きを減らす設定では、すべて止める。 ---- */
  @keyframes pulse-soft { 0%, 100% { opacity: .5; } 50% { opacity: 1; } }
  @keyframes wiggle-soft { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-4px); } 40% { transform: translateX(4px); } 60% { transform: translateX(-3px); } 80% { transform: translateX(2px); } }
  @keyframes push-in-next { from { opacity: 0; transform: translateX(14px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes push-in-prev { from { opacity: 0; transform: translateX(-14px); } to { opacity: 1; transform: translateX(0); } }
  @media (prefers-reduced-motion: no-preference) {
    .msg.skeleton i { animation: pulse-soft 1.4s ease-in-out infinite; }
    .msg.skeleton i:nth-of-type(2) { animation-delay: .12s; }
    .msg.skeleton i:nth-of-type(3) { animation-delay: .24s; }
    #status.wiggle, .toast.error.show { animation: wiggle-soft .42s ease-in-out 1; }
    .toast.error.show { animation-delay: .22s; } /* 出現の動き（.2秒）が終わってから */
    .tabpanel.push-next { animation: push-in-next .18s ease-out; }
    .tabpanel.push-prev { animation: push-in-prev .18s ease-out; }
  }
  #themeToggle, #myConnBtn { white-space: nowrap; }
  #myConnBtn.hidden { display: none; }
  /* ヘッダーの混み対策（2026-11-17）: 使用頻度の低い操作（自分用の連携・キー一覧・テーマ・背景・曇りガラス）を「設定」メニューにまとめる。
     ボタンで開閉・Tab で中に入れる・Esc か外のクリックで閉じる。ID は変えていない。 */
  .settings-wrap { position: relative; margin-left: auto; }
  header .settings-btn { border: 1px solid var(--border); }
  .settings-btn::after { content: "▾"; margin-left: .35rem; font-size: .75em; display: inline-block; }
  .settings-btn[aria-expanded="true"] { color: var(--text); border-color: var(--accent); }
  .settings-menu {
    position: absolute; right: 0; top: calc(100% + .4rem); z-index: 30; box-sizing: border-box;
    min-width: 14rem; max-width: calc(100vw - 2rem); display: flex; flex-direction: column; gap: .25rem; padding: .45rem;
    background: var(--bg); border: 1px solid var(--border); border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,.14);
    visibility: hidden; opacity: 0; transform: translateY(-6px); pointer-events: none;
  }
  .settings-menu.open { visibility: visible; opacity: 1; transform: none; pointer-events: auto; }
  .settings-menu button, .settings-menu select { width: 100%; text-align: left; }
  header .settings-menu button { border-radius: 8px; }
  header .settings-menu button:hover { background: var(--panel); }
  .settings-btn:focus-visible, .settings-menu :focus-visible { outline: 2px solid var(--teal-text); outline-offset: 1px; }
  /* 動き（1 回きり）: 開くときは少し下りて現れ、閉じるときは先に透明になる。動きを減らす設定では、すぐ出る・すぐ消える。 */
  @media (prefers-reduced-motion: no-preference) {
    .settings-menu { transition: opacity var(--dur-instant) var(--ease-out), transform var(--dur-open) var(--ease-out), visibility 0s linear var(--dur-open); }
    .settings-menu.open { transition-delay: 0s; }
    .settings-btn::after { transition: transform var(--dur-instant) var(--ease-move); }
    .settings-btn[aria-expanded="true"]::after { transform: rotate(180deg); }
  }
  * { box-sizing: border-box; }
  html, body { overflow-x: hidden; max-width: 100%; }
  body {
    margin: 0; background: var(--bg); color: var(--text);
    font-family: "Inter", -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif;
    display: flex; flex-direction: column; height: 100vh;
  }
  header { border-bottom: 1px solid var(--border); padding: .7rem 1.2rem; position: relative; z-index: 20; /* 設定メニューが、下のタブの面（曇りガラスの面を含む）より前に出る */ }
  .header-row { display: flex; align-items: center; gap: .8rem; flex-wrap: wrap; margin-bottom: .5rem; }
  header h1 {
    font-size: 1.05rem; font-weight: 600; margin: 0; white-space: nowrap; letter-spacing: -.01em;
    display: flex; align-items: center; gap: .5rem;
  }
  header h1::before {
    content: ""; display: inline-block; width: 9px; height: 9px;
    background: var(--accent); clip-path: polygon(50% 0%, 0% 100%, 100% 100%);
  }
  header input[type="password"], header select, header input[type="text"], header input[type="number"] {
    background: var(--panel); border: 1px solid var(--border); color: var(--text);
    border-radius: 10px; padding: .45rem .7rem; font-size: .85rem; font-family: inherit;
  }
  header input[type="password"] { flex: 1; min-width: 110px; }
  header input:focus, header select:focus { outline: none; border-color: var(--accent); }
  header button, .btn {
    background: none; border: none; color: var(--muted);
    border-radius: 999px; padding: .45rem .9rem; font-size: .85rem; font-family: inherit;
    font-weight: 600; cursor: pointer; transition: color .15s ease;
  }
  header button:hover, .btn:hover { color: var(--text); }
  .btn.primary { background: var(--accent); color: #fff; }
  .btn.primary:hover { color: #fff; opacity: .88; }
  .btn.danger { color: var(--bad); }
  .btn:disabled { opacity: .4; cursor: default; }
  nav.tabs { display: flex; gap: .2rem; }
  nav.tabs button {
    background: none; border: none; border-bottom: 2px solid transparent; border-radius: 0;
    color: var(--muted); padding: .5rem .9rem; font-size: .88rem; font-weight: 600; cursor: pointer;
  }
  nav.tabs button.active { color: var(--accent-text); border-bottom-color: var(--accent); }

  .tabpanel { display: none; flex: 1; min-height: 0; flex-direction: column; }
  .tabpanel.active { display: flex; }

  /* APIキー未入力/未認証の間は機能を一切見せない（2026-08-29追加）。
     nav.tabsとtabpanelだけを隠し、header自体（APIキー入力欄）は隠さない
     ——そうしないとキーを入力する手段自体が消えてしまうため。 */
  body.locked nav.tabs, body.locked .tabpanel { display: none !important; }
  /* 入口（2026-12-02）: 上の細い欄ではなく、真ん中のカードで API キーを入れる。入ったあとは、ヘッダーのキー欄を出さない（設定 → 入れ直す） */
  #authGate { display: none; max-width: 520px; margin: 3.5rem auto 0; padding: 1.6rem 1.6rem 1.2rem; border: 1px solid var(--border);
    border-radius: 14px; background: var(--panel); text-align: left; }
  body.locked #authGate { display: block; }
  #authGate h2 { margin: 0 0 .5rem; font-size: 1.3rem; }
  .auth-lead { margin: 0 0 1rem; color: var(--muted2); line-height: 1.6; }
  .auth-label { display: block; font-size: .88rem; margin-bottom: .45rem; color: var(--text); }
  .auth-row { display: flex; gap: .5rem; }
  .auth-row input { flex: 1; min-width: 0; padding: .6rem .75rem; font-size: 1rem; }
  #authGateMsg { margin: .7rem 0 0; font-size: .85rem; }
  #apiKey { display: none !important; }
  body.locked #level, body.locked #namespaceFocus, body.locked #myBudget, body.locked #whoami { display: none !important; }
  /* 会話が空のときの案内（2026-12-02） */
  #chatWelcome { max-width: 640px; margin: 2.5rem auto 1rem; padding: 0 1rem; text-align: center; }
  #chatWelcome h2 { margin: 0 0 .4rem; font-size: 1.25rem; }
  #chatWelcome p { margin: 0 0 1rem; color: var(--muted2); line-height: 1.6; }
  .welcome-examples { display: flex; flex-wrap: wrap; gap: .5rem; justify-content: center; }
  .welcome-examples button { border: 1px solid var(--border); background: var(--panel); color: var(--text); border-radius: 999px;
    padding: .45rem .9rem; font-size: .9rem; cursor: pointer; }
  .welcome-examples button:hover { border-color: var(--accent); }
  /* 書き出しは、ふだん使わないので、小さなメニューにまとめる */
  .export-menu { display: inline-block; position: relative; }
  .export-menu > summary { list-style: none; cursor: pointer; }
  .export-menu > summary::-webkit-details-marker { display: none; }
  .export-menu[open] > .export-items { display: flex; }
  .export-items { display: none; position: absolute; z-index: 20; top: 110%; left: 0; flex-direction: column; gap: .3rem; padding: .4rem;
    background: var(--panel); border: 1px solid var(--border); border-radius: 10px; min-width: 12rem; }
  nav.tabs button[data-tab="admin"].hidden-tab { display: none; }

  #messages { flex: 1; overflow-y: auto; padding: 1.2rem; max-width: 860px; margin: 0 auto; width: 100%; }
  .msg { margin-bottom: 1.1rem; max-width: 90%; }
  .msg.user { margin-left: auto; }
  .msg .bubble { padding: .7rem 1rem; border-radius: 18px; font-size: .92rem; line-height: 1.6; white-space: pre-wrap; }
  .msg.user .bubble { background: var(--user-bubble); }
  .msg.assistant .bubble { background: var(--assistant-bubble); padding-left: 0; padding-right: 0; }
  .meta { display: flex; align-items: center; gap: .6rem; margin-top: .4rem; font-size: .78rem; color: var(--muted); flex-wrap: wrap; }
  .extraction { padding: .1rem .55rem; border-radius: 999px; border: 1px solid var(--border); }
  .extraction.low { color: var(--bad); }
  .extraction.high { color: var(--teal-text); }
  .rate-btn { background: none; border: none; border-radius: 999px; cursor: pointer; color: var(--muted); padding: .15rem .5rem; font-family: inherit; }
  .rate-btn:hover { color: var(--text); }
  .rate-btn.active-up { color: var(--teal-text); }
  .rate-btn.active-down { color: var(--bad); }
  .rate-btn.active-pin { color: var(--highlight); }
  .rate-btn.active-pin .icon { fill: currentColor; }
  .rate-btn.active-up .icon, .rate-btn.active-down .icon { fill: currentColor; fill-opacity: .25; }
  .rate-btn.active-speak { color: var(--teal-text); }
  .act-btn { display: inline-flex; align-items: center; justify-content: center; width: 2rem; height: 2rem; padding: 0; }
  .act-btn .icon { width: 1.1rem; height: 1.1rem; }
  .act-btn:hover { background: var(--border); }
  .act-btn:focus-visible { outline: 2px solid var(--teal-text); outline-offset: 1px; }
  @media (prefers-reduced-motion: no-preference) {
    .act-btn.act-pop .icon { animation: actPop var(--dur-open) var(--ease-out) 1; }
    @keyframes actPop { 0% { transform: scale(1); } 40% { transform: scale(1.3); } 100% { transform: scale(1); } }
  }
  details.sources { margin-top: .5rem; font-size: .8rem; color: var(--muted); }
  details.sources summary { cursor: pointer; }
  details.sources ul { margin: .4rem 0 0; padding-left: 1.2rem; }
  details.sources li { margin-bottom: .3rem; }
  .source-composition { margin: .5rem 0; }
  .composition-title { font-size: .72rem; color: var(--muted); margin-bottom: .25rem; }
  .composition-bar { display: flex; height: 6px; border-radius: 999px; overflow: hidden; background: var(--border); }
  .composition-bar span { height: 100%; }
  .composition-legend { display: flex; flex-wrap: wrap; gap: .5rem .8rem; margin-top: .35rem; font-size: .72rem; }
  .composition-legend .item { display: inline-flex; align-items: center; gap: .3rem; }
  .composition-legend .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
  .ns-pill { display: inline-block; padding: 0 .5rem; border-radius: 999px; font-size: .7rem; font-weight: 600; color: #14121a; }
  .score-pct { font-size: .72rem; color: var(--muted); }
  .cited-badge { font-size: .7rem; padding: 0 .5rem; border-radius: 999px; border: 1px solid var(--border); }
  .cited-badge.cited { color: var(--teal-text); }
  .cited-badge.uncited { color: var(--muted); }
  .citation-link { color: var(--highlight); cursor: pointer; text-decoration: underline; }
  .citation-highlight {
    background: var(--accent); color: #fff; border-radius: 4px;
    transition: background 1.5s ease, box-shadow 1.5s ease;
    box-shadow: 0 0 0 3px var(--accent);
  }
  /* トースト通知（2026-09-09追加）: alert()呼び出しの置き換え。既存のexportBtnの
     「コピーしました」的な簡易フィードバックをこの1コンポーネントに集約する。 */
  #toastStack {
    position: fixed; bottom: 1.2rem; right: 1.2rem;
    display: flex; flex-direction: column; gap: .5rem; z-index: 999;
  }
  .toast {
    background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
    padding: .6rem 1rem; font-size: .82rem; color: var(--text);
    opacity: 0; transform: translateY(8px);
    transition: opacity .2s ease, transform .2s ease;
  }
  .toast.show { opacity: 1; transform: translateY(0); }
  .toast.error { border-color: var(--bad); color: var(--bad); }
  .toast.success { border-color: var(--teal); color: var(--teal-text); }
  /* 動きを減らす設定: 下からの移動だけやめる(薄い→はっきり、は残す。JS が transitionend で片付けるので transition 自体は止めない)。 */
  @media (prefers-reduced-motion: reduce) { .toast, .toast.show { transform: none; } }
  /* ヘルスチェック結果の視覚化（2026-09-09追加）: セクション左端に健全度バーを出す。 */
  .section.health-ok { border-left: 3px solid var(--teal); padding-left: 1rem; }
  .section.health-warn { border-left: 3px solid var(--highlight); padding-left: 1rem; }
  .section.health-bad { border-left: 3px solid var(--bad); padding-left: 1rem; }
  #composer {
    border-top: 1px solid var(--border); padding: .8rem 1.2rem;
    display: flex; flex-direction: column; gap: .5rem; max-width: 860px; margin: 0 auto; width: 100%;
  }
  .composer-row { display: flex; gap: .6rem; }
  #composer textarea {
    flex: 1; resize: none; background: var(--panel); border: 1px solid var(--border); color: var(--text);
    border-radius: 18px; padding: .65rem .9rem; font-size: .92rem; font-family: inherit; min-height: 2.6rem; max-height: 8rem;
  }
  #composer textarea:focus { outline: none; border-color: var(--accent); }
  #composer button { background: var(--accent); border: none; color: #fff; border-radius: 999px; padding: 0 1.3rem; font-size: .9rem; font-weight: 600; font-family: inherit; cursor: pointer; }
  #composer button:disabled { opacity: .4; cursor: default; }
  .attach-btn {
    display: flex; align-items: center; justify-content: center; width: 2.6rem; min-width: 2.6rem;
    background: none; border: 1px solid var(--border); border-radius: 999px; cursor: pointer; font-size: 1.1rem; color: var(--muted);
  }
  .attach-btn:hover { color: var(--text); border-color: var(--muted); }
  .attach-preview { display: flex; align-items: center; gap: .5rem; font-size: .8rem; color: var(--muted); }
  .attach-preview button { background: none; border: none; color: var(--bad); cursor: pointer; font-size: .85rem; padding: 0; }
  #status { text-align: center; color: var(--muted); font-size: .8rem; padding: .3rem; }
  .error { color: var(--bad); }

  .pane-scroll { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 1.2rem; max-width: 960px; margin: 0 auto; width: 100%; }
  /* 管理タブだけ.pane-scrollの960px中央寄せを解除する（2026-09-13追加）。
     履歴/お気に入り/チャットは読みやすさ重視の文章コンテンツなので960px幅の
     中央寄せが適切だが、管理タブはサイドバー+表という横に広いレイアウトのため、
     同じ制限をかけるとサイドバーが画面中央付近まで押し出され、表の表示領域も
     狭くなってしまう（実機報告：「中央の幅もっと広げてほしい」「サイドバーは
     左端くらいまで移動させて確保したい」）。 */
  .admin-pane-scroll { max-width: 1800px; margin: 0; }
  .section { border-bottom: 1px solid var(--border); padding: 0 0 1.6rem; margin-bottom: 1.6rem; max-width: 100%; }
  .section:last-child { border-bottom: none; }
  .section h2 { font-size: 1rem; font-weight: 600; margin: 0 0 .9rem; letter-spacing: -.01em; }
  .field-row { display: flex; gap: .6rem; flex-wrap: wrap; margin-bottom: .6rem; align-items: center; }
  .field-row label { font-size: .78rem; color: var(--muted); min-width: 110px; }
  .field-row input[type="text"], .field-row input[type="number"] {
    flex: 1; min-width: 160px; background: var(--panel); border: 1px solid var(--border); color: var(--text);
    border-radius: 10px; padding: .45rem .7rem; font-size: .85rem; font-family: inherit;
  }
  .field-row input:focus { outline: none; border-color: var(--accent); }
  .checks { display: flex; gap: .5rem; flex-wrap: wrap; }
  .checks label { display: flex; align-items: center; gap: .3rem; font-size: .8rem; background: var(--panel); border: 1px solid var(--border); border-radius: 999px; padding: .3rem .7rem; }
  .table-scroll { overflow-x: auto; max-width: 100%; }
  table.admin-table { width: 100%; border-collapse: collapse; font-size: .82rem; table-layout: fixed; }
  table.admin-table th, table.admin-table td { text-align: left; padding: .5rem .5rem; border-bottom: 1px solid var(--border); word-break: break-all; }
  /* 実証実験の回答の一覧は列が多い。自由記述の列は、折り返して全文を見せる */
  table.admin-table.pilot-answers { table-layout: auto; min-width: 1500px; }
  table.admin-table.pilot-answers td, table.admin-table.pilot-answers th { word-break: normal; overflow-wrap: anywhere; }
  table.admin-table.pilot-answers td.pilot-comment { min-width: 18rem; white-space: pre-wrap; }
  /* 発行済みキー一覧は列が多い。均等割り(fixed)だと見出しが隣の列に重なるので、中身に合わせて幅を取り、足りなければ横にスクロールする */
  table.admin-table#keysTable { table-layout: auto; min-width: 780px; }
  /* 6 列に整理（2026-11-17）: 最終利用は名前の下、使用率（ドーナツ）は RAG 予算の横へ。作成日と予算の自動リセットは、行を開くと出る（消してはいない）。 */
  #keysTable .key-name { display: flex; align-items: flex-start; gap: .3rem; }
  #keysTable .key-name .sub, #keysTable td .sub { display: block; font-size: .72rem; color: var(--row-sub); font-weight: 400; margin-top: .15rem; word-break: normal; }
  #keysTable .key-expand { background: none; border: none; color: var(--muted); cursor: pointer; padding: .1rem .25rem; font: inherit; line-height: 1; border-radius: 6px; flex-shrink: 0; }
  #keysTable .key-expand:hover { color: var(--text); background: var(--panel); }
  #keysTable .key-expand:focus-visible, #keysTable .reset-link:focus-visible { outline: 2px solid var(--teal-text); outline-offset: 1px; }
  #keysTable .key-expand .chev { display: inline-block; font-size: .95rem; }
  #keysTable th:nth-child(1) { width: 27%; }
  #keysTable td:nth-child(5) { min-width: 16rem; }
  #keysTable td:nth-child(6) { white-space: nowrap; width: 1%; word-break: normal; }
  #keysTable td:nth-child(2), #keysTable td:nth-child(3), #keysTable td:nth-child(4) { word-break: normal; }
  #keysTable .btn { white-space: nowrap; }
  #keysTable .key-expand[aria-expanded="true"] .chev { transform: rotate(90deg); }
  #keysTable .budget-line { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; }
  #keysTable .reset-link { background: none; border: none; padding: 0; margin-top: .15rem; font: inherit; font-size: .72rem; color: var(--accent-text); cursor: pointer; text-decoration: underline; text-align: left; }
  #keysTable tr.key-detail-row > td { background: var(--panel); border-bottom: 1px solid var(--border); }
  #keysTable .key-detail { display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: .8rem 1.5rem; word-break: normal; }
  #keysTable .key-detail h4 { margin: 0 0 .2rem; font-size: .74rem; color: var(--muted); font-weight: 600; }
  #keysTable .key-detail .reset-controls { margin-top: 0; }
  @keyframes detail-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: translateY(0); } }
  @media (prefers-reduced-motion: no-preference) {
    #keysTable .key-expand .chev { transition: transform var(--dur-instant) var(--ease-move); }
    #keysTable .key-detail.opening { animation: detail-in var(--dur-open) var(--ease-out) 1; }
  }
  .reset-controls { margin-top: .35rem; display: flex; flex-direction: column; gap: .25rem; }
  .reset-controls .hint { font-size: .72rem; color: var(--muted); }
  .reset-controls .reset-row { display: flex; flex-wrap: wrap; gap: .3rem; align-items: center; }
  table.admin-table th { color: var(--muted); font-weight: 600; font-size: .72rem; letter-spacing: .02em; }
  .keybox { background: var(--panel); border: 1px solid var(--teal); border-radius: 12px; padding: .6rem .8rem; font-family: monospace; font-size: .85rem; word-break: break-all; margin-top: .5rem; }
  .keybox-row { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; margin-top: .35rem; }
  .keybox-row code { word-break: break-all; }
  .hint { color: var(--muted); font-size: .78rem; margin: .3rem 0 0; }
  #kbSyncProgress { white-space: pre-line; }
  #myBudget { white-space: nowrap; display: inline-flex; align-items: center; }
  .budget-low { color: var(--bad); font-weight: 600; }
  .radial-progress { vertical-align: middle; margin-right: .2rem; }
  /* ---- 状態変化(ばね。2026-11-26): 回答のコピー・質問の文字数・予算のメーター。動かすのは transform と opacity だけ ---- */
  .act-btn .ic-swap { position: relative; display: inline-block; width: 1.1rem; height: 1.1rem; }
  .act-btn .ic-swap .icon { position: absolute; inset: 0; }
  .act-btn .ic-swap .ic-ok { color: var(--good); opacity: 0; }
  .q-limit { display: inline-flex; align-items: center; gap: .3rem; align-self: center; font-size: .78rem; color: var(--muted); font-variant-numeric: var(--font-num); }
  .q-limit[hidden] { display: none; }
  .q-limit svg { width: 24px; height: 24px; transform: rotate(-90deg); flex: none; }
  .q-limit .q-track { stroke: var(--border); }
  .q-limit .q-fill { stroke: var(--muted); }
  .q-limit.is-near .q-fill { stroke: var(--highlight); }
  .q-limit.is-near .q-limit-n { color: var(--highlight); }
  .q-limit.is-over .q-fill { stroke: var(--bad); }
  .q-limit.is-over .q-limit-n { color: var(--bad); font-weight: 600; }
  .budget-meter { display: inline-block; width: 44px; height: 6px; border-radius: 999px; background: var(--border); overflow: hidden; margin-right: .3rem; vertical-align: middle; }
  .budget-meter-fill { display: block; width: 100%; height: 100%; border-radius: inherit; background: var(--accent); transform-origin: left center; }
  .budget-meter.is-low .budget-meter-fill { background: var(--bad); }

  /* 権限の詳細化（2026-09-10追加）: editorロールには管理者専用セクションを一切見せない。
     実際の権限チェックは各/admin/*エンドポイント側（requireAdmin/requireKnowledgeEditor）が
     唯一の正であり、これはあくまでUIの見た目を整えるためのもの（既存のnav.tabs button
     [data-tab="admin"].hidden-tabと同じ方針）。 */
  /* !important: このクラスをボタン（display:inline-flex等）とサブパネル
     （.admin-subpanel.active { display:block }）の両方に使い回すため、要素ごとの
     既定表示指定に必ず勝つようにしておく（2026-09-10: サブナビ導入に伴う対策）。 */
  body[data-role="editor"] .admin-only-section { display: none !important; }
  .role-badge { display: inline-block; padding: .1rem .55rem; border-radius: 999px; font-size: .72rem; font-weight: 600; border: 1px solid var(--border); }
  .role-badge.admin { color: var(--accent-text); border-color: var(--accent); }
  .role-badge.editor { color: var(--teal-text); border-color: var(--teal); }
  .role-badge.member, .role-badge.guest { color: var(--muted); }
  .role-select { background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: 8px; padding: .2rem .4rem; font-size: .78rem; font-family: inherit; }

  /* 別プロジェクト管理コンソールのOverview/Billingページ（添付画像）を参考にしたKPIカード
     （2026-09-10追加）。既存のDala方針（枠線ゼロ・無シャドウ）は保ちつつ、hairlineの
     区切りだけを使った軽量なカードにしている。 */
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: .8rem; margin-bottom: 1.2rem; }
  .kpi-card { background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: .9rem 1rem; }
  .kpi-card .kpi-label { font-size: .74rem; color: var(--muted); margin-bottom: .3rem; }
  .kpi-card .kpi-value { font-size: 1.4rem; font-weight: 700; letter-spacing: -.01em; }
  .kpi-card .kpi-sub { font-size: .72rem; color: var(--muted); margin-top: .2rem; }

  /* 管理タブのサブナビ（2026-09-10追加、2026-09-11に横並びピルから左サイドバーへ変更）。
     「ユーザーによって見たいもの/見なくていいものが違う」というフィードバックを受け、
     従来1本の長いスクロールだった管理タブをガイド/Overview/ナレッジ登録/ユーザー・権限/
     namespace管理/利用状況・コスト/システムの7グループに分割した。グループ数が増え
     横並びピルだと窮屈になったため、GitHub/Slack/NotionのSettings画面と同じ「深い
     設定領域は左サイドバー」という構成に変更。トップレベルのnav.tabs（チャット/グラフ
     等）はチャット利用が主目的で項目数も少ないため、横並びのままにしている。 */
  /* 2026-09-13修正: .autorefresh-boxが.admin-subnavと並ぶ独立したフレックス
     アイテムになっており（.admin-layoutの直接の子）、意図した「サイドバーの下部」
     ではなく別カラムとして扱われ、結果としてコンテンツ側の幅を圧迫していた不具合の
     修正（実機報告：「サブメニューを左端にし、中央の情報を広く確保してください」）。
     サブナビと自動更新コントロールを.admin-sidebarという1つの縦積みコンテナに
     まとめ、.admin-layoutの子は「サイドバー1個・コンテンツ1個」の2つだけにした。
     これでサイドバーは常に左端の固定幅1カラムに収まり、コンテンツ側が残り幅を
     すべて使えるようになる。 */
  .admin-layout { display: flex; gap: 1.6rem; align-items: flex-start; }
  .admin-sidebar { display: flex; flex-direction: column; flex-shrink: 0; width: 168px; }
  .admin-subnav {
    display: flex; flex-direction: column; gap: .1rem;
    border-right: 1px solid var(--border); padding-right: 1rem;
  }
  .admin-subnav button {
    background: none; border: none; border-left: 2px solid transparent; border-radius: 0;
    color: var(--muted); padding: .55rem .7rem; font-size: .84rem; font-weight: 600; cursor: pointer;
    font-family: inherit; text-align: left; white-space: normal;
  }
  .subnav-group { font-size: .72rem; color: var(--muted); letter-spacing: .04em; margin: .8rem 0 .2rem .6rem; }
  .subnav-group:first-child { margin-top: 0; }
  .admin-subnav button.active { color: var(--accent-text); border-left-color: var(--accent); background: var(--panel); border-radius: 0 8px 8px 0; }
  .admin-content { flex: 1; min-width: 0; }
  details.sync-settings { border: 1px solid var(--border); border-radius: 12px; padding: .7rem 1.2rem; margin-bottom: 1.2rem; }
  details.sync-settings > summary { cursor: pointer; font-weight: 700; font-size: .95rem; }
  details.sync-settings[open] > summary { margin-bottom: .8rem; }
  /* U3: 管理タブの右サマリ（予算・ナレッジ量・連携）。広い画面でだけ出す。状態は色だけでなく文字でも示す。 */
  .admin-summary { display: none; width: 260px; flex: none; border: 1px solid var(--border); border-radius: 12px; padding: .9rem 1rem; position: sticky; top: .5rem; }
  .admin-summary h3 { margin: 0 0 .5rem; font-size: .85rem; }
  .admin-summary section { margin-bottom: 1rem; }
  .admin-summary section:last-child { margin-bottom: 0; }
  .sum-row { display: flex; justify-content: space-between; gap: .5rem; font-size: .78rem; color: var(--muted); margin-bottom: .2rem; font-variant-numeric: var(--font-num); }
  .sum-bar { display: flex; height: 6px; border-radius: 999px; overflow: hidden; background: var(--border); margin-bottom: .5rem; }
  .sum-bar span { height: 100%; }
  .sum-note { font-size: .74rem; color: var(--row-sub); }
  @media (min-width: 1250px) { .admin-summary { display: block; } }
  .admin-subpanel { display: none; }
  .admin-subpanel.active { display: block; }
  .autorefresh-box { display: flex; flex-direction: column; gap: .4rem; margin-top: 1rem; padding-top: .8rem; border-top: 1px solid var(--border); border-right: 1px solid var(--border); padding-right: 1rem; font-size: .8rem; color: var(--muted2); }
  .autorefresh-box label { display: flex; align-items: center; gap: .4rem; }
  /* 管理タブの中でだけ、狭い画面ではサイドバーを諦めて横並びに戻す（親ページ全体を
     レスポンシブ対応するのは大掛かりなため、この場所限定の妥協策）。 */
  @media (max-width: 720px) {
    .admin-layout { flex-direction: column; }
    .admin-sidebar { width: auto; }
    .admin-subnav { flex-direction: row; flex-wrap: wrap; border-right: none; border-bottom: 1px solid var(--border); padding-right: 0; padding-bottom: .5rem; }
    .admin-subnav button.active { border-left-color: transparent; border-bottom: 2px solid var(--accent); border-radius: 0; background: none; }
    .autorefresh-box { flex-direction: row; align-items: center; border-right: none; padding-right: 0; }
  }
  .guide-block { margin-bottom: 1.4rem; }
  .guide-block h3 { font-size: .88rem; font-weight: 600; margin: 0 0 .4rem; color: var(--text); }
  .guide-block p, .guide-block li { font-size: .82rem; color: var(--muted2); line-height: 1.7; }
  .guide-block ul { margin: .3rem 0; padding-left: 1.2rem; }
  .role-table { width: 100%; border-collapse: collapse; font-size: .8rem; margin-top: .4rem; }
  .role-table th, .role-table td { text-align: left; padding: .4rem .6rem; border-bottom: 1px solid var(--border); }
  .role-table th { color: var(--muted); font-weight: 600; font-size: .72rem; }

  /* Overview/Knowledgeの2カラムミニリスト（別プロジェクト参考画像の"Plan Distribution"/
     "Top Agents by Token Usage"に相当、2026-09-10追加）。 */
  .overview-cols { display: flex; gap: 1.2rem; flex-wrap: wrap; margin-top: 1rem; }
  .overview-col { flex: 1; min-width: 220px; }
  .overview-col h3 { font-size: .82rem; font-weight: 600; margin: 0 0 .5rem; color: var(--text); }
  .mini-list { list-style: none; margin: 0; padding: 0; }
  .mini-list li { display: flex; justify-content: space-between; align-items: center; padding: .4rem 0; border-bottom: 1px solid var(--border); font-size: .82rem; }
  .mini-list li:last-child { border-bottom: none; }
  .mini-list .mini-label { display: flex; align-items: center; gap: .5rem; color: var(--muted2); }
  .mini-list .mini-value { font-weight: 600; }
  .mini-list .empty { color: var(--muted); font-size: .8rem; padding: .4rem 0; }

  #graphContainer { flex: 1; position: relative; overflow: hidden; background: var(--bg); }
  #graphContainer canvas { display: block; }
  .graph-toolbar { display: flex; gap: .6rem; align-items: center; padding: .6rem 1.2rem; border-bottom: 1px solid var(--border); font-size: .82rem; color: var(--muted); }
  #graphDetail {
    position: absolute; top: .8rem; right: .8rem; width: 260px; max-height: calc(100% - 1.6rem);
    overflow-y: auto; background: var(--panel); border: 1px solid var(--border); border-radius: 16px;
    padding: .8rem 1rem; font-size: .8rem; display: none;
  }
  #graphDetail.visible { display: block; }
  #graphDetail h3 { font-size: .88rem; margin: 0 0 .4rem; word-break: break-word; }
  #graphDetail .ns { color: var(--muted); margin-bottom: .5rem; }
  #graphDetail ul { margin: .3rem 0 0; padding-left: 1.1rem; }
  #graphDetail li { margin-bottom: .2rem; word-break: break-word; }
  #graphDetail .close-btn { position: absolute; top: .5rem; right: .6rem; background: none; border: none; color: var(--muted); cursor: pointer; font-size: 1rem; }

  #graphControls {
    position: absolute; top: .8rem; left: .8rem; width: 220px; max-height: calc(100% - 1.6rem);
    overflow-y: auto; background: var(--panel); border: 1px solid var(--border); border-radius: 16px;
    padding: .8rem 1rem; font-size: .78rem;
  }
  #graphControls h4 { font-size: .8rem; margin: 0 0 .4rem; color: var(--muted); }
  #graphControls .slider-row { margin-bottom: .8rem; }
  #graphControls .slider-row label { display: flex; justify-content: space-between; color: var(--muted); margin-bottom: .2rem; }
  #graphControls input[type="range"] { width: 100%; accent-color: var(--accent); }
  #graphPlayPause { width: 100%; margin-bottom: .8rem; }
  #graphLegend { list-style: none; margin: 0; padding: 0; }
  #graphLegend li { display: flex; align-items: center; gap: .4rem; padding: .2rem 0; cursor: pointer; }
  #graphLegend .swatch { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
  #graphLegend .ns-label { flex: 1; word-break: break-all; }
  #graphLegend .ns-count { color: var(--muted); }

  .usage-chart-wrap { overflow-x: auto; }
  #usageChart { display: block; }
  .donut-cell { display: flex; align-items: center; gap: .5rem; }

  /* チャット空状態のヒーロービジュアル（2026-09-04追加）。まだ何も質問していない間だけ、
     このユーザーが実際にアクセスできるナレッジベースのノードを小さな三角形の粒子群として
     アンビエント表示する（Dalaスタイルガイドの「粒子群」モチーフを、装飾ではなく
     実データで表現したもの）。最初の質問を送った時点で#messagesに切り替える。 */
  #chatHero { flex: 1; display: none; min-height: 0; width: 100%; }
  #tab-chat.chat-empty #chatHero { display: block; }
  #tab-chat.chat-empty #messages { display: none; }
  #tab-chat.chat-empty #chatBody { display: none; }

  /* U2: 会話（中央）＋出典パネル（右）。出典パネルは広い画面でだけ出し、狭い画面では従来の
     「参照した情報源」折りたたみを使う。行 = 記号（namespace色の丸）+ 文書名 + 副題 + 関連度（右揃え）。 */
  #chatBody { display: flex; flex: 1; min-height: 0; }
  #chatBody #messages { flex: 1; min-width: 0; }
  #sourcePanel { display: none; width: 300px; flex: none; border-left: 1px solid var(--border); overflow-y: auto; padding: 1rem; }
  #sourcePanel h3 { margin: 0 0 .5rem; font-size: .85rem; }
  .src-sort { display: flex; gap: .4rem; margin-bottom: .6rem; }
  .src-sort button { background: none; border: 1px solid var(--border); border-radius: 999px; color: var(--muted); font-family: inherit; font-size: .72rem; padding: .1rem .6rem; cursor: pointer; }
  .src-sort button.active { color: var(--accent-text); border-color: var(--accent); }
  .src-row { display: grid; grid-template-columns: .7rem 1fr auto; gap: .5rem; align-items: start; padding: .5rem .3rem; border-bottom: 1px solid var(--border); cursor: pointer; border-radius: 6px; }
  .src-row:hover { background: var(--panel); }
  .src-dot { width: 8px; height: 8px; border-radius: 50%; margin-top: .35rem; }
  .src-name { font-size: .82rem; word-break: break-all; }
  .src-sub { font-size: .72rem; color: var(--row-sub); }
  .rarity { display: inline-block; margin-right: .35rem; padding: 0 .35rem; border: 1px solid var(--border); border-radius: 4px; font-size: .66rem; font-weight: 700; color: var(--muted); }
  .rarity.sr { color: var(--highlight); border-color: var(--highlight); }
  .src-score { font-size: .78rem; color: var(--muted); font-variant-numeric: var(--font-num); text-align: right; }
  @media (min-width: 1000px) {
    #chatBody.has-sources #sourcePanel { display: block; }
    #chatBody.has-sources details.sources { display: none; }
  }

  /* ---------- ポップアップ（モーダル、2026-10-08追加。別プロジェクトのAddKnowledgeModal等を参考） ---------- */
  .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.62); z-index: 900; display: flex; align-items: center; justify-content: center; padding: 1rem; }
  .modal { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 14px; width: min(680px, 100%); max-height: calc(100vh - 2rem); display: flex; flex-direction: column; box-shadow: 0 20px 60px rgba(0,0,0,.5); outline: none; }
  .modal.wide { width: min(860px, 100%); }
  .modal-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; padding: 1rem 1.2rem .6rem; }
  .modal-header h3 { margin: 0; font-size: 1.05rem; }
  .modal-close { background: none; border: none; color: var(--muted); font-size: 1.1rem; cursor: pointer; padding: .2rem .5rem; border-radius: 6px; }
  .modal-close:hover { color: var(--text); background: var(--panel); }
  .modal-steps { display: flex; gap: .4rem; padding: 0 1.2rem .7rem; flex-wrap: wrap; }
  .modal-step { display: flex; align-items: center; gap: .4rem; font-size: .78rem; color: var(--muted); padding: .2rem .6rem; border: 1px solid var(--border); border-radius: 999px; }
  .modal-step .idx { width: 1.15rem; height: 1.15rem; border-radius: 50%; background: var(--border); color: var(--text); display: inline-flex; align-items: center; justify-content: center; font-size: .7rem; }
  .modal-step.active { color: var(--text); border-color: var(--accent); }
  .modal-step.active .idx { background: var(--accent); color: #fff; }
  .modal-step.done .idx { background: var(--teal); color: #fff; }
  .modal-body { padding: .4rem 1.2rem 1rem; overflow-y: auto; flex: 1; }
  .modal-footer { display: flex; justify-content: flex-end; align-items: center; gap: .6rem; padding: .8rem 1.2rem; border-top: 1px solid var(--border); }
  .modal-footer .grow { flex: 1; color: var(--muted); font-size: .8rem; }
  .method-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: .6rem; margin: .4rem 0 1rem; }
  .method-card { text-align: left; background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: .8rem; cursor: pointer; color: var(--text); font-family: inherit; display: flex; flex-direction: column; gap: .25rem; }
  .method-card:hover { border-color: var(--muted); }
  .method-card.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .method-card .method-icon { font-size: 1.4rem; line-height: 1; }
  .method-card small { color: var(--muted); font-size: .76rem; }
  .modal-grid { display: grid; grid-template-columns: minmax(0, 1fr) 220px; gap: 1rem; }
  @media (max-width: 720px) { .modal-grid { grid-template-columns: 1fr; } }
  .modal-tips { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: .7rem .8rem; font-size: .78rem; color: var(--muted2); align-self: start; }
  .modal-tips h4 { margin: 0 0 .4rem; font-size: .8rem; color: var(--text); }
  .modal-tips ul { margin: 0; padding-left: 1.1rem; }
  .modal-tips li { margin-bottom: .3rem; }
  .dropzone { border: 2px dashed var(--border); border-radius: 12px; padding: 1.2rem; text-align: center; color: var(--muted); }
  .dropzone.drag-over { border-color: var(--accent); background: var(--panel); }
  .dropzone p { margin: .2rem 0; }
  .file-list { list-style: none; margin: .7rem 0 0; padding: 0; text-align: left; }
  .file-row { display: flex; align-items: center; gap: .5rem; padding: .35rem .5rem; border: 1px solid var(--border); border-radius: 8px; margin-bottom: .35rem; font-size: .82rem; background: var(--bg); }
  .file-row .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
  .file-row .size { color: var(--muted); font-size: .74rem; }
  .file-row .icon-btn { background: none; border: none; color: var(--muted); cursor: pointer; font-size: .9rem; }
  .file-row .icon-btn:hover { color: var(--bad); }
  .file-row.vertical { flex-direction: column; align-items: stretch; }
  .file-row .line { display: flex; align-items: center; gap: .5rem; }
  .file-row .err { color: var(--bad); font-size: .76rem; margin: .1rem 0 0 1.6rem; word-break: break-all; }
  .file-row .detail { color: var(--muted); font-size: .76rem; margin: .1rem 0 0 1.6rem; word-break: break-all; }
  .badge { font-size: .7rem; padding: .05rem .5rem; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); white-space: nowrap; }
  .badge.running { color: var(--highlight); border-color: var(--highlight); }
  .badge.ok { color: var(--teal-text); border-color: var(--teal); }
  .badge.error { color: var(--bad); border-color: var(--bad); }
  .progress-track { height: 8px; border-radius: 999px; background: var(--border); overflow: hidden; margin: .6rem 0; }
  .progress-bar { height: 100%; background: var(--accent); transition: width .25s; }
  /* 終わりが読めない処理（1ファイルの変換・文字起こしなど）は、割合を出さず、動く帯にする（2026-10-21） */
  /* 動かすのは transform(帯の幅 35% の 65/35 = 185.7% だけ右へ)。レイアウトを動かさない。動きを減らす設定では止める(読み込み中の例外も、そのときは静止)。 */
  .progress-bar.indeterminate { width: 35% !important; animation: progress-slide 1.2s ease-in-out infinite alternate; }
  @keyframes progress-slide { from { transform: translateX(0); } to { transform: translateX(185.7%); } }
  @media (prefers-reduced-motion: reduce) { .progress-bar.indeterminate { animation: none; } }
  .item-bar { height: 4px; border-radius: 999px; background: var(--border); overflow: hidden; margin-top: .35rem; }
  .item-bar > div { height: 100%; background: var(--accent); transition: width .25s; }
  .qa-pair { border: 1px solid var(--border); border-radius: 10px; padding: .6rem; margin-bottom: .6rem; background: var(--panel); }
  .qa-pair .head { display: flex; justify-content: space-between; align-items: center; font-size: .8rem; margin-bottom: .3rem; }
  .qa-pair textarea { width: 100%; box-sizing: border-box; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: .4rem; font-family: inherit; font-size: .85rem; margin-bottom: .3rem; resize: vertical; }
  .modal-note { font-size: .8rem; color: var(--muted); margin: .4rem 0; }
  .modal-error { font-size: .82rem; color: var(--bad); margin: .5rem 0; }
  .modal-fields label { display: block; font-size: .78rem; color: var(--muted); margin: .5rem 0 .2rem; }
  .modal-fields input[type="text"], .modal-fields input[type="number"], .modal-fields select, .modal-fields textarea { width: 100%; box-sizing: border-box; background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: 6px; padding: .4rem .5rem; font-family: inherit; font-size: .85rem; }
  .modal-fields .radio-row, .modal-fields .check-row { display: flex; align-items: center; gap: .4rem; font-size: .84rem; color: var(--text); margin: .25rem 0; }
  .modal-fields .radio-row input, .modal-fields .check-row input { width: auto; }
  .modal-fields details { margin-top: .6rem; border: 1px solid var(--border); border-radius: 8px; padding: .4rem .7rem; }
  .modal-fields summary { cursor: pointer; font-size: .82rem; color: var(--muted2); }
  .mcp-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: .6rem; margin: .4rem 0; }
  .mcp-card { text-align: left; background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: .8rem; cursor: pointer; color: var(--text); font-family: inherit; }
  .mcp-card:hover { border-color: var(--accent); }
  .mcp-card strong { display: flex; align-items: center; gap: .5rem; margin-bottom: .2rem; }
  .mcp-card small { color: var(--muted); font-size: .76rem; }
  .mcp-tools { list-style: none; margin: .5rem 0; padding: 0; max-height: 260px; overflow-y: auto; border: 1px solid var(--border); border-radius: 8px; }
  .mcp-tools li { padding: .4rem .6rem; border-bottom: 1px solid var(--border); font-size: .8rem; }
  .mcp-tools li:last-child { border-bottom: none; }
  .mcp-tools label { display: flex; gap: .5rem; align-items: flex-start; cursor: pointer; }
  .mcp-tools small { display: block; color: var(--muted); font-size: .74rem; margin-top: .1rem; }
  .mcp-status-list { list-style: none; margin: .5rem 0; padding: 0; }
  .mcp-status-list li { display: flex; align-items: center; gap: .5rem; padding: .3rem 0; font-size: .85rem; }
  .tool-calls { font-size: .76rem; color: var(--muted); margin-top: .3rem; }
  .pending-action { border: 1px solid var(--accent); border-radius: 10px; padding: .6rem .8rem; margin-top: .5rem; background: var(--panel); }
  .pending-action pre { max-height: 10rem; overflow: auto; font-size: .76rem; margin: .4rem 0; padding: .4rem; background: var(--bg, transparent); border-radius: 6px; white-space: pre-wrap; word-break: break-all; }
  .pending-action small { display: block; color: var(--muted); font-size: .76rem; }
  .pending-action-buttons { display: flex; gap: .5rem; margin-top: .5rem; }
  .ascii-critter { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .8rem; line-height: 1.1; color: var(--accent); margin: .6rem 0 0; /* 装飾(情報を担わない)なので、文字用の --accent-text にしない */ white-space: pre; user-select: none; text-align: center; }
  .ascii-critter .ascii-glow { color: var(--highlight); }
  .msg.skeleton .ascii-critter { margin: 0 0 .4rem; text-align: left; }
  /* Z20: 背景の生き物（選んだ人だけ。既定はなし）。画面の右下に、薄く。本文・操作部品の後ろ（z-index:-1）で、操作を邪魔しない。狭い画面では出さない。 */
  .ascii-wallpaper { position: fixed; right: 1rem; bottom: 1rem; z-index: -1; margin: 0; font-size: 1rem; opacity: .14; pointer-events: none; }
  :root[data-theme="light"] .ascii-wallpaper { opacity: .2; }
  @media (prefers-color-scheme: light) { :root:not([data-theme]) .ascii-wallpaper { opacity: .2; } }
  @media (max-width: 720px) { .ascii-wallpaper { display: none; } }
  /* Z20（2026-11-06）: 画面いっぱいの壁紙（波・星空・雨・渦・魚群・砂丘・格子）。薄く、操作は通す。 */
  .ascii-wallpaper.ascii-wallpaper-full { right: auto; bottom: auto; left: 0; top: 0; width: 100vw; height: 100vh; overflow: hidden; font-size: 14px; line-height: 1.15; opacity: .12; }
  :root[data-theme="light"] .ascii-wallpaper.ascii-wallpaper-full { opacity: .16; }
  @media (prefers-color-scheme: light) { :root:not([data-theme]) .ascii-wallpaper.ascii-wallpaper-full { opacity: .16; } }
  /* 曇りガラス（Z20）: 見出し・タブ・本文の面を、背景色を6割まぜた半透明にして、背後の壁紙をぼかす。文字は壁紙の上に直接のらない。
     非対応のブラウザでは何も起きない（ふだんの見た目のまま）。 */
  @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) and (background: color-mix(in srgb, red 50%, transparent)) {
    html.glass header, html.glass nav.tabs, html.glass .tabpanel {
      background: color-mix(in srgb, var(--bg) 62%, transparent);
      -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
    }
    /* ぼかすと文字の細かい模様が溶けて淡い靄になるので、曇りガラスのときだけ、壁紙を少し濃くする（本文は、背景色が6割以上かかるので読める） */
    html.glass .ascii-wallpaper.ascii-wallpaper-full { opacity: .3; }
  }
  /* ナレッジ一覧の一括操作・絞り込み（T13） */
  .kb-filters { margin-bottom: .5rem; }
  .kb-filters label { display: flex; align-items: center; gap: .3rem; font-size: .8rem; color: var(--muted); }
  .kb-bulk { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; margin-bottom: .6rem; }
  .kb-bulk .hint, .kb-filters .hint { margin: 0; }
  .admin-table th.kb-check, .admin-table td.kb-check { width: 2rem; text-align: center; }
  #kbListTable td:not(.kb-name) { white-space: nowrap; }
  .shortcut-table { width: 100%; border-collapse: collapse; font-size: .85rem; }
  .shortcut-table td { padding: .35rem .5rem; border-bottom: 1px solid var(--border); }
  .shortcut-table td:first-child { white-space: nowrap; }
  .shortcut-table kbd { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .8rem; border: 1px solid var(--border); border-radius: 5px; padding: .05rem .35rem; background: var(--panel); }
  .src-route { margin-top: 1rem; }
  .src-route h4 { margin: 0 0 .3rem; font-size: .8rem; color: var(--muted); font-weight: 600; }
  .route-tree, .route-tree ul { list-style: none; margin: 0; padding: 0; }
  .route-tree ul { margin-left: .5rem; padding-left: .8rem; border-left: 1px solid var(--border); }
  .route-tree li { font-size: .76rem; padding: .12rem 0; overflow-wrap: anywhere; }
  .route-tree li.dim { color: var(--muted); }
  .pinned-toolbar { display: flex; gap: .5rem; flex-wrap: wrap; margin-bottom: .6rem; align-items: center; }
  .sort-select { font-size: .8rem; max-width: 14rem; }
  /* 「どのユーザーで入っているか」の表示（キーの名前・役割・IDの先頭）。 */
  .whoami { font-size: .78rem; color: var(--muted); white-space: nowrap; padding: .12rem .6rem; border: 1px solid var(--border); border-radius: 999px; }
  .whoami:empty { display: none; }
  .whoami.role-admin { color: var(--accent-text); border-color: var(--accent); }
  /* 折りたたみ（管理画面のセクション）。見出しのボタンか見出しの文字で開閉。選んだ状態は、ブラウザに覚えておく。 */
  .fold-btn { background: none; border: none; color: var(--muted); cursor: pointer; padding: 0 .45rem 0 0; font: inherit; }
  .fold-btn::before { content: "▾"; display: inline-block; }
  .section.collapsed .fold-btn::before { content: "▸"; }
  .section.foldable h2 { cursor: pointer; user-select: none; }
  .section.collapsed > *:not(.card-head):not(h2) { display: none; }
  .section.collapsed { padding-bottom: .6rem; }
  th.sortable { cursor: pointer; user-select: none; }
  th.sortable:hover, th.sortable:focus-visible { color: var(--accent-text); outline: none; }
  th.sortable::after { content: " ↕"; opacity: .35; font-size: .85em; }
  th.sortable[aria-sort="ascending"]::after { content: " ▲"; opacity: 1; color: var(--accent-text); }
  th.sortable[aria-sort="descending"]::after { content: " ▼"; opacity: 1; color: var(--accent-text); }

  /* ---------- 別プロジェクトを参考にした画面構成（2026-10-08）：アクションバー・カード・システム選択・詳細 ---------- */
  .btn.outline { background: transparent; border: 1px solid var(--accent); color: var(--accent-text); }
  .btn.outline:hover { background: var(--panel); color: var(--accent-text); }
  .kb-toolbar { display: flex; gap: .6rem; flex-wrap: wrap; padding-bottom: 1rem; }
  .section.card { border: 1px solid var(--border); border-radius: 12px; padding: 1rem 1.2rem 1.1rem; margin-bottom: 1.2rem; }
  .card-head { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; margin-bottom: .7rem; }
  .card-head h2 { margin: 0; font-size: 1rem; flex: 1; min-width: 12rem; }
  .card-head select, .card-head input { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: .4rem .6rem; font-family: inherit; font-size: .85rem; }
  .kb-name { max-width: 30rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kb-doc-icon { margin-right: .45rem; }
  .pager { display: flex; align-items: center; justify-content: space-between; gap: 1rem; font-size: .8rem; color: var(--muted); margin-top: .7rem; flex-wrap: wrap; }
  .pager .pages { display: flex; align-items: center; gap: .5rem; }
  .pager select { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: .2rem .4rem; font-family: inherit; }
  .conn-list { list-style: none; margin: .4rem 0; padding: 0; }
  .conn-row { display: flex; align-items: center; gap: .6rem; padding: .6rem .4rem; border-bottom: 1px solid var(--border); cursor: pointer; flex-wrap: wrap; border-radius: 6px; }
  .conn-row:hover, .conn-row:focus-visible { background: var(--panel); outline: none; }
  .conn-row:last-child { border-bottom: none; }
  .conn-desc { color: var(--muted); font-size: .78rem; }
  .conn-empty { color: var(--muted); font-size: .85rem; padding: .4rem 0; }
  .chip { font-size: .75rem; padding: .1rem .65rem; border-radius: 999px; background: var(--panel); border: 1px solid var(--border); color: var(--muted2); }
  .chip.ok { color: var(--teal-text); border-color: var(--teal); }
  /* 登録ポップアップ：3つの帯状のステップ（別プロジェクトのナレッジ追加と同じ見せ方） */
  .modal-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: .5rem; padding: 0 1.2rem .8rem; }
  .modal-step { padding: .55rem .8rem; border-radius: 10px; border: none; background: var(--panel); font-size: .85rem; }
  .modal-step.active { background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--text); }
  .modal-step.done { background: color-mix(in srgb, var(--teal) 16%, transparent); }
  .method-card { align-items: center; text-align: center; padding: 1rem .8rem; }
  .method-card .method-icon { font-size: 1.7rem; }
  .row-icon { margin-right: .4rem; color: var(--muted); }
  .modal-close .icon, .icon-btn .icon { width: 1.1em; height: 1.1em; }
  .sys-icon .icon { width: 1em; height: 1em; }
  .method-card strong { font-size: .95rem; }
  .modal-tips ul { padding-left: 0; list-style: none; }
  .modal-tips li { display: flex; gap: .45rem; }
  .tip-check { color: var(--teal-text); font-weight: 700; }
  /* 連携するシステム：選択グリッド */
  .sys-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: .7rem; }
  .inline-check { display: flex; align-items: center; gap: .4rem; margin: .5rem 0; font-size: .85rem; color: var(--muted2); }
  .inline-check input { width: auto; }
  .mine-block { border: 1px solid var(--border); border-radius: 10px; padding: .8rem 1rem; margin-bottom: .8rem; }
  .mine-block h4 { margin: 0 0 .4rem; font-size: .95rem; display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
  .mine-block .field-row { margin: .4rem 0; }
  .mine-actions { display: flex; gap: .4rem; flex-wrap: wrap; margin-top: .5rem; }
  .mine-progress { white-space: pre-line; font-size: .8rem; color: var(--muted); margin-top: .4rem; }
  .sys-group-title { margin: 1rem 0 .5rem; font-size: .8rem; color: var(--muted); font-weight: 700; }
  .sys-group-title:first-child { margin-top: 0; }
  .sys-card { display: flex; align-items: center; gap: .8rem; text-align: left; background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: .9rem 1rem; cursor: pointer; color: var(--text); font-family: inherit; }
  .sys-card:hover, .sys-card:focus-visible { border-color: var(--accent); outline: none; }
  .sys-icon { font-size: 1.4rem; width: 2.4rem; height: 2.4rem; display: inline-flex; align-items: center; justify-content: center; border-radius: 10px; background: var(--panel); flex: none; }
  .sys-icon.big { width: 4rem; height: 4rem; font-size: 2rem; background: var(--bg); }
  .sys-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: .15rem; }
  .sys-text strong { font-size: .92rem; display: flex; gap: .4rem; align-items: center; flex-wrap: wrap; }
  .sys-text small { color: var(--muted); font-size: .76rem; }
  .sys-chevron { color: var(--muted); font-size: 1.5rem; }
  /* 連携するシステム：詳細（アカウント・アクセス範囲・セキュリティ） */
  .sys-hero { display: flex; gap: 1rem; align-items: center; background: color-mix(in srgb, var(--accent) 9%, var(--panel)); border-radius: 12px; padding: 1rem; margin-bottom: .8rem; }
  .sys-hero h4 { margin: 0 0 .2rem; font-size: 1.05rem; display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
  .sys-hero p { margin: .1rem 0; font-size: .85rem; color: var(--muted2); }
  .sys-hero p.sys-account { color: var(--accent-text); font-weight: 600; }
  .sys-rows { display: flex; flex-direction: column; gap: .5rem; }
  .sys-row { display: grid; grid-template-columns: 9.5rem 1fr; gap: .8rem; align-items: center; }
  .sys-row-label { font-size: .85rem; font-weight: 700; }
  .sys-val { background: var(--panel); border-radius: 8px; padding: .55rem .8rem; font-size: .84rem; color: var(--muted2); }
  .sys-panel { border: 1px solid var(--border); border-radius: 10px; padding: .8rem 1rem; margin-top: .8rem; }
  .sys-panel h4 { margin: 0 0 .4rem; font-size: .9rem; }
  @media (max-width: 640px) { .sys-row { grid-template-columns: 1fr; } .modal-steps { grid-template-columns: 1fr; } }
</style>
</head>
<body class="locked">

<header>
  <div class="header-row">
    <h1>Houdini 学習アシスタント</h1>
    <input type="password" id="apiKey" placeholder="APIキー（Bearer トークン）" autocomplete="off">
    <span id="whoami" class="whoami" title="いま入っているユーザー（キーの名前・役割・IDの先頭）"></span>
    <select id="namespaceFocus" title="検索対象を個別DBに絞り込む（精度向上）">
      <option value="">すべての資料から探す</option>
    </select>
    <select id="level" title="回答のレベル。basic・applied・advanced を選ぶと、同じレベルの資料に絞り（レベルの付いていない資料は残します）、説明の深さも合わせます。おまかせ＝資料は絞らず、これまでの質問（使った専門用語）から、説明がだんだん高度になります。">
      <option value="">説明: ふつう</option>
      <option value="auto">説明: おまかせ（使うほど深く）</option>
      <option value="basic">説明: やさしく（basic）</option>
      <option value="applied">説明: 仕組みまで（applied）</option>
      <option value="advanced">説明: 専門的に（advanced）</option>
    </select>
    <span id="myBudget" class="hint" title="自分のAPIキーのトークン予算残量"></span>
    <div class="settings-wrap">
      <button type="button" id="settingsBtn" class="settings-btn" aria-haspopup="true" aria-expanded="false" aria-controls="settingsMenu" title="自分用の連携・キー一覧・テーマ・背景・曇りガラス（Esc で閉じる）">設定</button>
      <div id="settingsMenu" class="settings-menu" role="group" aria-label="設定">
      <button type="button" id="myConnBtn" class="hidden" title="自分専用の連携（Gmail・Drive・カレンダー・Jira・Backlog・公式MCP）。他の人からは見えません">自分用の連携</button>
      <button type="button" id="themeToggle" title="テーマ切替（自動 / ライト / ダーク）">テーマ: 自動</button>
      <button type="button" id="changeKeyBtn" title="このブラウザに覚えた API キーを消して、入り直します（別の人のキーで入るとき・キーを変えたとき）">API キーを入れ直す</button>
      <select id="wallpaperSelect" aria-label="背景の壁紙" title="背景に、文字で描いた絵を薄く出す（既定はなし。動きを減らす設定のときは静止。狭い画面では出ない）">
        <option value="off" selected>背景: なし</option>
        <option value="critter">背景: クラゲ（右下）</option>
        <option value="wave">背景: 波</option>
        <option value="stars">背景: 星空</option>
        <option value="rain">背景: 雨</option>
        <option value="swirl">背景: 渦</option>
        <option value="school">背景: 魚群</option>
        <option value="dunes">背景: 砂丘</option>
        <option value="grid">背景: 格子</option>
      </select>
      <button type="button" id="glassToggle" title="見出し・タブ・本文の面を半透明にして、背後の壁紙をぼかす（既定はなし）">曇りガラス: なし</button>
      </div>
    </div>
  </div>
  <nav class="tabs">
    <button data-tab="chat" class="active">チャット</button>
    <button data-tab="graph" title="資料どうしのつながりを、立体の図で見ます">資料マップ</button>
    <button data-tab="history">履歴</button>
    <button data-tab="pinned">お気に入り</button>
    <button data-tab="admin">管理</button>
  </nav>
</header>

<div id="authGate" class="auth-card">
  <h2>Houdini 学習アシスタント</h2>
  <p class="auth-lead">Houdini の公式ドキュメントをもとに、質問に答えます。答えには、もとにした資料（出典）が付きます。</p>
  <label class="auth-label" for="apiKeyGate">管理者から受け取った API キーを貼り付けて、「はじめる」を押してください</label>
  <div class="auth-row">
    <input type="password" id="apiKeyGate" placeholder="API キーを貼り付け（Ctrl+V）" autocomplete="off">
    <button type="button" class="btn primary" id="apiKeyGateBtn">はじめる</button>
  </div>
  <p id="authGateMsg" class="hint">API キーを入力してください</p>
</div>

<!-- チャットタブ -->
<div class="tabpanel active" id="tab-chat">
  <div class="ns-bar">
    <div id="nsChips" class="ns-chips" aria-label="検索対象のnamespace"></div>
    <div class="ns-presets">
      <select id="nsPresetSelect" aria-label="検索範囲のプリセット"><option value="">プリセット</option></select>
      <button type="button" class="btn" id="nsPresetSave" title="いま選んでいる検索範囲に名前を付けて保存します">保存…</button>
      <button type="button" class="btn danger" id="nsPresetDelete" title="選んでいるプリセットを削除します">削除</button>
    </div>
  </div>
  <div class="graph-toolbar"><button class="btn" id="newThreadBtn" title="いまの会話を履歴に残して、新しい会話を始めます">＋ 新しい会話</button><details class="export-menu"><summary class="btn" title="いまの会話を、ファイルに保存します">書き出し ▾</summary><div class="export-items"><button class="btn" id="exportSessionBtn">Markdown で保存</button></div></details></div>
  <div id="chatWelcome">
    <h2>Houdini のことを、何でも聞いてください</h2>
    <p>ノードの使い方・エラーの意味・次に何をすればよいか、など。下の例を押すか、いちばん下の欄に自分の言葉で入力してください。</p>
    <div class="welcome-examples">
      <button type="button" data-q="SOP と DOP の違いは？">SOP と DOP の違いは？</button>
      <button type="button" data-q="Scatter で点の数を変えるには？">Scatter で点の数を変えるには？</button>
      <button type="button" data-q="Houdini でまず何から覚えればいい？">まず何から覚えればいい？</button>
      <button type="button" data-q="Attribute Wrangle で色を付けるには？">Wrangle で色を付けるには？</button>
    </div>
  </div>
  <canvas id="chatHero"></canvas>
  <div id="chatBody">
    <div id="messages"></div>
    <aside id="sourcePanel" aria-label="出典パネル"></aside>
  </div>
  <div id="status"></div>
  <div id="composer">
    <div id="imageAttachPreview" class="attach-preview" style="display:none;"></div>
    <label id="mcpToggleWrap" class="attach-preview" style="display:none; cursor:pointer;" title="検索結果で足りないとき、接続済みの外部サービス（公式MCP）の読み取り専用ツールで調べます。回答に、使ったサービスが表示されます"><input type="checkbox" id="mcpToggle"> <span id="mcpToggleLabel">外部サービスも使う</span></label>
    <div class="composer-row">
      <label class="attach-btn" title="画像を添付する（VLM入力。8MBまで、検索には使わず最終回答生成時にだけ渡す）"><svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M11 5L6 10a1.5 1.5 0 002 2l5-5a3 3 0 00-4.5-4L4 8a4.5 4.5 0 006.5 6"/></svg><input type="file" id="imageAttachInput" accept="image/*" style="display:none;"></label>
      <textarea id="input" placeholder="質問を入力（Enterで送信、Shift+Enterで改行）" rows="1"></textarea>
      <span id="qLimit" class="q-limit" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><circle class="q-track" cx="12" cy="12" r="9" fill="none" stroke-width="2.6"/><circle class="q-fill" cx="12" cy="12" r="9" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="56.55" stroke-dashoffset="56.55"/></svg><span class="q-limit-n" aria-live="polite"></span></span>
      <button id="send">送信</button>
    </div>
  </div>
</div>

<!-- グラフタブ -->
<div class="tabpanel" id="tab-graph">
  <div class="graph-toolbar">
    <button class="btn" id="graphRefresh">更新</button>
    <span id="graphStats">-</span>
    <span class="hint">ドラッグで回転・スクロールでズーム・ノードクリックで詳細表示</span>
  </div>
  <div id="graphContainer">
    <div id="graphControls">
      <button class="btn" id="graphPlayPause">⏸ 停止</button>
      <div class="slider-row">
        <label><span>反発力</span><span id="graphRepelVal">4000</span></label>
        <input type="range" id="graphRepel" min="500" max="12000" step="100" value="4000">
      </div>
      <div class="slider-row">
        <label><span>結集力</span><span id="graphCenterVal">0.0020</span></label>
        <input type="range" id="graphCenter" min="0" max="100" step="1" value="20">
      </div>
      <h4>DBごとの表示切替</h4>
      <ul id="graphLegend"></ul>
    </div>
    <div id="graphDetail">
      <button class="close-btn" id="graphDetailClose">×</button>
      <h3 id="graphDetailTitle"></h3>
      <div class="ns" id="graphDetailNs"></div>
      <div id="graphDetailType"></div>
      <div id="graphDetailSize"></div>
      <div id="graphDetailDate"></div>
      <div id="graphDetailDegree"></div>
      <ul id="graphDetailNeighbors"></ul>
    </div>
  </div>
</div>

<!-- 履歴タブ -->
<div class="tabpanel" id="tab-history">
  <div class="pane-scroll" id="historyPane">
    <p class="hint">このタブを開くと自動的に読み込まれます。</p>
  </div>
</div>

<!-- お気に入りタブ -->
<div class="tabpanel" id="tab-pinned">
  <div class="pane-scroll" id="pinnedPane">
    <p class="hint">このタブを開くと自動的に読み込まれます。</p>
  </div>
</div>

<!-- 管理タブ -->
<div class="tabpanel" id="tab-admin">
  <div class="pane-scroll admin-pane-scroll">
    <!-- サブナビをサイドバー化（2026-09-11）：グループ数が7まで増え、横並びピルだと
         窮屈になってきたための変更。GitHub/Slack/NotionのSettings画面と同じく
         「アプリ全体のトップナビは横並びのまま、深い設定領域だけ左サイドバー」という
         構成にした（管理タブ以外・トップレベルのnav.tabsはチャット利用が主目的なので
         横並びのまま変更していない）。JS側のセレクタ（.admin-subnav button /
         .admin-subpanel）は変更していないため、クリック時の切り替えロジックは
         そのまま流用できる。 -->
    <div class="admin-layout">
    <div class="admin-sidebar">
    <!-- サブナビ（2026-09-10追加）: 「ユーザーによって見たいもの/見なくていいものが
         違うので表示をもっと分割すべき」というフィードバックへの対応。ガイドと
         ナレッジ登録グループはeditorロールでも見え、それ以外はadmin-only-section
         （CSS側でeditorには非表示）にしている。 -->
    <!-- 2026-12-02: よく見る順に並べ、まとまり（日々の確認 / 資料 / 設定）の見出しを付け、言葉をやさしくした。
         data-subtab の値は変えていない（JS・バッジ・自動更新は、そのまま動く）。 -->
    <nav class="admin-subnav">
      <div class="subnav-group admin-only-section">日々の確認</div>
      <button data-subtab="overview" class="admin-only-section" title="利用者数・資料の数・今月の使用量のまとめ">概要</button>
      <button data-subtab="users" class="admin-only-section" title="API キーの発行・役割・予算と、使える量の追加申請">ユーザーと API キー</button>
      <button data-subtab="usage" class="admin-only-section" title="使用量・費用・答えられなかった質問・チュートリアルの評価と記録">利用状況・費用</button>
      <button data-subtab="pilot" class="admin-only-section" title="実証実験の集計・参加者・受け付ける回">実証実験</button>
      <div class="subnav-group">資料</div>
      <button data-subtab="knowledge" title="資料の登録・同期・連携（Drive・Notion・URL・動画など）">資料の登録</button>
      <button data-subtab="namespaces" class="admin-only-section" title="資料の区分（namespace）と、区分ごとの予算">資料の区分（namespace）</button>
      <div class="subnav-group">設定・説明</div>
      <button data-subtab="system" class="admin-only-section" title="設定のバックアップ・ヘルスチェック・資料の巻き戻し">システム・バックアップ</button>
      <button data-subtab="guide" class="active" title="管理タブでできること・役割ごとの見え方">管理タブの使い方</button>
    </nav>

    <!-- ダッシュボードの自動更新（2026-09-12追加）。コスト暴走をリアルタイムで
         監視しやすくするための機能。表示中のサブタブに応じて対象を絞って再読み込みする
         （常に全サブタブを更新すると、見ていない画面のぶんまで無駄な通信が走るため）。
         2026-09-13: .admin-subnavと同じ.admin-sidebar内に入れ、サイドバーとして
         1カラムにまとまるよう修正（元は.admin-layoutの直接の子で、意図せず
         コンテンツ側の幅を圧迫する独立カラムになっていた）。 -->
    <nav class="admin-toc" id="adminToc" aria-label="このページの内容"></nav>
    <div class="admin-only-section autorefresh-box">
      <label><input type="checkbox" id="autoRefreshToggle"> 自動更新</label>
      <select id="autoRefreshInterval" class="role-select">
        <option value="30000">30秒毎</option>
        <option value="60000" selected>1分毎</option>
        <option value="300000">5分毎</option>
      </select>
    </div>
    </div><!-- /.admin-sidebar -->

    <div class="admin-content">
    <!-- ガイド: admin/editor共通。各グループの役割とロールごとに何ができるかをまとめた
         静的な説明（houdini/python_panels/rag_chatbot.pyの「はじめに」タブと同じ方針）。 -->
    <div class="admin-subpanel active" data-subtab="guide">
      <div class="guide-block">
        <h3>管理タブについて</h3>
        <p>資料の登録・利用者と API キー・利用状況の確認をまとめて行うタブです。左の一覧は、よく見る順に「日々の確認」「資料」「設定・説明」に分けてあります。見える項目は、役割によって変わります（下の表）。</p>
      </div>
      <div class="guide-block">
        <h3>ロールごとにできること</h3>
        <table class="role-table">
          <thead><tr><th>ロール</th><th>できること</th><th>見えるグループ</th></tr></thead>
          <tbody>
            <tr><td><span class="role-badge admin">admin</span></td><td>すべての操作（ユーザー/キー管理・namespace管理・バックアップ・ヘルスチェック・利用状況/コスト閲覧・KBロールバックを含む）</td><td>全グループ</td></tr>
            <tr><td><span class="role-badge editor">editor</span></td><td>ナレッジ登録・KB同期の実行と履歴閲覧のみ</td><td>資料の登録・管理タブの使い方</td></tr>
            <tr><td><span class="role-badge member">member</span></td><td>チャット・資料マップ・履歴・お気に入りの利用のみ（管理タブ自体が非表示）</td><td>-</td></tr>
          </tbody>
        </table>
        <p class="hint">実際の権限チェックは各操作のサーバー側エンドポイントが行っており、この画面の表示/非表示はあくまで見た目の都合です。</p>
      </div>
      <div class="guide-block">
        <h3>各グループの役割</h3>
        <ul>
          <li><b>概要</b> — 資料の区分の数・発行済みキーの数・今月の使用量のまとめ。管理者は、管理タブを開くとここから始まります。</li>
          <li><b>ユーザーと API キー</b> — <b>使える量の追加申請</b>（未処理があると、左の一覧に数が出ます）・API キーの発行・役割の変更・削除・有効期限・予算。</li>
          <li><b>利用状況・費用</b> — 使用量、Claude/Gemini の推定費用、答えられなかった質問、Houdini チュートリアルの評価と<b>生成したチュートリアルの本文</b>、監査ログ。</li>
          <li><b>実証実験</b> — 集計・参加者ごとの記録・受け付ける回の切り替え。</li>
          <li><b>資料の登録</b> — Drive/Notion の同期・URL/YouTube/ファイル/FAQ/QA CSV の登録と、同期の履歴。外部サービスとの連携は、折りたたみの中です。編集者は、ここから始まります。</li>
          <li><b>資料の区分（namespace）</b> — 区分の作成・参考資料数の上限・予算のしきい値。</li>
          <li><b>システム・バックアップ</b> — 設定のバックアップ、ヘルスチェック・アラート通知、資料の巻き戻し（元に戻せない操作）。</li>
        </ul>
      </div>
    </div>

    <!-- Overview: admin専用 -->
    <div class="admin-subpanel admin-only-section" data-subtab="overview">
      <div class="section">
        <h2>概要</h2>
        <p class="hint">namespace・利用中キー・今月のRAG/Claude利用状況のサマリーです。</p>
        <div class="kpi-grid" id="adminOverviewKpis"></div>
        <div class="overview-cols">
          <div class="overview-col">
            <h3>ロール別キー内訳</h3>
            <ul class="mini-list" id="adminRoleBreakdown"></ul>
          </div>
          <div class="overview-col">
            <h3>ナレッジ登録量ランキング（namespace別）</h3>
            <ul class="mini-list" id="adminTopNamespaces"></ul>
          </div>
        </div>
      </div>
    </div>

    <!-- ナレッジ登録: admin/editor共通 -->
    <div class="admin-subpanel" data-subtab="knowledge">
      <div class="section kb-toolbar">
        <button class="btn primary" id="openKnowledgeModalBtn">＋ ナレッジを追加</button>
        <button class="btn outline" id="openSystemsModalBtn">＋ 連携するシステムを追加</button>
      </div>

      <div class="section card" id="kbListCard">
        <div class="card-head">
          <h2>登録済みナレッジ</h2>
          <select id="kbListNs" aria-label="namespace"></select>
          <input type="search" id="kbListSearch" placeholder="ナレッジを検索…">
          <select id="kbListSort" class="sort-select" aria-label="並べ替え">
            <option value="name-asc">名前順（あ→ん・A→Z）</option>
            <option value="name-desc">名前の逆順</option>
            <option value="updated-desc">更新が新しい順</option>
            <option value="updated-asc">更新が古い順</option>
            <option value="kind-asc">種類順</option>
          </select>
          <button class="btn" id="kbListRefresh">更新</button>
        </div>
        <div class="card-head kb-filters" id="kbListFilters">
          <label>種類 <select id="kbListKind" aria-label="種類で絞り込む"><option value="">すべて</option></select></label>
          <label>言語 <select id="kbListLang" aria-label="言語で絞り込む">
            <option value="">すべて</option><option value="日本語">日本語</option><option value="英語など">英語など</option><option value="不明">不明</option><option value="未判定">未判定</option>
          </select></label>
          <button class="btn" id="kbListReset" disabled>条件をリセット</button>
          <span id="kbListFilterNote" class="hint"></span>
        </div>
        <div class="kb-bulk" id="kbListBulk">
          <button class="btn danger" id="kbListDeleteSelected" disabled>選んだ0件を削除</button>
          <button class="btn danger" id="kbListDeleteAll" disabled>このnamespaceの全0件を削除</button>
          <span id="kbListBulkNote" class="hint"></span>
        </div>
        <div class="table-scroll"><table class="admin-table" id="kbListTable" data-sort-managed="1"><thead><tr><th class="kb-check"><input type="checkbox" id="kbListCheckAll" aria-label="このページをすべて選ぶ"></th><th data-sort-key="name">ナレッジ名</th><th data-sort-key="kind">種類</th><th>言語</th><th data-sort-key="updated">更新日時</th><th>操作</th></tr></thead><tbody></tbody></table></div>
        <div class="pager">
          <span id="kbListCount"></span>
          <span class="pages"><button class="btn" id="kbListPrev">‹</button><span id="kbListPageNo">1 / 1</span><button class="btn" id="kbListNext">›</button></span>
          <label>表示件数 <select id="kbListSize"><option value="10">10</option><option value="20" selected>20</option><option value="50">50</option><option value="100">100</option></select></label>
        </div>
        <p class="hint">登録時のopId単位でまとめて取り消す場合は、システムタブの「KBロールバック」を使います。</p>
      </div>

      <div class="section card" id="crawlSchedulesCard">
        <div class="card-head"><h2>定期の再クロール</h2><button class="btn" id="crawlSchedulesRefresh">更新</button></div>
        <p class="hint">サイトを毎日・毎週、自動で再クロールします。本文が変わっていないページは飛ばすので、変わったページだけが更新されます。「有効」にしたものだけが動きます（既定は無効）。共有namespaceは、連携の同期先に許可されたものだけです。大きなサイトは30分ごとに少しずつ進みます。</p>
        <ul class="conn-list" id="crawlSchedulesList"></ul>
        <div class="field-row"><label>URL</label><input type="text" id="schedUrl" placeholder="例: https://docs.example.com/"></div>
        <div class="field-row"><label>namespace</label><select id="schedNamespace"></select></div>
        <div class="field-row"><label>頻度・範囲</label>
          <select id="schedFrequency" class="role-select"><option value="weekly">毎週</option><option value="daily">毎日</option></select>
          <select id="schedDepth" class="role-select"><option value="0">起点のみ</option><option value="1" selected>リンク1階層</option><option value="2">リンク2階層</option></select>
          <input type="number" id="schedMaxPages" value="50" min="1" max="1000" style="width:6rem;"> ページまで</div>
        <button class="btn primary" id="schedAddBtn">スケジュールを追加（無効の状態で保存）</button>
      </div>

      <div class="section card" id="crawlJobsCard" style="display:none;">
        <div class="card-head"><h2>中断したクロール</h2><button class="btn" id="crawlJobsRefresh">更新</button></div>
        <p class="hint">通信が切れるなどして途中で止まったクロールです。「続きから再開」で、登録済みのページは飛ばして続きを実行します。</p>
        <ul class="conn-list" id="crawlJobsList"></ul>
        <div id="crawlJobsProgress" class="hint"></div>
      </div>

      <div class="section card" id="connectedSystemsCard">
        <div class="card-head"><h2>連携中のシステム</h2></div>
        <ul class="conn-list" id="connectedSystemsList"><li class="conn-empty">確認中…</li></ul>
        <p class="hint">※ 連携はこの管理画面（デプロイ全体）で共有されます。チャットから使えるのは、管理者が「チャットで使う」を許可した公式MCPの読み取り専用ツールだけです。</p>
      </div>

      <div class="section">
        <h2>namespaceごとのナレッジ登録状況</h2>
        <p class="hint">別プロジェクト管理コンソールの「Knowledge by Agent」を参考に追加（2026-09-10）。ファイル数・チャンク数は登録データから（最大10分前の集計）、最終更新日時は同期成功ログから集計しています。</p>
        <button class="btn" id="refreshKbOverview">再読み込み</button>
        <div class="table-scroll"><table class="admin-table" id="kbOverviewTable"><thead><tr><th>namespace</th><th>ファイル数</th><th>チャンク数</th><th>同期元</th><th>最終更新</th></tr></thead><tbody></tbody></table></div>
      </div>

      <div class="section">
        <h2>重複コンテンツの確認・削除</h2>
        <p class="hint">同じ内容がfile名違いで複数回登録されていないか確認します（URL登録とクロールの重複登録、Notion/Driveとの二重同期など）。先頭チャンクの本文＋文字数が完全一致するものだけを「重複」として検出します（近似一致は誤削除を避けるため対象外）。</p>
        <div class="field-row"><label>namespace</label><input type="text" id="dupCheckNamespace" placeholder="例: shared:houdini_docs"></div>
        <button class="btn" id="dupCheckBtn">重複チェック</button>
        <div id="dupCheckResult" class="hint"></div>
        <div id="dupCheckGroups"></div>
      </div>

      <div class="section">
        <h2>知識ベース同期</h2>
        <div class="field-row"><label>namespace</label><input type="text" id="kbNamespace" placeholder="例: shared:houdini21"></div>
        <div class="field-row"><label>Notion DB ID</label><input type="text" id="kbNotionId" placeholder="任意"></div>
        <div class="field-row"><label>Drive フォルダID</label><input type="text" id="kbDriveId" placeholder="任意"></div>
        <button class="btn" id="kbSetSourceBtn">同期元を設定</button>
        <div class="field-row"><label><input type="checkbox" id="kbNotifyErrorOnly" style="width:auto;"> Slack通知はエラーがあった時だけ</label></div>
        <div style="margin-top:.8rem;">
          <button class="btn" id="kbPreviewNotionBtn">Notionをプレビュー</button>
          <button class="btn" id="kbPreviewDriveBtn">Driveをプレビュー</button>
          <button class="btn primary" id="kbSyncNotionBtn">Notion同期を実行</button>
          <button class="btn primary" id="kbSyncDriveBtn">Drive同期を実行</button>
          <button class="btn" id="kbRetryFailedBtn" disabled>失敗ファイルだけ再同期</button>
        </div>
        <div id="kbSyncProgress" class="hint"></div>
      </div>

      <div class="section">
        <h2>同期履歴</h2>
        <button class="btn" id="refreshKbHistory">再読み込み</button>
        <select id="kbHistoryActor" class="role-select" aria-label="実行者で絞り込む"><option value="">実行者: すべて</option></select>
        <select id="kbHistoryStatus" class="role-select" aria-label="状態で絞り込む"><option value="">状態: すべて</option><option value="error">失敗のみ</option><option value="ok">成功のみ</option></select>
        <div class="table-scroll"><table class="admin-table" id="kbHistoryTable"><thead><tr><th>日時</th><th>実行者</th><th>opId</th><th>種別</th><th>namespace</th><th>ファイル</th><th>状態</th><th>詳細</th></tr></thead><tbody></tbody></table></div>
      </div>
    
      <details class="sync-settings" id="syncSettings">
        <summary>同期・通知の設定（Jira / Backlog / カレンダー / マップ / Slack）</summary>
      <div class="section" id="stagingCard">
        <h2>ステージング（受け皿 → 本番）</h2>
        <p class="hint">連携やクロールの取り込み先を「受け皿」のnamespaceにしておき、内容を確認してから本番のnamespaceへ移します（要らないものは破棄できます）。受け皿は連携の同期先に自動で許可され、本番側を許可リストに入れなければ、連携は本番へ直接書けません。</p>
        <ul class="conn-list" id="stagingList"><li class="conn-empty">確認中…</li></ul>
        <div class="field-row admin-only-section"><label>受け皿 → 本番</label><select id="stagingFrom"></select> → <select id="stagingTo"></select> <button class="btn" id="stagingSetBtn">組を登録</button></div>
      </div>

      <div class="section" id="syncTargetsCard">
        <h2>連携の同期先（許可リスト）</h2>
        <p class="hint">Jira・Backlog・カレンダー・Drive・Gmail・Notionの同期は、ここに入っている共有namespaceにだけ書き込めます（不要なデータで知識ベースが汚れるのを防ぐため）。各自の個人用namespace（personal:…）は対象外で、本人専用の接続から本人専用の索引にだけ取り込みます（右上の「自分用の連携」）。追加・削除は管理者だけです。外すと、そのnamespaceの自動同期もオフに戻ります。</p>
        <ul class="conn-list" id="syncTargetList"><li class="conn-empty">確認中…</li></ul>
        <div class="field-row admin-only-section"><label>追加</label><select id="syncTargetSelect"></select> <button class="btn" id="syncTargetAddBtn">許可する</button></div>
      </div>
      <div class="section">
        <h2>Jira</h2>
        <p class="hint">プロジェクトの課題（要約・説明・種別・ステータス）をnamespaceへ一括登録します。設定済みのプロジェクトは毎日自動で差分同期されます（更新された課題だけを追加登録。初回の全件取り込みは下の「Jira同期を実行」で行ってください）。</p>
        <div id="jiraOAuthStatus" class="hint">確認中…</div>
        <button class="btn primary" id="jiraConnectBtn">Jiraと接続する</button>
        <button class="btn danger" id="jiraDisconnectBtn" style="display:none;">接続を解除</button>
        <p class="hint" style="margin-top:.4rem;">上のボタンでブラウザ認証するだけで接続できます（推奨）。技術者向けに、APIトークンをJIRA_BASE_URL/JIRA_EMAIL/JIRA_API_TOKENとしてsecret登録する方式も引き続き使えます（README参照）。</p>
        <div class="field-row"><label>namespace</label><input type="text" id="jiraNamespace" placeholder="例: shared:project_x"></div>
        <div class="field-row"><label>プロジェクトキー</label><input type="text" id="jiraProjectKey" placeholder="例: PROJ"> <button class="btn danger" id="jiraClearBtn" title="連携を解除">解除</button></div>
        <div class="field-row"><label>候補から選ぶ</label><select id="jiraProjectPicker"><option value="">（「候補を取得」を押してください）</option></select> <button class="btn" id="jiraLoadProjectsBtn">候補を取得</button></div>
        <div class="field-row"><label>絞り込み条件（任意）</label><input type="text" id="jiraExtraJql" placeholder='例: status = "Done"（JQL形式）'></div>
        <label class="inline-check"><input type="checkbox" id="jiraAuto"> 毎日自動で同期する（このnamespaceだけ。既定はオフ）</label>
        <button class="btn" id="jiraSetSourceBtn">同期元を設定</button>
        <button class="btn" id="jiraPreviewBtn">プレビュー</button>
        <button class="btn" id="jiraTestConnectionBtn">接続テスト</button>
        <div style="margin-top:.6rem;">
          <button class="btn primary" id="jiraSyncBtn">Jira同期を実行</button>
          <button class="btn" id="jiraRetryFailedBtn" disabled>失敗課題だけ再同期</button>
        </div>
        <div id="jiraSyncProgress" class="hint" style="white-space:pre-line;"></div>
      </div>

      <div class="section">
        <h2>Backlog</h2>
        <p class="hint">プロジェクトの課題（要約・説明・種別・ステータス）をnamespaceへ一括登録します。設定済みのプロジェクトは毎日自動で差分同期されます（Jiraと同様、初回の全件取り込みは手動で行ってください）。</p>
        <div id="backlogOAuthStatus" class="hint">確認中…</div>
        <div class="field-row"><label>スペースURL</label><input type="text" id="backlogSpaceInput" placeholder="例: yourspace.backlog.com"></div>
        <button class="btn primary" id="backlogConnectBtn">Backlogと接続する</button>
        <button class="btn danger" id="backlogDisconnectBtn" style="display:none;">接続を解除</button>
        <p class="hint" style="margin-top:.4rem;">上のスペースURLを入力してボタンを押すだけで接続できます（推奨）。技術者向けに、APIキーをBACKLOG_SPACE_URL/BACKLOG_API_KEYとしてsecret登録する方式も引き続き使えます（README参照）。</p>
        <div class="field-row"><label>namespace</label><input type="text" id="backlogNamespace" placeholder="例: shared:project_x"></div>
        <div class="field-row"><label>プロジェクトキー/ID</label><input type="text" id="backlogProjectId" placeholder="例: PROJ"> <button class="btn danger" id="backlogClearBtn" title="連携を解除">解除</button></div>
        <div class="field-row"><label>候補から選ぶ</label><select id="backlogProjectPicker"><option value="">（「候補を取得」を押してください）</option></select> <button class="btn" id="backlogLoadProjectsBtn">候補を取得</button></div>
        <div class="field-row"><label>絞り込みキーワード（任意）</label><input type="text" id="backlogKeywordFilter" placeholder="要約・説明の部分一致"></div>
        <label class="inline-check"><input type="checkbox" id="backlogAuto"> 毎日自動で同期する（このnamespaceだけ。既定はオフ）</label>
        <button class="btn" id="backlogSetSourceBtn">同期元を設定</button>
        <button class="btn" id="backlogPreviewBtn">プレビュー</button>
        <button class="btn" id="backlogTestConnectionBtn">接続テスト</button>
        <div style="margin-top:.6rem;">
          <button class="btn primary" id="backlogSyncBtn">Backlog同期を実行</button>
          <button class="btn" id="backlogRetryFailedBtn" disabled>失敗課題だけ再同期</button>
        </div>
        <div id="backlogSyncProgress" class="hint" style="white-space:pre-line;"></div>
      </div>

      <div class="section">
        <h2>Googleカレンダー</h2>
        <p class="hint">予定（タイトル・日時・場所・説明）を過去7日〜未来90日分登録します。設定済みのカレンダーは毎日自動で同期されます。</p>
        <div id="calendarOAuthStatus" class="hint">確認中…</div>
        <button class="btn primary" id="calendarConnectBtn">Googleと接続する</button>
        <button class="btn danger" id="calendarDisconnectBtn" style="display:none;">接続を解除</button>
        <p class="hint" style="margin-top:.4rem;">上のボタンでご自身のGoogleアカウントを認証するだけで、そのアカウントが見えるカレンダーを連携できます（推奨）。技術者向けに、対象カレンダーをサービスアカウント（GOOGLE_SERVICE_ACCOUNT_JSONのclient_email）へ「閲覧者」共有する従来方式も引き続き使えます（README参照）。</p>
        <div class="field-row"><label>namespace</label><input type="text" id="calendarNamespace" placeholder="例: shared:team_schedule"></div>
        <div class="field-row"><label>カレンダーID</label><input type="text" id="calendarId" placeholder="例: xxxx@group.calendar.google.com"> <button class="btn danger" id="calendarClearBtn" title="連携を解除">解除</button></div>
        <div class="field-row"><label>候補から選ぶ</label><select id="calendarPicker"><option value="">（「候補を取得」を押してください）</option></select> <button class="btn" id="calendarLoadListBtn">候補を取得</button></div>
        <p class="hint">従来方式（サービスアカウント共有）の場合、共有した覚えのあるカレンダーでも候補に出てこないことがあります。その場合はIDを直接入力してください。</p>
        <label class="inline-check"><input type="checkbox" id="calendarAuto"> 毎日自動で同期する（このnamespaceだけ。既定はオフ）</label>
        <button class="btn" id="calendarSetSourceBtn">同期元を設定</button>
        <button class="btn" id="calendarPreviewBtn">プレビュー</button>
        <button class="btn" id="calendarTestConnectionBtn">接続テスト</button>
        <div style="margin-top:.6rem;">
          <button class="btn primary" id="calendarSyncBtn">カレンダー同期を実行</button>
          <button class="btn" id="calendarRetryFailedBtn" disabled>失敗予定だけ再同期</button>
        </div>
        <div id="calendarSyncProgress" class="hint" style="white-space:pre-line;"></div>
      </div>

      <div class="section">
        <h2>Google Drive</h2>
        <p class="hint">フォルダ内のドキュメントを登録します。上の「Drive同期」（フォルダIDの設定と同期の実行）と組み合わせて使います。ボタン一つで認証するだけで、そのアカウントが見えるフォルダを同期できます（読み取り専用）。従来のサービスアカウント方式（フォルダをサービスアカウントへ共有）もそのまま使えます。</p>
        <div id="driveOAuthStatus" class="hint">確認中…</div>
        <button class="btn primary" id="driveConnectBtn">Googleと接続する</button>
        <button class="btn danger" id="driveDisconnectBtn" style="display:none;">接続を解除</button>
      </div>

      <div class="section">
        <h2>Gmail</h2>
        <p class="hint">検索式（例: label:project-x newer_than:30d）に合うメールの件名・差出人・日時・本文を登録します（読み取り専用。添付ファイルは取り込みません）。検索式が空のnamespaceは同期されません。登録したメールは、そのnamespaceにアクセスできる全員が検索できるため、共有してよいラベルだけに絞るか、右上の「自分用の連携」から自分専用に取り込んでください。同期の前に、登録される件名の一覧（プレビュー）で確認できます。1回の同期は最大500通です。</p>
        <div id="gmailOAuthStatus" class="hint">確認中…</div>
        <button class="btn primary" id="gmailConnectBtn">Googleと接続する</button>
        <button class="btn danger" id="gmailDisconnectBtn" style="display:none;">接続を解除</button>
        <div class="field-row"><label>namespace</label><input type="text" id="gmailNamespace" placeholder="例: personal:me"></div>
        <div class="field-row"><label>検索式</label><input type="text" id="gmailQuery" placeholder="例: label:project-x newer_than:30d"> <button class="btn danger" id="gmailClearBtn" title="連携を解除">解除</button></div>
        <div class="field-row"><label>ラベルから選ぶ</label><select id="gmailPicker"><option value="">（「ラベルを取得」を押してください）</option></select> <button class="btn" id="gmailLoadLabelsBtn">ラベルを取得</button></div>
        <button class="btn" id="gmailSetSourceBtn">同期元を設定</button>
        <button class="btn" id="gmailPreviewBtn">プレビュー</button>
        <button class="btn" id="gmailTestConnectionBtn">接続テスト</button>
        <div style="margin-top:.6rem;">
          <button class="btn primary" id="gmailSyncBtn">Gmail同期を実行</button>
          <button class="btn" id="gmailRetryFailedBtn" disabled>失敗メールだけ再同期</button>
        </div>
        <div id="gmailSyncProgress" class="hint" style="white-space:pre-line;"></div>
      </div>

      <div class="section">
        <h2>Googleマップ</h2>
        <p class="hint">場所名・住所で検索し、住所・電話番号・営業時間などをnamespaceへ登録します（継続同期ではなく単発登録）。事前にGOOGLE_MAPS_API_KEYのsecret設定が必要です。</p>
        <button class="btn" id="mapsTestConnectionBtn">接続テスト</button>
        <div id="mapsTestConnectionResult" class="hint"></div>
        <div class="field-row" style="margin-top:.6rem;"><label>namespace</label><input type="text" id="mapsNamespace" placeholder="例: shared:store_info"></div>
        <div class="field-row"><label>場所名・住所</label><input type="text" id="mapsQuery" placeholder="例: 東京都渋谷区〇〇店"></div>
        <button class="btn primary" id="mapsImportBtn">登録</button>
        <div id="mapsImportResult" class="hint"></div>

        <p class="hint" style="margin-top:1rem;">複数件まとめて登録する場合は、1行に1件（場所名・住所）ずつ入力してください。</p>
        <div class="field-row"><label>namespace</label><input type="text" id="mapsCsvNamespace" placeholder="例: shared:store_info"></div>
        <textarea id="mapsCsvText" rows="6" style="width:100%; font-family:monospace; font-size:.8rem; background:var(--bg); color:var(--text); border:1px solid var(--border); border-radius:6px; padding:.5rem;" placeholder="東京都渋谷区〇〇店&#10;大阪府大阪市△△支店"></textarea>
        <button class="btn primary" id="mapsCsvImportBtn" style="margin-top:.5rem;">一括登録を実行</button>
        <div id="mapsCsvProgress" class="hint" style="white-space:pre-line;"></div>
      </div>

      <div class="section admin-only-section">
        <h2>通知連携（Slack / Gmail）</h2>
        <p class="hint">管理者向けの通知・アラート先です。</p>
        <div id="slackOAuthStatus" class="hint">確認中…</div>
        <button class="btn primary" id="slackConnectBtn">Slackワークスペースに追加</button>
        <button class="btn danger" id="slackDisconnectBtn" style="display:none;">接続を解除</button>
        <p class="hint" style="margin-top:.4rem;">上のボタンで通知先チャンネルを選ぶだけで接続できます（推奨）。技術者向けに、Incoming Webhook URLをSLACK_WEBHOOK_URLとしてsecret登録する従来方式も引き続き使えます。Gmail（サービスアカウント経由）は引き続きシークレット設定が必要です（README参照）。</p>
        <button class="btn" id="integrationsTestAlertBtn" style="margin-top:.6rem;">テスト通知を送信</button>
        <div id="integrationsTestAlertResult" class="hint"></div>
      </div>
    
      </details>
    </div>

    <!-- ユーザー・権限: admin専用 -->
    <div class="admin-subpanel admin-only-section" data-subtab="users">
      <div class="section">
        <h2>ユーザー概要</h2>
        <p class="hint">別プロジェクト管理コンソールのUsersページを参考に追加（2026-09-10）。</p>
        <div class="kpi-grid" id="usersOverviewKpis"></div>
      </div>

      <div class="section">
        <h2>使える量の追加申請</h2>
        <p class="hint">予算を使い切った利用者が、Houdiniパネルから送った追加の申請です。承認すると、その量だけ使用量を戻します（上限は変えません。2026-12-01追加）。</p>
        <div class="field-row">
          <label>状態</label>
          <select id="budgetRequestStatus">
            <option value="pending" selected>未処理</option>
            <option value="">すべて</option>
            <option value="approved">承認済み</option>
            <option value="rejected">却下</option>
          </select>
          <button class="btn" id="refreshBudgetRequests">再読み込み</button>
        </div>
        <div class="table-scroll"><table class="admin-table" id="budgetRequestsTable"><thead><tr><th>日時</th><th>ユーザー</th><th>種類</th><th>申請量</th><th>理由</th><th>状態</th><th></th></tr></thead><tbody></tbody></table></div>
      </div>

      <div class="section">
        <h2>新しいAPIキーを発行</h2>
        <div class="field-row"><label>名前</label><input type="text" id="newKeyName" placeholder="例: Unity Client, Alice"></div>
        <div class="field-row"><label>権限</label>
          <select id="newKeyRole" class="role-select">
            <option value="admin">管理者（全権限）</option>
            <option value="editor">ナレッジ登録権限者（ナレッジ登録・KB同期のみ）</option>
            <option value="member" selected>一般ユーザー（チャットのみ）</option>
          </select>
        </div>
        <div class="field-row"><label>RAGトークン上限</label><input type="number" id="newKeyCapacity" value="100000"></div>
        <div class="field-row"><label title="チュートリアル生成などで使うClaudeの予算">Claude予算</label><input type="number" id="newKeyClaudeCapacity" placeholder="空欄=無制限"></div>
        <div class="field-row"><label>有効期限</label>
          <select id="newKeyExpiry" class="role-select">
            <option value="0" selected>無期限</option>
            <option value="30">30日</option>
            <option value="90">90日</option>
            <option value="180">180日</option>
            <option value="365">1年</option>
          </select>
        </div>
        <div class="field-row"><label>アクセス可能namespace</label><div class="checks" id="newKeyNamespaces"></div></div>
        <button class="btn primary" id="createKeyBtn">APIキーを発行</button>
        <div id="newKeyResult"></div>
      </div>

      <div class="section">
        <h2>発行済みキー一覧</h2>
        <div class="field-row">
          <label>検索</label>
          <input type="text" id="keysSearch" placeholder="名前で絞り込み">
          <select id="keysRoleFilter" class="role-select">
            <option value="">すべてのロール</option>
            <option value="admin">管理者</option>
            <option value="editor">編集者</option>
            <option value="member">一般ユーザー</option>
          </select>
          <button class="btn" id="refreshKeys">再読み込み</button>
        </div>
        <div class="table-scroll"><table class="admin-table" id="keysTable"><thead><tr><th>名前 / 最終利用</th><th>ロール</th><th>有効期限</th><th title="使用量 / 上限と、使用率（ドーナツ）">RAG予算（使用率）</th><th title="チュートリアル生成などで使うClaudeの予算">Claude予算</th><th></th></tr></thead><tbody></tbody></table></div>
      </div>

    </div>

    <!-- namespace管理: admin専用 -->
    <div class="admin-subpanel admin-only-section" data-subtab="namespaces">
      <div class="section">
        <h2>namespace管理</h2>
        <div class="field-row"><label>namespace ID</label><input type="text" id="newNsId" placeholder="例: shared:new_topic"></div>
        <div class="field-row"><label>scope</label><select id="newNsScope"><option value="shared">shared</option><option value="personal">personal</option></select></div>
        <button class="btn primary" id="createNsBtn">作成</button>
        <button class="btn" id="refreshNs" style="margin-left:.5rem;">再読み込み</button>
        <p class="hint">参考資料数上限：この件数を超える分は検索結果から間引かれます（空欄=上限なし）。複数DBを横断検索した際、無関係なDBのチャンクが結果を圧迫するのを防ぐのに使えます。個人namespaceの名前欄には発行時に付けた表示名が出ます。</p>
        <div class="table-scroll"><table class="admin-table" id="nsTable"><thead><tr><th>namespace</th><th>scope</th><th>owner</th><th>参考資料数上限</th><th></th></tr></thead><tbody></tbody></table></div>
      </div>

      <div class="section">
        <h2>namespace別トークン予算・使用量</h2>
        <p class="hint">監視・アラート用のしきい値です（2026-09-12追加）。1クエリが複数namespaceを横断検索した場合、そのトークン数は関与した全namespaceに計上される概算のため、正確な予算「強制」ではありません。超過時はヘルスチェック（30分毎）でSlack/Gmailに通知されます。</p>
        <div class="field-row">
          <label>期間</label>
          <select id="nsUsageDays">
            <option value="7">直近7日間</option>
            <option value="30" selected>直近30日間</option>
            <option value="90">直近90日間</option>
          </select>
          <button class="btn" id="refreshNsUsage">再読み込み</button>
          <button class="btn" id="exportNsUsageCsv">CSVエクスポート</button>
        </div>
        <div class="table-scroll"><table class="admin-table" id="nsUsageTable"><thead><tr><th>namespace</th><th>使用量（概算）</th><th>予算</th><th>状態</th><th>予算を設定</th></tr></thead><tbody></tbody></table></div>
      </div>
    </div>

    <!-- 利用状況・コスト: admin専用 -->
    <div class="admin-subpanel admin-only-section" data-subtab="usage">
      <div class="section">
        <h2>回答できなかった質問（足りないナレッジ）</h2>
        <p class="hint">直近の回答のうち、「出典が0件」「出典はあるが、どれも引用されなかった」「役に立たなかったが付いた」ものを、同じ質問ごとにまとめています。何を取り込むとよいかの手がかりです（誰の質問かは表示しません。履歴の保存期間は90日です）。</p>
        <select id="gapDays" class="role-select" aria-label="期間"><option value="7">直近7日</option><option value="30" selected>直近30日</option><option value="90">直近90日</option></select>
        <button class="btn" id="gapRefresh">更新</button>
        <div class="table-scroll"><table class="admin-table" id="gapTable"><thead><tr><th>質問</th><th>回数</th><th>内訳</th><th>最後</th><th>操作</th></tr></thead><tbody></tbody></table></div>
      </div>
      <div class="section">
        <h2>利用状況（トークン使用量）</h2>
        <div class="field-row">
          <label>期間</label>
          <select id="usageDays">
            <option value="7">直近7日間</option>
            <option value="14" selected>直近14日間</option>
            <option value="30">直近30日間</option>
          </select>
          <button class="btn" id="refreshUsage">再読み込み</button>
        </div>
        <div class="usage-chart-wrap"><canvas id="usageChart" width="900" height="220"></canvas></div>
        <div class="table-scroll"><table class="admin-table" id="usageByUserTable"><thead><tr><th>ユーザー</th><th>クエリ数</th><th>消費トークン</th></tr></thead><tbody></tbody></table></div>
      </div>

      <div class="section">
        <h2>Claude API使用量・コスト</h2>
        <p class="hint">Houdiniチュートリアル生成等が呼ぶ/claude/messagesプロキシの使用量です（RAGチャット自体の生成はGeminiのため含みません）。金額はAnthropic公表単価に基づく推定です。</p>
        <div class="field-row">
          <label>期間</label>
          <select id="claudeCostDays">
            <option value="7">直近7日間</option>
            <option value="30" selected>直近30日間</option>
            <option value="90">直近90日間</option>
          </select>
          <button class="btn" id="refreshClaudeCost">再読み込み</button>
          <button class="btn" id="exportClaudeCostCsv">CSVエクスポート</button>
        </div>
        <div class="kpi-grid" id="claudeCostKpis"></div>
        <div class="table-scroll"><table class="admin-table" id="claudeCostByModelTable"><thead><tr><th>モデル</th><th>呼び出し回数</th><th>入力トークン</th><th>出力トークン</th><th>推定コスト</th></tr></thead><tbody></tbody></table></div>
      </div>

      <div class="section">
        <h2>Gemini API使用量・コスト</h2>
        <p class="hint">RAGチャット自体の回答生成（query.ts/search.ts）の使用量です。金額はGoogle公表単価に基づく推定で、ナレッジ登録時の埋め込み（ベクトル化）コストは含みません（Gemini埋め込みAPIのレスポンスにトークン数が含まれないため未計測、2026-09-10追加）。</p>
        <div class="field-row">
          <label>期間</label>
          <select id="geminiCostDays">
            <option value="7">直近7日間</option>
            <option value="30" selected>直近30日間</option>
            <option value="90">直近90日間</option>
          </select>
          <button class="btn" id="refreshGeminiCost">再読み込み</button>
          <button class="btn" id="exportGeminiCostCsv">CSVエクスポート</button>
        </div>
        <div class="kpi-grid" id="geminiCostKpis"></div>
        <div class="table-scroll"><table class="admin-table" id="geminiCostByModelTable"><thead><tr><th>モデル</th><th>呼び出し回数</th><th>入力トークン</th><th>出力トークン</th><th>推定コスト</th></tr></thead><tbody></tbody></table></div>
      </div>

      <div class="section">
        <h2>監査ログ</h2>
        <p class="hint">クエリ本文は保存していません（SHA-256ハッシュのみ）。コスト暴走や不審なアクセスパターンに気づくための一覧です（2026-09-12追加）。</p>
        <div class="field-row">
          <label>件数</label>
          <select id="auditLogLimit">
            <option value="50" selected>50件</option>
            <option value="100">100件</option>
            <option value="200">200件</option>
          </select>
          <label>ユーザー名</label>
          <input type="text" id="auditLogUserId" placeholder="任意（発行済みキー一覧の名前で部分一致）">
          <label>namespace</label>
          <input type="text" id="auditLogNamespace" placeholder="任意（部分一致）">
          <button class="btn" id="refreshAuditLog">再読み込み</button>
          <button class="btn" id="exportAuditLogCsv">CSVエクスポート</button>
        </div>
        <div class="table-scroll"><table class="admin-table" id="auditLogTable"><thead><tr><th>日時</th><th>ユーザー</th><th>namespace</th><th>レベル</th><th>参考件数</th><th>レイテンシ</th><th>トークン</th><th>モデル</th></tr></thead><tbody></tbody></table></div>
      </div>

      <div class="section">
        <h2>Houdiniチュートリアルの評価</h2>
        <p class="hint">Houdiniパネルで付けられた良い/悪い評価・理由タグ・メモと、生成時の自動指標（反復回数・コスト・cookエラー数）です。管理者だけが閲覧できます（2026-10-05追加）。</p>
        <div class="field-row">
          <label>期間</label>
          <select id="tutorialFeedbackDays">
            <option value="30">直近30日間</option>
            <option value="90" selected>直近90日間</option>
            <option value="365">直近1年</option>
          </select>
          <label>評価</label>
          <select id="tutorialFeedbackRating">
            <option value="" selected>すべて</option>
            <option value="1">良い</option>
            <option value="-1">悪い</option>
          </select>
          <label>ユーザー名</label>
          <input type="text" id="tutorialFeedbackUser" placeholder="任意（部分一致）">
          <button class="btn" id="refreshTutorialFeedback">再読み込み</button>
          <button class="btn" id="exportTutorialFeedbackCsv">CSVエクスポート</button>
        </div>
        <div class="kpi-grid" id="tutorialFeedbackKpis"></div>
        <h3>モデル別</h3>
        <div class="table-scroll"><table class="admin-table" id="tutorialFeedbackByModel"><thead><tr><th>モデル</th><th>件数</th><th>良い / 悪い</th><th>好評率</th><th>平均反復</th><th>平均コスト</th><th>平均cookエラー</th></tr></thead><tbody></tbody></table></div>
        <h3>レベル別</h3>
        <div class="table-scroll"><table class="admin-table" id="tutorialFeedbackByLevel"><thead><tr><th>レベル</th><th>件数</th><th>良い / 悪い</th><th>好評率</th><th>平均反復</th><th>平均コスト</th><th>平均cookエラー</th></tr></thead><tbody></tbody></table></div>
        <h3>領域別</h3>
        <div class="table-scroll"><table class="admin-table" id="tutorialFeedbackByDomain"><thead><tr><th>領域</th><th>件数</th><th>良い / 悪い</th><th>好評率</th><th>平均反復</th><th>平均コスト</th><th>平均cookエラー</th></tr></thead><tbody></tbody></table></div>
        <h3>理由タグ別</h3>
        <div class="table-scroll"><table class="admin-table" id="tutorialFeedbackByTag"><thead><tr><th>タグ</th><th>件数</th><th>良い / 悪い</th><th>好評率</th><th>平均反復</th><th>平均コスト</th><th>平均cookエラー</th></tr></thead><tbody></tbody></table></div>
        <h3>評価の一覧</h3>
        <div class="table-scroll"><table class="admin-table" id="tutorialFeedbackTable"><thead><tr><th>日時</th><th>ユーザー</th><th>評価</th><th>チュートリアル</th><th>モデル / レベル</th><th>タグ</th><th>メモ</th><th>自動指標</th></tr></thead><tbody></tbody></table></div>
      </div>

      <div class="section">
        <h2>生成したチュートリアル</h2>
        <p class="hint">Houdiniパネルで保存されたチュートリアルの本文と、生成の条件（トピック・生成条件・元にする形・モデル・費用）です。管理者だけが閲覧できます（2026-12-01追加）。</p>
        <div class="field-row">
          <label>期間</label>
          <select id="tutorialRecordDays">
            <option value="30">直近30日間</option>
            <option value="90" selected>直近90日間</option>
            <option value="365">直近1年</option>
          </select>
          <label>題名・トピック</label>
          <input type="text" id="tutorialRecordQuery" placeholder="任意（部分一致）">
          <label>ユーザー名</label>
          <input type="text" id="tutorialRecordUser" placeholder="任意（部分一致）">
          <button class="btn" id="refreshTutorialRecords">再読み込み</button>
        </div>
        <div class="table-scroll"><table class="admin-table" id="tutorialRecordsTable"><thead><tr><th>日時</th><th>ユーザー</th><th>題名</th><th>レベル / 元にする形</th><th>モデル</th><th>費用 / 反復</th><th>文字数</th><th></th></tr></thead><tbody></tbody></table></div>
      </div>

      <div class="section">
        <h2>評価統計</h2>
        <button class="btn" id="refreshRatingStats">再読み込み</button>
        <p id="ratingSummary" class="hint">-</p>
        <div class="table-scroll"><table class="admin-table" id="ratingByUserTable"><thead><tr><th>ユーザー</th><th>件数</th><th>役に立った</th><th>役に立たなかった</th></tr></thead><tbody></tbody></table></div>
      </div>
    </div>

    <!-- 実証実験の集計: admin専用（2026-10-27）。Houdiniパネルから上がった評価・利用を、1か所で見る -->
    <div class="admin-subpanel admin-only-section" data-subtab="pilot">
      <div class="section">
        <h2>実証実験の集計</h2>
        <p class="hint">Houdiniパネルから上がった評価と利用を、1か所で集計します。<b>管理者だけ</b>が見られます。管理者アカウント自身の利用（運営のテスト）は、数えません。習熟度（用語）は、人を特定できない形で、参加者が3人以上のときだけ表示します。</p>
        <div class="field-row">
          <label>期間</label>
          <select id="pilotDays">
            <option value="7">直近7日間</option>
            <option value="30" selected>直近30日間</option>
            <option value="90">直近90日間</option>
            <option value="365">直近1年</option>
          </select>
          <button class="btn" id="pilotRefresh">再読み込み</button>
          <button class="btn" id="pilotExportCsv">参加者ごとのCSV</button>
        </div>
        <div class="kpi-grid" id="pilotKpis"></div>
      </div>
      <div class="section">
        <h2>参加者ごと</h2>
        <p class="hint">期間内に、質問か評価があった人です（管理者・ゲストを除く）。評価は「良い / 悪い」。</p>
        <div class="table-scroll"><table class="admin-table" id="pilotParticipants"><thead><tr><th>ユーザー</th><th>質問数</th><th>チャット評価</th><th>チュートリアル評価</th><th>最後の質問</th></tr></thead><tbody></tbody></table></div>
      </div>
      <div class="section">
        <h2>受け付ける回の切り替え</h2>
        <p class="hint">回 = 募集期間です。<b>いま新しく参加できる回</b>を選びます（「受付停止」にもできます）。参加者は、受け付けている回に<b>1回だけ</b>参加します。すでに参加している人は、受付を止めても、自分の回を最後まで続けられます。表の「完了した人」は、<b>固定課題を終えた人</b>です（自由課題は任意）。</p>
        <p class="hint" id="pilotRoundNow">いま受け付けている回（サーバーの値）: -</p>
        <div class="field-row"><label for="pilotRoundOpen">いま受け付ける回</label>
          <select id="pilotRoundOpen"><option value="0">受付停止</option><option value="1">第1回</option><option value="2">第2回</option><option value="3">第3回</option></select></div>
        <div class="field-row"><label for="pilotRoundLabel1">第1回の期間（表示）</label><input type="text" id="pilotRoundLabel1" maxlength="40" placeholder="例: 11/16〜11/21"></div>
        <div class="field-row"><label for="pilotRoundLabel2">第2回の期間（表示）</label><input type="text" id="pilotRoundLabel2" maxlength="40" placeholder="例: 11/23〜11/28"></div>
        <div class="field-row"><label for="pilotRoundLabel3">第3回の期間（表示）</label><input type="text" id="pilotRoundLabel3" maxlength="40" placeholder="例: 11/30〜12/5"></div>
        <p class="hint">第3回は、固定課題の題材を全員 <b>RBD（剛体・破壊のシミュレーション）</b>にそろえます（第2回の RBD と比べるため）。条件（ツール使用／ドキュメントのみ）は、下の割り当てのままです。初心者（経験 1 年未満か、自己評価「初心者」）には、課題タブで、先に Guide の「基本操作の練習」を勧めます。</p>
        <div class="field-row"><button class="btn" id="pilotRoundSave">保存</button></div>
        <div class="table-scroll"><table class="admin-table" id="pilotRoundTable"><thead><tr><th>回</th><th>期間</th><th>受付</th><th>参加した人</th><th>完了した人</th></tr></thead><tbody></tbody></table></div>
        <h3>課題の条件（ツール使用／ドキュメントのみ）の割り当て</h3>
        <p class="hint">固定課題を、<b>本システム（ツール使用）</b>で行うか、<b>公式ドキュメント・Web検索のみ</b>で行うかを決めます。<b>自動</b>は、参加者番号から半々に割り当てる、いまの動きです（既定）。切り替えが効くのは、<b>まだ固定課題を始めていない人</b>だけです。すでに始めた課題（終えたものを含む）は、始めたときの条件のまま続きます。自由課題は、いつも本システムです。全員を同じ条件にすると、群の間の比較はできません。</p>
        <div class="field-row"><label for="pilotConditionMode">条件の割り当て</label>
          <select id="pilotConditionMode"><option value="auto">自動（参加者番号から、半々）</option><option value="system">全員ツール使用（本システム）</option><option value="docs_only">全員ドキュメントのみ</option></select>
          <button class="btn" id="pilotConditionSave">保存</button></div>
        <p class="hint" id="pilotConditionNote">-</p>
      </div>
      <div class="section">
        <h2>課題の記録（固定課題・自由課題）</h2>
        <p class="hint" id="pilotTaskNote">-</p>
        <div class="field-row"><button class="btn" id="pilotTasksCsv">課題ごとのCSV（P01 などの番号。氏名なし）</button></div>
        <h3>回・種類・条件ごと（中央値）</h3>
        <div class="table-scroll"><table class="admin-table" id="pilotTaskGroups"><thead><tr><th>回</th><th>種類</th><th>条件</th><th>人数</th><th>到達</th><th>難しさ</th><th>わかりやすさ</th><th>所要(分)</th><th>質問数</th><th>操作ミス</th></tr></thead><tbody></tbody></table></div>
        <h3>基本操作の練習で分けた固定課題（第3回の分析用）</h3>
        <p class="hint">「練習」= 固定課題を始める前に、Guide の「基本操作の練習」を最後の手順まで進めていた人。練習の記録が無い回（第1・2回）は、すべて「なし」に入ります。初心者 = 経験 1 年未満か、自己評価「初心者」。</p>
        <div class="table-scroll"><table class="admin-table" id="pilotBasicsGroups"><thead><tr><th>回</th><th>条件</th><th>練習</th><th>人数</th><th>うち初心者</th><th>到達</th><th>難しさ</th><th>わかりやすさ</th><th>所要(分)</th><th>質問数</th><th>操作ミス</th><th>新しく理解</th></tr></thead><tbody></tbody></table></div>
        <h3>公式ドキュメントのみ（対照）と本システムの比較（固定課題・参加者の間）</h3>
        <p class="hint" id="pilotCompareNote"></p>
        <p class="hint">参加は1回だけなので、本システムを使った人と、公式ドキュメントのみで行った人の<b>2つの群</b>を比べます。差 = 本システムの中央値 − 対照の中央値。効果量は Cliff の delta（−1〜1。本システムの群が大きいほど正。0に近いほど差なし）。「良い向き」は、難しさ・所要時間・操作ミスは小さいほう、わかりやすさ・到達は大きいほどです。人数が少ないうちは、参考です。</p>
        <div class="table-scroll"><table class="admin-table" id="pilotCompared"><thead><tr><th>指標</th><th>本システム(人)</th><th>対照(人)</th><th>本システムの中央値</th><th>対照の中央値</th><th>差</th><th>効果量</th></tr></thead><tbody></tbody></table></div>
      </div>
      <div class="section">
        <h2>学びの確認（固定課題の事前と事後）</h2>
        <p class="hint">このシステムの目的は、チュートリアルの生成物を作れるようになることではなく、<b>作られたものを追って、Houdini（DCC ツール）の中身を理解する</b>ことです。事前と事後に同じ質問をして、その差（伸び）を見ます。1〜5 の自己評価と、自由記述（Houdini とは何か・自分の言葉での説明・楽しかったこと）です。人数が少ないので、p 値より、個人ごとの推移と中央値を見てください。</p>
        <p class="hint" id="pilotLearningNote">-</p>
        <div class="field-row"><button class="btn" id="pilotLearningCsv">学びの確認のCSV（事前・事後・自由記述）</button></div>
        <div class="table-scroll"><table class="admin-table pilot-answers" id="pilotLearning"><thead><tr><th>参加者</th><th>条件</th><th>得たいもの 事前→事後</th><th>本システムの使い方</th><th>つながりを説明 事前→事後</th><th>調べて判断 事前→事後</th><th>Houdini とは 事前→事後</th><th>新しく理解</th><th>Houdini とは（事前）</th><th>Houdini とは（事後）</th><th>自分の言葉での説明</th><th>楽しかったこと</th></tr></thead><tbody></tbody></table></div>
      </div>
      <div class="section">
        <h2>回答の一覧（アンケートと計測した値）</h2>
        <p class="hint">課題を終えた記録を、<b>参加者ごと・課題ごと</b>に1行で出します（P01 などの番号。氏名は出しません）。自由記述には、<b>個人情報が書かれているかもしれません</b>。この画面は管理者だけが見られます。外に出すときは、書かれている内容を確かめてからにしてください。所要(分)は、終了 − 開始 − 中断です。1〜5 のアンケート項目は、難しさ・わかりやすさ・集中を妨げた・正確性の不安・出典が役立った（ドキュメントのみの回は空）・また使いたい、の順です。</p>
        <div class="field-row"><button class="btn" id="pilotAnswersCsv">回答の一覧のCSV（開始・終了・中断・自由記述を含む）</button></div>
        <div class="table-scroll"><table class="admin-table pilot-answers" id="pilotAnswers"><thead><tr><th>参加者</th><th>回</th><th>種類</th><th>題材</th><th>条件</th><th>開始</th><th>終了</th><th>所要(分)</th><th>中断(分)</th><th>質問数</th><th>cookエラー(ノード)</th><th>自己申告ミス</th><th>到達</th><th>難しさ</th><th>わかりやすさ</th><th>集中</th><th>不安</th><th>出典</th><th>また使う</th><th>やり直し</th><th>自由記述</th></tr></thead><tbody></tbody></table></div>
        <h3>事前アンケート（参加者ごと）</h3>
        <p class="hint">登録時に答えた内容です。自由記述（経歴・練習・使ったことのあるツール）には、個人情報が書かれているかもしれません。</p>
        <div class="field-row"><button class="btn" id="pilotProfilesCsv">事前アンケートのCSV</button></div>
        <div class="table-scroll"><table class="admin-table pilot-answers" id="pilotProfiles"><thead><tr><th>参加者</th><th>経験（年・ヶ月）</th><th>自己評価</th><th>経歴</th><th>練習</th><th>使ったことのあるツール</th><th>Houdini とは（事前）</th><th>基本操作の練習（Guide）</th></tr></thead><tbody></tbody></table></div>
      </div>
      <div class="section">
        <h2>説明レベル別のチャット評価</h2>
        <p class="hint">「auto:applied」＝おまかせで applied になった回答、「fixed:basic」＝利用者が basic を選んだ回答、「指定なし」＝説明レベルを使わなかった回答。好評率は、評価が付いた回答だけで計算します。</p>
        <div class="table-scroll"><table class="admin-table" id="pilotExplain"><thead><tr><th>説明レベル</th><th>回答数</th><th>良い / 悪い</th><th>好評率</th></tr></thead><tbody></tbody></table></div>
      </div>
      <div class="section">
        <h2>チュートリアルの評価</h2>
        <p class="hint">理由タグ・メモ・生成時の自動指標など、詳しい内容は「利用状況・コスト」の「Houdiniチュートリアルの評価」にあります。</p>
        <h3>段階別</h3>
        <div class="table-scroll"><table class="admin-table" id="pilotTutorialLevel"><thead><tr><th>段階</th><th>件数</th><th>良い / 悪い</th><th>好評率</th></tr></thead><tbody></tbody></table></div>
        <h3>Houdiniの版別</h3>
        <div class="table-scroll"><table class="admin-table" id="pilotTutorialHoudini"><thead><tr><th>版</th><th>件数</th><th>良い / 悪い</th><th>好評率</th></tr></thead><tbody></tbody></table></div>
      </div>
      <div class="section">
        <h2>習熟度の分布とよく使われた用語（匿名）</h2>
        <p class="hint" id="pilotGrowthNote">-</p>
        <div class="table-scroll"><table class="admin-table" id="pilotGrowthLevels"><thead><tr><th>習熟度（おまかせの段階）</th><th>人数</th></tr></thead><tbody></tbody></table></div>
        <div class="table-scroll"><table class="admin-table" id="pilotTerms"><thead><tr><th>用語（2人以上が使ったもの）</th><th>使った人数</th><th>のべ回数</th></tr></thead><tbody></tbody></table></div>
      </div>
    </div>

    <!-- システム: admin専用 -->
    <div class="admin-subpanel admin-only-section" data-subtab="system">
      <div class="section">
        <h2>設定バックアップ</h2>
        <p class="hint">APIキー・namespace・KB同期元設定・トークン予算のスナップショットをJSONでダウンロードします（チャット履歴本文やベクトルデータは含みません。実データはD1の自動バックアップに任せています）。</p>
        <button class="btn" id="backupExportBtn">エクスポート</button>
        <div id="backupExportResult" class="hint"></div>
      </div>

      <div class="section">
        <h2>ヘルスチェック・アラート通知</h2>
        <p class="hint">Slack（Incoming Webhook）・Gmail（サービスアカウント経由）はいずれもシークレット設定が必要です（README参照）。未設定のチャンネルは「未設定」と表示されます。</p>
        <button class="btn" id="healthCheckBtn">ヘルスチェックを実行</button>
        <button class="btn" id="testAlertBtn">テスト通知を送信</button>
        <div id="healthCheckResult" class="hint"></div>
      </div>

      <div class="section">
        <h2>KBロールバック</h2>
        <p class="hint">同期履歴の「opId」を指定すると、そのopIdで登録された全ファイルをnamespaceから削除できます（元に戻せません）。</p>
        <div class="field-row"><label>opId</label><input type="text" id="rollbackOpId" placeholder="例: op_1234567890_ab12cd"></div>
        <button class="btn danger" id="rollbackBtn">ロールバック実行</button>
        <div id="rollbackResult" class="hint"></div>
      </div>
    </div>
    </div><!-- /.admin-content -->
    <aside class="admin-summary" id="adminSummary" aria-label="サマリ"></aside>
    </div><!-- /.admin-layout -->
  </div>
</div>

<div id="drawerBackdrop"></div>
<aside id="sourceDrawer" role="dialog" aria-modal="false" aria-labelledby="sourceDrawerTitle" aria-hidden="true">
  <div class="drawer-head"><h3 id="sourceDrawerTitle"></h3><button type="button" id="sourceDrawerClose" aria-label="閉じる"></button></div>
  <div id="sourceDrawerBody"></div>
</aside>
<div id="toastStack"></div>

<script>
(function () {
  const $ = (id) => document.getElementById(id);
  let currentUserRole = null; // "admin"|"editor"|"member"|"guest"|null（未認証）。setAuthGate()が更新する。

  // トースト通知（2026-09-09追加）: alert()はUIをブロックし既存のダークテーマとも
  // 視覚的に統一感がなかったため、この1関数に集約してalert()呼び出しを置き換える。
  // #toastStackは上のHTMLに常設しているが、念のためfallbackも用意しておく。
  function createToastStack() {
    const stack = document.createElement("div");
    stack.id = "toastStack";
    document.body.appendChild(stack);
    return stack;
  }
  // 動きを減らす設定のときは、スクロールも滑らせずにその場で移る(明示した smooth は OS の設定に従わないため)。
  function scrollMode() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  }
  function showToast(message, kind) {
    const stack = $("toastStack") || createToastStack();
    const toast = document.createElement("div");
    toast.className = "toast " + (kind || "");
    toast.textContent = message;
    stack.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("show"));
    setTimeout(() => {
      toast.classList.remove("show");
      toast.addEventListener("transitionend", () => toast.remove(), { once: true });
    }, 3200);
  }

  // 監査ログ・コスト集計等をCSVでダウンロードする共通ヘルパー（2026-09-12追加、
  // 月次の請求根拠資料や社内共有向け）。BOM付きUTF-8にしているのはExcelで開いたときに
  // 日本語が文字化けしないようにするため。値は既にAPIから取得済みのものをそのまま
  // 書き出すだけで、再取得はしない（表示中の内容とエクスポート内容を一致させるため）。
  function downloadCsv(filename, headers, rows) {
    const escapeCell = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      // 改行文字にマッチさせたい箇所はバックスラッシュを2個重ねている。この関数は
      // chatUiHtml()の巨大な外側テンプレートリテラル内にあるため、単一バックスラッシュの
      // エスケープはここ（外側のTypeScriptコンパイラ）で実際の制御文字に解決されてしまい、
      // 正規表現リテラルの構文が壊れる（このファイルの歴史的なバグと同じ原因。この説明
      // コメント自体にも単一バックスラッシュの具体的な文字を書かないよう注意すること
      // ——過去に一度、まさにこの説明コメントの中に書いた1個のバックスラッシュ表記が
      // 同じ理由で壊れた前例がある）。二重にすることで、ブラウザ側の正規表現エンジンに
      // 渡る時点までエスケープシーケンスの文字列のまま残る。
      return /[",\\r\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [headers.map(escapeCell).join(",")];
    rows.forEach((row) => lines.push(row.map(escapeCell).join(",")));
    const blob = new Blob(["﻿" + lines.join("\\r\\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const apiKeyEl = $("apiKey");
  // レベル（2026-11-13: 以前の「レベル」＝資料の絞り込みと、「説明」＝説明の深さを、1つにした）。
  //   basic / applied / advanced … 同じレベルの資料に絞り、説明の深さも合わせる ／ おまかせ … 資料は絞らず、説明は成長に合わせる ／ 指定なし … どちらもしない
  // 選んだ状態は、ブラウザに覚えておく（以前の「説明」の選択も、そのまま引き継ぐ）。
  const levelEl = $("level");
  const LEVELS = ["basic", "applied", "advanced"];
  const levelFilter = () => (LEVELS.includes(levelEl.value) ? levelEl.value : "");
  try { const saved = localStorage.getItem("ragPocExplain"); if (saved !== null && levelEl.querySelector('option[value="' + saved + '"]')) levelEl.value = saved; } catch { /* 保存できなくても、使える */ }
  levelEl.addEventListener("change", () => { try { localStorage.setItem("ragPocExplain", levelEl.value); } catch { /* 保存できなくても、使える */ } });
  const namespaceFocusEl = $("namespaceFocus");
  const selectedNs = new Set(); // 検索対象に選んだnamespace（チップ）。空 = 全DB横断
  let revealNext = false; // 次に描画する回答を、タイプライターで表示する

  apiKeyEl.value = localStorage.getItem("ragPocApiKey") || "";
  // "change"（フォーカスが外れて初めて発火）→"input"（キー入力・貼り付けで発火）と
  // 2回直したが、それでも直らなかった。ブラウザのパスワードマネージャー/自動入力が
  // 値をプログラム的にセットする場合、多くの実装でinput/changeどちらのイベントも
  // 一切発火しないことが知られている（実機のスクリーンショットに🔑パスワード
  // マネージャーアイコンが写っており、これが実際の原因だった可能性が高い）。
  // イベントに一切依存せず、値そのものを短い間隔でポーリングして変化を検出する
  // 方式に変更する。これなら自動入力・拡張機能経由の入力を含め、値がどう
  // セットされても確実に検出できる（2026-08-31）。
  let lastSeenApiKey = apiKeyEl.value.trim();
  setInterval(() => {
    const current = apiKeyEl.value.trim();
    if (current === lastSeenApiKey) return;
    lastSeenApiKey = current;
    localStorage.setItem("ragPocApiKey", current);
    loadNamespaceFocus();
  }, 600);

  // 入口のカード（2026-12-02）。カードに入れたキーを、いつものキー欄に渡す（上の見張りが、変わったことに気づいて入る）
  (function setupAuthCard() {
    const gateInput = document.getElementById("apiKeyGate");
    const gateBtn = document.getElementById("apiKeyGateBtn");
    if (!gateInput || !gateBtn) return;
    const submit = () => {
      const value = gateInput.value.trim();
      if (!value) { const m = document.getElementById("authGateMsg"); if (m) m.textContent = "API キーを貼り付けてください"; return; }
      apiKeyEl.value = value;
      gateInput.value = "";
    };
    gateBtn.addEventListener("click", submit);
    gateInput.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
    const change = document.getElementById("changeKeyBtn");
    if (change) change.addEventListener("click", () => {
      if (!confirm("このブラウザに覚えた API キーを消して、入り直しますか？")) return;
      try { localStorage.removeItem("ragPocApiKey"); } catch { /* 消せなくても、入り直せる */ }
      apiKeyEl.value = "";
      location.reload();
    });
  })();

  // 会話が空のときの案内と、質問の例（押すと、そのまま聞く）
  (function setupChatWelcome() {
    const welcome = document.getElementById("chatWelcome");
    const messages = document.getElementById("messages");
    if (!welcome || !messages) return;
    const sync = () => { welcome.style.display = messages.children.length === 0 ? "" : "none"; };
    new MutationObserver(sync).observe(messages, { childList: true });
    sync();
    welcome.querySelectorAll("button[data-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = document.getElementById("input");
        const send = document.getElementById("send");
        if (!input || !send) return;
        input.value = btn.dataset.q || "";
        send.click();
      });
    });
  })();

  // APIキー入力前は機能を一切見せない・管理者以外には管理タブを見せない（2026-08-29追加）。
  // 実際の権限チェックはサーバー側の各/admin/*エンドポイントのrequireAdmin()が唯一の正で
  // あり、これはあくまでUIの見た目を整えるためのもの（隠しているだけのタブを直接叩かれても
  // サーバー側で弾かれる）。document.querySelectorを直接使い、後方で宣言されるtabButtons等
  // に依存しない自己完結な実装にしている。
  // messageは省略可（省略時はゲート文言を変更しない）。以前はキー未入力時も無効な
  // キーが拒否された場合も全く同じ「APIキーを入力してください」のままで、ユーザーから
  // 見ると「入力しても何も起きない」ようにしか見えなかった（実機報告、2026-08-31）。
  // 状態ごとに違う文言を出すことで、少なくとも何が起きているかは分かるようにする。
  // 「どのユーザーで入っているか」を、ヘッダーに出す。表示名は、キーを発行したときの名前。
  const WHOAMI_ROLE_LABELS = { admin: "管理者", editor: "編集者", member: "一般ユーザー", guest: "ゲスト" };
  function showWhoAmI(info) {
    const el = $("whoami");
    if (!el) return;
    if (!info) { el.textContent = ""; el.className = "whoami"; el.title = "いま入っているユーザー（キーの名前・役割・IDの先頭）"; return; }
    const name = info.displayName || "（名前なし）";
    el.textContent = "ユーザー: " + name + "（" + (WHOAMI_ROLE_LABELS[info.role] || info.role || "?") + "）";
    el.className = "whoami role-" + (info.role || "");
    el.title = "キーの名前: " + name + " ／ 役割: " + (WHOAMI_ROLE_LABELS[info.role] || info.role) + " ／ ID: " + (info.userIdShort || "-") + "…（キーのハッシュの先頭）";
  }
  function setAuthGate(unlocked, role, message) {
    if (!unlocked) showWhoAmI(null);
    document.body.classList.toggle("locked", !unlocked);
    if (unlocked && typeof openAnswerFromHash === "function") setTimeout(openAnswerFromHash, 0);
    // 権限の詳細化（2026-09-10追加）: セクション単位の表示/非表示はCSS側
    // （body[data-role="editor"] .admin-only-section）で行うため、ここでroleを
    // data属性として持たせておく。実際の権限チェックはサーバー側の各エンドポイントが
    // 唯一の正で、これもタブ表示同様あくまでUIの都合。
    document.body.dataset.role = role || "";
    currentUserRole = role || null;
    if (message !== undefined) {
      const gate = document.getElementById("authGateMsg");
      if (gate) gate.textContent = message;
    }
    const myConn = document.getElementById("myConnBtn");
    if (myConn) myConn.classList.toggle("hidden", !(role === "admin" || role === "editor" || role === "member"));
    const adminBtn = document.querySelector('nav.tabs button[data-tab="admin"]');
    if (!adminBtn) return;
    // editor（ナレッジ登録権限者）も管理タブ自体は開けるが、admin-only-sectionは
    // 上記CSSで非表示になる（ナレッジ登録系のセクションだけが見える）。
    const canSeeAdminTab = role === "admin" || role === "editor";
    adminBtn.classList.toggle("hidden-tab", !canSeeAdminTab);
    if (!canSeeAdminTab && adminBtn.classList.contains("active")) {
      // 管理タブを開いたまま非管理者キーに切り替えられた場合はチャットタブへ退避する
      adminBtn.classList.remove("active");
      document.querySelectorAll(".tabpanel").forEach((p) => p.classList.remove("active"));
      const chatBtn = document.querySelector('nav.tabs button[data-tab="chat"]');
      if (chatBtn) chatBtn.classList.add("active");
      const chatPanel = document.getElementById("tab-chat");
      if (chatPanel) chatPanel.classList.add("active");
    }
  }

  // Cloudflareエッジ側の一時的なエラー（503等）やレスポンスがHTMLになるケースは、
  // 実際には数秒待って再試行すると成功することが多い一過性の障害であることが多い。
  // 毎回ユーザーに手動でbatchSizeを下げて再試行させるのではなく、まず自動で
  // 数回リトライしてから諦めるようにした（2026-08-27）。
  const RETRYABLE_STATUS = new Set([502, 503, 504]);
  async function apiOnce(path, body) {
    const res = await fetch(path, {
      method: "POST",
      // 空かどうかの判定は全箇所.trim()しているのに、実際にサーバーへ送る値だけ
      // trimしていなかった。コピー元によっては前後に改行/スペースが混ざることがあり
      // （見た目は同じキーに見える）、その場合ここだけ生の値を送るせいでサーバー側の
      // キー照合が一致せず認証が通らない、という「入力しても何も起きない」不具合の
      // 実質的な原因だったと考えられる（2026-08-31）。
      headers: { "Authorization": "Bearer " + apiKeyEl.value.trim(), "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      // タイムアウト等でCloudflare/プロキシ側がHTMLエラーページを返すと発生する
      const err = new Error("応答がJSONではありません（処理に時間がかかりすぎてタイムアウトした可能性があります）: HTTP " + res.status);
      err.status = res.status;
      err.retryable = true;
      throw err;
    }
    if (!res.ok) {
      const err = new Error(data.error || ("HTTP " + res.status));
      err.status = res.status;
      err.retryable = RETRYABLE_STATUS.has(res.status);
      throw err;
    }
    return data;
  }

  async function api(path, body, retriesLeft) {
    if (retriesLeft === undefined) retriesLeft = 2;
    try {
      return await apiOnce(path, body);
    } catch (e) {
      if (e.retryable && retriesLeft > 0) {
        const waitMs = (3 - retriesLeft) * 4000 + 3000; // 3s, 7s
        await new Promise((r) => setTimeout(r, waitMs));
        return api(path, body, retriesLeft - 1);
      }
      if (e.retryable) {
        // 同期はbatchSize=1固定のため「batchSizeを下げて」という助言はもう成立しない
        // （2026-09-04、CPU時間制限引き上げで対処したため文言も更新）。
        e.message += "（自動再試行しましたが失敗しました。しばらく時間をおいて再試行するか、失敗したファイルだけ再同期を試してください）";
      }
      throw e;
    }
  }

  // ---------- 個別DBに絞った検索（検索精度向上のため2026-08-26追加） ----------
  // /admin/namespaces/list は管理者専用のため、一般ユーザーでも自分の許可namespaceが
  // わかるよう /me/namespaces を使う。personal:<ハッシュ化されたuserId> は各APIキー発行時に
  // 自動作成される「自分専用」namespaceで、生のハッシュ値を出しても意味が無いため
  // 固定ラベルにする（実際に生ハッシュがそのまま表示されて分かりにくいと指摘を受けて修正）。
  function namespaceLabel(ns) {
    if (ns.startsWith("personal:")) return "個人用（自分専用）";
    const idx = ns.indexOf(":");
    return idx === -1 ? ns : ns.slice(idx + 1);
  }
  // 検索対象のnamespaceを、押して付け外しできるチップにする（0個 = 全DB横断検索）。
  function renderNsChips(namespaces) {
    const box = $("nsChips");
    box.textContent = "";
    [...selectedNs].forEach((ns) => { if (!namespaces.includes(ns)) selectedNs.delete(ns); });
    namespaces.forEach((ns) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "ns-chip";
      chip.textContent = namespaceLabel(ns);
      chip.title = ns;
      chip.setAttribute("aria-pressed", selectedNs.has(ns) ? "true" : "false");
      chip.addEventListener("click", () => {
        if (selectedNs.has(ns)) selectedNs.delete(ns); else selectedNs.add(ns);
        chip.setAttribute("aria-pressed", selectedNs.has(ns) ? "true" : "false");
      });
      box.appendChild(chip);
    });
    // 資料の範囲が 1 つしかないときは、範囲を選ぶ・保存する意味が無いので、出さない（2026-12-02）
    const bar = box.closest(".ns-bar");
    if (bar) bar.style.display = namespaces.length > 1 ? "" : "none";
  }

  // 検索範囲のプリセット（名前を付けて保存した、検索対象の組み合わせ）
  let nsPresets = [];
  async function loadNsPresets() {
    try {
      const data = await api("/me/presets/list", {});
      nsPresets = data.presets;
    } catch {
      nsPresets = []; // ゲストなどは使えない。チップだけで使う
    }
    const select = $("nsPresetSelect");
    select.textContent = "";
    const none = document.createElement("option");
    none.value = "";
    none.textContent = "プリセット";
    select.appendChild(none);
    nsPresets.forEach((p) => { const o = document.createElement("option"); o.value = p.name; o.textContent = p.name; select.appendChild(o); });
  }
  $("nsPresetSelect").addEventListener("change", () => {
    const preset = nsPresets.find((p) => p.name === $("nsPresetSelect").value);
    if (!preset) return;
    selectedNs.clear();
    preset.namespaces.forEach((ns) => selectedNs.add(ns));
    document.querySelectorAll(".ns-chip").forEach((chip) => chip.setAttribute("aria-pressed", selectedNs.has(chip.title) ? "true" : "false"));
  });
  $("nsPresetSave").addEventListener("click", async () => {
    if (selectedNs.size === 0) { showToast("先に、検索対象のnamespaceを1つ以上選んでください", "error"); return; }
    const name = prompt("プリセットの名前（例: Houdini関連）", $("nsPresetSelect").value || "");
    if (name === null || !name.trim()) return;
    try {
      await api("/me/presets/save", { name: name.trim(), namespaces: [...selectedNs] });
      await loadNsPresets();
      $("nsPresetSelect").value = name.trim().slice(0, 30);
      showToast("プリセットを保存しました", "success");
    } catch (e) { showToast("保存できませんでした: " + e.message, "error"); }
  });
  $("nsPresetDelete").addEventListener("click", async () => {
    const name = $("nsPresetSelect").value;
    if (!name) { showToast("削除するプリセットを選んでください", "error"); return; }
    if (!confirm("プリセット「" + name + "」を削除しますか？")) return;
    try { await api("/me/presets/delete", { name }); await loadNsPresets(); showToast("削除しました", "success"); }
    catch (e) { showToast("削除できませんでした: " + e.message, "error"); }
  });

  async function loadNamespaceFocus() {
    if (!apiKeyEl.value.trim()) { setAuthGate(false, null, "APIキーを入力してください"); return; }
    setAuthGate(false, null, "APIキーを確認中…");
    const prevValue = namespaceFocusEl.value;
    try {
      const data = await api("/me/namespaces", {});
      setAuthGate(true, data.role);
      showWhoAmI(data);
      namespaceFocusEl.innerHTML = '<option value="">全DB横断検索</option>';
      data.namespaces.slice().sort().forEach((ns) => {
        const opt = document.createElement("option");
        opt.value = ns;
        opt.textContent = namespaceLabel(ns);
        namespaceFocusEl.appendChild(opt);
      });
      if (data.namespaces.includes(prevValue)) namespaceFocusEl.value = prevValue;
      renderNsChips(data.namespaces.slice().sort());
      loadNsPresets();
      loadKbErrorBadge();
      loadMyBudget();
      refreshMcpAvailability();
      loadChatHero();
    } catch (e) {
      // APIキーが無効、またはネットワークエラー。理由が分かるようゲートの文言に出す
      // （以前はここも無言で「APIキーを入力してください」に戻していたため、
      // 「入力しても何も起きない」ように見えていた）。
      setAuthGate(false, null, "認証に失敗しました: " + e.message);
    }
  }

  // ---------- 状態変化の動き(ばね。2026-11-26) ----------
  // designbookmark.com の Motion 部品(Copy button・Letter limit・Storage meter)の、ばねの値と動きの決まりだけを合わせて
  // 書き直した(元のコードはライセンスの記載が無いので使わない)。質量 1 のばね・4 分割の半陰的オイラー・1 フレーム最大 1/30 秒。
  // 動きを減らす設定では、ばねを使わず、すぐ目標の値にする(止める = 消すのでなく、即時の切替)。
  const DRMotion = (function () {
    const SPRINGS = { copyIcon: [420, 18], limitFill: [280, 22], limitPop: [520, 16], limitShake: [700, 12], meterWidth: [260, 24], meterSquash: [520, 16] };
    const mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const reduced = function () { return !!(mq && mq.matches); };
    const active = new Set();
    let running = false, last = 0;
    function frame(t) {
      const h = Math.min((t - last) / 1000, 1 / 30) / 4;
      last = t;
      active.forEach(function (s) {
        for (let i = 0; i < 4; i++) { const a = -s.k * (s.x - s.target) - s.c * s.v; s.v += a * h; s.x += s.v * h; }
        if (Math.abs(s.x - s.target) < 0.001 && Math.abs(s.v) < 0.01) { s.x = s.target; s.v = 0; active.delete(s); }
        s.onUpdate(s.x, s.v);
      });
      running = active.size > 0;
      if (running) requestAnimationFrame(frame);
    }
    function wake(s) { active.add(s); if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
    function spring(name, value, onUpdate) {
      const kc = SPRINGS[name];
      const s = { x: value, v: 0, target: value, k: kc[0], c: kc[1], onUpdate: onUpdate };
      return {
        get x() { return s.x; },
        to: function (t) { s.target = t; if (reduced()) { s.x = t; s.v = 0; active.delete(s); s.onUpdate(s.x, 0); return; } wake(s); },
        set: function (v) { s.x = v; s.target = v; s.v = 0; active.delete(s); s.onUpdate(s.x, 0); },
        kick: function (v) { if (reduced()) return; s.v += v; wake(s); },
      };
    }
    return { SPRINGS: SPRINGS, spring: spring, reduced: reduced };
  })();
  const dmClamp01 = function (v) { return Math.max(0, Math.min(1, v)); };

  // コピー(回答の下のアイコン): コピーのアイコンが回りながら小さくなり、✓ が出る。1.8 秒で戻る。
  function copyIconSwap(btn, idleLabel) {
    const box = document.createElement("span");
    box.className = "ic-swap";
    const icCopy = iconEl("copy");
    const icOk = iconEl("check");
    icOk.classList.add("ic-ok");
    box.appendChild(icCopy);
    box.appendChild(icOk);
    btn.replaceChildren(box);
    let timer = 0;
    const sp = DRMotion.spring("copyIcon", 0, function (x) {
      const i = Math.max(-0.2, Math.min(1.2, x));
      const p = dmClamp01(i);
      icCopy.style.opacity = String(dmClamp01(1 - 1.6 * i));
      icCopy.style.transform = "scale(" + (1 - 0.5 * p) + ") rotate(" + (-40 * p) + "deg)";
      icOk.style.opacity = String(dmClamp01(1.6 * i - 0.4));
      icOk.style.transform = "scale(" + (0.4 + 0.6 * i) + ")";
    });
    return function copied() {
      clearTimeout(timer);
      sp.to(1);
      btn.title = "コピーしました";
      btn.setAttribute("aria-label", "コピーしました");
      timer = setTimeout(function () { sp.to(0); btn.title = idleLabel; btn.setAttribute("aria-label", idleLabel); }, 1800);
    };
  }

  // トークン予算の横棒(残りの割合)。値が変わると、ばねで縮み、縦に小さく弾む。最初の表示は動かさない。
  const budgetMeters = {};
  function budgetMeter(label, pct, isLow) {
    let m = budgetMeters[label];
    if (!m) {
      const bar = document.createElement("span");
      bar.className = "budget-meter";
      bar.setAttribute("aria-hidden", "true");
      const fill = document.createElement("span");
      fill.className = "budget-meter-fill";
      bar.appendChild(fill);
      m = budgetMeters[label] = { bar: bar, fill: fill, w: 0, h: 1, pct: null };
      const paint = function () { fill.style.transform = "scaleX(" + dmClamp01(m.w / 100) + ") scaleY(" + Math.max(0.5, Math.min(1.1, 0.86 + 0.14 * m.h)) + ")"; };
      m.ws = DRMotion.spring("meterWidth", pct, function (x) { m.w = x; paint(); });
      m.hs = DRMotion.spring("meterSquash", 1, function (x) { m.h = x; paint(); });
      m.pct = pct;
      m.ws.set(pct);
    } else if (m.pct !== pct) {
      m.pct = pct;
      m.ws.to(pct);
      m.hs.set(0.7);
      m.hs.to(1);
    }
    m.bar.classList.toggle("is-low", !!isLow);
    return m.bar;
  }

  // トークン予算のパーセンテージをSVG円環ゲージとして描画する（2026-09-09追加）。
  // 既存コードはXSS対策としてtextContent/appendChildを徹底しinnerHTMLをほぼ
  // 使っていないため、文字列結合+innerHTMLではなくSVG要素をDOM APIで直接組み立てる。
  function budgetRadialSvg(pct, isLow) {
    const r = 8, c = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(100, pct));
    const offset = c * (1 - clamped / 100);
    const color = isLow ? "var(--bad)" : "var(--accent)";
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("class", "radial-progress");
    const track = document.createElementNS(NS, "circle");
    track.setAttribute("cx", "10");
    track.setAttribute("cy", "10");
    track.setAttribute("r", String(r));
    track.setAttribute("fill", "none");
    track.setAttribute("stroke", "var(--border)");
    track.setAttribute("stroke-width", "2");
    const fg = document.createElementNS(NS, "circle");
    fg.setAttribute("cx", "10");
    fg.setAttribute("cy", "10");
    fg.setAttribute("r", String(r));
    fg.setAttribute("fill", "none");
    fg.setAttribute("stroke", color);
    fg.setAttribute("stroke-width", "2");
    fg.setAttribute("stroke-dasharray", String(c));
    fg.setAttribute("stroke-dashoffset", String(offset));
    fg.setAttribute("stroke-linecap", "round");
    fg.setAttribute("transform", "rotate(-90 10 10)");
    svg.appendChild(track);
    svg.appendChild(fg);
    return svg;
  }

  // 自分のAPIキーのトークン予算残量を表示する（2026-09-04追加）。従来は管理者しか
  // 使用量を見れず、一般ユーザーはBudgetExceededError（429）に当たって初めて上限の
  // 存在を知る状態だった。無制限（予算レコード無し）の場合は何も表示しない。
  async function loadMyBudget() {
    const el = $("myBudget");
    el.innerHTML = "";
    try {
      const data = await api("/me/budget", {});
      const entries = [["RAG", data.rag], ["Claude", data.claude]].filter(([, b]) => b.limit != null);
      if (entries.length === 0) return; // 予算未設定（無制限）のキーは何も表示しない
      const titleLines = [];
      entries.forEach(([label, b], i) => {
        if (i > 0) el.appendChild(document.createTextNode(" ／ "));
        const pct = b.limit > 0 ? Math.round((100 * b.remaining) / b.limit) : 0;
        const isLow = pct <= 10;
        el.appendChild(budgetMeter(label, pct, isLow));
        const span = document.createElement("span");
        span.className = isLow ? "budget-low" : "";
        span.textContent = (label === "Claude" ? "生成" : "質問") + "に使える量 " + pct + "%";
        el.appendChild(span);
        titleLines.push(label + ": " + b.used.toLocaleString() + " / " + b.limit.toLocaleString() + " 使用");
      });
      el.title = titleLines.join("\\n");
    } catch {
      el.innerHTML = "";
    }
  }
  loadNamespaceFocus();

  // ---------- タブ切り替え ----------
  const tabButtons = document.querySelectorAll("nav.tabs button");
  const tabPanels = document.querySelectorAll(".tabpanel");
  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const buttonList = Array.prototype.slice.call(tabButtons);
      const previousIndex = buttonList.findIndex((b) => b.classList.contains("active"));
      tabButtons.forEach((b) => b.classList.remove("active"));
      tabPanels.forEach((p) => { p.classList.remove("active"); p.classList.remove("push-next"); p.classList.remove("push-prev"); });
      btn.classList.add("active");
      const nextPanel = document.getElementById("tab-" + btn.dataset.tab);
      nextPanel.classList.add("active");
      // 開く向きに合わせて、短く1回だけ滑り込ませる（#137 Push）。同じタブの再クリックでは動かさない。
      const nextIndex = buttonList.indexOf(btn);
      if (previousIndex >= 0 && previousIndex !== nextIndex) {
        void nextPanel.offsetWidth;
        nextPanel.classList.add(nextIndex > previousIndex ? "push-next" : "push-prev");
        setTimeout(() => { nextPanel.classList.remove("push-next"); nextPanel.classList.remove("push-prev"); }, 300);
      }
      if (btn.dataset.tab === "history") loadHistory();
      if (btn.dataset.tab === "pinned") loadPinned();
      if (btn.dataset.tab === "graph") loadGraph();
      if (btn.dataset.tab === "admin") {
        setTimeout(buildAdminToc, 0);
        // ナレッジ登録系（同期履歴）はeditorロールでも見えるセクションなので常に読み込む。
        // それ以外は管理者専用セクション（CSS側でeditorには非表示）のため、editorキーで
        // 呼んでも403になるだけの無駄なリクエストを避ける（権限の詳細化、2026-09-10）。
        loadKbHistory(); loadKbOverview(); refreshAdminSummary();
        if (currentUserRole === "admin") {
          loadAdminOverview();
          loadNamespaceChecks();
          loadKeys();
          loadBudgetRequests();
          loadNamespaces();
          loadNamespaceUsage();
          loadUsageStats();
          loadClaudeCostStats();
          loadGeminiCostStats();
          loadAuditLog();
          loadRatingStats();
          loadTutorialFeedback();
          loadTutorialRecords();
          loadKnowledgeGaps();
        }
      }
      else clearNewKey(); // 管理タブを離れたら、発行直後のAPIキー表示が残らないようにする
    });
  });

  // スクロールスパイ: 表示中のページ（サブタブ）の見出しを左に並べ、いま見ている位置をハイライトする。
  let tocObserver = null;
  function buildAdminToc() {
    const toc = $("adminToc");
    if (!toc) return;
    toc.textContent = "";
    if (tocObserver) { tocObserver.disconnect(); tocObserver = null; }
    const panel = document.querySelector(".admin-subpanel.active");
    if (!panel) return;
    const heads = [...panel.querySelectorAll("h2")].filter((h) => {
      const closed = h.closest("details");
      return h.offsetParent !== null && h.textContent.trim() && !(closed && !closed.open);
    });
    if (heads.length < 2) return;
    const title = document.createElement("div");
    title.className = "toc-title";
    title.textContent = "このページの内容";
    toc.appendChild(title);
    const links = new Map();
    heads.forEach((h) => {
      const a = document.createElement("a");
      a.textContent = h.textContent.trim();
      a.tabIndex = 0;
      const go = () => h.scrollIntoView({ behavior: "auto", block: "start" });
      a.addEventListener("click", go);
      a.addEventListener("keydown", (event) => { if (event.key === "Enter") go(); });
      toc.appendChild(a);
      links.set(h, a);
    });
    if (!("IntersectionObserver" in window)) return;
    const root = document.querySelector(".admin-pane-scroll");
    tocObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((a) => a.classList.remove("current"));
        const a = links.get(entry.target);
        if (a) a.classList.add("current");
      });
    }, { root, rootMargin: "0px 0px -70% 0px" });
    heads.forEach((h) => tocObserver.observe(h));
  }

  // 管理タブのサブナビ（2026-09-10追加）。トップレベルのnav.tabsと全く同じ操作感
  // （クリックでactiveクラスを付け替えるだけ）にしている。表示/非表示の権限判定は
  // 各ボタン・パネルに付いたadmin-only-sectionクラス（CSS側）に任せているため、
  // ここではクリックされたものを表示するだけでよい。
  const adminSubButtons = document.querySelectorAll(".admin-subnav button");
  const adminSubPanels = document.querySelectorAll(".admin-subpanel");
  adminSubButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      adminSubButtons.forEach((b) => b.classList.remove("active"));
      adminSubPanels.forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.querySelector('.admin-subpanel[data-subtab="' + btn.dataset.subtab + '"]').classList.add("active");
      // 「連携」タブを開くたびに接続状況を再確認する（OAuth接続直後の戻り先でもあるため、
      // 2026-09-22追加）。
      if (btn.dataset.subtab === "knowledge") { initKbList(); refreshConnectedSystems(); loadOAuthStatus(); loadSyncTargets(); loadStaging(); loadCrawlJobs(); loadCrawlSchedules(); }
      if (btn.dataset.subtab === "pilot") loadPilotSummary();
      setTimeout(buildAdminToc, 0);
    });
  });

  // ダッシュボードの自動更新（2026-09-12追加）。「今開いているサブタブ」だけを対象に
  // 再読み込みする（他のサブタブぶんまで無駄な通信を発生させないため）。設定は
  // localStorageに覚えておき、次回管理タブを開いたときも同じ設定のままにする。
  let autoRefreshTimer = null;
  function currentAdminSubtab() {
    const active = document.querySelector(".admin-subnav button.active");
    return active ? active.dataset.subtab : null;
  }
  function runAutoRefresh() {
    const subtab = currentAdminSubtab();
    if (subtab === "overview") loadAdminOverview();
    else if (subtab === "usage") { loadUsageStats(); loadClaudeCostStats(); loadGeminiCostStats(); loadAuditLog(); loadRatingStats(); loadTutorialFeedback(); loadTutorialRecords(); loadKnowledgeGaps(); }
    else if (subtab === "namespaces") { loadNamespaces(); loadNamespaceUsage(); }
    else if (subtab === "users") { loadKeys(); loadBudgetRequests(); }
    else if (subtab === "pilot") loadPilotSummary();
    else if (subtab === "knowledge") { loadKbOverview(); loadKbHistory(); }
  }
  function stopAutoRefresh() {
    if (autoRefreshTimer) { clearInterval(autoRefreshTimer); autoRefreshTimer = null; }
  }
  function startAutoRefresh() {
    stopAutoRefresh();
    const intervalMs = Number($("autoRefreshInterval").value) || 60000;
    autoRefreshTimer = setInterval(runAutoRefresh, intervalMs);
  }
  const autoRefreshToggleEl = $("autoRefreshToggle");
  const autoRefreshIntervalEl = $("autoRefreshInterval");
  try {
    autoRefreshToggleEl.checked = localStorage.getItem("ragPocAutoRefresh") === "1";
    const savedInterval = localStorage.getItem("ragPocAutoRefreshInterval");
    if (savedInterval) autoRefreshIntervalEl.value = savedInterval;
  } catch { /* localStorage不可の環境では既定（オフ・1分毎）のまま */ }
  // ページ読み込み直後は常にチャットタブが表示されている（管理タブがアクティブな
  // 状態でロードされることは無い）ため、ここではトグルの状態を復元するだけにして
  // タイマーは起動しない。実際の起動は下の「管理タブをクリックしたら」のリスナーに
  // 任せる（そうしないと、チャットを使っているだけの間もバックグラウンドで
  // 無駄なポーリングが走り続けてしまう、2026-09-12レビューで発見）。
  autoRefreshToggleEl.addEventListener("change", () => {
    try { localStorage.setItem("ragPocAutoRefresh", autoRefreshToggleEl.checked ? "1" : "0"); } catch { /* noop */ }
    if (autoRefreshToggleEl.checked) startAutoRefresh(); else stopAutoRefresh();
  });
  autoRefreshIntervalEl.addEventListener("change", () => {
    try { localStorage.setItem("ragPocAutoRefreshInterval", autoRefreshIntervalEl.value); } catch { /* noop */ }
    if (autoRefreshToggleEl.checked) startAutoRefresh();
  });
  // 管理タブを離れたら止める（他のタブを見ている間もバックグラウンドで通信し続ける
  // 意味が無いため）。管理タブへ戻ったときはトグルがオンならstartAutoRefresh()で
  // 再開させる。
  // 管理タブを初めて開いたときは、よく使う画面から始める（管理者 = 概要、編集者 = 資料の登録）。2回目からは、前に開いていた画面のまま（2026-12-02）
  let adminOpenedOnce = false;
  document.querySelector('nav.tabs button[data-tab="admin"]').addEventListener("click", () => {
    if (!adminOpenedOnce) {
      adminOpenedOnce = true;
      const first = document.querySelector('.admin-subnav button[data-subtab="' + (currentUserRole === "admin" ? "overview" : "knowledge") + '"]');
      if (first) setTimeout(() => first.click(), 0);
    }
  });
  document.querySelector('nav.tabs button[data-tab="admin"]').addEventListener("click", () => {
    if (autoRefreshToggleEl.checked) startAutoRefresh();
  });
  tabButtons.forEach((btn) => {
    if (btn.dataset.tab !== "admin") btn.addEventListener("click", stopAutoRefresh);
  });

  // ---------- チャット ----------
  const messagesEl = $("messages");
  const statusEl = $("status");
  const inputEl = $("input");
  const sendBtn = $("send");

  // 現在のセッション内でのQ&A履歴（「会話全体をエクスポート」用、2026-09-04追加）。
  // 履歴タブ/お気に入りタブから読み込んだ過去の会話はここには含めない
  // （今このタブで交わした会話をまとめてエクスポートする、という用途のため）。
  const sessionLog = [];
  // 会話のスレッド（2026-10-16）。同じthreadIdの質問と回答が、履歴タブで1つの会話にまとまる。
  // history は、続きの質問に添える直近のやり取り（サーバー側でも直近6件・800文字までに絞る）。
  let currentThread = { id: null, history: [] };
  function newThreadId() {
    const raw = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
    return ("t" + raw).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  }

  // ---------- チャット空状態のヒーロービジュアル ----------
  // まだ質問していない間だけ、このユーザーが実際にアクセスできるナレッジベースの
  // ノードを小さな三角形の粒子群としてアンビエント表示する（2026-09-04追加。
  // Dalaスタイルガイドの「粒子群」モチーフを、ダミーの装飾ではなく実データ
  // （/graphの結果）で表現したもの）。namespace色はグラフ/出典表示と共通のnsColor()を使う。
  let heroAnimId = null;
  let heroResizeHandler = null;

  async function loadChatHero() {
    if (heroAnimId !== null) return; // 既に開始済み（タブ切替のたびに再認証されても二重開始しない）
    try {
      const data = await api("/graph", { maxNodes: 150 });
      if (!data.nodes || data.nodes.length === 0) return; // ノードが無ければ何も出さない（空欄のまま）
      // クラス付与を先に行い、canvasをdisplay:blockにしてからサイズを測る（startHeroAnimation
      // 内のresize()はgetBoundingClientRect()でサイズを取るため、display:noneのままだと
      // 0x0で確定してしまい何も描画されない不具合があった。2026-09-04修正）。
      $("tab-chat").classList.add("chat-empty");
      showSourcePanel(null);
      startHeroAnimation(data.nodes);
    } catch {
      // 背景演出はあくまで付加価値なので、失敗しても機能には影響させない
    }
  }

  function stopChatHero() {
    $("tab-chat").classList.remove("chat-empty");
    if (heroAnimId !== null) { cancelAnimationFrame(heroAnimId); heroAnimId = null; }
    if (heroResizeHandler) { window.removeEventListener("resize", heroResizeHandler); heroResizeHandler = null; }
  }

  function startHeroAnimation(nodes) {
    const canvas = $("chatHero");
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    function resize() {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    heroResizeHandler = resize;
    window.addEventListener("resize", heroResizeHandler);

    const particles = nodes.map((n) => ({
      x: Math.random(),
      y: Math.random(),
      r: 3 + Math.random() * 5,
      color: nsColor(n.namespace),
      phase: Math.random() * Math.PI * 2,
      speed: 0.4 + Math.random() * 0.6,
      driftX: (Math.random() - 0.5) * 0.00012,
      driftY: (Math.random() - 0.5) * 0.00012,
    }));

    function drawTriangle(cx, cy, size, color, alpha) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - size);
      ctx.lineTo(cx - size * 0.87, cy + size * 0.5);
      ctx.lineTo(cx + size * 0.87, cy + size * 0.5);
      ctx.closePath();
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    function frame(t) {
      const rect = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);
      particles.forEach((p) => {
        p.x += p.driftX;
        p.y += p.driftY;
        if (p.x < 0) p.x += 1; else if (p.x > 1) p.x -= 1;
        if (p.y < 0) p.y += 1; else if (p.y > 1) p.y -= 1;
        const alpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 0.0005 * p.speed + p.phase));
        drawTriangle(p.x * rect.width, p.y * rect.height, p.r, p.color, alpha);
      });
      ctx.globalAlpha = 1;
      if (!heroCalm) heroAnimId = requestAnimationFrame(frame);
    }
    // 動きを減らす設定のときは、1 フレームだけ描いて止める(無限に動かさない)。0 は「開始済み」の印(再開始を防ぐ。cancelAnimationFrame(0) は何もしない)。
    const heroCalm = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (heroCalm) { frame(0); heroAnimId = 0; } else heroAnimId = requestAnimationFrame(frame);
  }

  // U1: アイコンは線幅1.5pxの1セットのインラインSVGのみ（絵文字は使わない）。
  // パスはすべて固定文字列で、外部入力は渡さない。
  const ICON_PATHS = {
    check: "M3.5 8.5l3 3 6-7",
    star: "M8 2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2 4.4 13.1l.7-4L2.2 6.3l4-.6z",
    sources: "M3 4h10M3 8h10M3 12h6",
    close: "M4 4l8 8M12 4l-8 8",
    plus: "M8 3v10M3 8h10",
    file: "M4 2h5l3 3v9H4zM9 2v3h3",
    globe: "M8 2a6 6 0 100 12A6 6 0 008 2zM2 8h12M8 2c2.2 2 2.2 10 0 12M8 2c-2.2 2-2.2 10 0 12",
    help: "M6 6a2 2 0 114 0c0 1.5-2 1.5-2 3M8 12v.5",
    table: "M2 3h12v10H2zM2 7h12M2 10h12M6 3v10",
    crawl: "M6 2h4v3H6zM1.5 11h4v3h-4zM10.5 11h4v3h-4zM8 5v3M3.5 11V8h9v3",
    user: "M8 8a3 3 0 100-6 3 3 0 000 6zM2.5 14c0-3 2.5-4.5 5.5-4.5s5.5 1.5 5.5 4.5",
    link: "M7 9a2.5 2.5 0 003.5 0l2-2a2.5 2.5 0 00-3.5-3.5l-.7.7M9 7a2.5 2.5 0 00-3.5 0l-2 2A2.5 2.5 0 007 12.5l.7-.7",
    lock: "M4 7h8v6H4zM5.5 7V5a2.5 2.5 0 015 0v2",
    shield: "M8 2l5 2v4c0 3-2.5 5-5 6-2.5-1-5-3-5-6V4z",
    note: "M3 2h10v12H3zM6 5h4M6 8h4M6 11h2",
    compass: "M8 2a6 6 0 100 12A6 6 0 008 2zM10.5 5.5L9 9 5.5 10.5 7 7z",
    ticket: "M2 5h12v2a1.5 1.5 0 000 3v2H2v-2a1.5 1.5 0 000-3z",
    folder: "M2 4h4l1.5 2H14v7H2z",
    calendar: "M2 4h12v10H2zM2 7h12M5 2v3M11 2v3",
    chat: "M2 3h12v8H7l-3 3v-3H2z",
    play: "M5 3l8 5-8 5z",
    mail: "M2 4h12v8H2zM2 4.5l6 4.5 6-4.5",
    drive: "M6 2h4l5 9-2 3H3l-2-3z",
    branch: "M5 2v8M5 10a2 2 0 100 4 2 2 0 000-4zM11 2a2 2 0 100 4 2 2 0 000-4zM11 6c0 3-6 2-6 4",
    warn: "M8 2l6.5 11.5h-13zM8 6.5v3M8 11.5v.5",
    pen: "M3 13l1-3 7-7 2 2-7 7zM10 4l2 2",
    book: "M2 3h5a1 1 0 011 1v9a1 1 0 00-1-1H2zM14 3H9a1 1 0 00-1 1v9a1 1 0 011-1h5z",
    copy: "M5.5 5.5h7v8h-7zM3.5 10.5v-8h7",
    check: "M3.5 8.5l3 3 6-7",
    thumbUp: "M2.5 7.5h2.5v6H2.5zM5 7.5l2.5-5c1.2 0 1.8.8 1.5 2L8.6 6.5h3.9a1 1 0 011 1.2l-.9 4.8a1 1 0 01-1 .8H5",
    thumbDown: "M2.5 8.5h2.5v-6H2.5zM5 8.5l2.5 5c1.2 0 1.8-.8 1.5-2l-.4-2h3.9a1 1 0 001-1.2l-.9-4.8a1 1 0 00-1-.8H5",
    share: "M4.5 9.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM11.5 5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM11.5 14a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM6 8.2l4-2.4M6 7.8l4 2.4",
    speaker: "M2.5 6.5h2.5L8.5 3.5v9L5 9.5H2.5zM10.8 5.8a3 3 0 010 4.4M12.5 4a5.5 5.5 0 010 8",
    refresh: "M13 8a5 5 0 10-1.6 3.7M13 3v3.5h-3.5",
    bookmark: "M4 2.5h8v11L8 10.5l-4 3z",
    docSearch: "M3.5 2h5l2.5 2.5V7M3.5 2v11h4M9.5 12a2 2 0 100-4 2 2 0 000 4zM11 11.5l2 2",
    pin: "M8 14s5-4.5 5-8a5 5 0 00-10 0c0 3.5 5 8 5 8zM8 7.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  };
  // アイコンを包む<span>。絵文字の代わりに使う（固定パスのみ）。
  function iconSpan(cls, name) {
    const span = document.createElement("span");
    span.className = cls;
    span.appendChild(iconEl(name));
    return span;
  }
  // innerHTML に文字列を入れる場所で、エラー文などをエスケープする（サーバーのエラー文に、入力の一部が入ることがあるため）。
  function esc(text) {
    const d = document.createElement("div");
    d.textContent = String(text);
    return d.innerHTML;
  }
  function iconEl(name) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", ICON_PATHS[name] || ICON_PATHS.file);
    svg.appendChild(path);
    return svg;
  }

  // U6: テーマ手動切替（自動 → ライト → ダーク）。選択はlocalStorageに保存する（不可環境では握りつぶす）。
  const THEME_LABELS = { auto: "自動", light: "ライト", dark: "ダーク" };
  function applyTheme(mode) {
    if (mode === "light" || mode === "dark") document.documentElement.setAttribute("data-theme", mode);
    else document.documentElement.removeAttribute("data-theme");
    const btn = document.getElementById("themeToggle");
    if (btn) btn.textContent = "テーマ: " + THEME_LABELS[mode === "light" || mode === "dark" ? mode : "auto"];
  }
  (function initTheme() {
    let saved = "auto";
    try { saved = localStorage.getItem("ragPocTheme") || "auto"; } catch { /* 不可環境は自動 */ }
    applyTheme(saved);
    const btn = document.getElementById("themeToggle");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") || "auto";
      const next = cur === "auto" ? "light" : cur === "light" ? "dark" : "auto";
      applyTheme(next);
      try { localStorage.setItem("ragPocTheme", next); } catch { /* noop */ }
    });
  })();

  // 「設定」メニュー（2026-11-17）: ボタンで開閉。Esc・外側のクリック・フォーカスが外へ出たときに閉じる（Esc では、ボタンへフォーカスを戻す）。
  // 開閉の動きは CSS（.settings-menu の transition）。動きを減らす設定のときは、CSS 側で動かさない。
  (function initSettingsMenu() {
    const btn = document.getElementById("settingsBtn");
    const menu = document.getElementById("settingsMenu");
    if (!btn || !menu) return;
    const wrap = btn.parentElement;
    function setOpen(open, returnFocus) {
      menu.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (!open && returnFocus) btn.focus();
    }
    btn.addEventListener("click", () => setOpen(!menu.classList.contains("open")));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && menu.classList.contains("open") && !document.querySelector(".modal-backdrop")) { setOpen(false, true); }
    });
    document.addEventListener("click", (event) => {
      if (menu.classList.contains("open") && !wrap.contains(event.target)) setOpen(false);
    });
    wrap.addEventListener("focusout", (event) => {
      if (menu.classList.contains("open") && event.relatedTarget && !wrap.contains(event.relatedTarget)) setOpen(false);
    });
    // 別の画面（連携・キー一覧のポップアップ）を開く項目は、開いたらメニューを閉じる。
    menu.addEventListener("click", (event) => {
      const t = event.target;
      if (t && t.closest && t.closest("#myConnBtn, #shortcutBtn")) setOpen(false);
    });
  })();

  function setStatus(text, isError) {
    statusEl.textContent = text || "";
    statusEl.className = isError ? "error" : "";
    if (isError && text) {
      // エラーは、短く1回だけ揺らして気づかせる（#124 Wiggle）。クラスを付け直して、続けて起きても揺れる。
      void statusEl.offsetWidth;
      statusEl.classList.add("wiggle");
      setTimeout(() => statusEl.classList.remove("wiggle"), 600);
    }
  }

  // 履歴/お気に入りタブでは、クエリ実行時に計算されたextractionRate/extractionDetailを
  // そのまま保持していないため、保存済みのsources（各s.cited）から同じ計算をやり直す
  // （query.tsのparseExtractionRate相当の計算をクライアント側で再現。2026-09-04、
  // 0%固定表示で出典バッジと矛盾していた不備を修正）。
  function computeExtraction(sources) {
    if (!sources || sources.length === 0) return { rate: 0, detail: "0/0" };
    const cited = sources.filter((s) => s.cited).length;
    return { rate: Math.round((100 * cited) / sources.length), detail: cited + "/" + sources.length };
  }

  // 管理タブの各テーブル行を安全に構築する（textContentで挿入するため、ファイル名や
  // 表示名などサーバー由来の未検証文字列が誤ってHTMLとして解釈されることがない。
  // 2026-09-04、innerHTML文字列結合で組み立てていた各テーブルをこれに統一）。
  function appendRow(tbody, values) {
    const tr = document.createElement("tr");
    values.forEach((v) => {
      const td = document.createElement("td");
      td.textContent = v;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
    return tr;
  }

  function extractionClass(rate) {
    if (rate >= 70) return "high";
    if (rate < 40) return "low";
    return "";
  }

  // 回答＋出典一覧をMarkdown文字列に組み立てる（コピー機能・共有用）。
  // 注意: このファイル全体が外側でTypeScriptの1つの大きなテンプレートリテラルに
  // 包まれているため、ここで改行エスケープをバックスラッシュ1個だけで書くと、外側の
  // コンパイラの時点で実際の改行文字に変換されてしまう。その結果ブラウザに配信される
  // スクリプト側ではダブルクォート文字列の途中に生の改行が入ることになり、
  // SyntaxErrorでスクリプト全体が起動不能になる（実機で発生・確認、2026-09-03。
  // このコメント自身も一度この書き方をして同じ壊れ方をしたため、コメント中でも
  // 改行エスケープの実例を直接書かないようにしている）。ブラウザ側JSに改行エスケープを
  // 文字として残すには、ここでは常にバックスラッシュを2個重ねて書く必要がある。
  function buildMarkdownExport(question, answer, sources) {
    let md = "";
    if (question) md += "## 質問\\n\\n" + question + "\\n\\n";
    md += "## 回答\\n\\n" + answer + "\\n";
    if (sources && sources.length > 0) {
      md += "\\n## 出典\\n\\n";
      sources.forEach((s, i) => {
        const cited = s.cited ? "引用" : "未引用";
        md += "" + (i + 1) + ". " + s.file + "（" + s.namespace + "、" + cited + "）\\n";
      });
    }
    return md;
  }

  // ナレッジの鮮度: 出典を最後に登録した日（ingestedAt、Unix秒）から、日付と「古い可能性」を出す。
  // 180日以上前のものは、色だけでなく文字でも「古い可能性」と示す。
  const STALE_DAYS = 180;
  function freshness(ingestedAt) {
    if (!ingestedAt) return null;
    const days = Math.floor((Date.now() / 1000 - ingestedAt) / 86400);
    const d = new Date(ingestedAt * 1000);
    const date = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    return { date, days, stale: days >= STALE_DAYS };
  }

  // タイプライター: 新しく生成した回答の文字を、短い時間で順に表示する（ストリーミングではなく、
  // 受け取った回答の表示演出）。上限は1.5秒。prefers-reduced-motion のときは何もしない。
  function typewriter(bubble) {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const nodes = [];
    const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const fulls = nodes.map((n) => n.nodeValue);
    const total = fulls.reduce((sum, s) => sum + s.length, 0);
    if (total === 0 || total > 4000) return; // 長い回答は待たせない
    nodes.forEach((n) => { n.nodeValue = ""; });
    const durationMs = Math.min(1500, Math.max(300, total * 8));
    const start = performance.now();
    function frame(now) {
      if (!bubble.isConnected) return;
      const shown = Math.min(total, Math.ceil(total * Math.min(1, (now - start) / durationMs)));
      let remaining = shown;
      for (let i = 0; i < nodes.length; i++) {
        const take = Math.min(fulls[i].length, remaining);
        nodes[i].nodeValue = fulls[i].slice(0, take);
        remaining -= take;
      }
      if (shown < total) {
        requestAnimationFrame(frame);
      } else {
        nodes.forEach((n, i) => { n.nodeValue = fulls[i]; });
      }
      if (messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 120) messagesEl.scrollTop = messagesEl.scrollHeight;
    }
    requestAnimationFrame(frame);
  }

  // ドロワー: 出典の詳細（本文の抜粋）を右から出す。狭い画面では下から出るボトムシート（CSS側で切替）。
  let drawerReturnFocus = null;
  function openSourceDrawer(source, index, opener) {
    drawerReturnFocus = opener || document.activeElement;
    $("sourceDrawerTitle").textContent = "[" + (index + 1) + "] " + source.file;
    const body = $("sourceDrawerBody");
    body.textContent = "";
    const meta = document.createElement("div");
    meta.className = "drawer-meta";
    const pill = document.createElement("span");
    pill.className = "ns-pill";
    pill.style.background = nsColor(source.namespace);
    pill.textContent = source.namespace;
    meta.appendChild(pill);
    if (source.score != null) meta.appendChild(document.createTextNode("関連度 " + source.score + "%"));
    meta.appendChild(document.createTextNode("種別 " + sourceKind(source) + "・言語 " + sourceLang(source)));
    meta.appendChild(document.createTextNode(source.cited ? "引用 " + (source.citationCount || 1) + "回" : "未引用"));
    const fresh = freshness(source.ingestedAt);
    if (fresh) meta.appendChild(document.createTextNode("最終登録 " + fresh.date + (fresh.stale ? "（" + fresh.days + "日前・古い可能性）" : "")));
    body.appendChild(meta);
    const excerpt = document.createElement("pre");
    excerpt.className = "drawer-excerpt";
    excerpt.textContent = source.excerpt || "この回答には本文の抜粋が含まれていません（古い履歴など）。";
    body.appendChild(excerpt);
    $("sourceDrawer").classList.add("open");
    $("sourceDrawer").setAttribute("aria-hidden", "false");
    $("drawerBackdrop").classList.add("open");
    $("sourceDrawerClose").focus();
  }
  function closeSourceDrawer() {
    $("sourceDrawer").classList.remove("open");
    $("sourceDrawer").setAttribute("aria-hidden", "true");
    $("drawerBackdrop").classList.remove("open");
    if (drawerReturnFocus && drawerReturnFocus.focus) drawerReturnFocus.focus();
    drawerReturnFocus = null;
  }
  $("sourceDrawerClose").appendChild(iconEl("close"));
  $("sourceDrawerClose").addEventListener("click", closeSourceDrawer);
  $("drawerBackdrop").addEventListener("click", closeSourceDrawer);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && $("sourceDrawer").classList.contains("open") && !document.querySelector(".modal-backdrop")) closeSourceDrawer();
  });

  // U2: 出典パネル。最後に表示した回答の出典を、関連度順 / 出典番号順で並べて出す。
  let panelSort = "score";
  let panelState = null;
  function renderSourcePanel() {
    const panel = $("sourcePanel");
    const body = $("chatBody");
    panel.textContent = "";
    if (!panelState) { body.classList.remove("has-sources"); return; }
    body.classList.add("has-sources");
    panel.appendChild(Object.assign(document.createElement("h3"), { textContent: "出典（" + panelState.sources.length + "件）" }));
    const sort = document.createElement("div");
    sort.className = "src-sort";
    [["score", "関連度順"], ["index", "出典番号順"]].forEach(([key, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.className = panelSort === key ? "active" : "";
      b.addEventListener("click", () => { panelSort = key; renderSourcePanel(); });
      sort.appendChild(b);
    });
    panel.appendChild(sort);
    const rows = panelState.sources.map((s, i) => ({ s, i }));
    if (panelSort === "score") rows.sort((a, b) => (b.s.score || 0) - (a.s.score || 0));
    rows.forEach(({ s, i }) => {
      const row = document.createElement("div");
      row.className = "src-row";
      const dot = document.createElement("span");
      dot.className = "src-dot";
      dot.style.background = nsColor(s.namespace);
      row.appendChild(dot);
      const text = document.createElement("div");
      const name = document.createElement("div");
      name.className = "src-name";
      name.textContent = "[" + (i + 1) + "] " + s.file;
      const sub = document.createElement("div");
      sub.className = "src-sub";
      const fresh = freshness(s.ingestedAt);
      sub.textContent = s.namespace + "・" + sourceKind(s) + "・" + sourceLang(s) + (s.cited ? "・引用あり" : "・未引用") + (fresh ? "・更新 " + fresh.date + (fresh.stale ? "（古い可能性）" : "") : "");
      text.appendChild(name);
      text.appendChild(sub);
      row.appendChild(text);
      const score = document.createElement("span");
      score.className = "src-score";
      if (s.score != null) {
        // 関連度が90%以上のものを SR、それ以外を R として示す（数値の意味づけを一目で分かるようにする小さな遊び）
        const rarity = document.createElement("span");
        rarity.className = "rarity" + (s.score >= 90 ? " sr" : "");
        rarity.textContent = s.score >= 90 ? "SR" : "R";
        score.appendChild(rarity);
        score.appendChild(document.createTextNode(s.score + "%"));
      }
      row.appendChild(score);
      row.tabIndex = 0;
      const open = () => openSourceDrawer(s, i, row);
      row.addEventListener("click", open);
      row.addEventListener("keydown", (event) => { if (event.key === "Enter") open(); });
      panelState.rowRefs[i] = row;
      panel.appendChild(row);
    });
    if (panelState.route) panel.appendChild(renderRouteTree(panelState.route));
  }
  function showSourcePanel(sources) {
    panelState = sources && sources.length > 0 ? { sources, rowRefs: [] } : null;
    renderSourcePanel();
  }

  function renderAssistantMessage(container, question, answer, sources, extractionRate, extractionDetail, memoryId, existingRating, existingPinned) {
    const wrap = document.createElement("div");
    wrap.className = "msg assistant";

    // 出典一覧（この関数の下の方で構築）へのジャンプ先。回答文中の[n]をクリックした際に
    // 対応する<li>を開いてハイライトする（2026-09-04追加、citation-link参照）。
    let sourcesDetailsEl = null;
    const sourceLiRefs = [];
    function jumpToSource(n) {
      const panelEl = $("sourcePanel");
      if (panelEl && panelEl.offsetParent !== null && panelState && panelState.sources === sources && panelState.rowRefs[n - 1]) {
        const row = panelState.rowRefs[n - 1];
        row.scrollIntoView({ behavior: scrollMode(), block: "nearest" });
        row.classList.add("citation-highlight");
        setTimeout(() => row.classList.remove("citation-highlight"), 1500);
        return;
      }
      const li = sourceLiRefs[n - 1];
      if (!li) return;
      if (sourcesDetailsEl) sourcesDetailsEl.open = true;
      li.scrollIntoView({ behavior: scrollMode(), block: "nearest" });
      li.classList.add("citation-highlight");
      setTimeout(() => li.classList.remove("citation-highlight"), 1500);
    }

    const bubble = document.createElement("div");
    bubble.className = "bubble";
    // 回答文中の[1]や[2]をクリック可能にし、出典一覧の該当行へジャンプできるようにする。
    // 引用番号以外の地の文はこれまで通りtextContent相当（テキストノード）のまま扱い、
    // モデル出力をHTMLとして解釈しない（XSS対策）。
    const citationRe = /\[(\d+)\]/g;
    let lastIndex = 0;
    let m;
    while ((m = citationRe.exec(answer)) !== null) {
      if (m.index > lastIndex) bubble.appendChild(document.createTextNode(answer.slice(lastIndex, m.index)));
      const n = Number(m[1]);
      if (sources && n >= 1 && n <= sources.length) {
        const link = document.createElement("span");
        link.className = "citation-link";
        link.textContent = m[0];
        link.onclick = () => jumpToSource(n);
        bubble.appendChild(link);
      } else {
        bubble.appendChild(document.createTextNode(m[0]));
      }
      lastIndex = m.index + m[0].length;
    }
    bubble.appendChild(document.createTextNode(answer.slice(lastIndex)));
    wrap.appendChild(bubble);
    const reveal = revealNext && container === messagesEl;
    revealNext = false;

    const meta = document.createElement("div");
    meta.className = "meta";
    const badge = document.createElement("span");
    badge.className = "extraction " + extractionClass(extractionRate);
    badge.textContent = "出典引用率 " + extractionRate + "% (" + extractionDetail + ")";
    meta.appendChild(badge);

    // 回答の下の操作は、アイコン 1 つ 1 操作に統一する(コピー・いいね・悪いね・共有・読み上げ・再試行・ブックマーク・参照元)。
    // 名前は title と aria-label に出す。押した結果は、トーストかボタンの色で必ず分かるようにする。
    function actionBtn(icon, label, onClick) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "rate-btn act-btn";
      b.title = label;
      b.setAttribute("aria-label", label);
      b.appendChild(iconEl(icon));
      b.addEventListener("click", onClick);
      return b;
    }
    // 1 回だけ「押せた」と見せる(transform だけ。動きを減らす設定では CSS 側で止まる)
    function popAction(btn) {
      btn.classList.remove("act-pop");
      void btn.offsetWidth;
      btn.classList.add("act-pop");
    }
    const COPY_LABEL = "回答をコピー(Shift を押しながらで、出典つきの Markdown)";
    const copyBtn = actionBtn("copy", COPY_LABEL, async (ev) => {
      try {
        const text = ev.shiftKey ? buildMarkdownExport(question, answer, sources) : answer;
        await navigator.clipboard.writeText(text);
        copiedFx();
        showToast(ev.shiftKey ? "出典つきの Markdown をコピーしました" : "回答をコピーしました", "success");
      } catch {
        showToast("コピーに失敗しました", "error");
      }
    });
    const copiedFx = copyIconSwap(copyBtn, COPY_LABEL);
    meta.appendChild(copyBtn);

    if (memoryId) {
      const up = actionBtn("thumbUp", "役に立った", () => rate(memoryId, 1, up, down));
      const down = actionBtn("thumbDown", "役に立たなかった", () => rate(memoryId, -1, up, down));
      if (existingRating === 1) up.classList.add("active-up");
      if (existingRating === -1) down.classList.add("active-down");
      meta.appendChild(up);
      meta.appendChild(down);

      // 回答へのリンク(自分の履歴の回答だけ開ける。2026-10-22追加)。共有アイコンから、Web Share があればそれ、無ければリンクのコピー。
      const shareBtn = actionBtn("share", "回答へのリンクを共有(開けるのは、あなた自身=同じ APIキー だけです)", async () => {
        const url = location.origin + location.pathname + "#answer=" + memoryId;
        try {
          if (navigator.share) await navigator.share({ title: "RAG Chat の回答", url: url });
          else { await navigator.clipboard.writeText(url); showToast("回答へのリンクをコピーしました(自分だけが開けます)", "success"); }
          popAction(shareBtn);
        } catch (e) {
          if (e && e.name === "AbortError") return; // 共有の取りやめは失敗ではない
          showToast("共有に失敗しました", "error");
        }
      });
      meta.appendChild(shareBtn);
    }

    // 読み上げ(ブラウザ内蔵の音声。もう一度押すと止まる。音声が無い環境では、ボタンごと出さない)
    if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
      const speakBtn = actionBtn("speaker", "回答を読み上げる(もう一度押すと止まる)", () => {
        const synth = window.speechSynthesis;
        if (speakBtn.classList.contains("active-speak")) { synth.cancel(); speakBtn.classList.remove("active-speak"); return; }
        synth.cancel();
        const u = new SpeechSynthesisUtterance(answer.replace(/\[\d+\]/g, ""));
        u.lang = "ja-JP";
        u.onend = u.onerror = () => speakBtn.classList.remove("active-speak");
        speakBtn.classList.add("active-speak");
        synth.speak(u);
      });
      meta.appendChild(speakBtn);
    }

    // 再試行(同じ質問をもう一度送る。画像の添付は引き継がない)
    if (container === messagesEl) {
      const retryBtn = actionBtn("refresh", "同じ質問で、回答をもう一度つくる", () => {
        if (sendBtn.disabled) { showToast("回答をつくっている途中です", "error"); return; }
        inputEl.value = question;
        send();
      });
      meta.appendChild(retryBtn);
    }

    if (memoryId) {
      // お気に入り(ブックマーク。2026-09-04追加)。ratingとは独立に「あとで見返したい」を残せる。塗りつぶし=登録済み。
      const pinBtn = actionBtn("bookmark", existingPinned ? "お気に入りから外す" : "お気に入りに登録", () => togglePin(memoryId, !pinBtn.classList.contains("active-pin"), pinBtn));
      if (existingPinned) pinBtn.classList.add("active-pin");
      meta.appendChild(pinBtn);
    }

    // 参照元(根拠)。出典があるときだけ、出典の一覧を開いて、そこへ移動する。
    if (sources && sources.length > 0) {
      const srcBtn = actionBtn("docSearch", "参照した情報源と根拠を開く", () => {
        if (sourcesDetailsEl) { sourcesDetailsEl.open = true; sourcesDetailsEl.scrollIntoView({ behavior: scrollMode(), block: "nearest" }); }
        const panelEl = $("sourcePanel");
        if (panelEl && panelEl.offsetParent !== null) {
          if (container === messagesEl) showSourcePanel(sources);
          panelEl.scrollIntoView({ behavior: scrollMode(), block: "nearest" });
        }
        popAction(srcBtn);
      });
      meta.appendChild(srcBtn);
    }
    wrap.appendChild(meta);

    if (sources && sources.length > 0) {
      const details = document.createElement("details");
      sourcesDetailsEl = details;
      details.className = "sources";
      const summary = document.createElement("summary");
      summary.textContent = "参照した情報源（" + sources.length + "件）";
      details.appendChild(summary);

      // 実際に回答文中で引用された（[n]が1回以上出現した）出典が2件以上ある場合、
      // 「どの出典が根拠としてどれだけ重く使われたか」を引用回数の比率で示す。
      // namespace単位の内訳（下のブロック）は「どのDBから取れたか」を示すだけで、
      // 複数出典を実際にどう重み付けして使ったかは分からない、という指摘への対応（2026-08-27）。
      const citedSources = sources
        .map((s, i) => ({ ...s, idx: i, count: s.citationCount || 0 }))
        .filter((s) => s.count > 0);
      const totalCitations = citedSources.reduce((sum, s) => sum + s.count, 0);
      if (citedSources.length > 1 && totalCitations > 0) {
        const contribWrap = document.createElement("div");
        contribWrap.className = "source-composition";
        const label = document.createElement("div");
        label.className = "composition-title";
        label.textContent = "引用の内訳（実際に引用された回数の比率、延べ" + totalCitations + "回）";
        contribWrap.appendChild(label);
        const bar = document.createElement("div");
        bar.className = "composition-bar";
        const legend = document.createElement("div");
        legend.className = "composition-legend";
        citedSources.forEach((s) => {
          const color = NS_PALETTE[s.idx % NS_PALETTE.length];
          const pct = Math.round((100 * s.count) / totalCitations);
          const seg = document.createElement("span");
          seg.style.background = color;
          seg.style.width = pct + "%";
          bar.appendChild(seg);

          const item = document.createElement("span");
          item.className = "item";
          const dot = document.createElement("span");
          dot.className = "dot";
          dot.style.background = color;
          item.appendChild(dot);
          item.appendChild(document.createTextNode("[" + (s.idx + 1) + "] " + s.file + "（" + s.count + "回・" + pct + "%）"));
          legend.appendChild(item);
        });
        contribWrap.appendChild(bar);
        contribWrap.appendChild(legend);
        details.appendChild(contribWrap);
      }

      // 複数DBにまたがって抽出された場合のみ、内訳（DB構成比）バーを表示する
      const nsCounts = new Map();
      sources.forEach((s) => nsCounts.set(s.namespace, (nsCounts.get(s.namespace) || 0) + 1));
      if (nsCounts.size > 1) {
        const compWrap = document.createElement("div");
        compWrap.className = "source-composition";
        const bar = document.createElement("div");
        bar.className = "composition-bar";
        const legend = document.createElement("div");
        legend.className = "composition-legend";
        nsCounts.forEach((count, ns) => {
          const seg = document.createElement("span");
          seg.style.background = nsColor(ns);
          seg.style.width = (100 * count / sources.length) + "%";
          bar.appendChild(seg);

          const item = document.createElement("span");
          item.className = "item";
          const dot = document.createElement("span");
          dot.className = "dot";
          dot.style.background = nsColor(ns);
          item.appendChild(dot);
          item.appendChild(document.createTextNode(ns + " " + count + "件 (" + Math.round(100 * count / sources.length) + "%)"));
          legend.appendChild(item);
        });
        compWrap.appendChild(bar);
        compWrap.appendChild(legend);
        details.appendChild(compWrap);
      }

      const ul = document.createElement("ul");
      sources.forEach((s, i) => {
        const li = document.createElement("li");
        li.appendChild(document.createTextNode("[" + (i + 1) + "] " + s.file + " "));
        const pill = document.createElement("span");
        pill.className = "ns-pill";
        pill.style.background = nsColor(s.namespace);
        pill.textContent = s.namespace;
        li.appendChild(pill);
        if (s.score != null) {
          const pct = document.createElement("span");
          pct.className = "score-pct";
          pct.textContent = " " + s.score + "% ";
          li.appendChild(pct);
        }
        const citedBadge = document.createElement("span");
        citedBadge.className = "cited-badge " + (s.cited ? "cited" : "uncited");
        if (s.cited) citedBadge.appendChild(iconEl("check"));
        citedBadge.appendChild(document.createTextNode(s.cited ? "引用" : "未引用"));
        li.appendChild(citedBadge);
        sourceLiRefs[i] = li;
        li.style.cursor = "pointer";
        li.addEventListener("click", () => openSourceDrawer(s, i, li));
        ul.appendChild(li);
      });
      details.appendChild(ul);
      wrap.appendChild(details);
    }

    // U4: 回答の下に、出典件数とAI生成であることを固定表示する。
    const foot = document.createElement("div");
    foot.className = "answer-foot";
    const staleCount = (sources || []).filter((s) => { const f = freshness(s.ingestedAt); return f && f.stale; }).length;
    // 出典のうち、いちばん新しく取り込んだ日（設計書の「最終同期」。取り込み日時が無い出典だけなら出さない）
    const ingestedTimes = (sources || []).map((s) => s.ingestedAt).filter((t) => t);
    const latestIngest = ingestedTimes.length > 0 ? freshness(Math.max.apply(null, ingestedTimes)) : null;
    foot.textContent = "出典 " + (sources ? sources.length : 0) + "件" + (latestIngest ? "・最終の取り込み " + latestIngest.date : "") + "・AIが生成した回答です" + (staleCount > 0? "・うち" + staleCount + "件は" + STALE_DAYS + "日以上前の情報です" : "")
      + (sources && sources.length > 0 ? "・回答は上の出典から作られています。出典の利用条件は、各出典で確認してください" : "・出典が見つからなかったため、登録した資料に基づく回答ではありません");
    wrap.appendChild(foot);

    // U5: 0件ヒット時だけ、小さな空状態を出す（通常画面には遊びを入れない）。
    if (!sources || sources.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.appendChild(document.createTextNode("深い海に迷ってしまいました。別のキーワードを試してみてください"));
      empty.appendChild(asciiCritter());
      wrap.appendChild(empty);
    }
    container.appendChild(wrap);
    if (container === messagesEl) showSourcePanel(sources);
    if (reveal) typewriter(bubble);
  }

  function renderUserMessage(container, text) {
    const wrap = document.createElement("div");
    wrap.className = "msg user";
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text;
    wrap.appendChild(bubble);
    container.appendChild(wrap);
  }

  async function rate(memoryId, value, upBtn, downBtn) {
    try {
      await api("/memory/rate", { id: memoryId, rating: value });
      upBtn.classList.toggle("active-up", value === 1);
      downBtn.classList.toggle("active-down", value === -1);
      showToast(value === 1 ? "「役に立った」を送りました" : "「役に立たなかった」を送りました", "success");
    } catch (e) {
      showToast("評価の送信に失敗しました: " + e.message, "error");
    }
  }

  async function togglePin(memoryId, pinned, btn) {
    try {
      await api("/memory/pin", { id: memoryId, pinned });
      btn.classList.toggle("active-pin", pinned);
      btn.title = pinned ? "お気に入りから外す" : "お気に入りに登録";
      btn.setAttribute("aria-label", btn.title);
      showToast(pinned ? "お気に入りに登録しました" : "お気に入りから外しました", "success");
    } catch (e) {
      showToast("お気に入り登録に失敗しました: " + e.message, "error");
    }
  }

  // ---------- 質問への画像添付（VLM入力。既存GASのimage:{mimeType,data}と同一契約） ----------
  let pendingImage = null; // { mimeType, data(base64) } | null
  const imageAttachInput = $("imageAttachInput");
  const imageAttachPreview = $("imageAttachPreview");
  const MAX_ATTACH_IMAGE_BYTES = 8 * 1024 * 1024;

  function clearPendingImage() {
    pendingImage = null;
    imageAttachInput.value = "";
    imageAttachPreview.style.display = "none";
    imageAttachPreview.innerHTML = "";
  }
  imageAttachInput.addEventListener("change", async () => {
    const file = imageAttachInput.files[0];
    if (!file) return;
    if (file.size > MAX_ATTACH_IMAGE_BYTES) {
      setStatus("添付画像が大きすぎます（上限8MB）", true);
      imageAttachInput.value = "";
      return;
    }
    const data = await readFileAsBase64(file);
    pendingImage = { mimeType: file.type || "image/png", data };
    imageAttachPreview.style.display = "flex";
    imageAttachPreview.innerHTML = "";
    imageAttachPreview.appendChild(document.createTextNode("添付中: " + file.name));
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.setAttribute("aria-label", "添付を外す");
    clearBtn.appendChild(iconEl("close"));
    clearBtn.addEventListener("click", clearPendingImage);
    imageAttachPreview.appendChild(clearBtn);
  });

  // 回答のストリーミング受信（/query/stream、Server-Sent Events）。出典が届いたら出典パネルを出し、
  // 本文が届くたびに途中の回答へ足していく。完成した応答（/queryと同じ形）を返す。
  // 外部サービスのツールを使うときなど、サーバーが通常のJSONで返す場合は、そのJSONをそのまま返す。
  let streamUi = null; // send()が渡す { onSources(data), onDelta(text) }
  async function queryStream(body) {
    const res = await fetch("/query/stream", {
      method: "POST",
      headers: { "Authorization": "Bearer " + apiKeyEl.value.trim(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const type = res.headers.get("content-type") || "";
    if (!type.includes("text/event-stream")) {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
      return data;
    }
    if (!res.body) throw new Error("ストリームを読み取れません");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let final = null;
    function handle(raw) {
      let event = "message";
      const dataLines = [];
      raw.split(NL).forEach((line) => {
        if (line.indexOf("event:") === 0) event = line.slice(6).trim();
        else if (line.indexOf("data:") === 0) dataLines.push(line.slice(5).trim());
      });
      if (dataLines.length === 0) return;
      let data;
      try { data = JSON.parse(dataLines.join("")); } catch { return; }
      if (event === "sources" && streamUi) streamUi.onSources(data);
      else if (event === "delta" && streamUi) streamUi.onDelta(data.text || "");
      else if (event === "done") final = data;
      else if (event === "error") throw new Error(data.error || "回答の生成に失敗しました");
    }
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).split(String.fromCharCode(13)).join("");
      let idx;
      while ((idx = buffer.indexOf(NL + NL)) !== -1) {
        handle(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 2);
      }
    }
    if (buffer.trim()) handle(buffer);
    if (!final) throw new Error("回答が途中で途切れました。もう一度お試しください");
    return final;
  }

  async function send() {
    const text = inputEl.value.trim();
    if (!text) return;
    if (!apiKeyEl.value.trim()) { setStatus("APIキーを入力してください", true); return; }
    const imageToSend = pendingImage;
    inputEl.value = "";
    inputEl.style.height = "auto";
    updateQLimit();
    clearPendingImage();
    stopChatHero();
    if (!currentThread.id) currentThread.id = newThreadId();
    renderUserMessage(messagesEl, text);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    sendBtn.disabled = true;
    setStatus("検索・回答生成中…");
    // 回答の形の灰色の枠（スケルトン）。処理中の合図として、ゆっくり明滅させる（#125 Pulse。CSS側）。
    const skeleton = document.createElement("div");
    skeleton.className = "msg assistant skeleton";
    skeleton.setAttribute("aria-hidden", "true");
    skeleton.appendChild(asciiCritter()); // 回答待ちの生き物（動きは待機の間だけ。原則 P8）
    for (let i = 0; i < 3; i++) skeleton.appendChild(document.createElement("i"));
    messagesEl.appendChild(skeleton);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    try {
      const picked = [...selectedNs];
      const focusNs = namespaceFocusEl.value;
      const useMcp = $("mcpToggle") && $("mcpToggle").checked && $("mcpToggleWrap").style.display !== "none";
      let liveBubble = null; // 生成中の回答（届いた分だけ表示）
      let liveText = null;
      streamUi = {
        onSources: (d) => {
          skeleton.remove();
          showSourcePanel(d.sources);
          const wrap = document.createElement("div");
          wrap.className = "msg assistant";
          liveBubble = document.createElement("div");
          liveBubble.className = "bubble";
          liveText = document.createTextNode("");
          liveBubble.appendChild(liveText);
          wrap.appendChild(liveBubble);
          messagesEl.appendChild(wrap);
          liveBubble.parentElement.dataset.live = "1";
          messagesEl.scrollTop = messagesEl.scrollHeight;
        },
        onDelta: (chunk) => {
          if (!liveText) return;
          liveText.nodeValue += chunk;
          if (messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 160) messagesEl.scrollTop = messagesEl.scrollHeight;
        },
      };
      const data = await queryStream({ query: text, limit: 5, level: levelFilter(), explain: levelEl.value || undefined, namespaces: picked.length > 0 ? picked : (focusNs ? [focusNs] : undefined), image: imageToSend || undefined, useMcp: useMcp || undefined, threadId: currentThread.id, history: currentThread.history.slice(-6) });
      skeleton.remove();
      // ストリーミングで表示した途中の回答を、出典リンク・評価ボタンつきの完成した表示に置き換える
      const streamed = !!liveBubble;
      if (liveBubble) liveBubble.parentElement.remove();
      streamUi = null;
      revealNext = !streamed; // 流れて表示済みの回答には、タイプライターは使わない
      renderAssistantMessage(messagesEl, text, data.answer, data.sources, data.extractionRate, data.extractionDetail, data.memoryId, null, false);
      if (data.explain) {
        // 使った説明のレベルと、今回の回答で紹介した用語を、回答の下に出す
        const metas = messagesEl.querySelectorAll(".meta");
        const lastMeta = metas[metas.length - 1];
        if (lastMeta) {
          const tag = document.createElement("span");
          tag.className = "hint";
          tag.textContent = "説明レベル: " + data.explain.level + (data.explain.mode === "auto" ? "（おまかせ）" : "") + (data.explain.introduced && data.explain.introduced.length > 0 ? " ／ 紹介した用語: " + data.explain.introduced.join("、") : "");
          lastMeta.appendChild(tag);
        }
      }
      if (panelState) { panelState.route = buildRoute(data); renderSourcePanel(); }
      if (data.toolCalls && data.toolCalls.length > 0) {
        // 使った外部サービスのツールを回答の下に出す（textContentのみ）
        const note = document.createElement("div");
        note.className = "tool-calls";
        note.textContent = "使った外部サービス: " + data.toolCalls.map((c) => c.providerLabel + "「" + c.tool + "」" + (c.ok ? "" : "（失敗）")).join(" / ");
        const last = messagesEl.lastElementChild;
        if (last) last.appendChild(note);
      }
      if (data.pendingActions && data.pendingActions.length > 0) {
        // 書き込みの確認（まだ実行されていない）。「実行」を押すまで、何も行われない
        const last = messagesEl.lastElementChild;
        if (last) data.pendingActions.forEach((action) => last.appendChild(renderPendingAction(action)));
      }
      sessionLog.push({ question: text, answer: data.answer, sources: data.sources });
      currentThread.history.push({ role: "user", content: text }, { role: "assistant", content: data.answer });
      messagesEl.scrollTop = messagesEl.scrollHeight;
      setStatus("");
      loadMyBudget(); // 使った分だけ、予算のメーターが縮む
    } catch (e) {
      skeleton.remove();
      streamUi = null;
      const partial = messagesEl.querySelector('.msg[data-live="1"]');
      if (partial) partial.remove();
      setStatus("エラー: " + e.message, true);
    } finally {
      skeleton.remove();
      sendBtn.disabled = false;
      inputEl.focus();
    }
  }
  // 外部サービスへの書き込みの確認カード（textContentだけで組み立てる）。「実行」でサーバーが、保存してある
  // 内容を1回だけ実行する（画面から送るのは確認のIDだけ）。期限は5分。
  function renderPendingAction(action) {
    const card = document.createElement("div");
    card.className = "pending-action";
    const title = document.createElement("strong");
    title.textContent = action.providerLabel + "「" + action.tool + "」を実行しますか？";
    card.appendChild(title);
    const detail = document.createElement("pre");
    detail.textContent = JSON.stringify(action.arguments, null, 2);
    card.appendChild(detail);
    const note = document.createElement("small");
    note.textContent = "まだ実行されていません。内容を確かめて「実行」を押してください（5分で期限切れ）。";
    card.appendChild(note);
    const row = document.createElement("div");
    row.className = "pending-action-buttons";
    const runBtn = document.createElement("button");
    runBtn.type = "button";
    runBtn.className = "primary";
    runBtn.textContent = "実行";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "やめる";
    row.appendChild(runBtn);
    row.appendChild(cancelBtn);
    card.appendChild(row);
    const finish = (text, isError) => {
      row.remove();
      note.textContent = text;
      if (isError) note.style.color = "var(--danger, #c0392b)";
    };
    runBtn.addEventListener("click", async () => {
      runBtn.disabled = true;
      cancelBtn.disabled = true;
      try {
        const res = await api("/mcp/confirm", { approvalId: action.approvalId });
        const r = res.result || {};
        finish(r.isError ? "実行しましたが、サービスがエラーを返しました: " + String(r.text || "").slice(0, 300) : "実行しました。" + (r.text ? " 結果: " + String(r.text).slice(0, 300) : ""), !!r.isError);
      } catch (e) {
        finish("実行できませんでした: " + e.message, true);
      }
    });
    cancelBtn.addEventListener("click", async () => {
      runBtn.disabled = true;
      cancelBtn.disabled = true;
      try { await api("/mcp/cancel", { approvalId: action.approvalId }); } catch { /* 期限で消えるので無視 */ }
      finish("やめました。何も実行していません。", false);
    });
    return card;
  }
${LIST_SORT_JS}
${ASCII_ART_JS}
  // ---------- 2026-10-22 追加: 改善設計書の反映（T6・T7・T12・X13・X14） ----------

  // X14: 空状態だけに置く、文字で描いた小さな生き物（2026-10-27: D1 明るさ→文字の階調、D5 マスごとの遅延で、粒状に現れる）。
  // 動きは、現れるとき（1.4秒）と、ゆっくりした揺れだけ。動きを減らす設定のときは、完成した静止画だけを出す。
  const CRITTER_W = 30;
  const CRITTER_H = 9;
  const CRITTER_REVEAL_MS = 1400;
  // 濃いマス（X と @）だけ、アンバー（--highlight）にする。ほかは紫（--accent）。textContent と文字ノードだけで組み立てる。
  function paintCritter(pre, text) {
    pre.textContent = "";
    const parts = text.split(/([X@]+)/);
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      if (i % 2 === 1) {
        const glow = document.createElement("span");
        glow.className = "ascii-glow";
        glow.textContent = parts[i];
        pre.appendChild(glow);
      } else {
        pre.appendChild(document.createTextNode(parts[i]));
      }
    }
  }
  // 空状態と、回答待ち（スケルトンの上）に出す。画面から取り除かれたら止まり、画面の外・非表示のタブでは描かない。
  function asciiCritter() {
    const pre = document.createElement("pre");
    pre.className = "ascii-critter";
    pre.setAttribute("aria-hidden", "true");
    const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calm) {
      paintCritter(pre, critterFrame(CRITTER_W, CRITTER_H, 0, 1, ART_RAMPS.critter));
      return pre;
    }
    const started = Date.now();
    let onScreen = true;
    let watcher = null;
    if ("IntersectionObserver" in window) {
      watcher = new IntersectionObserver((entries) => { onScreen = entries[entries.length - 1].isIntersecting; });
      watcher.observe(pre);
    }
    const draw = () => {
      const elapsed = Date.now() - started;
      paintCritter(pre, critterFrame(CRITTER_W, CRITTER_H, elapsed / 1000, elapsed / CRITTER_REVEAL_MS, ART_RAMPS.critter));
    };
    draw();
    const timer = setInterval(() => {
      if (!pre.isConnected) { clearInterval(timer); if (watcher) watcher.disconnect(); return; }
      if (document.hidden || !onScreen) return;
      draw();
    }, 140);
    return pre;
  }

  // Z20: 背景の壁紙の選択（なし / クラゲ（右下）/ 画面いっぱいの7種）と、曇りガラス。既定はどちらもなし。
  // 選択はlocalStorageに保存する（不可環境では握りつぶす）。動きを減らす設定のときは静止画1枚。画面の外・非表示のタブでは描かない。
  (function initWallpaper() {
    const select = document.getElementById("wallpaperSelect");
    const glassBtn = document.getElementById("glassToggle");
    if (!select) return;
    const FULL_KINDS = WALLPAPER_KINDS;
    const FONT_PX = 14;
    let el = null;
    let stop = function () {};
    function removeCurrent() {
      stop();
      stop = function () {};
      if (el) { el.remove(); el = null; } // 取り除くと、クラゲの描画のタイマーも止まる
    }
    function fullWallpaper(kind) {
      const pre = document.createElement("pre");
      pre.className = "ascii-wallpaper ascii-wallpaper-full";
      pre.setAttribute("aria-hidden", "true");
      const calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const started = Date.now();
      let cols = 80;
      let rows = 24;
      function measure() {
        cols = Math.max(20, Math.min(170, Math.floor(window.innerWidth / (FONT_PX * 0.62))));
        rows = Math.max(8, Math.min(60, Math.floor(window.innerHeight / (FONT_PX * 1.15))));
      }
      function draw() {
        const t = calm ? 0 : (Date.now() - started) / 1000;
        pre.textContent = wallpaperFrame(kind, cols, rows, t, ART_RAMPS.classic);
      }
      measure();
      draw();
      let timer = null;
      let resizeTimer = null;
      if (!calm) {
        timer = setInterval(() => { if (!document.hidden) draw(); }, 160);
      }
      const onResize = () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { measure(); draw(); }, 200);
      };
      window.addEventListener("resize", onResize);
      stop = function () {
        if (timer) clearInterval(timer);
        clearTimeout(resizeTimer);
        window.removeEventListener("resize", onResize);
      };
      return pre;
    }
    function apply(mode) {
      removeCurrent();
      if (mode === "critter") {
        el = asciiCritter();
        el.classList.add("ascii-wallpaper");
        document.body.appendChild(el);
      } else if (FULL_KINDS.indexOf(mode) >= 0) {
        el = fullWallpaper(mode);
        document.body.appendChild(el);
      }
      select.value = mode;
    }
    let saved = "off";
    try {
      const raw = localStorage.getItem("ragPocWallpaper") || "off";
      if (raw === "critter" || FULL_KINDS.indexOf(raw) >= 0) saved = raw;
    } catch { /* 不可環境はなし */ }
    apply(saved);
    select.addEventListener("change", () => {
      const next = select.value;
      apply(next);
      try { localStorage.setItem("ragPocWallpaper", next); } catch { /* noop */ }
    });
    if (glassBtn) {
      function setGlass(on) {
        document.documentElement.classList.toggle("glass", on);
        glassBtn.textContent = "曇りガラス: " + (on ? "あり" : "なし");
      }
      let glassSaved = false;
      try { glassSaved = localStorage.getItem("ragPocGlass") === "on"; } catch { /* 不可環境はなし */ }
      setGlass(glassSaved);
      glassBtn.addEventListener("click", () => {
        const next = !document.documentElement.classList.contains("glass");
        setGlass(next);
        try { localStorage.setItem("ragPocGlass", next ? "on" : "off"); } catch { /* noop */ }
      });
    }
  })();

  // T12: 出典の種別と言語（推定）。種別は、取り込み元の記録が回答に付いていないので、URLかどうかだけで分ける。
  function sourceKind(s) {
    const f = String((s && s.file) || "");
    return f.indexOf("http://") === 0 || f.indexOf("https://") === 0 ? "Web" : "登録文書（同期を含む）";
  }
  function sourceLang(s) {
    const t = String((s && s.excerpt) || "") + String((s && s.file) || "");
    if (!t.trim()) return "不明";
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if ((c >= 0x3040 && c <= 0x30ff) || (c >= 0x4e00 && c <= 0x9fff)) return "日本語";
    }
    return "英語など";
  }

  // X13: 根拠の経路（質問 → 検索 → 出典 → 外部サービス）。画面に出ている回答のデータだけから作る。
  function buildRoute(data) {
    return {
      auditId: data.auditId,
      namespaces: data.namespaces || [],
      sources: (data.sources || []).map((s, i) => ({ n: i + 1, file: s.file, cited: !!s.cited })),
      toolCalls: data.toolCalls || [],
      pending: data.pendingActions || [],
    };
  }
  function routeItem(text, dim) {
    const li = document.createElement("li");
    if (dim) li.className = "dim";
    li.textContent = text;
    return li;
  }
  function renderRouteTree(route) {
    const box = document.createElement("div");
    box.className = "src-route";
    box.appendChild(Object.assign(document.createElement("h4"), { textContent: "根拠の経路" }));
    const root = document.createElement("ul");
    root.className = "route-tree";
    const q = routeItem("質問" + (route.auditId ? "（記録ID " + route.auditId + "）" : ""));
    const level1 = document.createElement("ul");
    const search = routeItem("検索: " + (route.namespaces.length ? route.namespaces.join(", ") : "（対象なし）"));
    const found = document.createElement("ul");
    const cited = route.sources.filter((s) => s.cited);
    if (cited.length === 0) found.appendChild(routeItem("引用された出典はありません", true));
    cited.forEach((s) => found.appendChild(routeItem("[" + s.n + "] " + s.file)));
    search.appendChild(found);
    level1.appendChild(search);
    route.toolCalls.forEach((c) => level1.appendChild(routeItem("外部サービス: " + c.providerLabel + "「" + c.tool + "」" + (c.ok ? "" : "（失敗）"))));
    route.pending.forEach((c) => level1.appendChild(routeItem("確認待ち: " + c.providerLabel + "「" + c.tool + "」（まだ実行されていません）", true)));
    q.appendChild(level1);
    root.appendChild(q);
    box.appendChild(root);
    return box;
  }

  // T6: キーボード割り当て。入力欄の中では、/ と ? は効かない（Ctrl+K / ⌘K は、入力欄の中でも使える）。
  function isTypingTarget(t) {
    return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable === true);
  }
  function focusMainField() {
    const activeBtn = document.querySelector("nav.tabs button.active");
    const tab = activeBtn ? activeBtn.dataset.tab : "chat";
    if (tab === "chat") { inputEl.focus(); return; }
    const panel = document.getElementById("tab-" + tab);
    const field = panel && panel.querySelector("input[type=search], input[type=text], input:not([type])");
    if (field) { field.focus(); return; }
    const chatTab = document.querySelector('nav.tabs button[data-tab="chat"]');
    if (chatTab) chatTab.click();
    inputEl.focus();
  }
  const SHORTCUT_LIST = [
    ["/", "質問欄へ移動（履歴・お気に入りでは検索欄）。入力欄の中では効きません"],
    ["Ctrl + K / ⌘ + K", "同じ。入力欄の中でも使えます"],
    ["?", "このキー一覧を開く"],
    ["Enter", "質問を送る（Shift + Enter は改行）"],
    ["Esc", "出典のドロワー・ポップアップ・設定メニューを閉じる"],
  ];
  function openShortcutList() {
    const modal = openModal({ title: "キーボード操作", subtitle: "入力欄の外で使えるキーです" });
    const table = document.createElement("table");
    table.className = "shortcut-table";
    SHORTCUT_LIST.forEach(([key, text]) => {
      const tr = document.createElement("tr");
      const k = document.createElement("td");
      const kbd = document.createElement("kbd");
      kbd.textContent = key;
      k.appendChild(kbd);
      const d = document.createElement("td");
      d.textContent = text;
      tr.appendChild(k);
      tr.appendChild(d);
      table.appendChild(tr);
    });
    modal.body.appendChild(table);
    modal.footer.appendChild(modalButton("閉じる", "", () => modal.close()));
  }
  document.addEventListener("keydown", (event) => {
    if (document.querySelector(".modal-backdrop") || document.body.classList.contains("locked")) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") { event.preventDefault(); focusMainField(); return; }
    if (mod || event.altKey || isTypingTarget(event.target)) return;
    if (event.key === "/") { event.preventDefault(); focusMainField(); }
    else if (event.key === "?") { event.preventDefault(); openShortcutList(); }
  });
  (function addShortcutButton() {
    const themeBtn = document.getElementById("themeToggle");
    if (!themeBtn || !themeBtn.parentElement) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "shortcutBtn";
    btn.title = "キーボード操作の一覧（?）";
    btn.textContent = "キー一覧";
    btn.addEventListener("click", openShortcutList);
    themeBtn.parentElement.insertBefore(btn, themeBtn);
  })();

  // T7: 書き出しと読み込み。形式は { format: "rag-favorites", version: 1, entries: [...] }。出典も一緒に出す。
  const EXPORT_FORMAT = "rag-favorites";
  function downloadJson(filename, payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  function dateStamp() { return new Date().toISOString().slice(0, 19).replace(/:/g, "-"); }
  function pinnedSortValue() {
    let value = "created-desc";
    try { value = localStorage.getItem("ragPocPinnedSort") || value; } catch { /* 既定のまま */ }
    return ["created-desc", "created-asc", "query-asc"].indexOf(value) >= 0 ? value : "created-desc";
  }
  function sortPinnedEntries(entries) {
    const parts = pinnedSortValue().split("-");
    const spec = parts[0] === "query"
      ? [{ get: (e) => e.query, type: "text" }, { get: (e) => e.createdAt, type: "number" }]
      : [{ get: (e) => e.createdAt, type: "number" }, { get: (e) => e.query, type: "text" }];
    return sortItems(entries, spec, parts[1] === "asc" ? 1 : -1);
  }
  function buildPinnedToolbar(entries) {
    const bar = document.createElement("div");
    bar.className = "pinned-toolbar";
    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "btn";
    exportBtn.textContent = "書き出し（JSON）";
    exportBtn.disabled = entries.length === 0;
    exportBtn.addEventListener("click", () => {
      downloadJson("rag-favorites-" + dateStamp() + ".json", {
        format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(),
        entries: entries.map((e) => ({ query: e.query, answer: e.answer, sources: e.sources || [], namespaces: e.namespaces || [], createdAt: e.createdAt })),
      });
      showToast("お気に入り " + entries.length + " 件を書き出しました（出典つき）", "success");
    });
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.style.display = "none";
    input.addEventListener("change", async () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || parsed.format !== EXPORT_FORMAT || !Array.isArray(parsed.entries)) throw new Error("このツールで書き出したJSONではありません");
        const result = await api("/memory/import", { entries: parsed.entries.slice(0, 50) });
        showToast(result.imported + " 件を読み込みました" + (parsed.entries.length > 50 ? "（先頭の50件のみ）" : "") + (result.skipped ? "（" + result.skipped + " 件は形式が合わず省略）" : ""), "success");
        loadPinned();
      } catch (e) {
        showToast("読み込みに失敗しました: " + e.message, "error");
      }
    });
    const importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.className = "btn";
    importBtn.textContent = "読み込み（JSON）";
    importBtn.addEventListener("click", () => input.click());
    bar.appendChild(exportBtn);
    bar.appendChild(importBtn);
    bar.appendChild(input);
    const sortSel = document.createElement("select");
    sortSel.className = "sort-select";
    sortSel.setAttribute("aria-label", "並べ替え");
    [["created-desc", "新しい順"], ["created-asc", "古い順"], ["query-asc", "質問の名前順"]].forEach(([value, label]) => {
      const option = mk("option", "", label);
      option.value = value;
      sortSel.appendChild(option);
    });
    sortSel.value = pinnedSortValue();
    sortSel.addEventListener("change", () => {
      try { localStorage.setItem("ragPocPinnedSort", sortSel.value); } catch { /* 保存できなくても、並べ替えはできる */ }
      loadPinned();
    });
    bar.appendChild(sortSel);
    return bar;
  }
  // 会話全体（いまのセッション）のJSON書き出し。既存のMarkdown書き出しの隣に置く。
  (function addSessionJsonButton() {
    const mdBtn = document.getElementById("exportSessionBtn");
    if (!mdBtn || !mdBtn.parentElement) return;
    const btn = document.createElement("button");
    btn.className = "btn";
    btn.id = "exportSessionJsonBtn";
    btn.textContent = "JSON で保存";
    btn.addEventListener("click", () => {
      if (sessionLog.length === 0) { showToast("まだ会話がありません", "error"); return; }
      downloadJson("rag-chat-" + dateStamp() + ".json", {
        format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(),
        entries: sessionLog.map((e) => ({ query: e.question, answer: e.answer, sources: e.sources || [] })),
      });
    });
    mdBtn.parentElement.appendChild(btn);
  })();
  // 管理画面の表（.admin-table）は、見出しをクリックすると並べ替えられる。表は、読み込みのたびに行が作り直されるので、
  // 行が入れ替わったあとも、選んだ並べ替えを自動でかけ直す。「操作」などの列は、並べ替えない。
  // 自前で並べ替える表（data-sort-managed）は、対象外。
  const NO_SORT_HEADERS = ["", "操作", "選択", "詳細"];
  function enableTableSort(table) {
    if (!table || table.dataset.sortReady === "1" || table.dataset.sortManaged === "1") return;
    const headRow = table.querySelector("thead tr");
    const tbody = table.querySelector("tbody");
    if (!headRow || !tbody) return;
    table.dataset.sortReady = "1";
    const state = { col: -1, dir: 1, applying: false };
    const headers = Array.prototype.slice.call(headRow.children);
    const dataRows = () => Array.prototype.filter.call(tbody.children, (tr) => tr.children.length === headers.length && !(tr.children[0] && tr.children[0].colSpan > 1));
    function apply() {
      if (state.col < 0) return;
      const rows = dataRows();
      if (rows.length < 2) return;
      rows.forEach((tr, i) => { if (tr.dataset.origIndex === undefined) tr.dataset.origIndex = String(i); });
      const texts = rows.map((tr) => Array.prototype.map.call(tr.children, (td) => (td.dataset.sort !== undefined ? td.dataset.sort : td.textContent)));
      const order = sortedRowOrder(texts, state.col, state.dir);
      state.applying = true;
      order.forEach((i) => tbody.appendChild(rows[i]));
      state.applying = false;
    }
    function mark() {
      headers.forEach((th, i) => { if (th.classList.contains("sortable")) th.setAttribute("aria-sort", i === state.col ? (state.dir === -1 ? "descending" : "ascending") : "none"); });
    }
    headers.forEach((th, col) => {
      if (NO_SORT_HEADERS.indexOf(th.textContent.trim()) >= 0) return;
      th.classList.add("sortable");
      th.tabIndex = 0;
      th.setAttribute("role", "button");
      th.title = "クリックで並べ替え";
      th.setAttribute("aria-sort", "none");
      const toggle = () => {
        // 同じ列: 昇順 → 降順 → 元の並び。違う列: その列の昇順
        if (state.col === col) {
          if (state.dir === 1) state.dir = -1;
          else { state.col = -1; state.dir = 1; }
        } else { state.col = col; state.dir = 1; }
        if (state.col < 0) {
          const rows = dataRows();
          rows.sort((a, b) => Number(a.dataset.origIndex || 0) - Number(b.dataset.origIndex || 0));
          state.applying = true;
          rows.forEach((tr) => tbody.appendChild(tr));
          state.applying = false;
        } else apply();
        mark();
      };
      th.addEventListener("click", toggle);
      th.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); } });
    });
    new MutationObserver(() => { if (!state.applying) { dataRows().forEach((tr, i) => { if (tr.dataset.origIndex === undefined) tr.dataset.origIndex = String(i); }); apply(); } })
      .observe(tbody, { childList: true });
  }
  function enableAllTableSorts() { document.querySelectorAll("table.admin-table").forEach(enableTableSort); }
  enableAllTableSorts();
  // あとから作られる表（ポップアップの中など）にも、かける
  new MutationObserver(enableAllTableSorts).observe(document.body, { childList: true, subtree: true });

  // 管理画面のセクションを、見出しのクリックで折りたためるようにする。選んだ状態は、ブラウザに覚えておく。
  const FOLD_STORAGE = "ragPocFolded";
  function loadFolded() {
    try { return JSON.parse(localStorage.getItem(FOLD_STORAGE) || "{}") || {}; } catch { return {}; }
  }
  function enableFolding() {
    const folded = loadFolded();
    document.querySelectorAll(".section").forEach((sec) => {
      const heading = sec.querySelector(":scope > h2, :scope > .card-head > h2");
      if (!heading || heading.dataset.foldReady === "1") return;
      heading.dataset.foldReady = "1";
      const key = sec.id || ("h:" + heading.textContent.trim());
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fold-btn";
      btn.setAttribute("aria-label", "折りたたむ・開く");
      const apply = (collapsed) => { sec.classList.toggle("collapsed", collapsed); btn.setAttribute("aria-expanded", String(!collapsed)); };
      apply(Boolean(folded[key]));
      const toggle = () => {
        const collapsed = !sec.classList.contains("collapsed");
        apply(collapsed);
        const all = loadFolded();
        if (collapsed) all[key] = 1; else delete all[key];
        try { localStorage.setItem(FOLD_STORAGE, JSON.stringify(all)); } catch { /* 保存できなくても、開閉はできる */ }
      };
      btn.addEventListener("click", (event) => { event.stopPropagation(); toggle(); });
      heading.addEventListener("click", (event) => { if (event.target === heading) toggle(); });
      sec.classList.add("foldable");
      heading.insertBefore(btn, heading.firstChild);
    });
  }
  enableFolding();

  // 実証実験の集計（管理者だけ。サーバー側の /admin/pilot/summary も管理者だけ）
  let lastPilotParticipants = [];
  async function loadPilotSummary() {
    const days = Number($("pilotDays").value) || 30;
    const fill = (tableId, rows, columns) => {
      const tbody = $(tableId).querySelector("tbody");
      tbody.innerHTML = "";
      if (rows.length === 0) { tbody.innerHTML = "<tr><td colspan=" + columns + ">データがありません</td></tr>"; return; }
      rows.forEach((cells) => appendRow(tbody, cells));
    };
    try {
      const data = await api("/admin/pilot/summary", { days });
      const k = data.kpis;
      const kpis = $("pilotKpis");
      kpis.innerHTML = "";
      kpis.appendChild(kpiCard("参加者", k.participants, "期間内に質問か評価があった人"));
      kpis.appendChild(kpiCard("チャットの質問", k.questions));
      kpis.appendChild(kpiCard("チャットの好評率", feedbackPct(k.chatGoodRate), "評価 " + k.chatRated + "件"));
      kpis.appendChild(kpiCard("チュートリアルの好評率", feedbackPct(k.tutorialGoodRate), "評価 " + k.tutorialRated + "件"));
      lastPilotParticipants = data.participants;
      fill("pilotParticipants", data.participants.map((p) => [
        p.displayName || p.userId.slice(0, 8), p.questions, p.chatGood + " / " + p.chatBad, p.tutorialGood + " / " + p.tutorialBad,
        p.lastQuestionAt ? new Date(p.lastQuestionAt * 1000).toLocaleString() : "-",
      ]), 5);
      const bucketRows = (list) => list.map((b) => [b.key, b.total, b.good + " / " + b.bad, feedbackPct(b.goodRate)]);
      fill("pilotExplain", bucketRows(data.byExplain), 4);
      fill("pilotTutorialLevel", bucketRows(data.tutorialByLevel), 4);
      fill("pilotTutorialHoudini", bucketRows(data.tutorialByHoudini), 4);
      const g = data.growth;
      if (g.hidden) {
        $("pilotGrowthNote").textContent = g.reason;
        fill("pilotGrowthLevels", [], 2);
        fill("pilotTerms", [], 3);
      } else {
        $("pilotGrowthNote").textContent = "習熟度を記録している参加者 " + g.users + "人。1人あたりの用語数の平均 " + g.avgTerms + "個。";
        fill("pilotGrowthLevels", [["basic", g.levels.basic], ["applied", g.levels.applied], ["advanced", g.levels.advanced]], 2);
        fill("pilotTerms", g.topTerms.map((t) => [t.term, t.users, t.total]), 3);
      }
    } catch (e) { showToast("実証実験の集計を読み込めませんでした: " + e.message, "error"); }
    loadPilotRounds();
    loadPilotTasks();
  }
  // 受け付ける回の切り替え（/admin/pilot/config。管理者だけ）。何も送らなければ、いまの状態だけ返る
  // 2026-11-24: 自動更新（管理画面の更新。オンのとき 1 分ごと）が、この関数を呼び、選んだだけの「いま受け付ける回」を、サーバーの値（受付停止）に
  // 戻していた。選んで「保存」を押す前に更新が入ると、選択が消えて、受付停止のまま保存される（「切り替えができない・保存できていない」の原因）。
  // 選んだ・書いたあと、保存するまでは（dirty）、更新で、画面の値を上書きしない。
  const pilotDirty = { rounds: false, mode: false };
  async function loadPilotRounds(update) {
    try {
      const data = await api("/admin/pilot/config", update || {});
      const select = $("pilotRoundOpen");
      const keepRounds = pilotDirty.rounds && !update;
      const chosen = select.value;
      select.innerHTML = "";
      const stop = document.createElement("option");
      stop.value = "0";
      stop.textContent = "受付停止";
      select.appendChild(stop);
      data.rounds.forEach((r) => {
        const opt = document.createElement("option");
        opt.value = String(r.round);
        opt.textContent = "第" + r.round + "回" + (r.label ? "（" + r.label + "）" : "");
        select.appendChild(opt);
        const input = $("pilotRoundLabel" + r.round);
        if (input && !keepRounds && document.activeElement !== input) input.value = r.label || "";
      });
      select.value = keepRounds ? chosen : String(data.openRound);
      if (update) pilotDirty.rounds = false;
      // いま、サーバーが受け付けている回（画面の選択ではなく、サーバーの値）。選んだだけで、保存していないときの食い違いが、見て分かる
      const nowOpen = data.rounds.find((r) => r.open);
      const nowEl = $("pilotRoundNow");
      if (nowEl) nowEl.textContent = "いま受け付けている回（サーバーの値）: " + (nowOpen ? "第" + nowOpen.round + "回" + (nowOpen.label ? "（" + nowOpen.label + "）" : "") : "受付停止")
        + (keepRounds && chosen !== String(data.openRound) ? "　※ 選んだだけで、まだ保存していません（「保存」を押してください）" : "");
      const tbody = $("pilotRoundTable").querySelector("tbody");
      tbody.innerHTML = "";
      data.rounds.forEach((r) => appendRow(tbody, ["第" + r.round + "回", r.label || "-", r.open ? "受付中" : "-", r.joined + "人", r.finished + "人"]));
      const modeSelect = $("pilotConditionMode");
      if (modeSelect && !(pilotDirty.mode && !update) && document.activeElement !== modeSelect) modeSelect.value = data.conditionMode || "auto";
      if (update) pilotDirty.mode = false;
      const modeNames = { auto: "自動（参加者番号から、半々）", system: "全員ツール使用（本システム）", docs_only: "全員ドキュメントのみ" };
      const cc = data.conditionCounts || { system: 0, docs_only: 0 };
      $("pilotConditionNote").textContent = "いまの割り当て: " + (modeNames[data.conditionMode] || modeNames.auto) + "。これまでに始めた固定課題: ツール使用 " + cc.system + "人／ドキュメントのみ " + cc.docs_only + "人。"
        + (data.conditionMode !== "auto" ? " まだ固定課題を始めていない人は、すべて同じ条件になります。" : "");
      return true;
    } catch (e) { showToast("回の状態を読み込めませんでした: " + e.message, "error"); return false; }
  }
  $("pilotRoundOpen").addEventListener("change", () => { pilotDirty.rounds = true; });
  $("pilotRoundLabel1").addEventListener("input", () => { pilotDirty.rounds = true; });
  $("pilotRoundLabel2").addEventListener("input", () => { pilotDirty.rounds = true; });
  $("pilotRoundLabel3").addEventListener("input", () => { pilotDirty.rounds = true; });
  $("pilotConditionMode").addEventListener("change", () => { pilotDirty.mode = true; });
  $("pilotRoundSave").addEventListener("click", async () => {
    const open = Number($("pilotRoundOpen").value) || 0;
    const label = (n) => $("pilotRoundLabel" + n).value.trim();
    const names = open === 0 ? "受付を止めます" : "第" + open + "回を受け付けます";
    if (!confirm(names + "。よろしいですか？（新しく参加する人が、この回に入ります。参加済みの人は、自分の回を続けられます）")) return;
    if (await loadPilotRounds({ openRound: open, labels: { 1: label(1), 2: label(2), 3: label(3) } })) {
      // サーバーが返した値で、保存できたかを確かめる（保存した値と、サーバーの値が違えば、成功と言わない）
      const saved = Number($("pilotRoundOpen").value) || 0;
      if (saved === open) showToast("保存しました: " + names, "success");
      else showToast("保存できませんでした（サーバーの値は、第" + saved + "回のままです）", "error");
    }
  });
  $("pilotConditionSave").addEventListener("click", async () => {
    const mode = $("pilotConditionMode").value;
    const names = { auto: "自動（参加者番号から、半々）", system: "全員ツール使用（本システム）", docs_only: "全員ドキュメントのみ" };
    if (!confirm("条件の割り当てを「" + names[mode] + "」にします。まだ固定課題を始めていない人に、すぐ効きます（すでに始めた課題は、そのまま続きます）。よろしいですか？")) return;
    if (await loadPilotRounds({ conditionMode: mode })) {
      showToast("保存しました: " + names[mode], "success");
      loadPilotTasks();
    }
  });
  // 課題の記録（/admin/pilot/tasks。期間では絞らない: 全部の回をまとめて見る）
  let lastPilotTaskRows = [];
  let lastPilotLearningRows = [];
  let lastPilotProfiles = [];
  // 経験（年。月数 ÷ 12 で入っている）を、「1年7ヶ月」の形に
  // 基本操作の練習の進み具合（「済 12/12」「途中 5/12」「-」）。初心者には ★ を付ける（練習を勧めた人）
  function pilotBasics(p) {
    const mark = p.beginner ? "★ " : "";
    if (!p.basicsStep) return mark + "-";
    return mark + (p.basicsDoneAt ? "済 " : "途中 ") + p.basicsStep + "/" + (p.basicsTotal || "?");
  }
  function pilotExperience(years) {
    const months = Math.round(Number(years) * 12);
    if (!Number.isFinite(months)) return "-";
    return Math.floor(months / 12) + "年" + (months % 12) + "ヶ月";
  }
  // 日時（秒）を、見やすい形に。空なら空
  function pilotTime(sec) {
    if (!sec) return "";
    const d = new Date(sec * 1000);
    const z = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + " " + z(d.getHours()) + ":" + z(d.getMinutes());
  }
  // CSV に入れる文字列: 先頭（空白・タブ・改行を飛ばした先）が = + - @ のとき、表計算ソフトが式として実行しないよう、先頭に ' を付ける。
  // 先頭がタブ・改行のものも、同じく付ける。数値は、そのまま（負の数を壊さない）。
  function pilotCsvText(value) {
    if (typeof value !== "string") return value;
    let i = 0;
    while (i < value.length && " \\t\\r\\n\\u3000".indexOf(value.charAt(i)) >= 0) i++;
    const lead = value.charAt(0);
    return (i < value.length && "=+-@".indexOf(value.charAt(i)) >= 0) || lead === "\\t" || lead === "\\r" ? "'" + value : value;
  }
  // 1行ぶんの、すべての列に式注入の対策をかける（自由記述だけでなく、題材・条件などの文字列の列にも）
  function pilotCsvRow(cells) {
    return cells.map(pilotCsvText);
  }
  async function loadPilotTasks() {
    const num = (v, digits) => (v == null ? "-" : Number(v).toFixed(digits));
    const kinds = { fixed: "固定", free: "自由" };
    const conds = { docs_only: "公式ドキュメントのみ", system: "本システム" };
    const fillRows = (tableId, rows, columns) => {
      const tbody = $(tableId).querySelector("tbody");
      tbody.innerHTML = "";
      if (rows.length === 0) { tbody.innerHTML = "<tr><td colspan=" + columns + ">データがありません</td></tr>"; return; }
      rows.forEach((cells) => appendRow(tbody, cells));
    };
    try {
      const data = await api("/admin/pilot/tasks", {});
      lastPilotTaskRows = data.rows;
      const f = data.mistakeFormula;
      lastPilotProfiles = data.profiles || [];
      $("pilotTaskNote").textContent = "登録した参加者 " + data.registered + "人／終えた課題 " + data.sessions + "件。操作ミス = cookエラー（上限" + f.cookCap + "ノードで1）×" + f.cook + " ＋ 自己申告 ×" + f.self + "（0〜1。大きいほどミスが多い）。到達 = 課題の題材として、作品物ができていること。"
        + (data.contaminated.length > 0 ? " ⚠ 対照の回に質問が記録された参加者: " + data.contaminated.map((p) => "P" + String(p).padStart(2, "0")).join("、") + "（本システムを使った可能性。除外を検討）" : "");
      fillRows("pilotTaskGroups", data.byGroup.map((g) => [
        "第" + g.round + "回", kinds[g.kind] || g.kind, conds[g.condition] || g.condition, g.n,
        g.reachedRate == null ? "-" : Math.round(g.reachedRate * 100) + "%",
        num(g.median.difficulty, 1), num(g.median.clarity, 1), num(g.median.durationMin, 1), num(g.median.queries, 0), num(g.median.mistake, 2),
      ]), 10);
      fillRows("pilotBasicsGroups", (data.byBasics || []).map((g) => [
        "第" + g.round + "回", conds[g.condition] || g.condition, g.basicsDone ? "あり" : "なし", g.n, g.beginners,
        g.reachedRate == null ? "-" : Math.round(g.reachedRate * 100) + "%",
        num(g.median.difficulty, 1), num(g.median.clarity, 1), num(g.median.durationMin, 1), num(g.median.queries, 0), num(g.median.mistake, 2), num(g.median.learned, 1),
      ]), 12);
      // 条件が混ざっていない（片方の群が 0 件）ときは、差を出さず、「比較できない」と表示する
      const cmp = data.comparison || { comparable: true, reason: "" };
      $("pilotCompareNote").textContent = cmp.comparable
        ? "比較できます（固定課題: 本システム " + cmp.nSystem + "人／ドキュメントのみ " + cmp.nDocs + "人）。"
        : "比較できない: " + cmp.reason;
      fillRows("pilotCompared", data.compared.map((p) => [
        p.label + (p.better === "lower" ? "（小さいほど良い）" : "（大きいほど良い）"), p.nSystem, p.nDocs,
        num(p.medianSystem, 2), num(p.medianDocs, 2),
        p.comparable ? num(p.medianDiff, 2) : "比較できない", p.comparable ? num(p.cliffsDelta, 2) : "比較できない",
      ]), 7);
      // 回答の一覧: 参加者ごと・課題ごとに1行。自由記述は textContent で入れる（HTML として解釈しない）
      const reachedText = (v) => (v == null ? "-" : v === 1 ? "到達" : "未到達");
      const answersBody = $("pilotAnswers").querySelector("tbody");
      answersBody.innerHTML = "";
      if (data.rows.length === 0) {
        answersBody.innerHTML = "<tr><td colspan=21>終えた課題の記録はまだありません</td></tr>";
      } else {
        data.rows.forEach((r) => {
          const tr = appendRow(answersBody, [
            r.participant, "第" + r.round + "回", kinds[r.kind] || r.kind, r.taskId, conds[r.condition] || r.condition,
            pilotTime(r.startedAt) || "-", pilotTime(r.endedAt) || "-", num(r.durationMin, 1), num(r.pausedMin, 1),
            r.queryCount == null ? "-" : r.queryCount, r.cookErrorNodes == null ? "-" : r.cookErrorNodes, r.selfMistakes == null ? "-" : r.selfMistakes, reachedText(r.reached),
            r.difficulty == null ? "-" : r.difficulty, r.clarity == null ? "-" : r.clarity, r.focus == null ? "-" : r.focus,
            r.accuracyWorry == null ? "-" : r.accuracyWorry, r.sourceUseful == null ? "-" : r.sourceUseful, r.reuse == null ? "-" : r.reuse,
            r.redoCount || 0, r.comment || "-",
          ]);
          tr.lastChild.className = "pilot-comment";
        });
      }
      // 学びの確認: 固定課題の行だけ（事前アンケートの値と並べる）。自由記述は textContent で入れる
      const pair = (pre, post) => (pre == null ? "-" : pre) + " → " + (post == null ? "-" : post);
      const learnRows = data.rows.filter((r) => r.kind === "fixed");
      lastPilotLearningRows = learnRows;
      const learnBody = $("pilotLearning").querySelector("tbody");
      learnBody.innerHTML = "";
      if (learnRows.length === 0) {
        learnBody.innerHTML = "<tr><td colspan=12>終えた固定課題の記録はまだありません</td></tr>";
      } else {
        learnRows.forEach((r) => {
          const tr = appendRow(learnBody, [
            r.participant, conds[r.condition] || r.condition, pair(r.goalPre, r.goalPost), r.goalUsed == null ? "-" : r.goalUsed,
            pair(r.selfHowPre, r.selfHow), pair(r.selfExplorePre, r.selfExplore), pair(r.selfWhatPre, r.selfWhat), r.learned == null ? "-" : r.learned,
            r.houdiniDefPre || "-", r.houdiniDef || "-", r.explainOwn || "-", r.fun || "-",
          ]);
          for (let i = 8; i < 12; i++) tr.children[i].className = "pilot-comment";
        });
      }
      const usedDist = (data.goalUsedDistribution || []).map((d) => d.value + "=" + d.n + "人").join("　");
      const median = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); if (v.length === 0) return null; const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
      const shifts = learnRows.map((r) => r.goalShift);
      $("pilotLearningNote").textContent = "本システムの使い方（1 = 答え・完成物を出してもらうため … 5 = 作られた中身を追って理解するため。本システムを使った固定課題）: " + usedDist
        + "／得たいものの変化の中央値（事後−事前。+は、仕組みの理解へ）: " + (median(shifts) == null ? "-" : num(median(shifts), 1))
        + "（回答 " + shifts.filter((x) => x != null).length + "人）";
      const profilesBody = $("pilotProfiles").querySelector("tbody");
      profilesBody.innerHTML = "";
      if (lastPilotProfiles.length === 0) {
        profilesBody.innerHTML = "<tr><td colspan=8>事前アンケートの回答はまだありません</td></tr>";
      } else {
        lastPilotProfiles.forEach((p) => {
          const tr = appendRow(profilesBody, [p.participant, p.experienceYears == null ? "-" : pilotExperience(p.experienceYears), p.selfLevel || "-", p.background || "-", p.practice || "-", p.toolHistory || "-", p.houdiniDefPre || "-", pilotBasics(p)]);
          for (let i = 3; i < 7; i++) tr.children[i].className = "pilot-comment";
        });
      }
    } catch (e) { showToast("課題の記録を読み込めませんでした: " + e.message, "error"); }
  }
  $("pilotTasksCsv").addEventListener("click", () => {
    if (lastPilotTaskRows.length === 0) { showToast("エクスポートする課題の記録がありません", "error"); return; }
    downloadCsv(
      "pilot-tasks-" + new Date().toISOString().slice(0, 10) + ".csv",
      ["参加者", "回", "種類", "題材", "条件", "開始", "終了", "所要(分)", "中断(分)", "質問数", "cookエラーのノード数", "操作ミス自己申告", "操作ミス(合成)", "到達", "難しさ", "わかりやすさ", "集中を妨げた", "正確性の不安", "出典が役立った", "また使いたい", "自由記述", "やり直し回数", "初心者", "課題の前に練習を終えた"],
      lastPilotTaskRows.map((r) => pilotCsvRow([r.participant, r.round, r.kind, r.taskId, r.condition, pilotTime(r.startedAt), pilotTime(r.endedAt), r.durationMin == null ? "" : r.durationMin, r.pausedMin == null ? "" : r.pausedMin, r.queryCount == null ? "" : r.queryCount,
        r.cookErrorNodes == null ? "" : r.cookErrorNodes, r.selfMistakes == null ? "" : r.selfMistakes, r.mistake == null ? "" : r.mistake, r.reached == null ? "" : r.reached,
        r.difficulty == null ? "" : r.difficulty, r.clarity == null ? "" : r.clarity, r.focus == null ? "" : r.focus, r.accuracyWorry == null ? "" : r.accuracyWorry,
        r.sourceUseful == null ? "" : r.sourceUseful, r.reuse == null ? "" : r.reuse, r.comment, r.redoCount || 0, r.beginner == null ? "" : r.beginner, r.basicsBefore == null ? "" : r.basicsBefore])),
    );
  });
  // 回答の一覧のCSV（課題ごとのCSVと同じ内容。画面の「回答の一覧」から出す）
  $("pilotAnswersCsv").addEventListener("click", () => $("pilotTasksCsv").click());
  // 学びの確認のCSV（事前と事後の値・伸び・自由記述）。固定課題の行だけ
  $("pilotLearningCsv").addEventListener("click", () => {
    if (lastPilotLearningRows.length === 0) { showToast("エクスポートする学びの確認がありません", "error"); return; }
    const v = (x) => (x == null ? "" : x);
    downloadCsv(
      "pilot-learning-" + new Date().toISOString().slice(0, 10) + ".csv",
      ["参加者", "条件", "得たいもの(事前)", "得たいもの(事後)", "得たいものの変化", "本システムの使い方", "つながりを説明(事前)", "つながりを説明(事後)", "伸び", "調べて判断(事前)", "調べて判断(事後)", "伸び", "Houdiniとは説明(事前)", "Houdiniとは説明(事後)", "伸び", "新しく理解できた", "Houdiniとは(事前の記述)", "Houdiniとは(事後の記述)", "自分の言葉での説明", "楽しかったこと"],
      lastPilotLearningRows.map((r) => pilotCsvRow([r.participant, r.condition, v(r.goalPre), v(r.goalPost), v(r.goalShift), v(r.goalUsed), v(r.selfHowPre), v(r.selfHow), v(r.selfHowGain), v(r.selfExplorePre), v(r.selfExplore), v(r.selfExploreGain), v(r.selfWhatPre), v(r.selfWhat), v(r.selfWhatGain), v(r.learned), r.houdiniDefPre, r.houdiniDef, r.explainOwn, r.fun])),
    );
  });
  $("pilotProfilesCsv").addEventListener("click", () => {
    if (lastPilotProfiles.length === 0) { showToast("エクスポートする事前アンケートがありません", "error"); return; }
    downloadCsv(
      "pilot-profiles-" + new Date().toISOString().slice(0, 10) + ".csv",
      ["参加者", "経験年数", "経験月数", "自己評価", "経歴", "練習", "使ったことのあるツール", "登録日時", "得たいもの(事前)", "つながりを説明(事前)", "調べて判断(事前)", "Houdiniとは説明(事前)", "Houdiniとは(事前の記述)", "初心者", "練習の手順(最大)", "練習の手順数", "練習の開始", "練習の終了"],
      lastPilotProfiles.map((p) => pilotCsvRow([p.participant, p.experienceYears == null ? "" : p.experienceYears, p.experienceYears == null ? "" : Math.round(p.experienceYears * 12), p.selfLevel, p.background, p.practice, p.toolHistory, pilotTime(p.createdAt), p.goalPre == null ? "" : p.goalPre, p.selfHowPre == null ? "" : p.selfHowPre, p.selfExplorePre == null ? "" : p.selfExplorePre, p.selfWhatPre == null ? "" : p.selfWhatPre, p.houdiniDefPre, p.beginner ? 1 : 0, p.basicsStep == null ? "" : p.basicsStep, p.basicsTotal == null ? "" : p.basicsTotal, pilotTime(p.basicsStartedAt), pilotTime(p.basicsDoneAt)])),
    );
  });
  $("pilotRefresh").addEventListener("click", loadPilotSummary);
  $("pilotDays").addEventListener("change", loadPilotSummary);
  $("pilotExportCsv").addEventListener("click", () => {
    if (lastPilotParticipants.length === 0) { showToast("エクスポートする参加者がいません", "error"); return; }
    downloadCsv(
      "pilot-participants-" + new Date().toISOString().slice(0, 10) + ".csv",
      ["ユーザー", "質問数", "チャット良い", "チャット悪い", "チュートリアル良い", "チュートリアル悪い", "最後の質問"],
      lastPilotParticipants.map((p) => [p.displayName || p.userId.slice(0, 8), p.questions, p.chatGood, p.chatBad, p.tutorialGood, p.tutorialBad, p.lastQuestionAt ? new Date(p.lastQuestionAt * 1000).toLocaleString() : ""]),
    );
  });

  // 回答へのリンク（#answer=<id>）を開く。自分の回答だけ（他人のIDは404）。
  let answerHashHandled = false;
  async function openAnswerFromHash() {
    if (answerHashHandled) return;
    const m = /answer=(\\d+)/.exec(location.hash || "");
    if (!m) return;
    answerHashHandled = true;
    try {
      const res = await api("/memory/get", { id: Number(m[1]) });
      const entry = res.entry;
      stopChatHero();
      renderUserMessage(messagesEl, entry.query);
      const ext = computeExtraction(entry.sources);
      renderAssistantMessage(messagesEl, entry.query, entry.answer, entry.sources, ext.rate, ext.detail, entry.id, entry.rating, entry.pinned);
      history.replaceState(null, "", location.pathname + location.search);
    } catch (e) {
      showToast("リンクの回答を開けませんでした: " + e.message, "error");
    }
  }

  sendBtn.addEventListener("click", send);
  inputEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
  inputEl.addEventListener("input", () => { inputEl.style.height = "auto"; inputEl.style.height = Math.min(inputEl.scrollHeight, 128) + "px"; });
  // 質問の文字数(2026-11-26)。サーバーに上限は無いが、続けて質問したとき、前の質問が文脈に入るのは 800 字まで
  // (src/query.ts の履歴)。400 字を超えたら輪と残りの字数を出し、残り 80 字で橙、超えたら赤で揺らす。入力は止めない。
  const Q_SOFT_LIMIT = 800;
  const qLimitEl = $("qLimit");
  const qFillEl = qLimitEl.querySelector(".q-fill");
  const qCountEl = qLimitEl.querySelector(".q-limit-n");
  const Q_RING = 56.55; // 2πr(r=9)
  let qShakeX = 0, qPop = 1, qWasOver = false;
  const paintQ = function () {
    qCountEl.style.transform = "translateX(" + qShakeX + "px) scale(" + qPop + ")";
    qFillEl.parentNode.style.transform = "translateX(" + (qShakeX / 2) + "px) rotate(-90deg)";
  };
  const qFill = DRMotion.spring("limitFill", 0, function (x) { qFillEl.setAttribute("stroke-dashoffset", String(Q_RING * (1 - dmClamp01(x)))); });
  const qPopS = DRMotion.spring("limitPop", 1, function (x) { qPop = x; paintQ(); });
  const qShake = DRMotion.spring("limitShake", 0, function (x) { qShakeX = x; paintQ(); });
  function updateQLimit() {
    const n = inputEl.value.length;
    const show = n >= Q_SOFT_LIMIT / 2;
    if (qLimitEl.hidden && show) qFill.set(n / Q_SOFT_LIMIT); // 出た瞬間は、動かさずに合わせる
    qLimitEl.hidden = !show;
    if (!show) { qWasOver = false; return; }
    const left = Q_SOFT_LIMIT - n;
    const over = left < 0;
    qLimitEl.classList.toggle("is-near", !over && left <= Q_SOFT_LIMIT / 10);
    qLimitEl.classList.toggle("is-over", over);
    qLimitEl.title = over
      ? "800 字を超えた分は、続けて質問したときの文脈には入りません(この質問の検索・回答には使います)"
      : "続けて質問したとき、前の質問は 800 字まで文脈に入ります";
    if (qCountEl.textContent !== String(left)) {
      qCountEl.textContent = String(left);
      qPopS.set(over && !qWasOver ? 1.25 : 1.12);
      qPopS.to(1);
    }
    if (over && !qWasOver) qShake.kick(34); // 超えた瞬間だけ、首を振る
    qWasOver = over;
    qFill.to(n / Q_SOFT_LIMIT);
  }
  inputEl.addEventListener("input", updateQLimit);

  // 今のセッションで交わした一問一答をまとめて1つのMarkdownファイルとしてダウンロードする
  // （2026-09-04追加。1問1答単位のコピーは既にあるが、会議後の記録用途などまとめて
  // 保存したい場面には向かなかった）。
  $("exportSessionBtn").addEventListener("click", () => {
    if (sessionLog.length === 0) { showToast("まだ会話がありません", "error"); return; }
    const md = sessionLog.map((entry) => buildMarkdownExport(entry.question, entry.answer, entry.sources)).join("\\n---\\n\\n");
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rag-chat-" + new Date().toISOString().slice(0, 19).replace(/:/g, "-") + ".md";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  // ---------- 履歴タブ ----------
  // エンプティステート: 何も無いときに、次の行動を案内する（動きは付けない）。
  function renderEmptyState(pane, message, actionLabel) {
    pane.textContent = "";
    const box = document.createElement("div");
    box.className = "empty-state";
    box.appendChild(document.createTextNode(message));
    box.appendChild(asciiCritter());
    if (actionLabel) {
      const br = document.createElement("div");
      br.style.marginTop = ".8rem";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn";
      btn.textContent = actionLabel;
      btn.addEventListener("click", () => { const chat = document.querySelector('nav.tabs button[data-tab="chat"]'); if (chat) chat.click(); });
      br.appendChild(btn);
      box.appendChild(br);
    }
    pane.appendChild(box);
  }

  // 新しい会話を始める（いまの会話は履歴に残る）。
  function resetConversation() {
    currentThread = { id: null, history: [] };
    sessionLog.length = 0;
    messagesEl.textContent = "";
    showSourcePanel(null);
    setStatus("");
    loadChatHero();
  }
  $("newThreadBtn").addEventListener("click", resetConversation);

  // 履歴のスレッドを開いて、チャットの続きとして再開する。
  async function openThread(threadId) {
    try {
      const data = await api("/threads/get", { threadId });
      document.querySelector('nav.tabs button[data-tab="chat"]').click();
      stopChatHero();
      messagesEl.textContent = "";
      sessionLog.length = 0;
      currentThread = { id: threadId, history: [] };
      data.entries.forEach((entry) => {
        renderUserMessage(messagesEl, entry.query);
        const ext = computeExtraction(entry.sources);
        renderAssistantMessage(messagesEl, entry.query, entry.answer, entry.sources, ext.rate, ext.detail, entry.id, entry.rating, entry.pinned);
        sessionLog.push({ question: entry.query, answer: entry.answer, sources: entry.sources });
        currentThread.history.push({ role: "user", content: entry.query }, { role: "assistant", content: entry.answer });
      });
      messagesEl.scrollTop = messagesEl.scrollHeight;
      showToast("「" + data.title + "」の続きから再開できます", "success");
    } catch (e) {
      showToast("会話を開けませんでした: " + e.message, "error");
    }
  }

  async function loadLegacyHistory(container) {
    container.textContent = "";
    try {
      const data = await api("/memory/list", { limit: 30 });
      data.entries.forEach((entry) => {
        renderUserMessage(container, entry.query);
        const ext = computeExtraction(entry.sources);
        renderAssistantMessage(container, entry.query, entry.answer, entry.sources, ext.rate, ext.detail, entry.id, entry.rating, entry.pinned);
      });
    } catch (e) {
      container.textContent = "読み込みに失敗しました: " + e.message;
    }
  }

  async function loadHistory(searchText) {
    const pane = $("historyPane");
    if (!apiKeyEl.value.trim()) { pane.innerHTML = '<p class="hint error">APIキーを入力してください</p>'; return; }
    const query = typeof searchText === "string" ? searchText : "";
    pane.textContent = "";
    const bar = document.createElement("div");
    bar.className = "thread-bar";
    const search = document.createElement("input");
    search.type = "search";
    search.id = "threadSearch";
    search.placeholder = "会話を検索（題名・質問・回答）";
    search.value = query;
    const searchBtn = document.createElement("button");
    searchBtn.type = "button";
    searchBtn.className = "btn";
    searchBtn.textContent = "検索";
    const newBtn = document.createElement("button");
    newBtn.type = "button";
    newBtn.className = "btn primary";
    newBtn.textContent = "新しい会話";
    const go = () => loadHistory(search.value.trim());
    searchBtn.addEventListener("click", go);
    search.addEventListener("keydown", (event) => { if (event.key === "Enter") go(); });
    newBtn.addEventListener("click", () => { resetConversation(); document.querySelector('nav.tabs button[data-tab="chat"]').click(); });
    bar.appendChild(search);
    bar.appendChild(searchBtn);
    // 並べ替え（選んだ状態は、ブラウザに覚えておく）
    const threadSortSel = document.createElement("select");
    threadSortSel.className = "sort-select";
    threadSortSel.setAttribute("aria-label", "並べ替え");
    [["updated-desc", "更新が新しい順"], ["updated-asc", "更新が古い順"], ["title-asc", "名前順"], ["turns-desc", "質問が多い順"]].forEach(([value, label]) => {
      const option = mk("option", "", label);
      option.value = value;
      threadSortSel.appendChild(option);
    });
    try { threadSortSel.value = localStorage.getItem("ragPocThreadSort") || "updated-desc"; } catch { /* 既定のまま */ }
    if (!threadSortSel.value) threadSortSel.value = "updated-desc";
    threadSortSel.addEventListener("change", () => {
      try { localStorage.setItem("ragPocThreadSort", threadSortSel.value); } catch { /* 保存できなくても、並べ替えはできる */ }
      loadHistory(search.value.trim());
    });
    bar.appendChild(threadSortSel);
    bar.appendChild(newBtn);
    pane.appendChild(bar);
    const list = document.createElement("ul");
    list.className = "conn-list thread-list";
    pane.appendChild(list);
    const legacyBox = document.createElement("div");
    pane.appendChild(legacyBox);
    try {
      const data = await api("/threads/list", { q: query });
      if (data.threads.length === 0 && data.legacyCount === 0) {
        renderEmptyState(legacyBox, query ? "該当する会話はありません。" : "まだ質問していません。チャットで質問すると、会話ごとにここへ残ります。", query ? "" : "チャットへ");
        return;
      }
      if (data.threads.length === 0) list.appendChild(mk("li", "conn-empty", query ? "該当する会話はありません。" : "会話のまとまりはまだありません。"));
      const THREAD_SORT_SPECS = {
        updated: [{ get: (t) => t.updatedAt, type: "number" }, { get: (t) => t.title, type: "text" }],
        title: [{ get: (t) => t.title, type: "text" }, { get: (t) => t.updatedAt, type: "number" }],
        turns: [{ get: (t) => t.turns, type: "number" }, { get: (t) => t.updatedAt, type: "number" }],
      };
      const threadParts = threadSortSel.value.split("-");
      sortItems(data.threads, THREAD_SORT_SPECS[threadParts[0]] || THREAD_SORT_SPECS.updated, threadParts[1] === "asc" ? 1 : -1).forEach((th) => {
        const li = mk("li", "conn-row thread-row");
        const title = mk("strong", "thread-title", th.title);
        li.appendChild(title);
        li.appendChild(mk("span", "conn-desc", th.turns + "問・" + new Date(th.updatedAt * 1000).toLocaleString()));
        const open = mk("button", "btn primary", "続きから開く");
        open.type = "button";
        open.addEventListener("click", () => openThread(th.threadId));
        const rename = mk("button", "btn", "名前を変える");
        rename.type = "button";
        rename.addEventListener("click", async () => {
          const next = prompt("会話の名前", th.title);
          if (next === null || !next.trim()) return;
          try { await api("/threads/rename", { threadId: th.threadId, title: next.trim() }); loadHistory(query); }
          catch (e) { showToast("名前を変えられませんでした: " + e.message, "error"); }
        });
        const del = mk("button", "btn danger", "削除");
        del.type = "button";
        del.addEventListener("click", async () => {
          if (!confirm("「" + th.title + "」とその回答を削除しますか？")) return;
          try {
            await api("/threads/delete", { threadId: th.threadId });
            if (currentThread.id === th.threadId) resetConversation();
            showToast("削除しました", "success");
            loadHistory(query);
          } catch (e) { showToast("削除できませんでした: " + e.message, "error"); }
        });
        li.appendChild(open);
        li.appendChild(rename);
        li.appendChild(del);
        list.appendChild(li);
      });
      if (data.legacyCount > 0 && !query) {
        const legacyBtn = mk("button", "btn", "会話にまとまっていない以前の履歴（" + data.legacyCount + "件）を見る");
        legacyBtn.type = "button";
        legacyBtn.style.marginTop = ".8rem";
        legacyBtn.addEventListener("click", () => { legacyBtn.remove(); loadLegacyHistory(legacyBox); });
        legacyBox.appendChild(legacyBtn);
      }
    } catch (e) {
      pane.appendChild(mk("p", "hint error", "読み込みに失敗しました: " + e.message));
    }
  }

  // ---------- お気に入りタブ ----------
  async function loadPinned() {
    const pane = $("pinnedPane");
    if (!apiKeyEl.value.trim()) { pane.innerHTML = '<p class="hint error">APIキーを入力してください</p>'; return; }
    pane.innerHTML = '<p class="hint">読み込み中…</p>';
    try {
      const data = await api("/memory/pinned", {});
      pane.innerHTML = "";
      if (data.entries.length === 0) {
        renderEmptyState(pane, "お気に入りはまだありません。回答の「お気に入り」を押すと、ここに集まります。", "チャットへ");
        pane.insertBefore(buildPinnedToolbar(data.entries), pane.firstChild);
        return;
      }
      pane.appendChild(buildPinnedToolbar(data.entries));
      sortPinnedEntries(data.entries).forEach((entry) => {
        renderUserMessage(pane, entry.query);
        const ext = computeExtraction(entry.sources);
        renderAssistantMessage(pane, entry.query, entry.answer, entry.sources, ext.rate, ext.detail, entry.id, entry.rating, entry.pinned);
      });
    } catch (e) {
      pane.innerHTML = '<p class="hint error">読み込みに失敗しました: ' + esc(e.message) + '</p>';
    }
  }

  // ---------- グラフタブ（3D、Three.js） ----------
  // ObsidianのGraph Viewを参考に、反発力/結集力をスライダーでライブ調整できる常時シミュレーション、
  // 再生/停止トグル、DB（namespace）ごとの表示切替、固定パレットによる色分けを実装する。
  const graphContainer = $("graphContainer");
  const graphDetail = $("graphDetail");
  let gRenderer = null, gScene = null, gCamera = null, gControls = null, gAnimHandle = null;
  let gRaycaster = null, gMouse = null;
  let gNodes = [], gEdges = [], gMeshes = [], gLineSegments = null, gActiveEdges = [];
  let gVisibleNs = new Set();
  let gPlaying = true;
  let gRepel = 4000, gCenter = 0.002;
  const LINK_TARGET_LEN = 60;
  // ブランドカラー（violet/amber/teal）を先頭に置き、以降は同系統でまとめつつ多数の
  // namespaceでも見分けが付くよう広げた配色（2026-09-04、Dalaスタイル刷新に合わせて再選定）。
  const NS_PALETTE = ["#8052ff", "#ffb829", "#15846e", "#5b8def", "#e0555f", "#9b6fd0", "#3ec1c9", "#e0a03e", "#d64f8a", "#4fc9a5", "#8d99a6", "#c97a3d"];
  let gNsColors = new Map();

  // namespace(DB)ごとに固定色を割り当てる。グラフタブ・チャットの出典表示など画面全体で共有し、
  // 初めて登場した順にパレットから割り振る（セッション内では常に同じ色になる）。
  function nsColor(namespace) {
    if (!gNsColors.has(namespace)) {
      gNsColors.set(namespace, NS_PALETTE[gNsColors.size % NS_PALETTE.length]);
    }
    return gNsColors.get(namespace);
  }

  // 1フレーム分の力学シミュレーション（斥力＋エッジのバネ力＋中心引力）。
  // gNodes[i].x/y/z/vx/vy/vzを直接更新する。反発力(gRepel)・結集力(gCenter)はスライダーでライブ変更可能。
  function simulationStep() {
    for (let i = 0; i < gNodes.length; i++) {
      const a = gNodes[i];
      for (let j = i + 1; j < gNodes.length; j++) {
        const b = gNodes[j];
        let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        let dist2 = dx * dx + dy * dy + dz * dz || 0.01;
        const force = gRepel / dist2;
        const dist = Math.sqrt(dist2);
        dx /= dist; dy /= dist; dz /= dist;
        a.vx += dx * force; a.vy += dy * force; a.vz += dz * force;
        b.vx -= dx * force; b.vy -= dy * force; b.vz -= dz * force;
      }
    }
    gActiveEdges.forEach(([i, j]) => {
      const a = gNodes[i], b = gNodes[j];
      let dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
      const force = (dist - LINK_TARGET_LEN) * 0.02;
      dx /= dist; dy /= dist; dz /= dist;
      a.vx += dx * force; a.vy += dy * force; a.vz += dz * force;
      b.vx -= dx * force; b.vy -= dy * force; b.vz -= dz * force;
    });
    gNodes.forEach((p) => {
      p.vx += -p.x * gCenter; p.vy += -p.y * gCenter; p.vz += -p.z * gCenter;
      p.x += p.vx * 0.15; p.y += p.vy * 0.15; p.z += p.vz * 0.15;
      p.vx *= 0.85; p.vy *= 0.85; p.vz *= 0.85;
    });
  }

  function syncMeshPositions() {
    for (let i = 0; i < gNodes.length; i++) {
      gMeshes[i].position.set(gNodes[i].x, gNodes[i].y, gNodes[i].z);
    }
    if (gLineSegments) {
      const posAttr = gLineSegments.geometry.getAttribute("position");
      let k = 0;
      gActiveEdges.forEach(([i, j]) => {
        posAttr.setXYZ(k++, gNodes[i].x, gNodes[i].y, gNodes[i].z);
        posAttr.setXYZ(k++, gNodes[j].x, gNodes[j].y, gNodes[j].z);
      });
      posAttr.needsUpdate = true;
    }
  }

  // 現在表示中（gVisibleNsに含まれる）のノードだけを対象にエッジのジオメトリを作り直す。
  // 頂点数が変わる操作なのでDB表示切替のたびに呼ぶ（毎フレームは呼ばない）。
  function rebuildEdgeGeometry() {
    if (gLineSegments) {
      gScene.remove(gLineSegments);
      gLineSegments.geometry.dispose();
      gLineSegments.material.dispose();
      gLineSegments = null;
    }
    gActiveEdges = gEdges
      .map((e) => [e.sourceIdx, e.targetIdx])
      .filter(([i, j]) => i != null && j != null && gVisibleNs.has(gNodes[i].namespace) && gVisibleNs.has(gNodes[j].namespace));
    const positions = new Float32Array(gActiveEdges.length * 6);
    let k = 0;
    gActiveEdges.forEach(([i, j]) => {
      positions[k++] = gNodes[i].x; positions[k++] = gNodes[i].y; positions[k++] = gNodes[i].z;
      positions[k++] = gNodes[j].x; positions[k++] = gNodes[j].y; positions[k++] = gNodes[j].z;
    });
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0x888888, transparent: true, opacity: 0.35 });
    gLineSegments = new THREE.LineSegments(geom, mat);
    gScene.add(gLineSegments);
  }

  function applyVisibility() {
    gMeshes.forEach((mesh, i) => { mesh.visible = gVisibleNs.has(gNodes[i].namespace); });
    rebuildEdgeGeometry();
  }

  let gTotals = new Map(); // namespaceごとの全文書数（上限で抜き出したときの凡例用）
  function renderLegend() {
    const counts = new Map();
    gNodes.forEach((n) => counts.set(n.namespace, (counts.get(n.namespace) || 0) + 1));
    const ul = $("graphLegend");
    ul.innerHTML = "";
    Array.from(counts.keys()).sort().forEach((ns) => {
      const li = document.createElement("li");
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = nsColor(ns);
      const label = document.createElement("span");
      label.className = "ns-label";
      label.textContent = ns;
      const count = document.createElement("span");
      count.className = "ns-count";
      // 抜き出して表示している場合は「表示数 / 全体」で出す
      const total = gTotals.get(ns);
      count.textContent = total && total > counts.get(ns) ? counts.get(ns) + " / " + total : String(counts.get(ns));
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = gVisibleNs.has(ns);
      cb.addEventListener("change", () => {
        if (cb.checked) gVisibleNs.add(ns); else gVisibleNs.delete(ns);
        applyVisibility();
      });
      li.appendChild(cb);
      li.appendChild(swatch);
      li.appendChild(label);
      li.appendChild(count);
      li.addEventListener("click", (ev) => { if (ev.target !== cb) cb.click(); });
      ul.appendChild(li);
    });
  }

  function disposeGraph() {
    if (gAnimHandle) cancelAnimationFrame(gAnimHandle);
    if (gRenderer) {
      gRenderer.dispose();
      if (gRenderer.domElement.parentElement) gRenderer.domElement.parentElement.removeChild(gRenderer.domElement);
    }
    gRenderer = null; gScene = null; gCamera = null; gControls = null;
    gNodes = []; gEdges = []; gMeshes = []; gLineSegments = null; gActiveEdges = [];
  }

  const SOURCE_LABELS = { notion: "Notion", drive: "Google Drive", manual: "手動登録" };
  function showNodeDetail(nodeData) {
    $("graphDetailTitle").textContent = nodeData.label;
    $("graphDetailNs").textContent = nodeData.namespace;
    $("graphDetailType").textContent = "Type: " + (SOURCE_LABELS[nodeData.source] || "不明（旧データ）");
    $("graphDetailSize").textContent = "Size: " + (nodeData.size != null ? nodeData.size + " 文字" : "不明（旧データ）");
    $("graphDetailDate").textContent = "適用日時: " + (nodeData.ingestedAt != null ? new Date(nodeData.ingestedAt * 1000).toLocaleString() : "不明（旧データ）");
    const neighborIds = new Set();
    gEdges.forEach((e) => {
      if (e.source === nodeData.id) neighborIds.add(e.target);
      if (e.target === nodeData.id) neighborIds.add(e.source);
    });
    $("graphDetailDegree").textContent = "接続数: " + neighborIds.size;
    const ul = $("graphDetailNeighbors");
    ul.innerHTML = "";
    const byId = new Map(gNodes.map((n) => [n.id, n]));
    Array.from(neighborIds).slice(0, 20).forEach((id) => {
      const li = document.createElement("li");
      const n = byId.get(id);
      li.textContent = n ? n.label : id;
      ul.appendChild(li);
    });
    graphDetail.classList.add("visible");
  }
  $("graphDetailClose").addEventListener("click", () => graphDetail.classList.remove("visible"));

  $("graphRepel").addEventListener("input", (ev) => {
    gRepel = Number(ev.target.value);
    $("graphRepelVal").textContent = String(gRepel);
  });
  $("graphCenter").addEventListener("input", (ev) => {
    gCenter = Number(ev.target.value) / 10000;
    $("graphCenterVal").textContent = gCenter.toFixed(4);
  });
  $("graphPlayPause").addEventListener("click", () => {
    gPlaying = !gPlaying;
    $("graphPlayPause").textContent = gPlaying ? "⏸ 停止" : "▶ 再生";
  });

  async function loadGraph() {
    $("graphStats").textContent = "読み込み中…";
    if (!apiKeyEl.value.trim()) { $("graphStats").textContent = "APIキーを入力してください"; return; }
    if (typeof THREE === "undefined") { $("graphStats").textContent = "3D描画ライブラリの読み込みに失敗しました"; return; }
    try {
      const data = await api("/graph", { maxNodes: 500 });
      gTotals = new Map((data.totals || []).map((x) => [x.namespace, x.total]));
      $("graphStats").textContent = data.nodes.length + " ノード / " + data.edges.length + " エッジ"
        + (data.truncated ? "（全 " + data.totalNodes + " 件から、namespaceごとの文書数の比率に合わせて抜き出して表示）" : "");
      if (data.nodes.length === 0) return;

      disposeGraph();

      const spread = 220;
      gNodes = data.nodes.map((n) => ({
        ...n,
        x: (Math.random() - 0.5) * spread, y: (Math.random() - 0.5) * spread, z: (Math.random() - 0.5) * spread,
        vx: 0, vy: 0, vz: 0,
      }));
      const indexById = new Map(gNodes.map((n, i) => [n.id, i]));
      gEdges = data.edges.map((e) => ({ ...e, sourceIdx: indexById.get(e.source), targetIdx: indexById.get(e.target) }));

      const uniqueNs = Array.from(new Set(gNodes.map((n) => n.namespace)));
      uniqueNs.forEach((ns) => nsColor(ns));
      gVisibleNs = new Set(uniqueNs);
      renderLegend();

      // 初期レイアウトをウォームスタート（現在のスライダー値で150回分先に計算しておく）
      for (let iter = 0; iter < 150; iter++) simulationStep();

      const degree = new Map();
      gEdges.forEach((e) => {
        degree.set(e.source, (degree.get(e.source) || 0) + 1);
        degree.set(e.target, (degree.get(e.target) || 0) + 1);
      });

      const width = graphContainer.clientWidth, height = graphContainer.clientHeight || 500;
      gScene = new THREE.Scene();
      gCamera = new THREE.PerspectiveCamera(60, width / height, 0.1, 2000);
      gCamera.position.set(0, 0, 400);
      gRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      gRenderer.setSize(width, height);
      gRenderer.setPixelRatio(window.devicePixelRatio || 1);
      graphContainer.insertBefore(gRenderer.domElement, graphContainer.firstChild);

      gControls = new THREE.OrbitControls(gCamera, gRenderer.domElement);
      gControls.enableDamping = true;
      gControls.dampingFactor = 0.08;

      gScene.add(new THREE.AmbientLight(0xffffff, 1.0));

      rebuildEdgeGeometry();

      // ノード（球体）。接続数が多いほど大きく、namespaceごとに固定パレットで色分けする
      gMeshes = gNodes.map((n) => {
        const deg = degree.get(n.id) || 0;
        const radius = 3 + Math.min(deg, 15) * 0.6;
        const color = new THREE.Color();
        color.setStyle(nsColor(n.namespace));
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 12, 12),
          new THREE.MeshBasicMaterial({ color })
        );
        mesh.position.set(n.x, n.y, n.z);
        mesh.userData = n;
        gScene.add(mesh);
        return mesh;
      });

      gRaycaster = new THREE.Raycaster();
      gMouse = new THREE.Vector2();
      gRenderer.domElement.addEventListener("click", (ev) => {
        const rect = gRenderer.domElement.getBoundingClientRect();
        gMouse.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        gMouse.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        gRaycaster.setFromCamera(gMouse, gCamera);
        const hits = gRaycaster.intersectObjects(gMeshes.filter((m) => m.visible));
        if (hits.length > 0) showNodeDetail(hits[0].object.userData);
      });

      gPlaying = true;
      $("graphPlayPause").textContent = "⏸ 停止";

      function animate() {
        gAnimHandle = requestAnimationFrame(animate);
        if (gPlaying) { simulationStep(); syncMeshPositions(); }
        gControls.update();
        gRenderer.render(gScene, gCamera);
      }
      animate();
    } catch (e) {
      $("graphStats").textContent = "エラー: " + e.message;
    }
  }
  $("graphRefresh").addEventListener("click", loadGraph);
  window.addEventListener("resize", () => {
    if (!gRenderer || !gCamera) return;
    const width = graphContainer.clientWidth, height = graphContainer.clientHeight || 500;
    gCamera.aspect = width / height;
    gCamera.updateProjectionMatrix();
    gRenderer.setSize(width, height);
  });

  // ---------- 管理タブ：利用状況グラフ ----------
  function drawUsageChart(daily) {
    const canvas = $("usageChart");
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.parentElement.clientWidth || 900;
    canvas.style.width = cssW + "px";
    canvas.width = cssW * dpr;
    canvas.height = 220 * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = cssW, h = 220;
    ctx.clearRect(0, 0, w, h);
    const muted = getComputedStyle(document.body).getPropertyValue("--muted").trim() || "#888";
    const accent = getComputedStyle(document.body).getPropertyValue("--accent").trim() || "#8052ff";
    if (daily.length === 0) {
      ctx.fillStyle = muted;
      ctx.font = "13px sans-serif";
      ctx.fillText("データがありません", 10, h / 2);
      return;
    }
    const padL = 46, padB = 24, padT = 10, padR = 10;
    const plotW = w - padL - padR, plotH = h - padT - padB;
    const maxTokens = Math.max(...daily.map((d) => d.tokens), 1);
    const barW = plotW / daily.length;

    ctx.strokeStyle = muted; ctx.globalAlpha = 0.3;
    ctx.beginPath(); ctx.moveTo(padL, padT); ctx.lineTo(padL, padT + plotH); ctx.lineTo(padL + plotW, padT + plotH); ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.fillStyle = muted; ctx.font = "10px sans-serif"; ctx.textAlign = "right";
    for (let i = 0; i <= 4; i++) {
      const v = Math.round((maxTokens * i) / 4);
      const y = padT + plotH - (plotH * i) / 4;
      ctx.fillText(String(v), padL - 6, y + 3);
    }
    ctx.textAlign = "center";

    ctx.fillStyle = accent;
    daily.forEach((d, i) => {
      const barH = (d.tokens / maxTokens) * plotH;
      const x = padL + i * barW + barW * 0.15;
      const y = padT + plotH - barH;
      ctx.fillRect(x, y, barW * 0.7, barH);
    });

    ctx.fillStyle = muted;
    const labelStep = Math.max(1, Math.ceil(daily.length / 10));
    daily.forEach((d, i) => {
      if (i % labelStep !== 0 && i !== daily.length - 1) return;
      const x = padL + i * barW + barW / 2;
      ctx.fillText(d.day.slice(5), x, padT + plotH + 14);
    });
  }

  function drawDonut(canvas, used, limit) {
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const size = 28;
    canvas.width = size * dpr; canvas.height = size * dpr;
    canvas.style.width = size + "px"; canvas.style.height = size + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = size / 2, cy = size / 2, r = size / 2 - 3;
    const ratio = limit ? Math.min(used / limit, 1) : 0;
    const muted = getComputedStyle(document.body).getPropertyValue("--border").trim() || "#ccc";
    const color = ratio > 0.9 ? (getComputedStyle(document.body).getPropertyValue("--bad").trim() || "#ff6f5e")
      : (getComputedStyle(document.body).getPropertyValue("--accent").trim() || "#8052ff");
    ctx.lineWidth = 4;
    ctx.strokeStyle = muted;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + ratio * Math.PI * 2); ctx.stroke();
  }

  async function loadUsageStats() {
    if (!apiKeyEl.value.trim()) return;
    const days = Number($("usageDays").value) || 14;
    try {
      const data = await api("/admin/usage/stats", { days });
      drawUsageChart(data.daily);
      const tbody = $("usageByUserTable").querySelector("tbody");
      tbody.innerHTML = "";
      data.byUser.forEach((u) => {
        appendRow(tbody, [u.displayName || u.userId, u.queries, u.tokens]);
      });
    } catch (e) {
      $("usageByUserTable").querySelector("tbody").innerHTML = '<tr><td colspan=3>取得に失敗しました: ' + esc(e.message) + '</td></tr>';
    }
  }
  $("refreshUsage").addEventListener("click", loadUsageStats);
  $("usageDays").addEventListener("change", loadUsageStats);

  // Claude API使用量・コスト（2026-09-10追加）。RAGチャット自体はGeminiで生成するため、
  // このセクションはHoudiniチュートリアル生成が使う/claude/messagesプロキシ分のみを扱う。
  function kpiCard(label, value, sub) {
    const card = document.createElement("div");
    card.className = "kpi-card";
    const l = document.createElement("div"); l.className = "kpi-label"; l.textContent = label;
    const v = document.createElement("div"); v.className = "kpi-value"; v.textContent = value;
    card.appendChild(l); card.appendChild(v);
    if (sub) {
      const s = document.createElement("div"); s.className = "kpi-sub"; s.textContent = sub;
      card.appendChild(s);
    }
    return card;
  }

  // Claude/Gemini共通のコスト統計ロード処理（2026-09-10リファクタリング：Gemini分
  // 追加にあたって、endpoint/要素ID差分だけをパラメータ化した汎用版に統合した）。
  // csvBtnId（2026-09-12追加）: 渡すと「CSVエクスポート」ボタンを配線する。表示中の
  // byModel内訳をそのまま書き出すだけで、エクスポート専用の再取得はしない。
  function makeCostStatsLoader(endpoint, daysSelectId, kpiBoxId, tableId, csvBtnId) {
    let lastData = null;
    if (csvBtnId) {
      $(csvBtnId).addEventListener("click", () => {
        if (!lastData || lastData.byModel.length === 0) { showToast("エクスポートするデータがありません", "error"); return; }
        downloadCsv(
          tableId + "-" + new Date().toISOString().slice(0, 10) + ".csv",
          ["モデル", "呼び出し回数", "入力トークン", "出力トークン", "推定コスト(USD)"],
          lastData.byModel.map((m) => [m.model, m.calls, m.inputTokens, m.outputTokens, m.costUsd.toFixed(4)]),
        );
      });
    }
    return async function loadCostStats() {
      if (!apiKeyEl.value.trim()) return;
      const days = Number($(daysSelectId).value) || 30;
      const kpiBox = $(kpiBoxId);
      const tbody = $(tableId).querySelector("tbody");
      try {
        const data = await api(endpoint, { days });
        lastData = data;
        kpiBox.innerHTML = "";
        kpiBox.appendChild(kpiCard("推定コスト合計", "$" + data.totalCostUsd.toFixed(2), "直近" + data.days + "日間"));
        kpiBox.appendChild(kpiCard("合計トークン数", data.totalTokens.toLocaleString()));
        kpiBox.appendChild(kpiCard("呼び出し回数", data.totalCalls.toLocaleString()));
        tbody.innerHTML = "";
        if (data.byModel.length === 0) {
          tbody.innerHTML = '<tr><td colspan=5>この期間の利用はありません</td></tr>';
        } else {
          data.byModel.forEach((m) => {
            appendRow(tbody, [m.model, m.calls, m.inputTokens.toLocaleString(), m.outputTokens.toLocaleString(), "$" + m.costUsd.toFixed(3)]);
          });
        }
      } catch (e) {
        kpiBox.innerHTML = "";
        tbody.innerHTML = '<tr><td colspan=5>取得に失敗しました: ' + esc(e.message) + '</td></tr>';
      }
    };
  }
  const loadClaudeCostStats = makeCostStatsLoader("/admin/usage/claude-cost", "claudeCostDays", "claudeCostKpis", "claudeCostByModelTable", "exportClaudeCostCsv");
  $("refreshClaudeCost").addEventListener("click", loadClaudeCostStats);
  $("claudeCostDays").addEventListener("change", loadClaudeCostStats);

  const loadGeminiCostStats = makeCostStatsLoader("/admin/usage/gemini-cost", "geminiCostDays", "geminiCostKpis", "geminiCostByModelTable", "exportGeminiCostCsv");
  $("refreshGeminiCost").addEventListener("click", loadGeminiCostStats);
  $("geminiCostDays").addEventListener("change", loadGeminiCostStats);

  // 監査ログ（2026-09-12追加）。CSVエクスポート用に直近の取得結果をキャッシュしておく
  // （エクスポート時に再取得せず、画面に表示中の内容とファイルの内容を一致させるため）。
  let lastAuditLogEntries = [];
  async function loadAuditLog() {
    const tbody = $("auditLogTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=8>読み込み中…</td></tr>";
    try {
      const data = await api("/admin/audit-log", {
        limit: Number($("auditLogLimit").value) || 50,
        user: $("auditLogUserId").value.trim() || undefined,
        namespace: $("auditLogNamespace").value.trim() || undefined,
      });
      lastAuditLogEntries = data.entries;
      tbody.innerHTML = "";
      if (data.entries.length === 0) {
        tbody.innerHTML = '<tr><td colspan=8>該当するログがありません</td></tr>';
        return;
      }
      data.entries.forEach((e) => {
        const when = new Date(e.created_at * 1000).toLocaleString();
        // namespace列: 横断検索したクエリはnamespace_idがカンマ区切りで複数入り、
        // 生の文字列をそのままセルに入れると（空白が無いため）word-break:break-allで
        // 1文字ずつ折り返され表が壊れる不具合があった（2026-09-13、実機報告）。
        // 最初の1件＋残り件数だけを表示し、全件はtitle属性のホバーで確認できるようにする。
        const nsList = (e.namespace_id || "").split(",").filter(Boolean);
        const nsLabel = nsList.length === 0 ? "-"
          : nsList.length === 1 ? nsList[0]
          : nsList[0] + " +" + (nsList.length - 1) + "件";
        const tr = appendRow(tbody, [when, e.displayName || e.user_id]);
        const nsCell = document.createElement("td");
        nsCell.textContent = nsLabel;
        if (nsList.length > 1) nsCell.title = nsList.join(", ");
        tr.appendChild(nsCell);
        const restCells = [
          e.difficulty || "-",
          e.result_count,
          e.latency_ms != null ? e.latency_ms + "ms" : "-",
          e.tokens_used,
          e.model || "-",
        ];
        restCells.forEach((v) => {
          const td = document.createElement("td");
          td.textContent = v;
          tr.appendChild(td);
        });
      });
    } catch (err) {
      tbody.innerHTML = '<tr><td colspan=8>取得に失敗しました: ' + esc(err.message) + '</td></tr>';
    }
  }
  $("refreshAuditLog").addEventListener("click", loadAuditLog);
  $("exportAuditLogCsv").addEventListener("click", () => {
    if (lastAuditLogEntries.length === 0) { showToast("エクスポートするログがありません", "error"); return; }
    downloadCsv(
      "audit-log-" + new Date().toISOString().slice(0, 10) + ".csv",
      ["日時", "ユーザー", "namespace", "レベル", "参考件数", "レイテンシ(ms)", "トークン", "モデル"],
      lastAuditLogEntries.map((e) => [
        new Date(e.created_at * 1000).toLocaleString(),
        e.displayName || e.user_id,
        e.namespace_id || "",
        e.difficulty || "",
        e.result_count,
        e.latency_ms ?? "",
        e.tokens_used,
        e.model || "",
      ]),
    );
  });

  // Overview KPIサマリー（別プロジェクト管理コンソールの添付参考画像を元にしたレイアウト、
  // 2026-09-10追加）。既存の各エンドポイントを束ねて叩くだけで、専用の集計APIは
  // 追加していない（呼び出し回数は増えるが、管理タブを開いた時の1回だけなので許容範囲）。
  // ミニリストの1行を組み立てる共通ヘルパー（ロール内訳・namespaceランキングで共用、
  // 2026-09-10追加）。labelContentはDOM要素かテキストのどちらでも渡せる。
  function miniListItem(labelContent, value) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.className = "mini-label";
    if (typeof labelContent === "string") label.textContent = labelContent;
    else label.appendChild(labelContent);
    const val = document.createElement("span");
    val.className = "mini-value";
    val.textContent = value;
    li.appendChild(label);
    li.appendChild(val);
    return li;
  }

  const ROLE_LABELS = { admin: "管理者", editor: "編集者", member: "一般ユーザー", guest: "ゲスト" };

  async function loadAdminOverview() {
    const box = $("adminOverviewKpis");
    const roleBox = $("adminRoleBreakdown");
    const topNsBox = $("adminTopNamespaces");
    box.innerHTML = "";
    roleBox.innerHTML = "";
    topNsBox.innerHTML = "";
    try {
      const [nsData, keysData, ragUsage, claudeCost, geminiCost, kbOverview] = await Promise.all([
        api("/admin/namespaces/list", {}),
        api("/admin/keys/list", {}),
        api("/admin/usage/stats", { days: 30 }),
        api("/admin/usage/claude-cost", { days: 30 }),
        api("/admin/usage/gemini-cost", { days: 30 }),
        api("/admin/kb/overview", {}),
      ]);
      const tokensThisMonth = ragUsage.daily.reduce((sum, d) => sum + (d.tokens || 0), 0);
      const totalCost = claudeCost.totalCostUsd + geminiCost.totalCostUsd;
      box.appendChild(kpiCard("namespace数", nsData.namespaces.length));
      box.appendChild(kpiCard("発行済みキー数", keysData.keys.length));
      box.appendChild(kpiCard("RAGトークン使用量", tokensThisMonth.toLocaleString(), "直近30日間"));
      box.appendChild(kpiCard("推定コスト合計（Gemini+Claude）", "$" + totalCost.toFixed(2), "直近30日間"));

      // ロール別キー内訳（別プロジェクトの"Plan Distribution"に相当）
      const roleCounts = {};
      keysData.keys.forEach((k) => { roleCounts[k.role] = (roleCounts[k.role] || 0) + 1; });
      const roleKeys = Object.keys(roleCounts);
      if (roleKeys.length === 0) {
        roleBox.innerHTML = '<li class="empty">発行済みキーがありません</li>';
      } else {
        roleKeys.forEach((role) => {
          const badge = document.createElement("span");
          badge.className = "role-badge " + role;
          badge.textContent = ROLE_LABELS[role] || role;
          roleBox.appendChild(miniListItem(badge, roleCounts[role] + "件"));
        });
      }

      // namespace別ナレッジ登録量ランキング（別プロジェクトの"Top Agents by Token Usage"に相当）
      const topNamespaces = kbOverview.namespaces.slice(0, 5);
      if (topNamespaces.length === 0) {
        topNsBox.innerHTML = '<li class="empty">登録されたナレッジがありません</li>';
      } else {
        topNamespaces.forEach((n) => {
          topNsBox.appendChild(miniListItem(n.namespace, n.chunkCount.toLocaleString() + "チャンク"));
        });
      }
    } catch (e) {
      box.innerHTML = '<p class="hint error">Overviewの取得に失敗しました: ' + esc(e.message) + '</p>';
    }
  }

  // ---------- 管理タブ：namespaceチェックボックス ----------
  async function loadNamespaceChecks() {
    const box = $("newKeyNamespaces");
    try {
      const data = await api("/admin/namespaces/list", {});
      box.innerHTML = "";
      data.namespaces.filter((n) => n.scope === "shared").forEach((n) => {
        const label = document.createElement("label");
        const cb = document.createElement("input");
        cb.type = "checkbox"; cb.value = n.namespace_id;
        label.appendChild(cb);
        label.appendChild(document.createTextNode(n.namespace_id));
        box.appendChild(label);
      });
    } catch (e) {
      box.textContent = "namespace一覧の取得に失敗しました（管理者キーが必要です）";
    }
  }

  // 発行直後の生キーは、画面を離れても（タブ切替・再読み込みしない限り）表示されたままに
  // なっていた（肩越し閲覧・画面共有時の漏洩リスク）。コピー操作を挟める猶予は残しつつ、
  // 60秒後の自動非表示・明示的な「隠す」ボタン・管理タブを離れた時点でのクリアの
  // 3経路で確実に画面から消えるようにした（2026-08-27）。
  let newKeyHideTimer = null;
  let newKeyCountdownTimer = null;

  function clearNewKey() {
    if (newKeyHideTimer) { clearTimeout(newKeyHideTimer); newKeyHideTimer = null; }
    if (newKeyCountdownTimer) { clearInterval(newKeyCountdownTimer); newKeyCountdownTimer = null; }
    $("newKeyResult").innerHTML = "";
  }

  function showNewKey(apiKey) {
    clearNewKey();
    const box = $("newKeyResult");
    const wrap = document.createElement("div");
    wrap.className = "keybox";
    const label = document.createElement("div");
    label.textContent = "発行されたAPIキー（今だけ表示されます。必ずコピーしてから閉じてください）：";
    wrap.appendChild(label);

    const row = document.createElement("div");
    row.className = "keybox-row";
    const code = document.createElement("code");
    code.textContent = apiKey;
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.textContent = "コピー";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(apiKey);
        copyBtn.textContent = "コピー済み";
      } catch {
        copyBtn.textContent = "コピー失敗（手動選択してください）";
      }
    });
    const hideBtn = document.createElement("button");
    hideBtn.type = "button";
    hideBtn.textContent = "隠す";
    hideBtn.addEventListener("click", clearNewKey);
    row.appendChild(code);
    row.appendChild(copyBtn);
    row.appendChild(hideBtn);
    wrap.appendChild(row);

    const countdown = document.createElement("p");
    countdown.className = "hint";
    wrap.appendChild(countdown);
    box.innerHTML = "";
    box.appendChild(wrap);

    let remaining = 60;
    countdown.textContent = "あと" + remaining + "秒で自動的に非表示になります";
    newKeyCountdownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) countdown.textContent = "あと" + remaining + "秒で自動的に非表示になります";
    }, 1000);
    newKeyHideTimer = setTimeout(clearNewKey, 60000);
  }

  $("createKeyBtn").addEventListener("click", async () => {
    const namespaces = Array.from($("newKeyNamespaces").querySelectorAll("input:checked")).map((c) => c.value);
    try {
      const claudeCapacityRaw = $("newKeyClaudeCapacity").value.trim();
      const data = await api("/admin/keys/create", {
        displayName: $("newKeyName").value.trim(),
        role: $("newKeyRole").value,
        namespaces,
        ragCapacity: Number($("newKeyCapacity").value) || 100000,
        claudeCapacity: claudeCapacityRaw === "" ? undefined : Number(claudeCapacityRaw),
        expiresInDays: Number($("newKeyExpiry").value) || 0,
      });
      showNewKey(data.apiKey);
      loadKeys();
    } catch (e) {
      clearNewKey();
      $("newKeyResult").innerHTML = '<p class="hint error">' + esc(e.message) + '</p>';
    }
  });

  // 検索・ロール絞り込み（2026-09-10追加）はサーバーへ都度問い合わせず、直近の
  // /admin/keys/list結果をクライアント側でフィルタするだけにしている（キー数が
  // 数百件規模になるまでは十分軽量で、絞り込みのたびに通信が走らない方が快適）。
  let allKeysCache = [];

  function renderKeysTable(keys) {
    const tbody = $("keysTable").querySelector("tbody");
    tbody.innerHTML = "";
    if (keys.length === 0) {
      tbody.innerHTML = '<tr><td colspan=6>該当するキーがありません</td></tr>';
      return;
    }
    keys.forEach((k) => {
      const created = new Date(k.created_at * 1000).toLocaleString();
      const tr = document.createElement("tr");
      tbody.appendChild(tr);
      // 行の展開（2026-11-17）: 作成日と、予算の自動リセットは、行の下に開く。開く動きは 1 回きり（動きを減らす設定では出さない）。
      const detailTr = document.createElement("tr");
      detailTr.className = "key-detail-row";
      detailTr.hidden = true;
      tbody.appendChild(detailTr);
      const toggleDetail = (open) => {
        const willOpen = open === undefined ? detailTr.hidden : open;
        detailTr.hidden = !willOpen;
        expandBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
        expandBtn.title = willOpen ? "詳細を閉じる" : "詳細を開く（作成日・予算の自動リセット）";
        const box = detailTr.querySelector(".key-detail");
        if (box) {
          box.classList.remove("opening");
          if (willOpen && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) { void box.offsetWidth; box.classList.add("opening"); }
        }
      };

      // 名前 / 最終利用: 名前の下に最終利用を小さく出す。
      // 最終利用日時（2026-09-10追加、別プロジェクト Usersページの"Last Login"に相当）。
      // audit_log全体のMAX(created_at)なのでClaudeプロキシ利用も含む（keyAdmin.ts参照）。
      const nameCell = document.createElement("td");
      const nameWrap = document.createElement("div");
      nameWrap.className = "key-name";
      const expandBtn = document.createElement("button");
      expandBtn.type = "button";
      expandBtn.className = "key-expand";
      expandBtn.setAttribute("aria-expanded", "false");
      expandBtn.setAttribute("aria-label", k.display_name + " の詳細");
      expandBtn.title = "詳細を開く（作成日・予算の自動リセット）";
      const chev = document.createElement("span");
      chev.className = "chev";
      chev.setAttribute("aria-hidden", "true");
      chev.textContent = "▸";
      expandBtn.appendChild(chev);
      expandBtn.addEventListener("click", () => toggleDetail());
      const nameText = document.createElement("div");
      const nameMain = document.createElement("span");
      nameMain.textContent = k.display_name;
      const lastSub = document.createElement("span");
      lastSub.className = "sub";
      lastSub.textContent = "最終利用: " + (k.last_active ? new Date(k.last_active * 1000).toLocaleString() : "利用履歴なし");
      nameText.appendChild(nameMain);
      nameText.appendChild(lastSub);
      nameWrap.appendChild(expandBtn);
      nameWrap.appendChild(nameText);
      nameCell.appendChild(nameWrap);
      tr.appendChild(nameCell);

      // ロール列: バッジ表示＋インライン変更用select（権限の詳細化、2026-09-10追加）。
      // 従来は作成時にしかロールを指定できなかった（/admin/keys/update-role新設）。
      const roleCell = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = "role-badge " + k.role;
      badge.textContent = k.role;
      roleCell.appendChild(badge);
      const roleSelect = document.createElement("select");
      roleSelect.className = "role-select";
      roleSelect.style.marginLeft = ".4rem";
      // 2026-09-10: guestは選択肢から外した（管理者・編集者・メンバーの3つで十分、
      // というフィードバックへの対応）。既存にguestロールの行が残っていた場合でも
      // バッジ表示自体は引き続きできるよう、role-badge.member,.guestのCSSは残している。
      ["admin", "editor", "member"].forEach((r) => {
        const opt = document.createElement("option");
        opt.value = r; opt.textContent = r;
        if (r === k.role) opt.selected = true;
        roleSelect.appendChild(opt);
      });
      roleSelect.addEventListener("change", async () => {
        const newRole = roleSelect.value;
        try {
          await api("/admin/keys/update-role", { userId: k.user_id, role: newRole });
          showToast(k.display_name + " のロールを " + newRole + " に変更しました", "success");
          loadKeys();
        } catch (e) {
          showToast("ロール変更に失敗しました: " + e.message, "error");
          roleSelect.value = k.role;
        }
      });
      roleCell.appendChild(roleSelect);
      tr.appendChild(roleCell);

      // 有効期限列: 表示＋インライン変更用select（2026-09-12追加）。期限切れ・
      // 期限間近（7日以内）は警告バッジで目立たせる（healthCheck.tsの日次アラートと
      // 同じ判定基準に揃えている）。
      const expiryCell = document.createElement("td");
      const nowSec = Math.floor(Date.now() / 1000);
      if (k.expires_at) {
        const badge = document.createElement("span");
        const daysLeft = Math.ceil((k.expires_at - nowSec) / 86400);
        if (daysLeft < 0) {
          badge.className = "role-badge"; badge.style.color = "var(--bad)"; badge.style.borderColor = "var(--bad)";
          badge.textContent = "期限切れ";
        } else if (daysLeft <= 7) {
          badge.className = "role-badge"; badge.style.color = "var(--highlight)"; badge.style.borderColor = "var(--highlight)";
          badge.textContent = "あと" + daysLeft + "日";
        } else {
          badge.className = "role-badge";
          badge.textContent = new Date(k.expires_at * 1000).toLocaleDateString();
        }
        expiryCell.appendChild(badge);
      } else {
        const span = document.createElement("span");
        span.className = "hint";
        span.textContent = "無期限";
        expiryCell.appendChild(span);
      }
      const expirySelect = document.createElement("select");
      expirySelect.className = "role-select";
      expirySelect.style.marginLeft = ".4rem";
      [["0", "無期限"], ["30", "30日"], ["90", "90日"], ["180", "180日"], ["365", "1年"]].forEach(([v, label]) => {
        const opt = document.createElement("option");
        opt.value = v; opt.textContent = label;
        expirySelect.appendChild(opt);
      });
      expirySelect.addEventListener("change", async () => {
        const days = Number(expirySelect.value);
        try {
          await api("/admin/keys/set-expiry", { userId: k.user_id, expiresInDays: days || null });
          showToast(k.display_name + " の有効期限を更新しました", "success");
          loadKeys();
        } catch (e) {
          showToast("有効期限の変更に失敗しました: " + e.message, "error");
        }
      });
      expiryCell.appendChild(expirySelect);
      tr.appendChild(expiryCell);

      // 予算の自動リセットの 1 行要約（細かい操作は、行を開いた先）。
      const resetSummary = (type) => {
        if (k[type + "_limit"] == null) return null;
        const hours = k[type + "_reset_hours"];
        const choice = RESET_CHOICES.find((c) => c[0] === hours);
        const link = document.createElement("button");
        link.type = "button";
        link.className = "reset-link";
        link.textContent = "自動リセット: " + (hours ? (choice ? choice[1] : hours + "時間ごと") : "なし") + "（変更）";
        link.addEventListener("click", () => { toggleDetail(true); });
        return link;
      };

      // RAG予算 + 使用率（ドーナツ）。
      const budgetCell = document.createElement("td");
      const budgetLine = document.createElement("div");
      budgetLine.className = "budget-line";
      const budgetText = document.createElement("span");
      budgetText.textContent = k.rag_limit != null ? (k.rag_used + '/' + k.rag_limit) : '無制限';
      budgetLine.appendChild(budgetText);
      if (k.rag_limit != null) {
        const donutCanvas = document.createElement("canvas");
        donutCanvas.setAttribute("role", "img");
        donutCanvas.setAttribute("aria-label", "使用率 " + Math.round(Math.min(k.rag_used / k.rag_limit, 1) * 100) + "%");
        budgetLine.appendChild(donutCanvas);
        drawDonut(donutCanvas, k.rag_used, k.rag_limit);
      }
      budgetCell.appendChild(budgetLine);
      const ragLink = resetSummary("rag");
      if (ragLink) budgetCell.appendChild(ragLink);
      tr.appendChild(budgetCell);

      // Claude予算（houdiniチュートリアル生成等が/claude/messagesを叩く際のサーバー側強制上限、
      // budget.tsのreserveBudget参照。2026-09-23追加）。RAGと違い未設定＝無制限がデフォルトの
      // ため、入力欄を空にして「設定」を押すと limitTokens: null を送って無制限に戻す。
      const claudeCell = document.createElement("td");
      tr.appendChild(claudeCell);
      const claudeLine = document.createElement("div");
      claudeLine.className = "budget-line";
      const claudeText = document.createElement("span");
      claudeText.textContent = k.claude_limit != null ? (k.claude_used + '/' + k.claude_limit) : '無制限';
      claudeLine.appendChild(claudeText);
      const claudeInput = document.createElement("input");
      claudeInput.type = "number";
      claudeInput.min = "0";
      claudeInput.style.width = "100%";
      claudeInput.style.maxWidth = "7rem";
      claudeInput.setAttribute("aria-label", k.display_name + " のClaude予算（空欄=無制限）");
      claudeInput.placeholder = "空欄=無制限";
      if (k.claude_limit != null) claudeInput.value = k.claude_limit;
      const claudeSetBtn = document.createElement("button");
      claudeSetBtn.className = "btn"; claudeSetBtn.textContent = "設定";
      claudeSetBtn.onclick = async () => {
        const v = claudeInput.value.trim();
        try {
          await api("/admin/keys/set-capacity", {
            userId: k.user_id,
            budgetType: "claude",
            limitTokens: v === "" ? null : Number(v),
          });
          showToast(k.display_name + " のClaude予算を更新しました", "success");
          loadKeys();
        } catch (e) { showToast("設定に失敗しました: " + e.message, "error"); }
      };
      claudeLine.appendChild(claudeInput);
      claudeLine.appendChild(claudeSetBtn);
      claudeCell.appendChild(claudeLine);
      const claudeLink = resetSummary("claude");
      if (claudeLink) claudeCell.appendChild(claudeLink);

      const actionsCell = document.createElement("td");
      tr.appendChild(actionsCell);
      const delBtn = document.createElement("button");
      delBtn.className = "btn danger"; delBtn.textContent = "削除";
      delBtn.onclick = async () => {
        if (!confirm(k.display_name + " を削除しますか？")) return;
        try { await api("/admin/keys/delete", { userId: k.user_id }); loadKeys(); }
        catch (e) { showToast("削除に失敗しました: " + e.message, "error"); }
      };
      actionsCell.appendChild(delBtn);

      // 開いた先: 作成日と、RAG・Claude それぞれの予算の自動リセット（次に戻る日時・今すぐ 0 に戻す・周期の変更）。
      const detailCell = document.createElement("td");
      detailCell.colSpan = 6;
      const detail = document.createElement("div");
      detail.className = "key-detail";
      const createdBox = document.createElement("div");
      const createdHead = document.createElement("h4");
      createdHead.textContent = "作成日";
      const createdText = document.createElement("div");
      createdText.textContent = created;
      createdBox.appendChild(createdHead);
      createdBox.appendChild(createdText);
      detail.appendChild(createdBox);
      [["rag", "RAG予算"], ["claude", "Claude予算"]].forEach(([type, label]) => {
        const box = document.createElement("div");
        const head = document.createElement("h4");
        head.textContent = label + "の自動リセット";
        box.appendChild(head);
        if (k[type + "_limit"] == null) {
          const none = document.createElement("div");
          none.className = "hint";
          none.textContent = "無制限のため、戻す対象はありません";
          box.appendChild(none);
        } else {
          box.appendChild(budgetResetControls(k, type, label));
        }
        detail.appendChild(box);
      });
      detailCell.appendChild(detail);
      detailTr.appendChild(detailCell);
    });
  }

  function applyKeysFilter() {
    const q = $("keysSearch").value.trim().toLowerCase();
    const roleFilter = $("keysRoleFilter").value;
    const filtered = allKeysCache.filter((k) => {
      if (roleFilter && k.role !== roleFilter) return false;
      if (q && !k.display_name.toLowerCase().includes(q)) return false;
      return true;
    });
    renderKeysTable(filtered);
  }
  $("keysSearch").addEventListener("input", applyKeysFilter);
  $("keysRoleFilter").addEventListener("change", applyKeysFilter);

  // ユーザー概要KPI（別プロジェクト Usersページの「総ユーザー数/管理者数/編集者数/
  // ナレッジ登録者数」に相当、2026-09-10追加）。
  function renderUsersOverviewKpis(keys) {
    const box = $("usersOverviewKpis");
    box.innerHTML = "";
    const counts = { admin: 0, editor: 0, member: 0, guest: 0 };
    keys.forEach((k) => { counts[k.role] = (counts[k.role] || 0) + 1; });
    box.appendChild(kpiCard("総キー数", keys.length));
    box.appendChild(kpiCard("管理者", counts.admin));
    box.appendChild(kpiCard("編集者", counts.editor));
    box.appendChild(kpiCard("一般ユーザー", counts.member + counts.guest));
  }

  // トークン予算の「リセット」の操作(2026-11-17)。どこで戻すのかが分からない、という指摘への対応。
  // 1 行目: いつ戻るか(自動の周期と次回の日時)。2 行目: 「使用量を0に戻す」(今すぐ)と、自動の周期の変更。
  const RESET_CHOICES = [[0, "自動で戻さない"], [24, "毎日"], [168, "毎週"], [720, "30日ごと"]];
  function budgetResetControls(k, type, label) {
    const limit = k[type + "_limit"];
    const hours = k[type + "_reset_hours"];
    const resetAt = k[type + "_reset_at"];
    const box = document.createElement("div");
    box.className = "reset-controls";
    if (limit == null) return box; // 無制限のときは、戻す対象がない
    const when = document.createElement("div");
    when.className = "hint";
    const choice = RESET_CHOICES.find((c) => c[0] === hours);
    when.textContent = hours && resetAt
      ? "次に戻る日時: " + new Date(resetAt * 1000).toLocaleString() + "(" + (choice ? choice[1] : hours + "時間ごと") + ")"
      : "自動では戻りません";
    box.appendChild(when);
    const row = document.createElement("div");
    row.className = "reset-row";
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "btn";
    resetBtn.textContent = "使用量を0に戻す";
    resetBtn.title = k.display_name + " の" + label + "の使用量を、今すぐ 0 に戻します(上限は変わりません)";
    resetBtn.onclick = async () => {
      try {
        await api("/admin/keys/charge", { userId: k.user_id, budgetType: type, reset: true });
        showToast(k.display_name + " の" + label + "の使用量を 0 に戻しました", "success");
        loadKeys();
      } catch (e) { showToast("リセットに失敗しました: " + e.message, "error"); }
    };
    const sel = document.createElement("select");
    sel.title = "使用量を自動で 0 に戻す周期";
    sel.setAttribute("aria-label", label + "の自動リセットの周期");
    RESET_CHOICES.forEach((c) => {
      const o = document.createElement("option");
      o.value = String(c[0]); o.textContent = c[1];
      if (c[0] === (hours || 0)) o.selected = true;
      sel.appendChild(o);
    });
    sel.onchange = async () => {
      try {
        await api("/admin/keys/set-capacity", { userId: k.user_id, budgetType: type, limitTokens: limit, resetIntervalHours: Number(sel.value) });
        showToast(k.display_name + " の" + label + "の自動リセットを「" + sel.options[sel.selectedIndex].textContent + "」にしました", "success");
        loadKeys();
      } catch (e) { showToast("設定に失敗しました: " + e.message, "error"); }
    };
    row.appendChild(resetBtn);
    row.appendChild(sel);
    box.appendChild(row);
    return box;
  }

  async function loadKeys() {
    const tbody = $("keysTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=6>読み込み中…</td></tr>";
    try {
      const data = await api("/admin/keys/list", {});
      allKeysCache = data.keys;
      renderUsersOverviewKpis(data.keys);
      applyKeysFilter();
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan=6>取得に失敗しました: ' + esc(e.message) + '</td></tr>';
    }
  }
  $("refreshKeys").addEventListener("click", loadKeys);

  $("createNsBtn").addEventListener("click", async () => {
    try {
      await api("/admin/namespaces/create", { namespaceId: $("newNsId").value.trim(), scope: $("newNsScope").value });
      $("newNsId").value = "";
      loadNamespaces();
      loadNamespaceChecks();
    } catch (e) { showToast("作成に失敗しました: " + e.message, "error"); }
  });

  async function loadNamespaces() {
    const tbody = $("nsTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=5>読み込み中…</td></tr>";
    try {
      const data = await api("/admin/namespaces/list", {});
      tbody.innerHTML = "";
      data.namespaces.forEach((n) => {
        // 個人namespaceはID（APIキーのハッシュ値）だけでは誰のものか判別できないため、
        // 発行時の表示名があれば併記する（2026-09-10フィードバック）。
        const label = n.display_name ? n.display_name + "（" + n.namespace_id + "）" : n.namespace_id;
        const tr = appendRow(tbody, [label, n.scope, n.owner_user_id || "-"]);
        const limitCell = document.createElement("td");
        tr.appendChild(limitCell);
        const actionsCell = document.createElement("td");
        tr.appendChild(actionsCell);
        const limitInput = document.createElement("input");
        limitInput.type = "number";
        limitInput.min = "0";
        limitInput.style.width = "70px";
        if (n.result_limit != null) limitInput.value = n.result_limit;
        const limitBtn = document.createElement("button");
        limitBtn.className = "btn"; limitBtn.textContent = "設定";
        limitBtn.style.marginLeft = ".3rem";
        limitBtn.onclick = async () => {
          const v = limitInput.value.trim();
          try {
            await api("/admin/namespaces/set-limit", { namespaceId: n.namespace_id, resultLimit: v === "" ? null : Number(v) });
            loadNamespaces();
          } catch (e) { showToast("設定に失敗しました: " + e.message, "error"); }
        };
        limitCell.appendChild(limitInput);
        limitCell.appendChild(limitBtn);
        const delBtn = document.createElement("button");
        delBtn.className = "btn danger"; delBtn.textContent = "削除";
        delBtn.onclick = async () => {
          if (!confirm(n.namespace_id + " を削除しますか？")) return;
          try { await api("/admin/namespaces/delete", { namespaceId: n.namespace_id }); loadNamespaces(); }
          catch (e) { showToast("削除に失敗しました: " + e.message, "error"); }
        };
        actionsCell.appendChild(delBtn);
      });
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan=5>取得に失敗しました: ' + esc(e.message) + '</td></tr>';
    }
  }
  $("refreshNs").addEventListener("click", loadNamespaces);

  // ---------- 管理タブ：namespace別トークン予算・使用量（2026-09-12追加） ----------
  let lastNsUsage = [];
  async function loadNamespaceUsage() {
    const tbody = $("nsUsageTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=5>読み込み中…</td></tr>";
    const days = Number($("nsUsageDays").value) || 30;
    try {
      const data = await api("/admin/namespaces/usage", { days });
      lastNsUsage = data.namespaces;
      tbody.innerHTML = "";
      if (data.namespaces.length === 0) {
        tbody.innerHTML = '<tr><td colspan=5>この期間の利用はありません</td></tr>';
        return;
      }
      data.namespaces.forEach((n) => {
        const tr = appendRow(tbody, [n.namespace, n.used.toLocaleString()]);

        const budgetCell = document.createElement("td");
        budgetCell.textContent = n.tokenBudget != null ? n.tokenBudget.toLocaleString() : "未設定";
        tr.appendChild(budgetCell);

        const statusCell = document.createElement("td");
        if (n.tokenBudget == null) {
          statusCell.textContent = "-";
        } else if (n.overBudget) {
          const badge = document.createElement("span");
          badge.className = "role-badge";
          badge.style.color = "var(--bad)";
          badge.style.borderColor = "var(--bad)";
          badge.textContent = "超過";
          statusCell.appendChild(badge);
        } else {
          const badge = document.createElement("span");
          badge.className = "role-badge editor";
          badge.textContent = "OK";
          statusCell.appendChild(badge);
        }
        tr.appendChild(statusCell);

        const setCell = document.createElement("td");
        tr.appendChild(setCell);
        const budgetInput = document.createElement("input");
        budgetInput.type = "number";
        budgetInput.min = "0";
        budgetInput.style.width = "90px";
        if (n.tokenBudget != null) budgetInput.value = n.tokenBudget;
        const setBtn = document.createElement("button");
        setBtn.className = "btn"; setBtn.textContent = "設定";
        setBtn.style.marginLeft = ".3rem";
        setBtn.onclick = async () => {
          const v = budgetInput.value.trim();
          try {
            await api("/admin/namespaces/set-budget", { namespaceId: n.namespace, tokenBudget: v === "" ? null : Number(v) });
            showToast(n.namespace + " の予算を更新しました", "success");
            loadNamespaceUsage();
          } catch (e) { showToast("設定に失敗しました: " + e.message, "error"); }
        };
        setCell.appendChild(budgetInput);
        setCell.appendChild(setBtn);
      });
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan=5>取得に失敗しました: ' + esc(e.message) + '</td></tr>';
    }
  }
  $("refreshNsUsage").addEventListener("click", loadNamespaceUsage);
  $("nsUsageDays").addEventListener("change", loadNamespaceUsage);
  $("exportNsUsageCsv").addEventListener("click", () => {
    if (lastNsUsage.length === 0) { showToast("エクスポートするデータがありません", "error"); return; }
    downloadCsv(
      "namespace-usage-" + new Date().toISOString().slice(0, 10) + ".csv",
      ["namespace", "使用量（概算）", "予算", "超過"],
      lastNsUsage.map((n) => [n.namespace, n.used, n.tokenBudget ?? "", n.overBudget ? "超過" : "OK"]),
    );
  });

  $("kbSetSourceBtn").addEventListener("click", async () => {
    try {
      await api("/admin/kb/set-source", {
        namespace: $("kbNamespace").value.trim(),
        notionDatabaseId: $("kbNotionId").value.trim() || undefined,
        driveFolderId: $("kbDriveId").value.trim() || undefined,
      });
      showToast("同期元を設定しました", "success");
    } catch (e) { showToast("設定に失敗しました: " + e.message, "error"); }
  });

  // 直近の同期のopId/ソースを覚えておき、「失敗ファイルだけ再同期」ボタンから使う
  // （2026-09-04追加）。
  let lastSyncOpId = null;
  let lastSyncSource = null;

  // 「エラー時のみ通知」チェックボックスの状態はlocalStorageに覚えておき、次回開いた
  // ときも同じ設定のままにする（2026-09-04追加）。
  const notifyErrorOnlyEl = $("kbNotifyErrorOnly");
  try {
    notifyErrorOnlyEl.checked = localStorage.getItem("ragPocNotifyErrorOnly") === "1";
  } catch { /* localStorage不可の環境では既定（オフ）のまま */ }
  notifyErrorOnlyEl.addEventListener("change", () => {
    try { localStorage.setItem("ragPocNotifyErrorOnly", notifyErrorOnlyEl.checked ? "1" : "0"); } catch { /* noop */ }
  });

  async function runSync(endpoint, batchSize) {
    const namespace = $("kbNamespace").value.trim();
    if (!namespace) { showToast("namespaceを入力してください", "error"); return; }
    const source = endpoint.indexOf("notion") !== -1 ? "notion" : "drive";
    const progressEl = $("kbSyncProgress");
    const retryBtn = $("kbRetryFailedBtn");
    try {
      if (!(await confirmAfterPreview(endpoint + "/preview", namespace, progressEl))) return;
    } catch (e) {
      progressEl.textContent = "エラー: " + e.message;
      return;
    }
    retryBtn.disabled = true;
    let opId = null, startIndex = 0, totalDocs = 0, totalChunks = 0, errorCount = 0;
    progressEl.textContent = "同期中…";
    try {
      while (true) {
        const body = { namespace, startIndex, batchSize, notifyOnErrorOnly: notifyErrorOnlyEl.checked };
        if (opId) body.opId = opId;
        const data = await api(endpoint, body);
        opId = data.opId;
        totalDocs += data.documents;
        totalChunks += data.chunks;
        (data.results || []).forEach((r) => { if (r.status === "error") errorCount++; });
        const total = data.totalPages ?? data.totalFiles ?? "?";
        const last = data.results && data.results.length > 0 ? data.results[data.results.length - 1] : null;
        const lastMark = last ? (last.status === "ok" ? "完了" : last.status === "skipped" ? "スキップ" : "要確認") : "";
        const lastLine = last ? "\\n直前: " + lastMark + " " + last.file + "（" + last.detail + "）" : "";
        progressEl.textContent = "進捗: " + data.processedRange[1] + "/" + total + "（累計 " + totalDocs + "件・" + totalChunks + "チャンク）" + lastLine;
        if (data.nextIndex === null || data.nextIndex === undefined) break;
        startIndex = data.nextIndex;
      }
      const failNote = errorCount > 0 ? "（失敗 " + errorCount + "件）" : "";
      progressEl.textContent = "完了: " + totalDocs + "件・" + totalChunks + "チャンク登録" + failNote;
      lastSyncOpId = opId;
      lastSyncSource = source;
      retryBtn.disabled = errorCount === 0;
      showToast("同期が完了しました（" + totalDocs + "件" + (errorCount > 0 ? "・失敗 " + errorCount + "件" : "") + "）", errorCount > 0 ? "error" : "success");
      loadKbHistory(); loadKbOverview();
    } catch (e) {
      showToast("同期に失敗しました: " + e.message, "error");
      progressEl.textContent = "エラー: " + e.message;
      lastSyncOpId = opId;
      lastSyncSource = source;
      retryBtn.disabled = !opId;
    }
  }

  $("kbRetryFailedBtn").addEventListener("click", async () => {
    if (!lastSyncOpId || !lastSyncSource) return;
    const namespace = $("kbNamespace").value.trim();
    const progressEl = $("kbSyncProgress");
    const retryBtn = $("kbRetryFailedBtn");
    retryBtn.disabled = true;
    progressEl.textContent = "失敗ファイルを再同期中…";
    try {
      const data = await api("/admin/sync/" + lastSyncSource + "/retry-failed", { namespace, opId: lastSyncOpId });
      const remainingErrors = (data.results || []).filter((r) => r.status === "error").length;
      progressEl.textContent = "再同期完了: " + data.documents + "件・" + data.chunks + "チャンク登録" + (remainingErrors > 0 ? "（依然失敗 " + remainingErrors + "件）" : "");
      retryBtn.disabled = remainingErrors === 0;
      loadKbHistory(); loadKbOverview();
    } catch (e) {
      progressEl.textContent = "エラー: " + e.message;
      retryBtn.disabled = false;
    }
  });
  // 当初Notionはテキストのみで変換が軽いためbatchSize=5にしていたが、ページ内の
  // チャンク数が多いとGemini埋め込みだけで1ページ100秒近くかかることがあり
  // （2026-08-29、PER_PAGE_TIMEOUT_MS引き上げの経緯参照）、5件×100秒では
  // 1リクエストが極端に長くなりうる。Drive側と同じくbatchSize=1にして
  // 1リクエストを短く保つ。
  $("kbSyncNotionBtn").addEventListener("click", () => runSync("/admin/sync/notion", 1));
  $("kbSyncDriveBtn").addEventListener("click", () => runSync("/admin/sync/drive", 1));

  // ---------- 管理タブ：連携（Jira/Backlog/Googleカレンダー/Googleマップ、2026-09-17追加） ----------
  // Notion/Drive同期のrunSync()と同じバッチポーリングだが、対象IDやレスポンスの
  // 件数フィールド名（totalPages/totalFiles/totalIssues/totalEvents）が呼び出し先ごとに
  // 違うため、専用の汎用版を用意する（既存のrunSync自体は変更しない）。
  async function runIntegrationSync(opts) {
    const namespace = $(opts.namespaceId).value.trim();
    if (!namespace) { showToast("namespaceを入力してください", "error"); return; }
    const progressEl = $(opts.progressId);
    const retryBtn = opts.retryBtnId ? $(opts.retryBtnId) : null;
    // 同期の前にプレビュー（登録される項目の一覧）を出し、確認が取れたときだけ進める。
    if (opts.previewEndpoint) {
      try {
        if (!(await confirmAfterPreview(opts.previewEndpoint, namespace, progressEl))) return;
      } catch (e) {
        progressEl.textContent = "エラー: " + e.message;
        return;
      }
    }
    if (retryBtn) retryBtn.disabled = true;
    let opId = null, startIndex = 0, totalDocs = 0, totalChunks = 0, errorCount = 0;
    progressEl.textContent = "同期中…";
    try {
      while (true) {
        const body = { namespace, startIndex, batchSize: opts.batchSize };
        if (opId) body.opId = opId;
        const data = await api(opts.endpoint, body);
        opId = data.opId;
        totalDocs += data.documents;
        totalChunks += data.chunks;
        (data.results || []).forEach((r) => { if (r.status === "error") errorCount++; });
        const total = data.totalPages ?? data.totalFiles ?? data.totalIssues ?? data.totalEvents ?? data.totalMessages ?? "?";
        const last = data.results && data.results.length > 0 ? data.results[data.results.length - 1] : null;
        const lastMark = last ? (last.status === "ok" ? "完了" : last.status === "skipped" ? "スキップ" : "要確認") : "";
        const lastLine = last ? "\\n直前: " + lastMark + " " + last.file + "（" + last.detail + "）" : "";
        progressEl.textContent = "進捗: " + data.processedRange[1] + "/" + total + "（累計 " + totalDocs + "件・" + totalChunks + "チャンク）" + lastLine;
        if (data.nextIndex === null || data.nextIndex === undefined) break;
        startIndex = data.nextIndex;
      }
      const failNote = errorCount > 0 ? "（失敗 " + errorCount + "件）" : "";
      progressEl.textContent = "完了: " + totalDocs + "件・" + totalChunks + "チャンク登録" + failNote;
      if (retryBtn) retryBtn.disabled = errorCount === 0;
      showToast("同期が完了しました（" + totalDocs + "件" + (errorCount > 0 ? "・失敗 " + errorCount + "件" : "") + "）", errorCount > 0 ? "error" : "success");
      loadKbOverview();
      return opId;
    } catch (e) {
      showToast("同期に失敗しました: " + e.message, "error");
      progressEl.textContent = "エラー: " + e.message;
      if (retryBtn) retryBtn.disabled = !opId;
      return opId;
    }
  }

  async function runIntegrationRetry(opts, opId) {
    if (!opId) return;
    const namespace = $(opts.namespaceId).value.trim();
    const progressEl = $(opts.progressId);
    const retryBtn = $(opts.retryBtnId);
    retryBtn.disabled = true;
    progressEl.textContent = "失敗課題を再同期中…";
    try {
      const data = await api(opts.retryEndpoint, { namespace, opId });
      const remainingErrors = (data.results || []).filter((r) => r.status === "error").length;
      progressEl.textContent = "再同期完了: " + data.documents + "件・" + data.chunks + "チャンク登録" + (remainingErrors > 0 ? "（依然失敗 " + remainingErrors + "件）" : "");
      retryBtn.disabled = remainingErrors === 0;
      loadKbOverview();
    } catch (e) {
      progressEl.textContent = "エラー: " + e.message;
      retryBtn.disabled = false;
    }
  }

  // 接続テストボタン共通処理（2026-09-19追加）: 「連携」タブで設定ミスに同期実行前に
  // 気づけるようにするための軽量な疎通確認（実際の登録は行わない）。
  function wireTestConnectionBtn(btnId, resultId, endpoint, buildBody) {
    $(btnId).addEventListener("click", async () => {
      $(resultId).textContent = "確認中…";
      try {
        const data = await api(endpoint, buildBody ? buildBody() : {});
        $(resultId).textContent = data.message || "接続成功";
      } catch (e) {
        $(resultId).textContent = "エラー: " + e.message;
      }
    });
  }

  // 「解除」ボタン共通処理: 連携を外す（設定値をクリアする）。誤操作対策で確認ダイアログを挟む。
  function wireClearSourceBtn(btnId, namespaceId, fieldInputId, clearFieldName) {
    $(btnId).addEventListener("click", async () => {
      const namespace = $(namespaceId).value.trim();
      if (!namespace) { showToast("namespaceを入力してください", "error"); return; }
      if (!confirm("この連携を解除しますか？（登録済みのドキュメントは削除されません）")) return;
      try {
        await api("/admin/kb/set-source", { namespace, [clearFieldName]: true });
        $(fieldInputId).value = "";
        showToast("連携を解除しました", "success");
      } catch (e) { showToast("解除に失敗しました: " + e.message, "error"); }
    });
  }

  // 「候補を取得」ボタン共通処理（2026-09-23追加）: OAuth・従来方式どちらの認証でも、接続済みの
  // 認証情報でプロバイダのAPIを叩き、見えるプロジェクト/カレンダー一覧をドロップダウンに表示する。
  // プロジェクトキーやカレンダーIDの手入力を無くし、Claudeのコネクタのような「接続したら選ぶだけ」
  // に近づけるための機能。手入力欄自体は削除せず残す（一覧取得に失敗した場合の後方互換フォールバック。
  // 特にGoogleカレンダーのサービスアカウント方式は、共有されたカレンダーが必ずしも一覧APIに
  // 出てこないことがあるため）。extraParamsは/admin/kb/test-connection/calendar同様、
  // namespace等を追加送信したい場合に使う。
  function wireResourcePicker(loadBtnId, selectId, targetInputId, endpoint, mapItem, extraParams) {
    $(loadBtnId).addEventListener("click", async () => {
      const select = $(selectId);
      select.innerHTML = '<option value="">読み込み中…</option>';
      try {
        const data = await api(endpoint, extraParams ? extraParams() : {});
        const items = mapItem(data);
        select.innerHTML = "";
        if (items.length === 0) {
          select.innerHTML = '<option value="">候補が見つかりませんでした（手入力してください）</option>';
          return;
        }
        const placeholder = document.createElement("option");
        placeholder.value = ""; placeholder.textContent = "候補を選択（" + items.length + "件）";
        select.appendChild(placeholder);
        items.forEach((it) => {
          const opt = document.createElement("option");
          opt.value = it.value; opt.textContent = it.label;
          select.appendChild(opt);
        });
      } catch (e) {
        select.innerHTML = '<option value="">取得に失敗しました（手入力してください）</option>';
        showToast("候補の取得に失敗しました: " + e.message, "error");
      }
    });
    $(selectId).addEventListener("change", () => {
      const v = $(selectId).value;
      if (v) $(targetInputId).value = v;
    });
  }
  wireResourcePicker("jiraLoadProjectsBtn", "jiraProjectPicker", "jiraProjectKey", "/admin/jira/list-projects",
    (data) => data.projects.map((p) => ({ value: p.key, label: p.key + " - " + p.name })));
  wireResourcePicker("backlogLoadProjectsBtn", "backlogProjectPicker", "backlogProjectId", "/admin/backlog/list-projects",
    (data) => data.projects.map((p) => ({ value: p.key, label: p.key + " - " + p.name })));
  wireResourcePicker("calendarLoadListBtn", "calendarPicker", "calendarId", "/admin/calendar/list-calendars",
    (data) => data.calendars.map((c) => ({ value: c.id, label: c.summary + " (" + c.id + ")" })));

  $("jiraSetSourceBtn").addEventListener("click", async () => {
    try {
      await api("/admin/kb/set-source", {
        namespace: $("jiraNamespace").value.trim(),
        jiraProjectKey: $("jiraProjectKey").value.trim() || undefined,
        jiraExtraJql: $("jiraExtraJql").value.trim() || undefined,
        autoJira: $("jiraAuto").checked,
      });
      showToast("同期元を設定しました", "success");
    } catch (e) { showToast("設定に失敗しました: " + e.message, "error"); }
  });
  wireClearSourceBtn("jiraClearBtn", "jiraNamespace", "jiraProjectKey", "clearJira");
  wireTestConnectionBtn("jiraTestConnectionBtn", "jiraSyncProgress", "/admin/kb/test-connection/jira");
  let lastJiraOpId = null;
  const jiraOpts = { namespaceId: "jiraNamespace", progressId: "jiraSyncProgress", retryBtnId: "jiraRetryFailedBtn", previewEndpoint: "/admin/sync/jira/preview", endpoint: "/admin/sync/jira", retryEndpoint: "/admin/sync/jira/retry-failed", batchSize: 10 };
  $("jiraSyncBtn").addEventListener("click", async () => { lastJiraOpId = await runIntegrationSync(jiraOpts); });
  $("jiraRetryFailedBtn").addEventListener("click", () => runIntegrationRetry(jiraOpts, lastJiraOpId));

  $("backlogSetSourceBtn").addEventListener("click", async () => {
    try {
      await api("/admin/kb/set-source", {
        namespace: $("backlogNamespace").value.trim(),
        backlogProjectId: $("backlogProjectId").value.trim() || undefined,
        backlogKeywordFilter: $("backlogKeywordFilter").value.trim() || undefined,
        autoBacklog: $("backlogAuto").checked,
      });
      showToast("同期元を設定しました", "success");
    } catch (e) { showToast("設定に失敗しました: " + e.message, "error"); }
  });
  wireClearSourceBtn("backlogClearBtn", "backlogNamespace", "backlogProjectId", "clearBacklog");
  wireTestConnectionBtn("backlogTestConnectionBtn", "backlogSyncProgress", "/admin/kb/test-connection/backlog");
  let lastBacklogOpId = null;
  const backlogOpts = { namespaceId: "backlogNamespace", progressId: "backlogSyncProgress", retryBtnId: "backlogRetryFailedBtn", previewEndpoint: "/admin/sync/backlog/preview", endpoint: "/admin/sync/backlog", retryEndpoint: "/admin/sync/backlog/retry-failed", batchSize: 10 };
  $("backlogSyncBtn").addEventListener("click", async () => { lastBacklogOpId = await runIntegrationSync(backlogOpts); });
  $("backlogRetryFailedBtn").addEventListener("click", () => runIntegrationRetry(backlogOpts, lastBacklogOpId));

  $("calendarSetSourceBtn").addEventListener("click", async () => {
    try {
      await api("/admin/kb/set-source", {
        namespace: $("calendarNamespace").value.trim(),
        calendarId: $("calendarId").value.trim() || undefined,
        autoCalendar: $("calendarAuto").checked,
      });
      showToast("同期元を設定しました", "success");
    } catch (e) { showToast("設定に失敗しました: " + e.message, "error"); }
  });
  wireClearSourceBtn("calendarClearBtn", "calendarNamespace", "calendarId", "clearCalendar");
  wireTestConnectionBtn("calendarTestConnectionBtn", "calendarSyncProgress", "/admin/kb/test-connection/calendar", () => ({ namespace: $("calendarNamespace").value.trim() }));
  let lastCalendarOpId = null;
  const calendarOpts = { namespaceId: "calendarNamespace", progressId: "calendarSyncProgress", retryBtnId: "calendarRetryFailedBtn", previewEndpoint: "/admin/sync/calendar/preview", endpoint: "/admin/sync/calendar", retryEndpoint: "/admin/sync/calendar/retry-failed", batchSize: 10 };
  $("calendarSyncBtn").addEventListener("click", async () => { lastCalendarOpId = await runIntegrationSync(calendarOpts); });
  $("calendarRetryFailedBtn").addEventListener("click", () => runIntegrationRetry(calendarOpts, lastCalendarOpId));

  wireResourcePicker("gmailLoadLabelsBtn", "gmailPicker", "gmailQuery", "/admin/gmail/list-labels",
    (data) => data.labels.map((l) => ({ value: l.query, label: l.summary + " (" + l.query + ")" })));
  $("gmailSetSourceBtn").addEventListener("click", async () => {
    try {
      await api("/admin/kb/set-source", {
        namespace: $("gmailNamespace").value.trim(),
        gmailQuery: $("gmailQuery").value.trim() || undefined,
      });
      showToast("同期元を設定しました", "success");
    } catch (e) { showToast("設定に失敗しました: " + e.message, "error"); }
  });
  wireClearSourceBtn("gmailClearBtn", "gmailNamespace", "gmailQuery", "clearGmail");
  wireTestConnectionBtn("gmailTestConnectionBtn", "gmailSyncProgress", "/admin/kb/test-connection/gmail", () => ({ namespace: $("gmailNamespace").value.trim() }));
  let lastGmailOpId = null;
  const gmailOpts = { namespaceId: "gmailNamespace", progressId: "gmailSyncProgress", retryBtnId: "gmailRetryFailedBtn", previewEndpoint: "/admin/sync/gmail/preview", endpoint: "/admin/sync/gmail", retryEndpoint: "/admin/sync/gmail/retry-failed", batchSize: 10 };
  $("gmailSyncBtn").addEventListener("click", async () => { lastGmailOpId = await runIntegrationSync(gmailOpts); });
  $("gmailRetryFailedBtn").addEventListener("click", () => runIntegrationRetry(gmailOpts, lastGmailOpId));

  wireTestConnectionBtn("mapsTestConnectionBtn", "mapsTestConnectionResult", "/admin/kb/test-connection/maps");

  $("mapsImportBtn").addEventListener("click", async () => {
    const namespace = $("mapsNamespace").value.trim();
    const query = $("mapsQuery").value.trim();
    if (!namespace || !query) { $("mapsImportResult").textContent = "namespaceと場所名・住所を入力してください"; return; }
    $("mapsImportResult").textContent = "検索中…";
    try {
      const data = await api("/admin/kb/import-place", { namespace, query });
      $("mapsImportResult").textContent = "登録しました: " + data.title + "（" + data.chunks + "チャンク）";
      loadKbOverview();
    } catch (e) {
      $("mapsImportResult").textContent = "エラー: " + e.message;
    }
  });

  // ---------- Googleマップ 複数件一括登録（2026-09-19追加、qaCsvImportBtnと同じ方式） ----------
  $("mapsCsvImportBtn").addEventListener("click", async () => {
    const namespace = $("mapsCsvNamespace").value.trim();
    const queriesText = $("mapsCsvText").value;
    if (!namespace || !queriesText.trim()) { $("mapsCsvProgress").textContent = "namespaceと場所のリストを入力してください"; return; }
    const progressEl = $("mapsCsvProgress");
    let opId = null, startIndex = 0, totalDocs = 0, totalChunks = 0, errorCount = 0;
    progressEl.textContent = "登録中…";
    try {
      while (true) {
        const body = { namespace, queriesText, startIndex, batchSize: 5 };
        if (opId) body.opId = opId;
        const data = await api("/admin/kb/import-places-csv", body);
        opId = data.opId;
        totalDocs += data.documents;
        totalChunks += data.chunks;
        (data.results || []).forEach((r) => { if (r.status === "error") errorCount++; });
        progressEl.textContent = "進捗: " + data.processedRange[1] + "/" + data.totalQueries + "（累計 " + totalDocs + "件・" + totalChunks + "チャンク）";
        if (data.nextIndex === null || data.nextIndex === undefined) break;
        startIndex = data.nextIndex;
      }
      const failNote = errorCount > 0 ? "（失敗 " + errorCount + "件）" : "";
      progressEl.textContent = "完了: " + totalDocs + "件・" + totalChunks + "チャンク登録" + failNote;
      loadKbHistory(); loadKbOverview();
    } catch (e) {
      progressEl.textContent = "エラー: " + e.message;
    }
  });

  $("integrationsTestAlertBtn").addEventListener("click", async () => {
    $("integrationsTestAlertResult").textContent = "送信中…";
    try {
      const data = await api("/admin/health/test-alert", {});
      $("integrationsTestAlertResult").textContent = "Slack: " + data.results.slack + " / Gmail: " + data.results.gmail;
    } catch (e) {
      $("integrationsTestAlertResult").textContent = "エラー: " + e.message;
    }
  });

  // ---------- OAuthクリック接続化（Jira/Backlog/Googleカレンダー/Slack、2026-09-22追加） ----------
  // OAuth開始エンドポイントはブラウザの直接ナビゲーション（別タブ扱いにはせず、そのまま
  // 遷移してコールバック後に自動で戻ってくる）で叩く必要があり、fetch()のような
  // Authorizationヘッダー付き呼び出しができない。そのため、既にlocalStorageに保存済みの
  // APIキーをこの一回だけクエリパラメータとして渡す（oauthConnections.ts参照）。
  // ---------- 連携の統制（2026-10-09追加）：同期前のプレビュー・同期先の許可リスト・自動同期のオプトイン・自分用の連携 ----------
  const NL = String.fromCharCode(10);
  let overviewCache = null;

  // 同期するとどの項目が登録されるかの一覧（書き込みはしない）。結果は進捗欄に出し、データを返す。
  async function previewSync(previewEndpoint, namespace, progressEl) {
    progressEl.textContent = "プレビューを取得中…";
    const data = await api(previewEndpoint, { namespace });
    const lines = data.items.map((i) => "・" + i.title + (i.detail ? "（" + i.detail + "）" : ""));
    const more = data.truncated ? NL + "…ほか " + (data.total - data.items.length) + "件" : "";
    progressEl.textContent = "プレビュー: " + data.total + "件が「" + namespace + "」に登録されます" + (data.personal ? "（自分専用）" : "")
      + (data.note ? NL + data.note : "") + (lines.length ? NL + lines.join(NL) : "") + more + NL + "（まだ何も登録していません）";
    return data;
  }

  // 同期の前にプレビューを出し、確認が取れたときだけtrueを返す。
  async function confirmAfterPreview(previewEndpoint, namespace, progressEl) {
    const data = await previewSync(previewEndpoint, namespace, progressEl);
    if (data.total === 0) { progressEl.textContent += NL + "登録する項目がありません。"; return false; }
    const head = data.items.slice(0, 5).map((i) => "・" + i.title).join(NL);
    const ok = confirm(data.total + "件を「" + namespace + "」に登録します。よろしいですか？" + NL + NL + head + (data.total > 5 ? NL + "…ほか " + (data.total - 5) + "件" : ""));
    if (!ok) progressEl.textContent += NL + "（キャンセルしました）";
    return ok;
  }

  function wirePreviewBtn(btnId, namespaceId, progressId, endpoint) {
    $(btnId).addEventListener("click", async () => {
      const namespace = $(namespaceId).value.trim();
      if (!namespace) { showToast("namespaceを入力してください", "error"); return; }
      try { await previewSync(endpoint, namespace, $(progressId)); }
      catch (e) { $(progressId).textContent = "エラー: " + e.message; }
    });
  }
  wirePreviewBtn("jiraPreviewBtn", "jiraNamespace", "jiraSyncProgress", "/admin/sync/jira/preview");
  wirePreviewBtn("backlogPreviewBtn", "backlogNamespace", "backlogSyncProgress", "/admin/sync/backlog/preview");
  wirePreviewBtn("calendarPreviewBtn", "calendarNamespace", "calendarSyncProgress", "/admin/sync/calendar/preview");
  wirePreviewBtn("gmailPreviewBtn", "gmailNamespace", "gmailSyncProgress", "/admin/sync/gmail/preview");
  wirePreviewBtn("kbPreviewNotionBtn", "kbNamespace", "kbSyncProgress", "/admin/sync/notion/preview");
  wirePreviewBtn("kbPreviewDriveBtn", "kbNamespace", "kbSyncProgress", "/admin/sync/drive/preview");

  // namespaceを入力（変更）したとき、そのnamespaceの自動同期の設定をチェックに反映する。
  function wireAutoCheckbox(namespaceId, boxId, key) {
    $(namespaceId).addEventListener("change", () => {
      const namespace = $(namespaceId).value.trim();
      const row = (overviewCache || []).find((n) => n.namespace === namespace);
      $(boxId).checked = !!(row && row.autoSync && row.autoSync.includes(key));
    });
  }
  wireAutoCheckbox("jiraNamespace", "jiraAuto", "jira");
  wireAutoCheckbox("backlogNamespace", "backlogAuto", "backlog");
  wireAutoCheckbox("calendarNamespace", "calendarAuto", "calendar");

  // ステージング: 受け皿の内容を確認して、本番へ移す・破棄する
  async function loadStaging() {
    const list = $("stagingList");
    if (!list) return;
    try {
      const [data, ns] = await Promise.all([api("/admin/staging/list", {}), kbLoadNamespaces()]);
      list.innerHTML = "";
      if (data.pairs.length === 0) list.appendChild(mk("li", "conn-empty", "ステージングの組はまだありません。"));
      data.pairs.forEach((pair) => {
        const li = mk("li", "conn-row");
        li.appendChild(mk("strong", "", pair.staging));
        li.appendChild(mk("span", "conn-desc", "→"));
        li.appendChild(mk("strong", "", pair.target));
        li.appendChild(mk("span", "chip" + (pair.pending > 0 ? " ok" : ""), "確認待ち " + pair.pending + "件"));
        const open = mk("button", "btn primary", "確認する…");
        open.type = "button";
        open.addEventListener("click", () => openStagingModal(pair));
        li.appendChild(open);
        if (currentUserRole === "admin") {
          const remove = mk("button", "btn danger", "解除");
          remove.type = "button";
          remove.addEventListener("click", async () => {
            if (!confirm("この組を解除しますか？（受け皿のドキュメントはそのまま残ります）")) return;
            try { await api("/admin/staging/remove", { staging: pair.staging }); loadStaging(); }
            catch (e) { showToast("失敗しました: " + e.message, "error"); }
          });
          li.appendChild(remove);
        }
        list.appendChild(li);
      });
      const shared = ns.filter((id) => id.indexOf("shared:") === 0);
      [$("stagingFrom"), $("stagingTo")].forEach((select) => {
        select.innerHTML = "";
        shared.forEach((id) => { const o = document.createElement("option"); o.value = id; o.textContent = id; select.appendChild(o); });
      });
    } catch (e) {
      list.innerHTML = "";
      list.appendChild(mk("li", "conn-empty", "取得に失敗しました: " + e.message));
    }
  }
  $("stagingSetBtn").addEventListener("click", async () => {
    try {
      const r = await api("/admin/staging/set", { staging: $("stagingFrom").value, target: $("stagingTo").value });
      showToast(r.targetAllowed ? "登録しました。ただし本番側がまだ連携の許可リストに入っています（外すと、連携は受け皿にだけ書けます）" : "登録しました", r.targetAllowed ? "error" : "success");
      loadStaging();
      loadSyncTargets();
    } catch (e) { showToast("登録に失敗しました: " + e.message, "error"); }
  });

  async function openStagingModal(pair) {
    const modal = openModal({ title: "ステージングの確認", subtitle: pair.staging + " → " + pair.target, wide: true, onClose: () => { loadStaging(); loadKbOverview(); } });
    let data;
    try { data = await api("/admin/staging/docs", { staging: pair.staging }); }
    catch (e) { modal.body.appendChild(mk("p", "modal-error", "読み込みに失敗しました: " + e.message)); modal.footer.appendChild(modalButton("閉じる", "", () => modal.close())); return; }
    if (data.documents.length === 0) modal.body.appendChild(mk("p", "modal-note", "確認待ちのドキュメントはありません。"));
    const boxes = [];
    data.documents.forEach((doc) => {
      const block = mk("div", "mine-block");
      const label = mk("label", "inline-check");
      const box = mk("input");
      box.type = "checkbox";
      label.appendChild(box);
      label.appendChild(mk("strong", "", doc.file));
      if (doc.source) label.appendChild(mk("span", "chip", doc.source));
      if (doc.updatedAt) label.appendChild(mk("span", "conn-desc", new Date(doc.updatedAt * 1000).toLocaleString()));
      block.appendChild(label);
      const excerpt = mk("pre", "drawer-excerpt");
      excerpt.textContent = doc.excerpt || "（本文の抜粋はありません）";
      block.appendChild(excerpt);
      modal.body.appendChild(block);
      boxes.push([doc.file, box]);
    });
    const selected = () => boxes.filter((b) => b[1].checked).map((b) => b[0]);
    modal.footer.appendChild(modalButton("閉じる", "", () => modal.close()));
    modal.footer.appendChild(modalButton("選んだものを破棄", "danger", async () => {
      const files = selected();
      if (files.length === 0) { showToast("ドキュメントを選んでください", "error"); return; }
      if (!confirm(files.length + "件を破棄します（受け皿から削除されます）。よろしいですか？")) return;
      let failed = 0;
      for (const file of files) {
        try { await api("/admin/kb/delete-document", { namespace: pair.staging, file }); } catch { failed++; }
      }
      showToast(failed ? "破棄できなかったものがあります（" + failed + "件）" : "破棄しました", failed ? "error" : "success");
      modal.close();
    }));
    modal.footer.appendChild(modalButton("選んだものを本番へ移す", "primary", async () => {
      const files = selected();
      if (files.length === 0) { showToast("ドキュメントを選んでください", "error"); return; }
      if (!confirm(files.length + "件を「" + pair.target + "」へ移します。よろしいですか？")) return;
      try {
        const r = await api("/admin/staging/promote", { staging: pair.staging, files });
        const failed = r.results.filter((x) => x.status === "error");
        showToast(failed.length ? "移せなかったものがあります（" + failed.length + "件: " + failed[0].error + "）" : r.results.length + "件を本番へ移しました", failed.length ? "error" : "success");
        modal.close();
      } catch (e) { showToast("移動に失敗しました: " + e.message, "error"); }
    }));
  }

  // 連携の同期先（許可リスト）
  async function loadSyncTargets() {
    const list = $("syncTargetList");
    if (!list) return;
    try {
      const data = await api("/admin/sync-targets/list", {});
      list.innerHTML = "";
      if (data.allowed.length === 0) list.appendChild(mk("li", "conn-empty", "許可されたnamespaceはまだありません。連携の同期は、管理者が追加するまで共有namespaceへは書き込めません。"));
      data.allowed.forEach((row) => {
        const li = mk("li", "conn-row");
        li.appendChild(mk("strong", "", row.namespace_id));
        if (currentUserRole === "admin") {
          const remove = mk("button", "btn danger", "外す");
          remove.type = "button";
          remove.addEventListener("click", async () => {
            if (!confirm(row.namespace_id + "を許可リストから外しますか？（このnamespaceの自動同期もオフに戻ります）")) return;
            try { await api("/admin/sync-targets/remove", { namespace: row.namespace_id }); showToast("外しました", "success"); loadSyncTargets(); }
            catch (e) { showToast("失敗しました: " + e.message, "error"); }
          });
          li.appendChild(remove);
        }
        list.appendChild(li);
      });
      const select = $("syncTargetSelect");
      select.innerHTML = "";
      data.candidates.forEach((id) => { const opt = document.createElement("option"); opt.value = id; opt.textContent = id; select.appendChild(opt); });
    } catch (e) {
      list.innerHTML = "";
      list.appendChild(mk("li", "conn-empty", "取得に失敗しました: " + e.message));
    }
  }
  $("syncTargetAddBtn").addEventListener("click", async () => {
    const namespace = $("syncTargetSelect").value;
    if (!namespace) { showToast("追加できるnamespaceがありません", "error"); return; }
    try { await api("/admin/sync-targets/add", { namespace }); showToast("許可しました", "success"); loadSyncTargets(); }
    catch (e) { showToast("失敗しました: " + e.message, "error"); }
  });

  // ---- 定期の再クロール ----
  async function loadCrawlSchedules() {
    const list = $("crawlSchedulesList");
    if (!list) return;
    try {
      const [data, ns] = await Promise.all([api("/admin/crawl-schedules/list", {}), kbLoadNamespaces()]);
      const select = $("schedNamespace");
      const wanted = select.value;
      select.innerHTML = "";
      ns.forEach((id) => { const o = document.createElement("option"); o.value = id; o.textContent = namespaceLabel(id) === "個人用（自分専用）" ? id + "（自分専用）" : id; select.appendChild(o); });
      if (ns.includes(wanted)) select.value = wanted;
      list.innerHTML = "";
      if (data.schedules.length === 0) list.appendChild(mk("li", "conn-empty", "定期の再クロールはまだありません。"));
      data.schedules.forEach((s) => {
        const li = mk("li", "conn-row");
        li.appendChild(mk("strong", "", s.url));
        li.appendChild(mk("span", "chip", s.namespace));
        li.appendChild(mk("span", "chip", s.frequency === "daily" ? "毎日" : "毎週"));
        li.appendChild(mk("span", "conn-desc", "リンク" + s.depth + "階層・最大" + s.maxPages + "ページ・" + (s.running ? "実行中（続きを進めています）" : s.lastRunAt ? "最終 " + new Date(s.lastRunAt * 1000).toLocaleString() : "未実行")));
        const label = mk("label", "inline-check");
        const box = mk("input");
        box.type = "checkbox";
        box.checked = s.enabled;
        box.addEventListener("change", async () => {
          try {
            await api("/admin/crawl-schedules/save", { id: s.id, namespace: s.namespace, url: s.url, depth: s.depth, maxPages: s.maxPages, pathPrefix: s.pathPrefix, excludePatterns: s.excludePatterns, frequency: s.frequency, enabled: box.checked });
            showToast(box.checked ? "有効にしました" : "無効にしました", "success");
          } catch (e) { box.checked = !box.checked; showToast("失敗しました: " + e.message, "error"); }
        });
        label.appendChild(box);
        label.appendChild(document.createTextNode(" 有効"));
        const del = mk("button", "btn danger", "削除");
        del.type = "button";
        del.addEventListener("click", async () => {
          if (!confirm("このスケジュールを削除しますか？（登録済みのページは残ります）")) return;
          try { await api("/admin/crawl-schedules/delete", { id: s.id }); loadCrawlSchedules(); }
          catch (e) { showToast("削除に失敗しました: " + e.message, "error"); }
        });
        li.appendChild(label);
        li.appendChild(del);
        list.appendChild(li);
      });
    } catch (e) {
      list.innerHTML = "";
      list.appendChild(mk("li", "conn-empty", "取得に失敗しました: " + e.message));
    }
  }
  $("crawlSchedulesRefresh").addEventListener("click", loadCrawlSchedules);
  $("schedAddBtn").addEventListener("click", async () => {
    try {
      await api("/admin/crawl-schedules/save", {
        namespace: $("schedNamespace").value, url: $("schedUrl").value.trim(), frequency: $("schedFrequency").value,
        depth: Number($("schedDepth").value), maxPages: Number($("schedMaxPages").value), enabled: false,
      });
      $("schedUrl").value = "";
      showToast("追加しました。「有効」にすると動き始めます", "success");
      loadCrawlSchedules();
    } catch (e) { showToast("追加に失敗しました: " + e.message, "error"); }
  });

  // ---- 中断したクロールの一覧と再開 ----
  async function loadCrawlJobs() {
    const card = $("crawlJobsCard");
    if (!card) return;
    try {
      const data = await api("/admin/kb/crawl-jobs", {});
      const list = $("crawlJobsList");
      list.innerHTML = "";
      card.style.display = data.jobs.length > 0 ? "" : "none";
      data.jobs.forEach((job) => {
        const li = mk("li", "conn-row");
        li.appendChild(mk("strong", "", job.origin));
        li.appendChild(mk("span", "chip", job.namespace));
        li.appendChild(mk("span", "conn-desc", job.processedCount + "/" + job.maxPages + "ページ処理済み・残り" + job.queued + "件・" + new Date(job.updatedAt * 1000).toLocaleString()));
        const resume = mk("button", "btn primary", "続きから再開");
        resume.type = "button";
        resume.addEventListener("click", async () => {
          const progress = $("crawlJobsProgress");
          resume.disabled = true;
          try {
            const r = await runCrawlLoop({ opId: job.opId, namespace: job.namespace, options: { maxPages: job.maxPages }, onProgress: (text) => { progress.textContent = text; } });
            progress.textContent = "完了: " + r.processed + "ページ処理・" + r.chunks + "チャンク登録" + (r.unchanged ? "・変更なし" + r.unchanged + "件" : "") + (r.errors ? "・" + r.errors + "件エラー" : "");
            showToast("クロールが完了しました（" + r.chunks + "チャンク登録）", r.errors ? "error" : "success");
          } catch (e) {
            progress.textContent = "エラー: " + e.message;
            showToast("クロールの再開に失敗しました: " + e.message, "error");
          }
          resume.disabled = false;
          loadCrawlJobs();
          loadKbOverview();
        });
        const discard = mk("button", "btn danger", "破棄");
        discard.type = "button";
        discard.addEventListener("click", async () => {
          if (!confirm("このクロールの続きを破棄しますか？（登録済みのページは残ります）")) return;
          try { await api("/admin/kb/crawl-jobs/discard", { opId: job.opId }); loadCrawlJobs(); }
          catch (e) { showToast("破棄に失敗しました: " + e.message, "error"); }
        });
        li.appendChild(resume);
        li.appendChild(discard);
        list.appendChild(li);
      });
    } catch {
      card.style.display = "none";
    }
  }
  $("crawlJobsRefresh").addEventListener("click", loadCrawlJobs);

  // ---- 自分用の連携（ユーザーごとの接続）----
  const MINE_SERVICES = [
    { key: "gmail", service: "gmail", name: "Gmail", note: "検索式に合うメールの件名・差出人・日時・本文だけを、自分専用のナレッジに取り込みます（添付は取り込みません）。",
      field: { label: "検索式", ph: "例: label:project-x newer_than:30d", setKey: "gmailQuery", clearKey: "clearGmail", srcKey: "gmail_query" },
      sync: "/admin/sync/gmail", batch: 10 },
    { key: "google_drive", service: "google_drive", name: "Google Drive", note: "指定したフォルダ内のファイルを、自分専用のナレッジに取り込みます。",
      field: { label: "フォルダID", ph: "DriveのフォルダURL末尾のID", setKey: "driveFolderId", clearKey: "clearDrive", srcKey: "drive_folder_id" },
      sync: "/admin/sync/drive", batch: 1 },
    { key: "google_calendar", service: "google_calendar", name: "Google カレンダー", note: "予定（過去7日〜未来90日）を、自分専用のナレッジに取り込みます。",
      field: { label: "カレンダーID", ph: "例: you@example.com", setKey: "calendarId", clearKey: "clearCalendar", srcKey: "calendar_id" },
      auto: { setKey: "autoCalendar", srcKey: "auto_calendar" }, sync: "/admin/sync/calendar", batch: 10 },
    { key: "jira", service: "jira", name: "Jira", note: "プロジェクトの課題を、自分専用のナレッジに取り込みます。",
      field: { label: "プロジェクトキー", ph: "例: PROJ", setKey: "jiraProjectKey", clearKey: "clearJira", srcKey: "jira_project_key" },
      auto: { setKey: "autoJira", srcKey: "auto_jira" }, sync: "/admin/sync/jira", batch: 10 },
    { key: "backlog", service: "backlog", name: "Backlog", note: "プロジェクトの課題を、自分専用のナレッジに取り込みます。", needsSpace: true,
      field: { label: "プロジェクトキー/ID", ph: "例: PROJ", setKey: "backlogProjectId", clearKey: "clearBacklog", srcKey: "backlog_project_id" },
      auto: { setKey: "autoBacklog", srcKey: "auto_backlog" }, sync: "/admin/sync/backlog", batch: 10 },
  ];

  function renderMineService(def, info, namespace, source) {
    const block = mk("div", "mine-block");
    const conn = (info.connections || {})[def.service] || { connected: false };
    const title = mk("h4", "", def.name);
    const badge = mk("span", conn.connected ? "badge ok" : "badge", conn.connected ? "接続済み" + (conn.label ? "（" + conn.label + "）" : "") : "未接続");
    title.appendChild(badge);
    block.appendChild(title);
    block.appendChild(mk("p", "modal-note", def.note));

    const actions = mk("div", "mine-actions");
    let spaceInput = null;
    if (def.needsSpace) {
      spaceInput = mk("input");
      spaceInput.type = "text";
      spaceInput.placeholder = "スペースURL（例: yourspace.backlog.com）";
      actions.appendChild(spaceInput);
    }
    const connectBtn = modalButton(conn.connected ? "再接続" : "自分のアカウントで接続", "primary", () => {
      const params = { owner: "me" };
      if (def.needsSpace) {
        const space = spaceInput.value.trim();
        if (!space) { showToast("スペースURLを入力してください", "error"); return; }
        params.space = space;
      }
      startOAuthConnect(def.service, params);
    });
    const disconnectBtn = modalButton("接続を解除", "danger", async () => {
      if (!confirm(def.name + "との自分用の接続を解除しますか？")) return;
      try {
        await api("/admin/oauth/" + def.service + "/disconnect", { mine: true });
        showToast("解除しました", "success");
        badge.className = "badge";
        badge.textContent = "未接続";
        disconnectBtn.style.display = "none";
      } catch (e) { showToast("解除に失敗しました: " + e.message, "error"); }
    });
    if (!conn.connected) disconnectBtn.style.display = "none";
    actions.appendChild(connectBtn);
    actions.appendChild(disconnectBtn);
    block.appendChild(actions);

    const row = mk("div", "field-row");
    row.appendChild(mk("label", "", def.field.label));
    const input = mk("input");
    input.type = "text";
    input.placeholder = def.field.ph;
    input.value = source[def.field.srcKey] || "";
    row.appendChild(input);
    block.appendChild(row);

    let autoBox = null;
    if (def.auto) {
      const label = mk("label", "inline-check");
      autoBox = mk("input");
      autoBox.type = "checkbox";
      autoBox.checked = Number(source[def.auto.srcKey] || 0) === 1;
      label.appendChild(autoBox);
      label.appendChild(document.createTextNode(" 毎日自動で同期する（既定はオフ）"));
      block.appendChild(label);
    }

    const progress = mk("div", "mine-progress");
    progress.id = "mineProgress_" + def.key;
    const buttons = mk("div", "mine-actions");
    buttons.appendChild(modalButton("設定を保存", "", async () => {
      const body = { namespace };
      const value = input.value.trim();
      if (value) body[def.field.setKey] = value; else body[def.field.clearKey] = true;
      if (autoBox) body[def.auto.setKey] = autoBox.checked;
      try { await api("/admin/kb/set-source", body); showToast("保存しました", "success"); }
      catch (e) { showToast("保存に失敗しました: " + e.message, "error"); }
    }));
    buttons.appendChild(modalButton("プレビュー", "", async () => {
      try { await previewSync(def.sync + "/preview", namespace, progress); }
      catch (e) { progress.textContent = "エラー: " + e.message; }
    }));
    buttons.appendChild(modalButton("同期を実行", "primary", () => {
      runIntegrationSync({ namespaceId: "mineNamespace", progressId: progress.id, retryBtnId: null, previewEndpoint: def.sync + "/preview", endpoint: def.sync, batchSize: def.batch });
    }));
    block.appendChild(buttons);
    block.appendChild(progress);
    return block;
  }

  async function openMyConnectionsModal() {
    const modal = openModal({ title: "自分用の連携", subtitle: "自分のアカウントだけで接続し、自分専用のナレッジに取り込みます（他の人からは検索できません）", wide: true });
    let info;
    try {
      info = await api("/me/connections", {});
    } catch (e) {
      modal.body.appendChild(mk("p", "modal-error", "読み込みに失敗しました: " + e.message));
      modal.footer.appendChild(modalButton("閉じる", "", () => modal.close()));
      return;
    }
    const namespace = info.personalNamespace;
    const hidden = mk("input");
    hidden.type = "hidden";
    hidden.id = "mineNamespace";
    hidden.value = namespace;
    modal.body.appendChild(hidden);
    modal.body.appendChild(mk("p", "modal-note", "ここでの接続は、あなた専用です。取り込んだ内容は、あなたの個人用namespace（" + namespace + "）にだけ入り、共有の知識ベースには入りません。同期の前に、必ず登録される項目の一覧（プレビュー）を確認できます。"));
    MINE_SERVICES.forEach((def) => modal.body.appendChild(renderMineService(def, info, namespace, info.source || {})));

    const mcp = mk("div", "mine-block");
    mcp.appendChild(mk("h4", "", "公式MCPサーバー（自分のチャットで使う）"));
    mcp.appendChild(mk("p", "modal-note", "Notion・GitHub・Slack・Linearなどを自分のアカウントで接続すると、あなたのチャットだけでそのツール（読み取り専用）を使えます。"));
    mcp.appendChild(modalButton("公式MCPを管理…", "primary", () => { openSystemsModal(null, true); }));
    modal.body.appendChild(mcp);

    const slack = mk("div", "mine-block");
    slack.appendChild(mk("h4", "", "Slackから質問する"));
    slack.appendChild(mk("p", "modal-note", "Slackで「/rag 質問文」と入力すると、あなたの権限でこのシステムに質問できます（答えはあなたにだけ表示されます）。初回は、ここで連携コードを発行し、Slackで「/rag link コード」を実行してひもづけます。"));
    const slackStatus = mk("p", "modal-note", "確認中…");
    const slackCode = mk("p", "modal-note");
    slackCode.style.fontSize = "1.3rem";
    slackCode.style.letterSpacing = ".25em";
    slackCode.style.fontVariantNumeric = "tabular-nums";
    const slackButtons = mk("div", "mine-actions");
    slackButtons.appendChild(modalButton("連携コードを発行", "primary", async () => {
      try {
        const r = await api("/me/slack/link-code", {});
        slackCode.textContent = r.code;
        slackStatus.textContent = "Slackで「/rag link " + r.code + "」を実行してください（" + Math.floor(r.expiresInSec / 60) + "分以内・1回だけ使えます）。";
      } catch (e) { showToast("発行できませんでした: " + e.message, "error"); }
    }));
    slackButtons.appendChild(modalButton("Slackとのひもづけを解除", "danger", async () => {
      if (!confirm("このアカウントにひもづいたSlackユーザーをすべて解除しますか？")) return;
      try { await api("/me/slack/unlink", {}); slackStatus.textContent = "解除しました。"; slackCode.textContent = ""; }
      catch (e) { showToast("解除できませんでした: " + e.message, "error"); }
    }));
    slack.appendChild(slackStatus);
    slack.appendChild(slackCode);
    slack.appendChild(slackButtons);
    modal.body.appendChild(slack);
    api("/me/slack/status", {}).then((s) => {
      slackStatus.textContent = !s.configured ? "Slackからの質問は、まだ設定されていません（管理者が設定します）。" : s.linked > 0 ? "ひもづいているSlackユーザー: " + s.linked + "人" : "まだSlackとひもづいていません。";
    }).catch(() => { slackStatus.textContent = "状態を取得できませんでした。"; });

    const docs = mk("div", "mine-block");
    docs.appendChild(mk("h4", "", "取り込んだ自分用ナレッジ"));
    const docsList = mk("ul", "conn-list");
    const docsSort = document.createElement("select");
    docsSort.className = "sort-select";
    docsSort.setAttribute("aria-label", "並べ替え");
    [["name-asc", "名前順"], ["updated-desc", "更新が新しい順"], ["updated-asc", "更新が古い順"], ["kind-asc", "種類順"]].forEach(([value, label]) => {
      const option = mk("option", "", label);
      option.value = value;
      docsSort.appendChild(option);
    });
    docs.appendChild(docsSort);
    docs.appendChild(docsList);
    let docsItems = [];
    const renderDocs = () => {
      docsList.innerHTML = "";
      if (docsItems.length === 0) docsList.appendChild(mk("li", "conn-empty", "まだ取り込んでいません"));
      const parts = docsSort.value.split("-");
      sortItems(docsItems, KB_SORT_SPECS[parts[0]](), parts[1] === "desc" ? -1 : 1).forEach((item) => {
        const file = item.file;
        {
          const li = mk("li", "conn-row");
          li.appendChild(mk("span", "kb-name", file));
          const del = mk("button", "btn danger", "削除");
          del.type = "button";
          del.addEventListener("click", async () => {
            if (!confirm("「" + file + "」を削除しますか？")) return;
            try { await api("/admin/kb/delete-document", { namespace, file }); li.remove(); showToast("削除しました", "success"); }
            catch (e) { showToast("削除に失敗しました: " + e.message, "error"); }
          });
          li.appendChild(del);
          docsList.appendChild(li);
        }
      });
    };
    docsSort.addEventListener("change", renderDocs);
    docs.appendChild(modalButton("一覧を表示", "", async () => {
      docsList.innerHTML = "";
      try {
        const data = await api("/admin/kb/list-documents", { namespace });
        docsItems = data.documents || (data.files || []).map((file) => ({ file, source: null, updatedAt: null }));
        renderDocs();
      } catch (e) { docsList.appendChild(mk("li", "conn-empty", "取得に失敗しました: " + e.message)); }
    }));
    modal.body.appendChild(docs);
    modal.footer.appendChild(modalButton("閉じる", "", () => modal.close()));
  }
  $("myConnBtn").addEventListener("click", openMyConnectionsModal);

  // 開始のURLには、APIキーそのものではなく、60秒・1回だけ使えるトークンを付ける（履歴・ログ・Refererにキーを残さない）。
  async function startOAuthConnect(service, extraParams) {
    const key = (apiKeyEl.value || localStorage.getItem("ragPocApiKey") || "").trim();
    if (!key) { showToast("先にAPIキーを入力してください", "error"); return; }
    let token;
    try {
      token = (await api("/me/oauth-start-token", {})).token;
    } catch (e) {
      showToast("接続を始められませんでした: " + e.message, "error");
      return;
    }
    let url = "/admin/oauth/" + service + "/start?t=" + encodeURIComponent(token);
    if (extraParams) {
      for (const k in extraParams) url += "&" + k + "=" + encodeURIComponent(extraParams[k]);
    }
    window.location.href = url;
  }

  async function loadOAuthStatus() {
    const services = [
      { key: "jira", statusId: "jiraOAuthStatus", connectId: "jiraConnectBtn", disconnectId: "jiraDisconnectBtn" },
      { key: "backlog", statusId: "backlogOAuthStatus", connectId: "backlogConnectBtn", disconnectId: "backlogDisconnectBtn" },
      { key: "google_calendar", statusId: "calendarOAuthStatus", connectId: "calendarConnectBtn", disconnectId: "calendarDisconnectBtn" },
      { key: "google_drive", statusId: "driveOAuthStatus", connectId: "driveConnectBtn", disconnectId: "driveDisconnectBtn" },
      { key: "gmail", statusId: "gmailOAuthStatus", connectId: "gmailConnectBtn", disconnectId: "gmailDisconnectBtn" },
      { key: "slack", statusId: "slackOAuthStatus", connectId: "slackConnectBtn", disconnectId: "slackDisconnectBtn" },
    ];
    try {
      const data = await api("/admin/oauth/status", {});
      services.forEach((s) => {
        const info = data[s.key];
        const statusEl = $(s.statusId);
        const connectBtn = $(s.connectId);
        const disconnectBtn = $(s.disconnectId);
        if (!statusEl) return; // 念のためのnullガード（通常はどのロールでもDOM自体は常に存在する）
        if (info && info.connected) {
          statusEl.textContent = "接続済み" + (info.label ? "（" + info.label + "）" : "");
          statusEl.style.color = "#15846e";
          if (connectBtn) connectBtn.style.display = "none";
          if (disconnectBtn) disconnectBtn.style.display = "";
        } else {
          statusEl.textContent = "未接続";
          statusEl.style.color = "";
          if (connectBtn) connectBtn.style.display = "";
          if (disconnectBtn) disconnectBtn.style.display = "none";
        }
      });
    } catch (e) {
      services.forEach((s) => { if ($(s.statusId)) $(s.statusId).textContent = "確認に失敗しました: " + e.message; });
    }
  }

  $("jiraConnectBtn").addEventListener("click", () => startOAuthConnect("jira"));
  $("jiraDisconnectBtn").addEventListener("click", async () => {
    if (!confirm("Jiraとの接続を解除しますか？")) return;
    try { await api("/admin/oauth/jira/disconnect", {}); showToast("解除しました", "success"); loadOAuthStatus(); }
    catch (e) { showToast("解除に失敗しました: " + e.message, "error"); }
  });

  $("backlogConnectBtn").addEventListener("click", () => {
    const space = $("backlogSpaceInput").value.trim();
    if (!space) { showToast("スペースURLを入力してください", "error"); return; }
    startOAuthConnect("backlog", { space });
  });
  $("backlogDisconnectBtn").addEventListener("click", async () => {
    if (!confirm("Backlogとの接続を解除しますか？")) return;
    try { await api("/admin/oauth/backlog/disconnect", {}); showToast("解除しました", "success"); loadOAuthStatus(); }
    catch (e) { showToast("解除に失敗しました: " + e.message, "error"); }
  });

  $("calendarConnectBtn").addEventListener("click", () => startOAuthConnect("google_calendar"));
  $("calendarDisconnectBtn").addEventListener("click", async () => {
    if (!confirm("Googleカレンダーとの接続を解除しますか？")) return;
    try { await api("/admin/oauth/google_calendar/disconnect", {}); showToast("解除しました", "success"); loadOAuthStatus(); }
    catch (e) { showToast("解除に失敗しました: " + e.message, "error"); }
  });

  [["drive", "google_drive", "Google Drive"], ["gmail", "gmail", "Gmail"]].forEach(([prefix, service, name]) => {
    $(prefix + "ConnectBtn").addEventListener("click", () => startOAuthConnect(service));
    $(prefix + "DisconnectBtn").addEventListener("click", async () => {
      if (!confirm(name + "との接続を解除しますか？")) return;
      try { await api("/admin/oauth/" + service + "/disconnect", {}); showToast("解除しました", "success"); loadOAuthStatus(); }
      catch (e) { showToast("解除に失敗しました: " + e.message, "error"); }
    });
  });

  $("slackConnectBtn").addEventListener("click", () => startOAuthConnect("slack"));
  $("slackDisconnectBtn").addEventListener("click", async () => {
    if (!confirm("Slackとの接続を解除しますか？")) return;
    try { await api("/admin/oauth/slack/disconnect", {}); showToast("解除しました", "success"); loadOAuthStatus(); }
    catch (e) { showToast("解除に失敗しました: " + e.message, "error"); }
  });

  // バッジ: 直近7日の同期の失敗件数を、管理タブとナレッジ登録の左メニューに小さな丸で出す。
  function setCountBadge(host, count, label) {
    if (!host) return;
    const old = host.querySelector(".count-badge");
    if (old) old.remove();
    if (count <= 0) return;
    const badge = document.createElement("span");
    badge.className = "count-badge";
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.title = label;
    host.appendChild(badge);
  }
  function applyKbErrorBadge(entries) {
    const since = Math.floor(Date.now() / 1000) - 7 * 86400;
    const failed = entries.filter((e) => e.status === "error" && e.created_at >= since).length;
    const label = "直近7日の同期の失敗 " + failed + "件（同期履歴で確認できます）";
    setCountBadge(document.querySelector('nav.tabs button[data-tab="admin"]'), failed, label);
    setCountBadge(document.querySelector('.admin-subnav button[data-subtab="knowledge"]'), failed, label);
  }
  async function loadKbErrorBadge() {
    if (currentUserRole !== "admin" && currentUserRole !== "editor") return;
    try {
      const data = await api("/admin/kb/history", { limit: 50 });
      applyKbErrorBadge(data.entries);
    } catch { /* バッジは補助表示なので失敗しても何もしない */ }
  }

  async function loadKbHistory() {
    const tbody = $("kbHistoryTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=8>読み込み中…</td></tr>";
    try {
      const data = await api("/admin/kb/history", { limit: 100 });
      applyKbErrorBadge(data.entries);
      kbHistoryEntries = data.entries;
      renderKbHistory();
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan=8>取得に失敗しました: ' + esc(e.message) + '</td></tr>';
    }
  }
  // 実行者・状態での絞り込み（読み込み済みの履歴の中で行う）
  let kbHistoryEntries = [];
  function renderKbHistory() {
    const tbody = $("kbHistoryTable").querySelector("tbody");
    const actorSel = $("kbHistoryActor");
    const actors = Array.from(new Set(kbHistoryEntries.map((e) => e.actor))).sort();
    const wantedActor = actorSel.value;
    actorSel.innerHTML = "";
    const all = document.createElement("option");
    all.value = "";
    all.textContent = "実行者: すべて";
    actorSel.appendChild(all);
    actors.forEach((a) => { const o = document.createElement("option"); o.value = a; o.textContent = a; actorSel.appendChild(o); });
    actorSel.value = actors.includes(wantedActor) ? wantedActor : "";
    const wantedStatus = $("kbHistoryStatus").value;
    tbody.innerHTML = "";
    kbHistoryEntries.filter((e) => (!actorSel.value || e.actor === actorSel.value) && (!wantedStatus || e.status === wantedStatus)).forEach((e) => {
        const when = new Date(e.created_at * 1000).toLocaleString();
        // file/detailはDrive/Notion側の実データ（ファイル名・エラー詳細）に由来する未検証の
        // 文字列なので、appendRow経由でtextContent挿入する（2026-09-04、悪意あるHTMLタグを
        // 含むファイル名が管理画面でHTMLとして実行されるstored XSSの可能性を修正）。
        appendRow(tbody, [when, e.actor, e.op_id, e.source, e.namespace_id, e.file || "-", e.status, e.detail || ""]);
      });
    if (!tbody.firstChild) tbody.innerHTML = "<tr><td colspan=8>該当する履歴はありません</td></tr>";
  }
  $("kbHistoryActor").addEventListener("change", renderKbHistory);
  $("kbHistoryStatus").addEventListener("change", renderKbHistory);
  $("refreshKbHistory").addEventListener("click", loadKbHistory);

  // ---------- 管理タブ：namespaceごとのナレッジ登録状況（2026-09-10追加） ----------
  async function loadKbOverview() {
    const tbody = $("kbOverviewTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=5>読み込み中…</td></tr>";
    try {
      const data = await api("/admin/kb/overview", {});
      overviewCache = data.namespaces;
      tbody.innerHTML = "";
      if (data.namespaces.length === 0) {
        tbody.innerHTML = '<tr><td colspan=5>登録されたナレッジがありません</td></tr>';
        return;
      }
      data.namespaces.forEach((n) => {
        const sources = [];
        if (n.hasNotionSource) sources.push("Notion");
        if (n.hasDriveSource) sources.push("Drive");
        if (n.hasJiraSource) sources.push("Jira");
        if (n.hasBacklogSource) sources.push("Backlog");
        if (n.hasCalendarSource) sources.push("カレンダー");
        const sourceLabel = sources.length > 0 ? sources.join("・") : "手動登録のみ";
        const lastUpdated = n.lastUpdated ? new Date(n.lastUpdated * 1000).toLocaleString() : "-";
        appendRow(tbody, [n.namespace, n.fileCount, n.chunkCount, sourceLabel, lastUpdated]);
      });
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan=5>取得に失敗しました: ' + esc(e.message) + '</td></tr>';
    }
  }
  $("refreshKbOverview").addEventListener("click", loadKbOverview);


  // U3: 管理タブの右サマリ。予算（RAG/Claude）、namespace別のナレッジ量、連携中のシステムを1か所にまとめる。
  async function refreshAdminSummary() {
    const box = $("adminSummary");
    if (!box || box.offsetParent === null) return; // 狭い画面では出さないので取得もしない
    function section(title) {
      const sec = document.createElement("section");
      const h = document.createElement("h3");
      h.textContent = title;
      sec.appendChild(h);
      return sec;
    }
    function row(left, right) {
      const r = document.createElement("div");
      r.className = "sum-row";
      const a = document.createElement("span");
      a.textContent = left;
      const b = document.createElement("span");
      b.textContent = right;
      r.appendChild(a);
      r.appendChild(b);
      return r;
    }
    const [budgetRes, overviewRes, statesRes] = await Promise.allSettled([api("/me/budget", {}), api("/admin/kb/overview", {}), loadSystemStates()]);
    box.textContent = "";

    const budget = section("トークン予算");
    if (budgetRes.status === "fulfilled") {
      [["RAG", budgetRes.value.rag], ["Claude", budgetRes.value.claude]].forEach(([label, b]) => {
        if (!b || b.limit == null) { budget.appendChild(row(label, "上限なし")); return; }
        const pct = b.limit > 0 ? Math.round((100 * b.used) / b.limit) : 0;
        budget.appendChild(row(label, "使用 " + pct + "%（" + b.used.toLocaleString() + " / " + b.limit.toLocaleString() + "）"));
        const bar = document.createElement("div");
        bar.className = "sum-bar";
        const fill = document.createElement("span");
        fill.style.width = Math.min(100, pct) + "%";
        fill.style.background = pct >= 90 ? "var(--bad)" : "var(--accent)";
        bar.appendChild(fill);
        budget.appendChild(bar);
        if (pct >= 90) budget.appendChild(Object.assign(document.createElement("div"), { className: "sum-note", textContent: "残りわずかです" }));
      });
    } else {
      budget.appendChild(Object.assign(document.createElement("div"), { className: "sum-note", textContent: "取得できませんでした" }));
    }
    box.appendChild(budget);

    const kb = section("ナレッジ量（チャンク数）");
    if (overviewRes.status === "fulfilled" && overviewRes.value.namespaces.length > 0) {
      const list = overviewRes.value.namespaces.slice().sort((a, b) => b.chunkCount - a.chunkCount);
      const total = list.reduce((sum, n) => sum + n.chunkCount, 0) || 1;
      const bar = document.createElement("div");
      bar.className = "sum-bar";
      list.forEach((n) => {
        const seg = document.createElement("span");
        seg.style.width = (100 * n.chunkCount / total) + "%";
        seg.style.background = nsColor(n.namespace);
        bar.appendChild(seg);
      });
      kb.appendChild(bar);
      list.slice(0, 6).forEach((n) => kb.appendChild(row(n.namespace, n.chunkCount.toLocaleString())));
      if (list.length > 6) kb.appendChild(Object.assign(document.createElement("div"), { className: "sum-note", textContent: "ほか " + (list.length - 6) + " 件" }));
    } else {
      kb.appendChild(Object.assign(document.createElement("div"), { className: "sum-note", textContent: "登録されたナレッジがありません" }));
    }
    box.appendChild(kb);

    const sys = section("連携の状態");
    if (statesRes.status === "fulfilled") {
      const connected = SYSTEM_DEFS.filter((d) => d.kind !== "plan").map((d) => ({ d, info: systemInfo(d, statesRes.value) }));
      connected.forEach(({ d, info }) => sys.appendChild(row(d.name, info.reauth ? "要再認証" : info.connected ? "連携済み" : "未連携")));
    } else {
      sys.appendChild(Object.assign(document.createElement("div"), { className: "sum-note", textContent: "取得できませんでした" }));
    }
    box.appendChild(sys);
  }
  window.addEventListener("resize", () => { const b = $("adminSummary"); if (b && b.offsetParent !== null && !b.firstChild) refreshAdminSummary(); });

  // ---------- 管理タブ：重複コンテンツの確認・削除（2026-09-15追加） ----------
  async function checkDuplicateDocs() {
    const namespace = $("dupCheckNamespace").value.trim();
    if (!namespace) { $("dupCheckResult").textContent = "namespaceを入力してください"; return; }
    $("dupCheckResult").textContent = "確認中…";
    $("dupCheckGroups").innerHTML = "";
    try {
      const data = await api("/admin/kb/find-duplicates", { namespace });
      if (data.groups.length === 0) {
        $("dupCheckResult").textContent = "重複しているドキュメントは見つかりませんでした";
        return;
      }
      $("dupCheckResult").textContent = data.groups.length + "組の重複が見つかりました。残すファイル以外を削除してください。";
      data.groups.forEach((group) => {
        const wrap = document.createElement("div");
        wrap.className = "table-scroll";
        wrap.style.marginTop = ".6rem";
        const table = document.createElement("table");
        table.className = "admin-table";
        table.innerHTML = "<thead><tr><th>ファイル名（重複組）</th><th></th></tr></thead>";
        const tbody = document.createElement("tbody");
        // group.filesはfile名（未検証の外部由来文字列）なので、docListTableと同様
        // appendRow経由でtextContent挿入する（stored XSS対策）。
        group.files.forEach((file) => {
          const tr = appendRow(tbody, [file, ""]);
          const delBtn = document.createElement("button");
          delBtn.className = "btn danger";
          delBtn.textContent = "削除";
          delBtn.addEventListener("click", async () => {
            if (!confirm(file + " を削除しますか？（元に戻せません）")) return;
            delBtn.disabled = true;
            try {
              const delData = await api("/admin/kb/delete-document", { namespace, file });
              showToast(file + " を削除しました（" + delData.deletedChunks + "チャンク）", "success");
              tr.remove();
              loadKbOverview();
            } catch (e) {
              showToast("削除に失敗しました: " + e.message, "error");
              delBtn.disabled = false;
            }
          });
          tr.lastElementChild.appendChild(delBtn);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        $("dupCheckGroups").appendChild(wrap);
      });
    } catch (e) {
      $("dupCheckResult").textContent = "取得に失敗しました: " + e.message;
    }
  }
  $("dupCheckBtn").addEventListener("click", checkDuplicateDocs);

  // ---------- 管理タブ：評価統計 ----------
  // ---------- 回答できなかった質問（足りないナレッジ） ----------
  async function loadKnowledgeGaps() {
    const tbody = $("gapTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=5>読み込み中…</td></tr>";
    try {
      const data = await api("/admin/insights/gaps", { days: Number($("gapDays").value) });
      tbody.innerHTML = "";
      if (data.gaps.length === 0) { tbody.innerHTML = "<tr><td colspan=5>該当する質問はありません（" + data.scanned + "件を確認）</td></tr>"; return; }
      data.gaps.forEach((g) => {
        const tr = document.createElement("tr");
        const q = document.createElement("td"); q.textContent = g.query; tr.appendChild(q);
        const c = document.createElement("td"); c.textContent = String(g.count); tr.appendChild(c);
        const parts = [];
        if (g.noSources) parts.push("出典なし " + g.noSources);
        if (g.uncited) parts.push("未引用 " + g.uncited);
        if (g.disliked) parts.push("低評価 " + g.disliked);
        const d = document.createElement("td"); d.textContent = parts.join(" / "); tr.appendChild(d);
        const l = document.createElement("td"); l.textContent = new Date(g.lastAt * 1000).toLocaleDateString(); tr.appendChild(l);
        const ops = document.createElement("td");
        const add = document.createElement("button");
        add.type = "button"; add.className = "btn"; add.textContent = "回答を登録…";
        add.addEventListener("click", () => openKnowledgeModal({ method: "qa", question: g.query }));
        ops.appendChild(add);
        tr.appendChild(ops);
        tbody.appendChild(tr);
      });
    } catch (e) {
      tbody.innerHTML = "<tr><td colspan=5>取得に失敗しました: " + esc(e.message) + "</td></tr>";
    }
  }
  $("gapRefresh").addEventListener("click", loadKnowledgeGaps);
  $("gapDays").addEventListener("change", loadKnowledgeGaps);

  async function loadRatingStats() {
    try {
      const data = await api("/admin/rating-stats", {});
      $("ratingSummary").textContent = "合計 " + data.total + "件（役に立った: " + data.good + " / 役に立たなかった: " + data.bad + " / 未評価: " + data.unrated + "）";
      const tbody = $("ratingByUserTable").querySelector("tbody");
      tbody.innerHTML = "";
      data.byUser.forEach((u) => {
        appendRow(tbody, [u.displayName || u.userId, u.total, u.good, u.bad]);
      });
    } catch (e) {
      $("ratingSummary").textContent = "取得に失敗しました: " + e.message;
    }
  }
  $("refreshRatingStats").addEventListener("click", loadRatingStats);

  // ---------- 管理タブ：Houdiniチュートリアルの評価（2026-10-05追加） ----------
  // 評価者が書いたメモ等は外部入力なので、必ずtextContentで描画する（innerHTMLに入れない）。
  let lastTutorialFeedback = [];
  function feedbackPct(rate) { return rate == null ? "-" : Math.round(rate * 100) + "%"; }
  function feedbackNum(v, digits, prefix) { return v == null ? "-" : (prefix || "") + Number(v).toFixed(digits); }
  function fillFeedbackBuckets(tableId, buckets) {
    const tbody = $(tableId).querySelector("tbody");
    tbody.innerHTML = "";
    if (buckets.length === 0) { tbody.innerHTML = "<tr><td colspan=7>データがありません</td></tr>"; return; }
    buckets.forEach((b) => {
      appendRow(tbody, [b.key, b.total, b.good + " / " + b.bad, feedbackPct(b.goodRate),
        feedbackNum(b.avgIterations, 1), feedbackNum(b.avgCostUsd, 3, "$"), feedbackNum(b.avgCookErrors, 1)]);
    });
  }
  function feedbackMetricsText(m) {
    const parts = [];
    if (m.iterations != null) parts.push("反復 " + m.iterations);
    if (m.cost_usd != null) parts.push("$" + Number(m.cost_usd).toFixed(3));
    if (m.cook_errors != null) parts.push("cookエラー " + m.cook_errors);
    if (m.completed === false) parts.push("打ち切り");
    if (m.domain && m.domain !== "general") parts.push(m.domain);
    return parts.join(" / ") || "-";
  }
  async function loadTutorialFeedback() {
    const tbody = $("tutorialFeedbackTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=8>読み込み中…</td></tr>";
    const days = Number($("tutorialFeedbackDays").value) || 90;
    const ratingValue = $("tutorialFeedbackRating").value;
    try {
      const [stats, list] = await Promise.all([
        api("/admin/tutorial-feedback/stats", { days }),
        api("/admin/tutorial-feedback/list", {
          days,
          limit: 200,
          rating: ratingValue ? Number(ratingValue) : undefined,
          user: $("tutorialFeedbackUser").value.trim() || undefined,
        }),
      ]);
      const kpis = $("tutorialFeedbackKpis");
      kpis.innerHTML = "";
      kpis.appendChild(kpiCard("評価件数", stats.total));
      kpis.appendChild(kpiCard("好評率", feedbackPct(stats.goodRate), "良い " + stats.good + " / 悪い " + stats.bad));
      fillFeedbackBuckets("tutorialFeedbackByModel", stats.byModel);
      fillFeedbackBuckets("tutorialFeedbackByLevel", stats.byLevel);
      fillFeedbackBuckets("tutorialFeedbackByDomain", stats.byDomain);
      fillFeedbackBuckets("tutorialFeedbackByTag", stats.byTag);
      lastTutorialFeedback = list.entries;
      tbody.innerHTML = "";
      if (list.entries.length === 0) { tbody.innerHTML = "<tr><td colspan=8>該当する評価がありません</td></tr>"; return; }
      list.entries.forEach((e) => {
        const tr = appendRow(tbody, [
          new Date(e.updatedAt * 1000).toLocaleString(),
          e.displayName || e.userId.slice(0, 8),
          e.rating === 1 ? "良い" : "悪い",
          e.title || e.tutorialKey,
          (e.model || "-") + " / " + (e.level || "-"),
          e.tags.join(", ") || "-",
          e.note || "-",
          feedbackMetricsText(e.metrics),
        ]);
        // 長い文字列はホバーで全文を確認できるようにする
        tr.children[3].title = (e.topic ? "トピック: " + e.topic + String.fromCharCode(10) : "") + (e.overview || "");
        tr.children[6].title = e.note || "";
      });
    } catch (err) {
      tbody.innerHTML = "<tr><td colspan=8>取得に失敗しました: " + esc(err.message) + "</td></tr>";
    }
  }
  $("refreshTutorialFeedback").addEventListener("click", loadTutorialFeedback);
  $("tutorialFeedbackDays").addEventListener("change", loadTutorialFeedback);
  $("tutorialFeedbackRating").addEventListener("change", loadTutorialFeedback);
  $("exportTutorialFeedbackCsv").addEventListener("click", () => {
    if (lastTutorialFeedback.length === 0) { showToast("エクスポートする評価がありません", "error"); return; }
    downloadCsv(
      "tutorial-feedback-" + new Date().toISOString().slice(0, 10) + ".csv",
      ["日時", "ユーザー", "評価", "題名", "トピック", "モデル", "レベル", "ナレッジ", "タグ", "メモ", "反復", "コスト(USD)", "cookエラー", "領域"],
      lastTutorialFeedback.map((e) => [
        new Date(e.updatedAt * 1000).toLocaleString(), e.displayName || e.userId.slice(0, 8),
        e.rating === 1 ? "good" : "bad", e.title, e.topic, e.model || "", e.level || "", e.ragName || "",
        e.tags.join("; "), e.note, e.metrics.iterations ?? "", e.metrics.cost_usd ?? "", e.metrics.cook_errors ?? "", e.metrics.domain ?? "",
      ]),
    );
  });

  // ---------- 管理タブ：トークンの追加申請（2026-12-01追加） ----------
  // 理由は利用者の入力なので、textContentで描画する（appendRow）。
  const BUDGET_REQUEST_STATUS = { pending: "未処理", approved: "承認済み", rejected: "却下" };
  async function loadBudgetRequests() {
    const tbody = $("budgetRequestsTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=7>読み込み中…</td></tr>";
    try {
      const data = await api("/admin/budget-requests/list", { status: $("budgetRequestStatus").value || undefined, limit: 200 });
      setCountBadge(document.querySelector('.admin-subnav button[data-subtab="users"]'), data.pending || 0, "未処理のトークン追加申請");
      tbody.innerHTML = "";
      if (data.requests.length === 0) { tbody.innerHTML = "<tr><td colspan=7>申請はありません</td></tr>"; return; }
      data.requests.forEach((r) => {
        const status = BUDGET_REQUEST_STATUS[r.status] || r.status;
        const decided = r.status === "approved" && r.decidedAmount ? "（" + Number(r.decidedAmount).toLocaleString() + "）" : "";
        const tr = appendRow(tbody, [
          new Date(r.createdAt * 1000).toLocaleString(),
          r.displayName || r.userId.slice(0, 8),
          r.budgetType === "claude" ? "Claude" : "RAG",
          Number(r.amount).toLocaleString(),
          r.reason || "-",
          status + decided + (r.adminNote ? " / " + r.adminNote : ""),
          "",
        ]);
        if (r.status !== "pending") return;
        const cell = tr.lastChild;
        const approve = modalButton("承認", "primary", () => decideBudgetRequest(r, true));
        const reject = modalButton("却下", "", () => decideBudgetRequest(r, false));
        cell.appendChild(approve);
        cell.appendChild(reject);
      });
    } catch (err) {
      tbody.innerHTML = "<tr><td colspan=7>取得に失敗しました: " + esc(err.message) + "</td></tr>";
    }
  }
  async function decideBudgetRequest(r, approve) {
    let amount = r.amount;
    if (approve) {
      const input = prompt("戻すトークン数（申請は " + Number(r.amount).toLocaleString() + "）", String(r.amount));
      if (input === null) return;
      amount = Number(input.replace(/,/g, ""));
      if (!Number.isFinite(amount) || amount <= 0) { showToast("数を入れてください", "error"); return; }
    } else if (!confirm((r.displayName || r.userId.slice(0, 8)) + " の申請を却下しますか？")) {
      return;
    }
    try {
      await api("/admin/budget-requests/decide", { requestId: r.id, approve, amount });
      showToast(approve ? "承認しました（使用量を戻しました）" : "却下しました", "success");
      loadBudgetRequests();
      if (approve) loadKeys();
    } catch (err) {
      showToast("処理に失敗しました: " + err.message, "error");
    }
  }
  $("refreshBudgetRequests").addEventListener("click", loadBudgetRequests);
  $("budgetRequestStatus").addEventListener("change", loadBudgetRequests);

  // ---------- 管理タブ：生成したチュートリアル（2026-12-01追加） ----------
  // 本文は利用者の環境で生成されたものなので、HTMLとして解釈させない（textContentの pre で出す）。
  const SOURCE_MODE_LABEL = { testgeometry: "テストジオメトリ", auto: "おまかせ", model: "指定したモデル" };
  async function loadTutorialRecords() {
    const tbody = $("tutorialRecordsTable").querySelector("tbody");
    tbody.innerHTML = "<tr><td colspan=8>読み込み中…</td></tr>";
    try {
      const data = await api("/admin/tutorial-records/list", {
        days: Number($("tutorialRecordDays").value) || 90,
        q: $("tutorialRecordQuery").value.trim() || undefined,
        user: $("tutorialRecordUser").value.trim() || undefined,
        limit: 200,
      });
      tbody.innerHTML = "";
      if (data.records.length === 0) { tbody.innerHTML = "<tr><td colspan=8>保存されたチュートリアルはありません</td></tr>"; return; }
      data.records.forEach((r) => {
        const m = r.metrics || {};
        const cost = m.cost_usd != null ? "$" + Number(m.cost_usd).toFixed(3) : "-";
        const iters = m.iterations != null ? " / " + m.iterations + "回" : "";
        const tr = appendRow(tbody, [
          new Date(r.updatedAt * 1000).toLocaleString(),
          r.displayName || r.userId.slice(0, 8),
          (r.completed ? "" : "（途中）") + (r.title || r.topic || r.tutorialKey),
          (r.level || "-") + " / " + (SOURCE_MODE_LABEL[r.sourceMode] || "-"),
          r.model || "-",
          cost + iters,
          Number(r.chars || 0).toLocaleString(),
          "",
        ]);
        tr.children[2].title = (r.topic ? "トピック: " + r.topic : "") + (r.requirements ? String.fromCharCode(10) + "生成条件: " + r.requirements : "");
        tr.lastChild.appendChild(modalButton("読む", "", () => openTutorialRecord(r.id)));
      });
    } catch (err) {
      tbody.innerHTML = "<tr><td colspan=8>取得に失敗しました: " + esc(err.message) + "</td></tr>";
    }
  }
  async function openTutorialRecord(id) {
    const modal = openModal({ title: "読み込み中…", wide: true });
    try {
      const data = await api("/admin/tutorial-records/get", { id });
      const r = data.record;
      modal.setTitle(r.title || r.topic || r.tutorialKey);
      const NL = String.fromCharCode(10);
      const meta = [
        "ユーザー: " + (r.displayName || r.userId.slice(0, 8)) + "　保存: " + new Date(r.updatedAt * 1000).toLocaleString(),
        "トピック: " + (r.topic || "-"),
        "生成条件: " + (r.requirements || "-"),
        "レベル: " + (r.level || "-") + "　元にする形: " + (SOURCE_MODE_LABEL[r.sourceMode] || "-") + "　モデル: " + (r.model || "-") + "　Houdini: " + (r.houdiniVersion || "-"),
        "指標: " + (feedbackMetricsText(r.metrics || {}) || "-") + (r.completed ? "" : "　（最後まで終わっていない生成）"),
      ].join(NL);
      modal.setSubtitle("");
      const head = mk("pre", "hint", meta);
      head.style.whiteSpace = "pre-wrap";
      const body = mk("pre", "", r.markdown || "");
      body.style.whiteSpace = "pre-wrap";
      body.style.maxHeight = "60vh";
      body.style.overflow = "auto";
      modal.body.appendChild(head);
      modal.body.appendChild(body);
      modal.footer.appendChild(modalButton("Markdownを保存", "", () => {
        const blob = new Blob([r.markdown || ""], { type: "text/markdown" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = (r.tutorialKey || "tutorial").replace(/[^A-Za-z0-9_.-]+/g, "_") + ".md";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }));
      modal.footer.appendChild(modalButton("閉じる", "", () => modal.close()));
    } catch (err) {
      modal.setTitle("取得に失敗しました");
      modal.body.appendChild(mk("p", "hint", err.message));
    }
  }
  $("refreshTutorialRecords").addEventListener("click", loadTutorialRecords);
  $("tutorialRecordDays").addEventListener("change", loadTutorialRecords);

  // ---------- 管理タブ：設定バックアップ ----------
  $("backupExportBtn").addEventListener("click", async () => {
    $("backupExportResult").textContent = "エクスポート中…";
    try {
      const data = await api("/admin/backup/export", {});
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "rag-poc-backup-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      $("backupExportResult").textContent = "ダウンロードしました（" + data.namespaces.length + " namespace, " + data.users.length + " ユーザー）";
    } catch (e) {
      $("backupExportResult").textContent = "エラー: " + e.message;
    }
  });

  // ---------- 管理タブ：ヘルスチェック・アラート ----------
  // エッジライト（2026-09-09追加）: 結果に応じてセクション左端に健全度バーを表示する。
  const healthSection = $("healthCheckBtn").closest(".section");
  function setHealthEdgeLight(state) {
    healthSection.classList.remove("health-ok", "health-warn", "health-bad");
    if (state) healthSection.classList.add(state);
  }
  $("healthCheckBtn").addEventListener("click", async () => {
    $("healthCheckResult").textContent = "実行中…";
    try {
      const data = await api("/admin/health/check", {});
      if (data.issues.length === 0) {
        $("healthCheckResult").textContent = "問題は見つかりませんでした";
        setHealthEdgeLight("health-ok");
      } else {
        $("healthCheckResult").textContent = data.issues.map((i) => "[" + i.severity + "] " + i.message).join(" / ");
        const hasError = data.issues.some((i) => i.severity === "error");
        setHealthEdgeLight(hasError ? "health-bad" : "health-warn");
      }
    } catch (e) {
      $("healthCheckResult").textContent = "エラー: " + e.message;
      setHealthEdgeLight("health-bad");
    }
  });
  $("testAlertBtn").addEventListener("click", async () => {
    $("healthCheckResult").textContent = "送信中…";
    try {
      const data = await api("/admin/health/test-alert", {});
      $("healthCheckResult").textContent = "Slack: " + data.results.slack + " / Gmail: " + data.results.gmail;
    } catch (e) {
      $("healthCheckResult").textContent = "エラー: " + e.message;
    }
  });

  // ---------- 共通：ポップアップ（モーダル、2026-10-08追加） ----------
  // 別プロジェクトのAddKnowledgeModal / SystemConnectionModalを参考にした。Escと背景クリックで
  // 閉じる・Tabキーの循環・閉じたら元のフォーカスへ戻す。処理中（setLocked）は閉じられない。
  function mk(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function openModal(options) {
    const previous = document.activeElement;
    const backdrop = mk("div", "modal-backdrop");
    const dialog = mk("section", "modal" + (options.wide ? " wide" : ""));
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.tabIndex = -1;
    const header = mk("div", "modal-header");
    const titles = mk("div");
    const heading = mk("h3", "", options.title || "");
    const sub = mk("p", "hint", options.subtitle || "");
    sub.style.margin = "0";
    titles.appendChild(heading);
    titles.appendChild(sub);
    const closeBtn = mk("button", "modal-close");
    closeBtn.appendChild(iconEl("close"));
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "閉じる");
    header.appendChild(titles);
    header.appendChild(closeBtn);
    const body = mk("div", "modal-body");
    const footer = mk("div", "modal-footer");
    dialog.appendChild(header);
    dialog.appendChild(body);
    dialog.appendChild(footer);
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    let locked = false;
    const handle = {
      body, footer, dialog, alive: true,
      setTitle(text) { heading.textContent = text; },
      setSubtitle(text) { sub.textContent = text; },
      setLocked(value) { locked = value; closeBtn.style.visibility = value ? "hidden" : "visible"; },
      close() {
        if (!handle.alive) return;
        handle.alive = false;
        backdrop.remove();
        document.body.style.overflow = overflow;
        if (previous && previous.focus) previous.focus();
        if (options.onClose) options.onClose();
      },
    };
    closeBtn.addEventListener("click", () => { if (!locked) handle.close(); });
    backdrop.addEventListener("mousedown", (event) => { if (event.target === backdrop && !locked) handle.close(); });
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !locked) { event.stopPropagation(); handle.close(); return; }
      if (event.key !== "Tab") return;
      const focusable = dialog.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex='0']");
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    dialog.focus();
    return handle;
  }

  function modalButton(label, className, onClick) {
    const button = mk("button", "btn" + (className ? " " + className : ""), label);
    button.type = "button";
    if (onClick) button.addEventListener("click", onClick);
    return button;
  }

  // ---------- チャット画像添付でも使う共通ヘルパー ----------
  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // ---------- 管理タブ：ナレッジを追加（ポップアップ、2026-10-08追加） ----------
  // 以前は「URL手動登録」「再帰クロール」「YouTube」「ファイルアップロード」「FAQ単発」
  // 「QA CSV一括」が縦に並び、どれもnamespaceを毎回手入力していた。別プロジェクトの
  // 「ナレッジを追加」と同じ3ステップ（①方法と内容 → ②確認 → ③登録）のポップアップに統合し、
  // namespaceは選択式にした。複数ファイル・複数URL・複数Q&Aをまとめて登録でき、結果は1件ずつ表示する。
  const KB_NS_STORAGE = "ragPocKbNamespace";
  const KB_METHODS = [
    { key: "file", icon: "file", title: "ファイル", description: "PDF・Word・PowerPoint・音声・動画" },
    { key: "url", icon: "globe", title: "URL", description: "Webページ・サイト配下・YouTube" },
    { key: "qa", icon: "help", title: "Q&A", description: "質問と回答を入力、またはCSV" },
  ];
  const KB_TIPS = {
    file: [
      "PDF・Word（.docx）・PowerPoint（.pptx）に対応しています",
      "音声・動画は自動で文字起こしされます（時間がかかることがあります）",
      "複数のファイルをまとめて追加できます",
    ],
    url: [
      "1行に1件、複数のURLをまとめて登録できます",
      "YouTubeのURLは字幕を自動で取得します",
      "「配下ページも含む」で同じサイト内のリンク先も登録できます（最大ページ数は自由に指定できます）",
      "再クロール時は「登録済みはスキップ」でAPIコストを抑えられます",
    ],
    qa: [
      "質問は簡潔に、回答は正確に書きましょう",
      "想定される質問は網羅的に洗い出しましょう",
      "CSV（1行目に question, answer の列名）で一括登録もできます",
    ],
  };
  const KB_AV_EXT = [".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".mp4", ".mov", ".webm", ".mkv", ".avi"];
  const KB_DOC_EXT = [".pdf", ".docx", ".pptx"];
  const KB_NL = String.fromCharCode(10);

  function kbExt(name) {
    const i = name.lastIndexOf(".");
    return i < 0 ? "" : name.slice(i).toLowerCase();
  }
  function kbFileAllowed(file) {
    const ext = kbExt(file.name);
    return KB_DOC_EXT.includes(ext) || KB_AV_EXT.includes(ext) || /^(audio|video)[/]/.test(file.type || "");
  }
  function kbFormatSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1024 / 1024).toFixed(1) + " MB";
  }
  function kbIsYoutube(url) {
    return /^https?:[/][/](www[.]|m[.])?(youtube[.]com|youtu[.]be)[/]/i.test(url);
  }
  function kbLooksLikeUrl(text) {
    return /^https?:[/][/][^ ]+$/i.test(text);
  }

  async function kbLoadNamespaces() {
    try {
      const data = await api("/me/namespaces", {});
      return (data.namespaces || []).slice().sort();
    } catch (e) {
      return [];
    }
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // クロールの実行ループ（2026-10-14）。1回の通信が失敗しても、同じopIdで最大3回まで自動で再試行する。
  // それでも失敗したら、途中までの登録は残したまま例外にする（opIdはonOpIdで渡してあるので、続きから再開できる）。
  async function runCrawlLoop(opts) {
    let opId = opts.opId || null;
    let processed = 0, chunks = 0, errors = 0, skipped = 0, unchanged = 0, maxPages = (opts.options && opts.options.maxPages) || 0, stopped = "";
    while (true) {
      const body = opId ? { opId } : {
        namespace: opts.namespace, url: opts.url, depth: opts.options.depth, maxPages: opts.options.maxPages,
        pathPrefix: opts.options.pathPrefix || undefined, excludePatterns: opts.options.excludePatterns || undefined,
        skipExisting: opts.options.skipExisting,
      };
      let data = null;
      let restart = false;
      for (let attempt = 1; data === null && !restart; attempt++) {
        try {
          data = await api("/admin/kb/crawl-url", body);
        } catch (e) {
          if (opId && /見つかりません/.test(e.message)) {
            // 続きの記録が無い（完了済み・期限切れ）。最初から新しく実行する。
            opts.onProgress("前回の続きが見つからないため、最初から実行します…");
            opId = null;
            if (opts.onOpId) opts.onOpId(null);
            restart = true;
          } else if (attempt >= 3) {
            throw new Error(e.message + (opId ? "（途中までの登録は残っています。同じ操作をやり直すと、続きから再開します）" : ""));
          } else {
            opts.onProgress("通信に失敗しました。再試行します（" + attempt + "/2）…");
            await sleep(1500 * attempt);
          }
        }
      }
      if (restart) continue;
      opId = data.opId;
      if (opts.onOpId) opts.onOpId(opId);
      processed = data.processedCount;
      maxPages = data.maxPages;
      if (data.stoppedEarly) stopped = data.stoppedEarly;
      data.results.forEach((r) => {
        chunks += r.chunks;
        if (r.status === "error") errors++;
        if (r.status === "skipped_existing") skipped++;
        if (r.status === "unchanged") unchanged++;
      });
      // 全体のページ数は、リンクをたどるほど増える。「処理済み + 待ち行列」を見込みにし、上限（最大ページ数）で打ち切る。
      const estimatedTotal = Math.max(1, Math.min(maxPages || (processed + (data.queued || 0)), processed + (data.queued || 0)));
      opts.onProgress("取得中… " + processed + "/" + (data.done ? processed : "約" + estimatedTotal) + "ページ（最大" + maxPages + "・" + chunks + "チャンク登録" + (unchanged ? "・変更なし" + unchanged : "") + "）");
      if (opts.onFraction) opts.onFraction(data.done ? 1 : processed / estimatedTotal);
      if (data.done) break;
    }
    return { opId, processed, chunks, errors, skipped, unchanged, stopped, maxPages };
  }

  // 1件の登録を実行して、画面に出す詳細文字列を返す。失敗は例外。
  async function kbRunItem(item, namespace, setDetail, setFraction) {
    if (item.kind === "file") {
      setDetail("アップロード・変換中…");
      const fileBase64 = await readFileAsBase64(item.file);
      const data = await api("/admin/kb/upload-doc", { namespace, fileBase64, mimeType: item.file.type || "application/octet-stream", fileName: item.file.name });
      return data.chunks + "チャンク登録" + (data.skipped > 0 ? "（" + data.skipped + "件スキップ）" : "");
    }
    if (item.kind === "youtube") {
      setDetail("文字起こし中…（動画の長さによっては数十秒かかります）");
      const data = await api("/admin/kb/import-youtube", { namespace, youtubeUrl: item.url, title: item.title || undefined });
      return data.chunks + "チャンク登録" + (data.skipped > 0 ? "（" + data.skipped + "件スキップ）" : "");
    }
    if (item.kind === "url") {
      setDetail("取得・登録中…");
      const data = await api("/admin/kb/import-url", { namespace, url: item.url, title: item.title || undefined });
      return data.chunks + "チャンク登録" + (data.skipped > 0 ? "（" + data.skipped + "件スキップ）" : "");
    }
    if (item.kind === "crawl") {
      // サーバーが1リクエストで少数ページずつ処理するので、opIdで続きを呼び直す（Workers Freeプランの制限対策）。
      // 通信が途切れても、同じopIdで続きから再開できる（item.crawlOpIdに残す）。
      const r = await runCrawlLoop({
        namespace, url: item.url, options: item.options, opId: item.crawlOpId || null,
        onOpId: (id) => { item.crawlOpId = id; },
        onProgress: setDetail,
        onFraction: setFraction,
      });
      item.crawlOpId = null;
      const summary = r.processed + "ページ処理・" + r.chunks + "チャンク登録" + (r.unchanged ? "・変更なし" + r.unchanged + "件" : "") + (r.skipped ? "・" + r.skipped + "件スキップ" : "") + (r.errors ? "・" + r.errors + "件エラー" : "") + "（opId: " + r.opId + "）" + (r.stopped ? " " + r.stopped : "");
      if (r.processed > 0 && r.errors === r.processed) throw new Error("全ページの取得に失敗しました。" + summary);
      return summary;
    }
    if (item.kind === "faq") {
      setDetail("登録中…");
      const data = await api("/admin/kb/add-faq", { namespace, question: item.question, answer: item.answer, alsoWriteToNotion: item.alsoNotion });
      return data.chunks + "チャンク登録" + (data.notionPageId ? "（Notionページも作成）" : "");
    }
    if (item.kind === "csv") {
      let opId = null, startIndex = 0, docs = 0, chunks = 0;
      while (true) {
        const body = { namespace, csvText: item.csvText, startIndex, batchSize: 5 };
        if (opId) body.opId = opId;
        const data = await api("/admin/kb/import-qa-csv", body);
        opId = data.opId;
        docs += data.documents;
        chunks += data.chunks;
        setDetail("進捗: " + data.processedRange[1] + "/" + data.totalRows + "行");
        if (data.nextIndex === null || data.nextIndex === undefined) break;
        startIndex = data.nextIndex;
      }
      return docs + "件・" + chunks + "チャンク登録（opId: " + opId + "）";
    }
    throw new Error("未対応の種類です: " + item.kind);
  }

  async function openKnowledgeModal(preset) {
    const modal = openModal({ title: "ナレッジを追加", subtitle: "登録先を選び、方法を選んで内容を入力してください", wide: true, onClose: () => { if (anyDone) refreshKnowledgeLists(); } });
    let anyDone = false;
    const S = {
      screen: "input", method: null, namespace: localStorage.getItem(KB_NS_STORAGE) || "", namespaces: [], customNs: false,
      files: [], urlText: "", urlTitle: "", crawl: false, depth: 1, maxPages: 30, pathPrefix: "", exclude: "", skipExisting: true,
      pairs: [{ question: "", answer: "" }], alsoNotion: false, csvName: "", csvText: "", csvRows: 0,
      items: [], status: [], frac: [], detail: [], message: [], error: "", stop: false,
    };
    if (preset && preset.method === "qa") {
      S.method = "qa";
      if (preset.question) S.pairs = [{ question: preset.question, answer: "" }];
    }
    S.namespaces = await kbLoadNamespaces();
    if (!S.namespace || (S.namespaces.length > 0 && !S.namespaces.includes(S.namespace))) {
      S.namespace = S.namespaces.includes(S.namespace) ? S.namespace : (S.namespaces.find((n) => n.indexOf("shared:") === 0) || S.namespaces[0] || "");
    }
    if (S.namespaces.length === 0) S.customNs = true;

    function stepIndex() { return S.screen === "input" ? (S.method ? 1 : 0) : 2; }
    function addFiles(list) {
      const known = new Set(S.files.map((f) => f.name + ":" + f.size));
      const rejected = [];
      Array.from(list).forEach((file) => {
        if (!file.size) return;
        if (!kbFileAllowed(file)) { rejected.push(file.name); return; }
        if (!known.has(file.name + ":" + file.size)) S.files.push(file);
      });
      S.error = rejected.length ? "対応していない形式のため追加しませんでした: " + rejected.join(", ") : "";
      render();
    }
    function urlLines() {
      return S.urlText.split(KB_NL).map((line) => line.trim()).filter(Boolean);
    }
    function validPairs() { return S.pairs.filter((p) => p.question.trim() && p.answer.trim()); }
    function incompletePairs() { return S.pairs.filter((p) => (p.question.trim() || p.answer.trim()) && !(p.question.trim() && p.answer.trim())).length; }
    function canProceed() {
      if (!S.namespace.trim()) return false;
      if (S.method === "file") return S.files.length > 0;
      if (S.method === "url") return urlLines().length > 0;
      if (S.method === "qa") return validPairs().length > 0 || S.csvText.trim().length > 0;
      return false;
    }
    function buildItems() {
      if (S.method === "file") return S.files.map((file) => ({ kind: "file", icon: "file", label: file.name + "（" + kbFormatSize(file.size) + "）", file }));
      if (S.method === "url") {
        const lines = urlLines();
        return lines.map((url) => {
          const title = lines.length === 1 ? S.urlTitle.trim() : "";
          if (kbIsYoutube(url)) return { kind: "youtube", icon: "play", label: url, url, title };
          if (S.crawl) {
            return { kind: "crawl", icon: "crawl", label: url + "（配下ページも含む・最大" + S.maxPages + "ページ）", url,
              options: { depth: S.depth, maxPages: S.maxPages, pathPrefix: S.pathPrefix.trim(), excludePatterns: S.exclude.trim(), skipExisting: S.skipExisting } };
          }
          return { kind: "url", icon: "globe", label: url, url, title };
        });
      }
      const items = validPairs().map((p) => ({ kind: "faq", icon: "help", label: p.question.trim(), question: p.question.trim(), answer: p.answer.trim(), alsoNotion: S.alsoNotion }));
      if (S.csvText.trim()) items.push({ kind: "csv", icon: "table", label: (S.csvName || "貼り付けたCSV") + "（約" + S.csvRows + "行）", csvText: S.csvText });
      return items;
    }

    async function startRun(onlyIndexes) {
      S.screen = "progress";
      S.stop = false;
      S.error = "";
      modal.setLocked(true);
      const targets = onlyIndexes || S.items.map((_, i) => i);
      targets.forEach((i) => { S.status[i] = "pending"; S.detail[i] = ""; S.message[i] = ""; S.frac[i] = null; });
      render();
      for (const index of targets) {
        if (S.stop) break;
        S.status[index] = "running";
        render();
        try {
          // 割合が分かる処理（クロール）だけ、割合を持つ。後戻りはさせない（リンクをたどって見込みが増えても、バーは戻らない）。
          const result = await kbRunItem(S.items[index], S.namespace, (text) => { S.detail[index] = text; render(); },
            (f) => { S.frac[index] = Math.max(S.frac[index] || 0, Math.min(Math.max(f, 0), 1)); render(); });
          S.status[index] = "done";
          S.detail[index] = result;
          anyDone = true;
        } catch (e) {
          S.status[index] = "error";
          S.message[index] = e.message || String(e);
        }
        render();
      }
      targets.forEach((i) => { if (S.status[i] === "pending") S.status[i] = "skipped"; });
      S.screen = "done";
      modal.setLocked(false);
      render();
    }

    function renderStepper(parent) {
      const steps = mk("div", "modal-steps");
      ["登録方法の選択", "コンテンツの登録", "確認・実行"].forEach((label, i) => {
        const cls = i === stepIndex() ? " active" : i < stepIndex() ? " done" : "";
        const step = mk("div", "modal-step" + cls);
        step.appendChild(mk("span", "idx", String(i + 1)));
        step.appendChild(mk("span", "", label));
        steps.appendChild(step);
      });
      parent.appendChild(steps);
    }

    function renderNamespacePicker(parent) {
      const wrap = mk("div", "modal-fields");
      wrap.appendChild(mk("label", "", "登録先 namespace"));
      const row = mk("div");
      row.style.display = "flex";
      row.style.gap = ".5rem";
      if (S.namespaces.length > 0) {
        const select = document.createElement("select");
        S.namespaces.forEach((ns) => {
          const option = mk("option", "", ns);
          option.value = ns;
          option.selected = !S.customNs && ns === S.namespace;
          select.appendChild(option);
        });
        const custom = mk("option", "", "その他（手入力）…");
        custom.value = "__custom__";
        custom.selected = S.customNs;
        select.appendChild(custom);
        select.addEventListener("change", () => {
          if (select.value === "__custom__") { S.customNs = true; S.namespace = ""; }
          else { S.customNs = false; S.namespace = select.value; localStorage.setItem(KB_NS_STORAGE, S.namespace); }
          render();
        });
        row.appendChild(select);
      }
      if (S.customNs) {
        const input = document.createElement("input");
        input.type = "text";
        input.placeholder = "例: shared:houdini_docs";
        input.value = S.namespace;
        input.addEventListener("input", () => { S.namespace = input.value.trim(); updateFooter(); });
        row.appendChild(input);
      }
      wrap.appendChild(row);
      parent.appendChild(wrap);
    }

    function renderFileInput(parent) {
      const zone = mk("div", "dropzone");
      zone.appendChild(mk("p", "", "ファイルをドラッグ＆ドロップするか、ボタンで選択してください"));
      zone.appendChild(mk("p", "hint", "PDF・Word（.docx）・PowerPoint（.pptx）・音声・動画"));
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.hidden = true;
      input.accept = ".pdf,.docx,.pptx,audio/*,video/*";
      input.addEventListener("change", () => { if (input.files && input.files.length) addFiles(input.files); input.value = ""; });
      zone.appendChild(input);
      zone.appendChild(modalButton("ファイルを選択", "primary", () => input.click()));
      zone.addEventListener("dragover", (event) => { event.preventDefault(); zone.classList.add("drag-over"); });
      zone.addEventListener("dragleave", () => zone.classList.remove("drag-over"));
      zone.addEventListener("drop", (event) => { event.preventDefault(); zone.classList.remove("drag-over"); if (event.dataTransfer && event.dataTransfer.files.length) addFiles(event.dataTransfer.files); });
      if (S.files.length > 0) {
        const list = mk("ul", "file-list");
        S.files.forEach((file, index) => {
          const li = mk("li", "file-row");
          li.appendChild(iconSpan("", "file"));
          li.appendChild(mk("span", "name", file.name));
          li.appendChild(mk("span", "size", kbFormatSize(file.size)));
          const remove = mk("button", "icon-btn");
          remove.appendChild(iconEl("close"));
          remove.type = "button";
          remove.setAttribute("aria-label", "削除");
          remove.addEventListener("click", () => { S.files.splice(index, 1); render(); });
          li.appendChild(remove);
          list.appendChild(li);
        });
        zone.appendChild(list);
      }
      parent.appendChild(zone);
    }

    function renderUrlInput(parent) {
      const wrap = mk("div", "modal-fields");
      wrap.appendChild(mk("label", "", "URL（1行に1件）"));
      const area = document.createElement("textarea");
      area.rows = 4;
      area.placeholder = "https://example.com/docs/" + KB_NL + "https://www.youtube.com/watch?v=...";
      area.value = S.urlText;
      area.addEventListener("input", () => { S.urlText = area.value; updateFooter(); });
      wrap.appendChild(area);
      if (urlLines().length === 1) {
        wrap.appendChild(mk("label", "", "タイトル（任意）"));
        const title = document.createElement("input");
        title.type = "text";
        title.placeholder = "省略時はURL（または取得したページ名）";
        title.value = S.urlTitle;
        title.addEventListener("input", () => { S.urlTitle = title.value; });
        wrap.appendChild(title);
      }
      const scope = mk("div");
      scope.appendChild(mk("label", "", "登録の範囲（YouTube以外のURLに適用）"));
      [[false, "このページのみ"], [true, "配下ページも含む（同じサイト内のリンク先も登録）"]].forEach(([value, text]) => {
        const row = mk("label", "radio-row");
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "kbCrawlScope";
        radio.checked = S.crawl === value;
        radio.addEventListener("change", () => { S.crawl = value; render(); });
        row.appendChild(radio);
        row.appendChild(document.createTextNode(text));
        scope.appendChild(row);
      });
      wrap.appendChild(scope);
      if (S.crawl) {
        const details = document.createElement("details");
        details.open = true;
        details.appendChild(mk("summary", "", "クロールの詳細設定"));
        details.appendChild(mk("label", "", "深さ"));
        const depth = document.createElement("select");
        [[0, "0（起点URLのみ）"], [1, "1（起点＋直接リンク先）"], [2, "2"], [3, "3"]].forEach(([value, text]) => {
          const option = mk("option", "", text);
          option.value = String(value);
          option.selected = S.depth === value;
          depth.appendChild(option);
        });
        depth.addEventListener("change", () => { S.depth = Number(depth.value); });
        details.appendChild(depth);
        details.appendChild(mk("label", "", "最大ページ数（上限なし。多いほど時間とAPIコストがかかります）"));
        const maxPages = document.createElement("input");
        maxPages.type = "number";
        maxPages.min = "1";
        maxPages.step = "1";
        maxPages.value = String(S.maxPages);
        maxPages.addEventListener("input", () => { const n = parseInt(maxPages.value, 10); S.maxPages = Number.isFinite(n) && n > 0 ? n : 1; });
        details.appendChild(maxPages);
        details.appendChild(mk("label", "", "パス絞り込み（任意）"));
        const prefix = document.createElement("input");
        prefix.type = "text";
        prefix.placeholder = "例: /docs/houdini/（空欄なら同一オリジン全体）";
        prefix.value = S.pathPrefix;
        prefix.addEventListener("input", () => { S.pathPrefix = prefix.value; });
        details.appendChild(prefix);
        details.appendChild(mk("label", "", "除外パターン（任意・カンマ区切り・部分一致）"));
        const exclude = document.createElement("input");
        exclude.type = "text";
        exclude.placeholder = "例: /download/, .pdf";
        exclude.value = S.exclude;
        exclude.addEventListener("input", () => { S.exclude = exclude.value; });
        details.appendChild(exclude);
        const skipRow = mk("label", "check-row");
        const skip = document.createElement("input");
        skip.type = "checkbox";
        skip.checked = S.skipExisting;
        skip.addEventListener("change", () => { S.skipExisting = skip.checked; });
        skipRow.appendChild(skip);
        skipRow.appendChild(document.createTextNode("同じnamespaceに同名で登録済みのページはスキップする（再クロール時のAPIコスト削減）"));
        details.appendChild(skipRow);
        wrap.appendChild(details);
      }
      parent.appendChild(wrap);
    }

    function renderQaInput(parent) {
      const wrap = mk("div", "modal-fields");
      // 未入力の行の警告。入力のたびに更新する（再描画だと入力中のフォーカスが外れるため）
      const warn = mk("p", "modal-error");
      function refreshQaWarning() {
        const count = incompletePairs();
        warn.textContent = "質問・回答のどちらかが未入力の行が" + count + "件あります。このまま進むと、それらは登録されません。";
        warn.style.display = count > 0 ? "" : "none";
      }
      S.pairs.forEach((pair, index) => {
        const box = mk("div", "qa-pair");
        const head = mk("div", "head");
        head.appendChild(mk("strong", "", "Q&A " + (index + 1)));
        if (S.pairs.length > 1) {
          const remove = mk("button", "icon-btn");
          remove.appendChild(iconEl("close"));
          remove.setAttribute("aria-label", "削除");
          remove.type = "button";
          remove.addEventListener("click", () => { S.pairs.splice(index, 1); render(); });
          head.appendChild(remove);
        }
        box.appendChild(head);
        const q = document.createElement("textarea");
        q.rows = 2;
        q.placeholder = "質問（例: HyDEとは何ですか？）";
        q.value = pair.question;
        q.addEventListener("input", () => { pair.question = q.value; refreshQaWarning(); updateFooter(); });
        const a = document.createElement("textarea");
        a.rows = 3;
        a.placeholder = "回答";
        a.value = pair.answer;
        a.addEventListener("input", () => { pair.answer = a.value; refreshQaWarning(); updateFooter(); });
        box.appendChild(q);
        box.appendChild(a);
        wrap.appendChild(box);
      });
      wrap.appendChild(warn);
      refreshQaWarning();
      const actions = mk("div");
      actions.style.display = "flex";
      actions.style.gap = ".5rem";
      actions.style.flexWrap = "wrap";
      actions.appendChild(modalButton("＋ Q&Aを追加", "", () => { S.pairs.push({ question: "", answer: "" }); render(); }));
      const csvInput = document.createElement("input");
      csvInput.type = "file";
      csvInput.accept = ".csv,text/csv";
      csvInput.hidden = true;
      csvInput.addEventListener("change", async () => {
        const file = csvInput.files && csvInput.files[0];
        csvInput.value = "";
        if (!file) return;
        const text = await file.text();
        setCsv(file.name, text);
      });
      actions.appendChild(csvInput);
      actions.appendChild(modalButton("CSVを読み込む", "", () => csvInput.click()));
      wrap.appendChild(actions);
      const details = document.createElement("details");
      details.open = S.csvText.length > 0;
      details.appendChild(mk("summary", "", "CSVを貼り付ける（ヘッダー行に question, answer 列）"));
      const area = document.createElement("textarea");
      area.rows = 5;
      area.style.fontFamily = "monospace";
      area.placeholder = "question,answer" + KB_NL + "HyDEとは,仮の回答を先に生成してから検索する手法です";
      area.value = S.csvText;
      area.addEventListener("input", () => { setCsv(S.csvName, area.value, true); });
      details.appendChild(area);
      if (S.csvText.trim()) details.appendChild(mk("p", "modal-note", "CSV: 約" + S.csvRows + "行を一括登録します" + (S.csvName ? "（" + S.csvName + "）" : "")));
      wrap.appendChild(details);
      const notion = mk("label", "check-row");
      const notionBox = document.createElement("input");
      notionBox.type = "checkbox";
      notionBox.checked = S.alsoNotion;
      notionBox.addEventListener("change", () => { S.alsoNotion = notionBox.checked; });
      notion.appendChild(notionBox);
      notion.appendChild(document.createTextNode("このnamespaceの同期先Notion DBにもページを作成する（Q&Aの手入力分のみ。namespaceにNotion DB設定が必要）"));
      wrap.appendChild(notion);
      parent.appendChild(wrap);
    }

    function setCsv(name, text, typing) {
      S.csvName = typing ? "" : name;
      S.csvText = text;
      const lines = text.split(KB_NL).filter((line) => line.trim());
      S.csvRows = Math.max(lines.length - 1, 0);
      const header = (lines[0] || "").toLowerCase();
      S.error = text.trim() && !(header.indexOf("question") >= 0 && header.indexOf("answer") >= 0) ? "CSVのヘッダー行に question と answer の列が必要です" : "";
      if (typing) updateFooter(); else render();
    }

    function renderItems(parent, showStatus) {
      const list = mk("ul", "file-list");
      S.items.forEach((item, index) => {
        const li = mk("li", "file-row vertical");
        const line = mk("div", "line");
        line.appendChild(iconSpan("", item.icon));
        line.appendChild(mk("span", "name", item.label));
        if (showStatus) {
          const status = S.status[index];
          const labels = { pending: "待機中", running: "登録中…", done: "完了", error: "失敗", skipped: "中断" };
          const badge = mk("span", "badge " + (status === "done" ? "ok" : status === "error" ? "error" : status === "running" ? "running" : ""), labels[status] || "");
          line.appendChild(badge);
        }
        li.appendChild(line);
        if (showStatus && S.detail[index] && S.status[index] !== "error") li.appendChild(mk("div", "detail", S.detail[index]));
        if (showStatus && S.status[index] === "running" && S.frac[index] !== null && S.frac[index] !== undefined) {
          const itemBar = mk("div", "item-bar");
          const itemFill = mk("div");
          itemFill.style.width = Math.round(S.frac[index] * 100) + "%";
          itemBar.appendChild(itemFill);
          li.appendChild(itemBar);
        }
        if (showStatus && S.status[index] === "error" && S.message[index]) li.appendChild(mk("div", "err", S.message[index]));
        list.appendChild(li);
      });
      parent.appendChild(list);
    }

    function counts() {
      return {
        done: S.status.filter((s) => s === "done").length,
        error: S.status.filter((s) => s === "error").length,
        skipped: S.status.filter((s) => s === "skipped").length,
      };
    }

    function updateFooter() {
      modal.footer.innerHTML = "";
      if (S.screen === "input") {
        modal.footer.appendChild(modalButton("キャンセル", "", () => modal.close()));
        const next = modalButton("次へ", "primary", () => { S.items = buildItems(); S.status = S.items.map(() => "pending"); S.frac = S.items.map(() => null); S.detail = S.items.map(() => ""); S.message = S.items.map(() => ""); S.screen = "review"; S.error = ""; render(); });
        next.disabled = !canProceed() || (S.method === "qa" && S.error !== "");
        modal.footer.appendChild(next);
      } else if (S.screen === "review") {
        modal.footer.appendChild(modalButton("戻る", "", () => { S.screen = "input"; render(); }));
        modal.footer.appendChild(modalButton("登録開始", "primary", () => startRun(null)));
      } else if (S.screen === "progress") {
        const note = mk("span", "grow", "登録中です。画面を閉じずにお待ちください");
        modal.footer.appendChild(note);
        modal.footer.appendChild(modalButton("残りを中断", "", () => { S.stop = true; }));
      } else {
        const c = counts();
        modal.footer.appendChild(mk("span", "grow", c.done + "/" + S.items.length + "件を登録しました" + (c.error ? "（失敗 " + c.error + "件）" : "") + (c.skipped ? "（中断 " + c.skipped + "件）" : "")));
        const retry = S.status.map((s, i) => (s === "error" || s === "skipped" ? i : -1)).filter((i) => i >= 0);
        if (retry.length > 0) modal.footer.appendChild(modalButton("失敗・中断した分だけ再実行", "", () => startRun(retry)));
        modal.footer.appendChild(modalButton("続けて追加", "", () => { S.screen = "input"; S.method = null; S.files = []; S.urlText = ""; S.urlTitle = ""; S.pairs = [{ question: "", answer: "" }]; S.csvName = ""; S.csvText = ""; S.csvRows = 0; S.error = ""; render(); }));
        modal.footer.appendChild(modalButton("閉じる", "primary", () => modal.close()));
      }
    }

    function render() {
      const body = modal.body;
      body.innerHTML = "";
      renderStepper(body);
      if (S.screen === "input") {
        modal.setSubtitle("登録先: " + (S.namespace || "（未選択）"));
        renderNamespacePicker(body);
        const cards = mk("div", "method-cards");
        KB_METHODS.forEach((method) => {
          const card = mk("button", "method-card" + (S.method === method.key ? " selected" : ""));
          card.type = "button";
          card.appendChild(iconSpan("method-icon", method.icon));
          card.appendChild(mk("strong", "", method.title));
          card.appendChild(mk("small", "", method.description));
          card.addEventListener("click", () => { S.method = method.key; S.error = ""; render(); });
          cards.appendChild(card);
        });
        body.appendChild(cards);
        if (S.method) {
          const grid = mk("div", "modal-grid");
          const main = mk("div");
          if (S.method === "file") renderFileInput(main);
          else if (S.method === "url") renderUrlInput(main);
          else renderQaInput(main);
          grid.appendChild(main);
          const tips = mk("aside", "modal-tips");
          tips.appendChild(mk("h4", "", "ⓘ 登録のポイント"));
          const ul = mk("ul");
          KB_TIPS[S.method].forEach((tip) => { const li = mk("li"); li.appendChild(iconSpan("tip-check", "check")); li.appendChild(mk("span", "", tip)); ul.appendChild(li); });
          tips.appendChild(ul);
          grid.appendChild(tips);
          body.appendChild(grid);
        }
      } else if (S.screen === "review") {
        modal.setSubtitle("登録先: " + S.namespace);
        body.appendChild(mk("p", "modal-note", "次の" + S.items.length + "件を「" + S.namespace + "」へ登録します。内容を確認して「登録開始」を押してください。"));
        renderItems(body, false);
      } else {
        modal.setSubtitle("登録先: " + S.namespace);
        const c = counts();
        const finished = c.done + c.error + c.skipped;
        if (S.screen === "progress") {
          // 全体の割合 = (完了した件数 + 実行中の件の進み具合) / 件数。実行中の件に割合が無い（ファイル変換など）ときは、
          // 偽の50%を出さず、動く帯にして、割合は完了した件数だけで出す。
          const runningIndex = S.status.indexOf("running");
          const runningFrac = runningIndex >= 0 ? S.frac[runningIndex] : null;
          const indeterminate = runningIndex >= 0 && (runningFrac === null || runningFrac === undefined);
          const percent = S.items.length ? Math.round(((finished + (runningFrac || 0)) / S.items.length) * 100) : 0;
          const track = mk("div", "progress-track");
          const bar = mk("div", "progress-bar" + (indeterminate ? " indeterminate" : ""));
          bar.style.width = percent + "%";
          track.appendChild(bar);
          body.appendChild(track);
          body.appendChild(mk("p", "modal-note", "全体: " + finished + "/" + S.items.length + " 件完了" + (indeterminate ? "（実行中の1件は、終わりまで時間を読めません）" : "（" + percent + "%）")));
        } else {
          body.appendChild(mk("p", "modal-note", c.error || c.skipped ? "登録結果（一部が完了していません）" : "登録が完了しました"));
        }
        renderItems(body, true);
      }
      if (S.error) body.appendChild(mk("p", "modal-error", S.error));
      updateFooter();
    }

    function refreshKnowledgeLists() {
      loadKbHistory();
      loadKbOverview();
      if (kbList.ready) loadKbList();
      refreshConnectedSystems();
      refreshAdminSummary();
    }
    render();
  }
  $("openKnowledgeModalBtn").addEventListener("click", openKnowledgeModal);

  // ---------- 管理タブ：連携するシステム（ポップアップ、2026-10-08追加） ----------
  // 別プロジェクトの「連携するシステムを追加」（システムの選択グリッド → 詳細ポップアップ）を参考にした。
  // 公式MCP（Notion・Atlassian）と、ナレッジ同期用のOAuth接続（Jira・Backlog・Googleカレンダー・Slack）を
  // 同じ入口から選べる。同期するプロジェクト等の細かい設定は、従来どおり「連携」タブで行う。
  const SYSTEM_DEFS = [
    { id: "mcp:notion", kind: "mcp", group: "mcp", provider: "notion", name: "Notion", brand: "Notion", icon: "note",
      description: "ページの検索・閲覧（公式MCP）",
      access: "Notionのページ・データベースを検索・閲覧できます。読み取りのツールは確認なしで使えます。書き込み（作成・更新・削除・送信）のツールは、「自分用」の接続で、ツールの選択で許可したものだけが、実行の前に毎回、確認つきで使えます。" },
    { id: "mcp:github", kind: "mcp", group: "mcp", provider: "github", name: "GitHub", brand: "GitHub", icon: "branch",
      description: "リポジトリ・課題・プルリクエストの検索と閲覧（公式MCP）",
      access: "リポジトリのコード・課題・プルリクエストを検索・閲覧できます。読み取りのツールは確認なしで使えます。書き込み（作成・更新・削除・送信）のツールは、「自分用」の接続で、ツールの選択で許可したものだけが、実行の前に毎回、確認つきで使えます。事前にGitHubのOAuthアプリを作り、Client ID/Secretをsecretに登録する必要があります。" },
    { id: "mcp:slack", kind: "mcp", group: "mcp", provider: "slack", name: "Slack（公式MCP）", brand: "Slack", icon: "chat",
      description: "メッセージ・チャンネル・キャンバスの検索と閲覧（公式MCP）",
      access: "自分が見られるチャンネルのメッセージとキャンバスを検索・閲覧できます。読み取りのツールは確認なしで使えます。書き込み（作成・更新・削除・送信）のツールは、「自分用」の接続で、ツールの選択で許可したものだけが、実行の前に毎回、確認つきで使えます。事前にSlackアプリでMCPを有効にし、Client ID/Secretをsecretに登録する必要があります。" },
    { id: "mcp:gmail", kind: "mcp", group: "mcp", provider: "gmail", name: "Gmail（公式MCP）", brand: "Google", icon: "mail",
      description: "メールの検索と閲覧（Google公式MCP・Developer Preview）",
      access: "接続したアカウントのメールを検索・閲覧できます（gmail.readonly）。読み取りのツールは確認なしで使えます。書き込み（作成・更新・削除・送信）のツールは、「自分用」の接続で、ツールの選択で許可したものだけが、実行の前に毎回、確認つきで使えます。Google Workspace Developer Previewへの参加が必要です。" },
    { id: "mcp:gdrive", kind: "mcp", group: "mcp", provider: "gdrive", name: "Google Drive（公式MCP）", brand: "Google", icon: "drive",
      description: "ファイルの検索と閲覧（Google公式MCP・Developer Preview）",
      access: "接続したアカウントのDriveのファイルを検索・閲覧できます（drive.readonly）。読み取りのツールは確認なしで使えます。書き込み（作成・更新・削除・送信）のツールは、「自分用」の接続で、ツールの選択で許可したものだけが、実行の前に毎回、確認つきで使えます。Google Workspace Developer Previewへの参加が必要です。" },
    { id: "mcp:gcalendar", kind: "mcp", group: "mcp", provider: "gcalendar", name: "Google カレンダー（公式MCP）", brand: "Google", icon: "calendar",
      description: "予定の検索と空き時間の確認（Google公式MCP・Developer Preview）",
      access: "予定の検索と空き時間の確認ができます（読み取り専用）。読み取りのツールは確認なしで使えます。書き込み（作成・更新・削除・送信）のツールは、「自分用」の接続で、ツールの選択で許可したものだけが、実行の前に毎回、確認つきで使えます。Google Workspace Developer Previewへの参加が必要です。" },
    { id: "mcp:vercel", kind: "mcp", group: "mcp", provider: "vercel", name: "Vercel", brand: "Vercel", icon: "branch",
      description: "プロジェクト・デプロイの確認とログの調査（公式MCP）",
      access: "Vercelのプロジェクト・デプロイの状況、ビルドやランタイムのログを確認し、ドキュメントを検索できます。読み取りのツールは確認なしで使えます。書き込み（作成・更新・削除・送信）のツールは、「自分用」の接続で、ツールの選択で許可したものだけが、実行の前に毎回、確認つきで使えます。接続できるアプリはVercel側で承認されたものに限られる場合があります。" },
    { id: "mcp:canva", kind: "mcp", group: "mcp", provider: "canva", name: "Canva", brand: "Canva", icon: "pen",
      description: "デザインの検索・閲覧・作成、企画書・スライドの書き出し（公式MCP）",
      access: "Canvaのデザインを検索・閲覧し、新しいデザインの作成や書き出しができます。読み取りのツールは確認なしで使えます。書き込み（作成・更新・削除・送信）のツールは、「自分用」の接続で、ツールの選択で許可したものだけが、実行の前に毎回、確認つきで使えます。" },
    { id: "mcp:figma", kind: "mcp", group: "mcp", provider: "figma", name: "Figma", brand: "Figma", icon: "pen",
      description: "デザインファイルの内容の閲覧（公式MCP）",
      access: "Figmaのデザインファイルの構造・コンポーネント情報を閲覧できます。読み取りのツールは確認なしで使えます。書き込み（作成・更新・削除・送信）のツールは、「自分用」の接続で、ツールの選択で許可したものだけが、実行の前に毎回、確認つきで使えます。" },
    { id: "mcp:cfdocs", kind: "mcp", group: "mcp", provider: "cfdocs", name: "Cloudflare Docs", brand: "Cloudflare", icon: "book",
      description: "Cloudflare公式ドキュメントの検索（公式MCP・認証なし）",
      access: "Workers・D1・Vectorizeなど、Cloudflareの公式ドキュメントを検索します。このシステム自身の基盤の資料に当たれます。認証は不要で、公開情報だけを扱います。" },
    { id: "oauth:jira", kind: "oauth", group: "sync", service: "jira", name: "Jira（課題の同期）", brand: "Atlassian", icon: "ticket",
      description: "課題をナレッジとして毎日同期",
      access: "Jiraのプロジェクトの課題（要約・説明・種別・ステータス）を読み取り、ナレッジとして登録します。読み取り専用（read:jira-work）です。" },
    { id: "oauth:backlog", kind: "oauth", group: "sync", service: "backlog", needsSpace: true, name: "Backlog（課題の同期）", brand: "Backlog", icon: "folder",
      description: "課題をナレッジとして毎日同期",
      access: "Backlogのプロジェクトの課題を読み取り、ナレッジとして登録します。認証の前に、スペースURL（例: yourspace.backlog.com）を入力してください。" },
    { id: "oauth:google_drive", kind: "oauth", group: "sync", service: "google_drive", name: "Google Drive", brand: "Google", icon: "drive",
      description: "フォルダ内のドキュメントをナレッジとして同期",
      access: "選んだフォルダ内のファイル（Googleドキュメント・PDFなど）を読み取って登録します。読み取り専用（drive.readonly）で、接続したアカウントが見えるフォルダが対象です。" },
    { id: "oauth:gmail", kind: "oauth", group: "sync", service: "gmail", name: "Gmail（メールの同期）", brand: "Google", icon: "mail",
      description: "検索式に合うメールをナレッジとして同期",
      access: "検索式（例: ラベル）に合うメールの件名・差出人・日時・本文を読み取って登録します。読み取り専用（gmail.readonly）で、添付ファイルは取り込みません。登録したメールは、そのnamespaceにアクセスできる全員が検索できます。" },
    { id: "oauth:google_calendar", kind: "oauth", group: "sync", service: "google_calendar", name: "Google カレンダー", brand: "Google", icon: "calendar",
      description: "予定をナレッジとして毎日同期",
      access: "選んだカレンダーの予定（タイトル・日時・場所・説明）を、過去7日〜未来90日分、読み取って登録します。" },
    { id: "key:google_maps", kind: "key", group: "sync", service: "google_maps", name: "Google マップ", brand: "Google", icon: "pin",
      description: "場所の情報（住所・電話番号・営業時間）を登録",
      access: "場所名・住所で検索し、住所・電話番号・営業時間などをナレッジとして登録します（単発の登録で、継続同期ではありません）。認証ではなくAPIキーを使い、管理者がWorkerのsecret（GOOGLE_MAPS_API_KEY）として設定します。" },
    { id: "oauth:slack", kind: "oauth", group: "sync", service: "slack", adminOnly: true, name: "Slack（通知）", brand: "Slack", icon: "chat",
      description: "ヘルスチェック・アラートの通知先",
      access: "選んだチャンネルへ、ヘルスチェックのアラートなどの通知を送ります（管理者のみ）。" },
    { id: "plan", kind: "plan", group: "other", name: "その他のシステム", brand: "", icon: "plus",
      description: "Zoom・Asanaなど（準備中）", access: "" },
  ];

  // true の間は「自分用」（ユーザーごとの接続）として公式MCPを扱う（openSystemsModal(null, true)）。
  let systemsMine = false;
  const mineScope = () => (systemsMine ? { scope: "user" } : {});

  async function loadSystemStates() {
    const state = { mcp: {}, oauth: {} };
    const [mcpRes, oauthRes] = await Promise.allSettled([api("/admin/mcp/status", mineScope()), systemsMine ? Promise.resolve({}) : api("/admin/oauth/status", {})]);
    if (mcpRes.status === "fulfilled") mcpRes.value.providers.forEach((p) => { state.mcp[p.id] = p; });
    if (oauthRes.status === "fulfilled") state.oauth = oauthRes.value;
    return state;
  }

  // 1つのシステムの状態。connected / reauth / chip（アカウント・サイト名など）
  function systemInfo(def, state) {
    if (def.kind === "mcp") {
      const p = state.mcp[def.provider];
      if (!p) return { connected: false, reauth: false, chip: "", chatEnabled: false };
      return { connected: p.connected, reauth: p.status === "reauth_required", chip: "", chatEnabled: p.chatEnabled, setupRequired: !!p.setupRequired, setupHint: p.setupHint || "", noAuth: !!p.noAuth };
    }
    if (def.kind === "oauth" || def.kind === "key") {
      const o = state.oauth[def.service];
      return { connected: !!(o && o.connected), reauth: false, chip: o && o.connected ? (o.label || "") : "", chatEnabled: false };
    }
    return { connected: false, reauth: false, chip: "", chatEnabled: false };
  }

  function statusBadge(info) {
    if (info.reauth) return mk("span", "badge error", "要再認証");
    if (info.connected) return mk("span", "badge ok", "連携済み");
    return null;
  }

  // 「連携中のシステム」カード（ナレッジ登録タブ）
  async function refreshConnectedSystems() {
    const list = $("connectedSystemsList");
    if (!list) return;
    try {
      const state = await loadSystemStates();
      list.innerHTML = "";
      const rows = SYSTEM_DEFS.filter((d) => d.kind !== "plan").map((d) => ({ d, info: systemInfo(d, state) })).filter((r) => r.info.connected || r.info.reauth);
      if (rows.length === 0) {
        list.appendChild(mk("li", "conn-empty", "連携しているシステムはまだありません。「連携するシステムを追加」から接続できます。"));
        return;
      }
      rows.forEach(({ d, info }) => {
        const li = mk("li", "conn-row");
        li.tabIndex = 0;
        li.appendChild(statusBadge(info));
        li.appendChild(mk("strong", "", d.name));
        if (info.chip) li.appendChild(mk("span", "chip", info.chip));
        if (info.chatEnabled) li.appendChild(mk("span", "chip ok", "チャットで使用中"));
        li.appendChild(mk("span", "conn-desc", d.description));
        const open = () => openSystemsModal(d.id);
        li.addEventListener("click", open);
        li.addEventListener("keydown", (event) => { if (event.key === "Enter") open(); });
        list.appendChild(li);
      });
    } catch (e) {
      list.innerHTML = "";
      list.appendChild(mk("li", "conn-empty", "状態を取得できませんでした: " + e.message));
    }
  }

  async function openSystemsModal(focusId, mine) {
    systemsMine = !!mine;
    const isAdmin = currentUserRole === "admin" || systemsMine;
    const modal = openModal({ title: systemsMine ? "自分用の公式MCP" : "連携するシステムを追加", subtitle: "連携したいシステムを選択してください。選択後、各サービスの認証画面に移行します。", wide: true,
      onClose: () => { const wasMine = systemsMine; systemsMine = false; if (!wasMine) { refreshConnectedSystems(); loadMcpStatus(); loadOAuthStatus(); } } });
    let state = await loadSystemStates();
    const DEFS = systemsMine ? SYSTEM_DEFS.filter((d) => d.kind === "mcp") : SYSTEM_DEFS;
    let selected = DEFS.find((d) => d.id === focusId) || null;

    function renderGrid() {
      modal.setTitle(systemsMine ? "自分用の公式MCP" : "連携するシステムを追加");
      modal.setSubtitle(systemsMine ? "自分のアカウントで接続すると、自分のチャットだけでそのツール（読み取り専用）を使えます。" : "連携したいシステムを選択してください。選択後、各サービスの認証画面に移行します。");
      modal.body.innerHTML = "";
      modal.footer.innerHTML = "";
      const GROUPS = [["mcp", "公式MCPサーバー（チャットから使う）"], ["sync", "ナレッジの同期（毎日・手動）"], ["other", "その他"]];
      GROUPS.forEach(([groupKey, groupTitle]) => {
      const defs = DEFS.filter((d) => d.group === groupKey);
      if (defs.length === 0) return;
      modal.body.appendChild(mk("h4", "sys-group-title", groupTitle));
      const grid = mk("div", "sys-grid");
      defs.forEach((def) => {
        const info = systemInfo(def, state);
        const card = mk("button", "sys-card");
        card.type = "button";
        card.appendChild(iconSpan("sys-icon", def.icon));
        const text = mk("span", "sys-text");
        const title = mk("strong", "", def.name);
        const badge = statusBadge(info);
        if (badge) title.appendChild(badge);
        text.appendChild(title);
        text.appendChild(mk("small", "", def.description));
        card.appendChild(text);
        card.appendChild(mk("span", "sys-chevron", "›"));
        card.addEventListener("click", () => { selected = def; renderDetail(); });
        grid.appendChild(card);
      });
      modal.body.appendChild(grid);
      });
      modal.footer.appendChild(modalButton("キャンセル", "", () => modal.close()));
    }

    function detailRow(icon, label, value) {
      const row = mk("div", "sys-row");
      const labelEl = mk("span", "sys-row-label");
      labelEl.appendChild(iconSpan("row-icon", icon));
      labelEl.appendChild(document.createTextNode(label));
      row.appendChild(labelEl);
      row.appendChild(mk("span", "sys-val", value));
      return row;
    }

    function renderDetail() {
      const def = selected;
      const info = systemInfo(def, state);
      modal.body.innerHTML = "";
      modal.footer.innerHTML = "";
      if (def.kind === "plan") {
        modal.setTitle("その他のシステム");
        modal.setSubtitle("今後対応を予定しているシステムです。");
        const list = mk("ul", "modal-note");
        ["Zoom・Asana など、他社の公式MCPサーバー（OAuthアプリの準備が要るもの）", "Backlogの公式MCP（自分でホストする方式のため、公式のホスト先ができたら対応）"].forEach((text) => list.appendChild(mk("li", "", text)));
        modal.body.appendChild(list);
        modal.body.appendChild(mk("p", "modal-note", "サービスを足すには、src/mcp/providers.ts に公式MCPサーバーのURLを1件登録します（詳しくは docs/mcp-client.md）。"));
        modal.footer.appendChild(modalButton("← 一覧へ", "", () => { selected = null; renderGrid(); }));
        return;
      }
      modal.setTitle(def.name + "と連携");
      modal.setSubtitle(def.kind === "key" ? def.name + "は、APIキーで場所の情報を取得して登録します。" : info.noAuth ? def.name + "は認証なしで使えます。有効にすると、チャットから検索できるようになります。" : def.name + "をこのシステムに連携します。認証後、許可した情報を検索・同期に利用できるようになります。");

      const hero = mk("div", "sys-hero");
      hero.appendChild(iconSpan("sys-icon big", def.icon));
      const heroText = mk("div");
      const heroTitle = mk("h4", "", def.name);
      const badge = statusBadge(info);
      if (badge) heroTitle.appendChild(badge);
      heroText.appendChild(heroTitle);
      heroText.appendChild(mk("p", "", def.description));
      if (info.connected && info.chip) heroText.appendChild(mk("p", "sys-account", "連携アカウント：" + info.chip));
      hero.appendChild(heroText);
      modal.body.appendChild(hero);
      if (info.reauth) modal.body.appendChild(mk("p", "modal-error", "連携の有効期限が切れたか、取り消されました。もう一度認証してください。"));

      const rows = mk("div", "sys-rows");
      rows.appendChild(detailRow("user", "対象", "この管理画面（デプロイ全体）。連携した方の権限で動きます"));
      rows.appendChild(detailRow("link", "連携サービス", def.name));
      rows.appendChild(detailRow("lock", "アクセス範囲", def.access));
      rows.appendChild(detailRow("shield", "セキュリティ", def.kind === "key" ? "APIキーはWorkerのsecretとして保管され、画面には表示されません。変更・削除は管理者がsecretで行います。" : info.noAuth ? "認証情報は扱いません。公開されているドキュメントだけを検索し、質問文の一部が検索語として送られます。" : "認証は" + def.brand + "側で行われ、パスワードはこのシステムには渡りません。許可した内容はいつでも解除できます。"));
      modal.body.appendChild(rows);

      const canOperate = def.kind === "mcp" ? isAdmin : (def.adminOnly ? isAdmin : true);
      if (!canOperate) modal.body.appendChild(mk("p", "modal-note", "接続・設定は管理者だけが行えます。"));

      let spaceInput = null;
      if (def.needsSpace && !info.connected && canOperate) {
        const field = mk("div", "modal-fields");
        field.appendChild(mk("label", "", "スペースURL"));
        spaceInput = document.createElement("input");
        spaceInput.type = "text";
        spaceInput.placeholder = "例: yourspace.backlog.com";
        field.appendChild(spaceInput);
        modal.body.appendChild(field);
      }

      if (def.kind === "mcp" && isAdmin && info.connected) {
        const panel = mk("div", "sys-panel");
        panel.appendChild(mk("h4", "", "チャットで使うツール"));
        const row = mk("label", "check-row");
        row.style.display = "flex";
        row.style.gap = ".4rem";
        const toggle = document.createElement("input");
        toggle.type = "checkbox";
        toggle.checked = info.chatEnabled;
        toggle.addEventListener("change", async () => {
          try { await api("/admin/mcp/set-chat", { provider: def.provider, enabled: toggle.checked, ...mineScope() }); showToast(toggle.checked ? "チャットで使うようにしました" : "チャットでは使わないようにしました", "success"); state = await loadSystemStates(); }
          catch (e) { toggle.checked = !toggle.checked; showToast("変更に失敗しました: " + e.message, "error"); }
        });
        row.appendChild(toggle);
        row.appendChild(document.createTextNode("RAGチャットでこのサービスのツールを使う（読み取り専用のみ）"));
        panel.appendChild(row);
        const toolsBox = mk("div");
        toolsBox.appendChild(mk("p", "modal-note", "ツール一覧を取得しています…"));
        panel.appendChild(toolsBox);
        modal.body.appendChild(panel);
        loadSystemTools(def, toolsBox, false);
      }
      if (def.kind === "mcp" && info.setupRequired) {
        const panel = mk("div", "sys-panel");
        panel.appendChild(mk("h4", "", "接続の前に準備が必要です"));
        panel.appendChild(mk("p", "modal-note", info.setupHint));
        modal.body.appendChild(panel);
      }
      if (def.kind === "oauth" || def.kind === "key") {
        const panel = mk("div", "sys-panel");
        panel.appendChild(mk("h4", "", "同期の設定"));
        panel.appendChild(mk("p", "modal-note", def.kind === "key" ? "場所の登録は、ナレッジ登録タブの「同期・通知の設定」にある「Googleマップ」で行います。" : "同期するプロジェクト・カレンダー・通知先などは、ナレッジ登録タブの「同期・通知の設定」で設定します。"));
        panel.appendChild(modalButton("同期・通知の設定を開く", "", () => { modal.close(); const tab = document.querySelector('button[data-subtab="knowledge"]'); if (tab) tab.click(); const d = $("syncSettings"); if (d) { d.open = true; d.scrollIntoView({ behavior: scrollMode(), block: "start" }); } }));
        modal.body.appendChild(panel);
      }

      modal.footer.appendChild(modalButton("キャンセル", "", () => { selected = null; renderGrid(); }));
      if (canOperate && def.kind !== "key" && !(def.kind === "mcp" && info.setupRequired && !info.connected && !info.reauth)) {
        const disconnectable = def.kind === "mcp" ? (info.connected || info.reauth) : info.connected;
        if (disconnectable) {
          modal.footer.appendChild(modalButton("連携を解除", "danger", async () => {
            if (!confirm(def.name + "との連携を解除しますか？")) return;
            try {
              await api(def.kind === "mcp" ? "/admin/mcp/disconnect" : "/admin/oauth/" + def.service + "/disconnect", def.kind === "mcp" ? { provider: def.provider, ...mineScope() } : {});
              showToast("解除しました", "success");
              state = await loadSystemStates();
              renderDetail();
            } catch (e) { showToast("解除に失敗しました: " + e.message, "error"); }
          }));
        }
        const label = info.noAuth ? "有効にする（認証不要）" : info.connected || info.reauth ? "再認証する" : def.brand + "で認証する" + (def.kind === "mcp" ? "（公式MCP）" : "");
        if (!(info.noAuth && info.connected)) modal.footer.appendChild(modalButton(label, "primary", () => {
          if (def.kind === "mcp") { startOAuthConnect("mcp/" + def.provider, systemsMine ? { owner: "me" } : undefined); return; }
          if (def.needsSpace) {
            const space = spaceInput ? spaceInput.value.trim() : "";
            if (!space) { showToast("スペースURLを入力してください", "error"); return; }
            startOAuthConnect(def.service, { space });
            return;
          }
          startOAuthConnect(def.service);
        }));
      }
    }

    if (selected) renderDetail(); else renderGrid();
  }

  async function loadSystemTools(def, box, refresh) {
    try {
      const data = await api("/admin/mcp/tools", { provider: def.provider, refresh, ...mineScope() });
      box.innerHTML = "";
      box.appendChild(mk("p", "modal-note", "使うツールを選びます（未選択のものは使われません）。モデルに見せるツールは少ないほど選びやすくなります。"));
      const list = mk("ul", "mcp-tools");
      const checks = [];
      data.tools.forEach((tool) => {
        const li = mk("li");
        const label = mk("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = tool.enabled;
        checks.push([tool.name, input]);
        label.appendChild(input);
        const text = mk("span");
        const name = mk("strong", "", tool.name);
        name.appendChild(document.createTextNode(" "));
        name.appendChild(mk("span", "badge " + (tool.readOnly ? "ok" : ""), tool.readOnly ? "読み取り" : "書き込みの可能性（チェックすると、自分用の接続で、確認つきで使えます）"));
        text.appendChild(name);
        text.appendChild(mk("small", "", (tool.description || "").slice(0, 160)));
        label.appendChild(text);
        li.appendChild(label);
        list.appendChild(li);
      });
      box.appendChild(list);
      const actions = mk("div");
      actions.style.display = "flex";
      actions.style.gap = ".5rem";
      actions.appendChild(modalButton("ツールの選択を保存", "primary", async () => {
        try { await api("/admin/mcp/set-tools", { provider: def.provider, tools: checks.filter((c) => c[1].checked).map((c) => c[0]), ...mineScope() }); showToast("保存しました", "success"); }
        catch (e) { showToast("保存に失敗しました: " + e.message, "error"); }
      }));
      actions.appendChild(modalButton("一覧を再取得", "", () => { box.innerHTML = ""; box.appendChild(mk("p", "modal-note", "取得しています…")); loadSystemTools(def, box, true); }));
      box.appendChild(actions);
    } catch (e) {
      box.innerHTML = "";
      box.appendChild(mk("p", "modal-error", "ツール一覧を取得できませんでした: " + e.message));
    }
  }

  $("openSystemsModalBtn").addEventListener("click", () => openSystemsModal(null));

  // 「連携」タブの公式MCPセクション（状態の一覧）
  let mcpProviders = [];
  async function loadMcpStatus() {
    const list = $("mcpStatusList");
    if (!list) return;
    try {
      const data = await api("/admin/mcp/status", {});
      mcpProviders = data.providers;
      list.innerHTML = "";
      mcpProviders.forEach((p) => {
        const li = mk("li");
        li.appendChild(mk("strong", "", p.label));
        li.appendChild(mk("span", "badge " + (p.connected ? "ok" : p.status === "reauth_required" ? "error" : ""), p.status === "reauth_required" ? "要再認証" : p.connected ? "接続済み" : "未接続"));
        if (p.connected && p.chatEnabled) li.appendChild(mk("span", "badge ok", "チャットで使用中"));
        list.appendChild(li);
      });
    } catch (e) {
      list.innerHTML = "";
      list.appendChild(mk("li", "hint", "状態を取得できませんでした: " + e.message));
    }
  }

  // ---------- 管理タブ：登録済みナレッジ（一覧・検索・削除、2026-10-08） ----------
  // 以前は「登録済みファイル一覧・個別削除」でnamespaceを手入力して読み込む形だった。
  // 別プロジェクトの「登録済みナレッジ」カードを参考に、namespaceを選択式にし、検索・ページ送り・
  // 種類と更新日時の表示を足した。削除は従来どおり1件ずつ（opId単位の一括取り消しはシステムタブ）。
  const KB_SORT_STORAGE = "ragPocKbSort";
  const KB_SORT_SPECS = {
    name: () => [{ get: (i) => i.file, type: "text" }],
    updated: () => [{ get: (i) => i.updatedAt, type: "number" }, { get: (i) => i.file, type: "text" }],
    kind: () => [{ get: (i) => kbKind(i), type: "text" }, { get: (i) => i.file, type: "text" }],
  };
  // 並べ替えの状態（key: name / updated / kind、dir: 1 昇順・-1 降順）。選んだ状態は、ブラウザに覚えておく。
  function loadKbSort() {
    try {
      const parts = String(localStorage.getItem(KB_SORT_STORAGE) || "").split("-");
      if (KB_SORT_SPECS[parts[0]] && (parts[1] === "asc" || parts[1] === "desc")) return { key: parts[0], dir: parts[1] === "desc" ? -1 : 1 };
    } catch { /* 保存できない環境では、既定のまま */ }
    return { key: "name", dir: 1 };
  }
  const kbList = { items: [], page: 1, size: 20, query: "", ns: "", ready: false, sort: loadKbSort(), kind: "", lang: "", selected: new Set(), busy: false };
  const KB_BULK_BATCH = 10; // サーバーの MAX_BULK_DELETE（src/kbDocuments.ts）と同じ。1回の呼び出しで消す件数
  function sortKbItems(items, sort) {
    return sortItems(items, KB_SORT_SPECS[sort.key](), sort.dir);
  }
  // 選択肢と、見出しの▲▼を、いまの状態に合わせる
  function syncKbSortUi() {
    const select = $("kbListSort");
    if (select) select.value = kbList.sort.key + "-" + (kbList.sort.dir === -1 ? "desc" : "asc");
    document.querySelectorAll("#kbListTable th[data-sort-key]").forEach((th) => {
      const active = th.dataset.sortKey === kbList.sort.key;
      th.classList.add("sortable");
      th.setAttribute("aria-sort", active ? (kbList.sort.dir === -1 ? "descending" : "ascending") : "none");
    });
  }
  function setKbSort(key, dir) {
    kbList.sort = { key, dir };
    try { localStorage.setItem(KB_SORT_STORAGE, key + "-" + (dir === -1 ? "desc" : "asc")); } catch { /* 保存できなくても、並べ替えはできる */ }
    kbList.page = 1;
    syncKbSortUi();
    renderKbList("");
  }
  const KB_SOURCE_LABELS = { manual: "手動登録", notion: "Notion", drive: "Google Drive", jira: "Jira", backlog: "Backlog", calendar: "カレンダー" };
  function kbKind(item) {
    const ext = kbExt(item.file);
    if (ext === ".pdf") return "PDF";
    if (ext === ".docx") return "Word";
    if (ext === ".pptx") return "PowerPoint";
    if (KB_AV_EXT.includes(ext)) return "音声・動画";
    return KB_SOURCE_LABELS[item.source] || "テキスト";
  }

  async function initKbList() {
    const select = $("kbListNs");
    if (!select || kbList.ready) return;
    const namespaces = await kbLoadNamespaces();
    select.innerHTML = "";
    namespaces.forEach((ns) => { const option = mk("option", "", ns); option.value = ns; select.appendChild(option); });
    const saved = localStorage.getItem(KB_NS_STORAGE) || "";
    kbList.ns = namespaces.includes(saved) ? saved : (namespaces.find((n) => n.indexOf("shared:") === 0) || namespaces[0] || "");
    select.value = kbList.ns;
    kbList.ready = true;
    loadKbList();
  }

  async function loadKbList() {
    if (!kbList.ns) { renderKbList("登録先のnamespaceがありません"); return; }
    $("kbListCount").textContent = "読み込み中…";
    try {
      const data = await api("/admin/kb/list-documents", { namespace: kbList.ns });
      kbList.items = data.documents || (data.files || []).map((file) => ({ file, source: null, updatedAt: null }));
      kbList.page = 1;
      kbList.selected.clear();
      kbRefreshKindOptions();
      renderKbList("");
    } catch (e) {
      kbList.items = [];
      kbList.selected.clear();
      kbRefreshKindOptions();
      renderKbList("取得に失敗しました: " + e.message);
    }
  }

  // ---- 絞り込み（T13）: 種類・言語・名前。検索語は名前の部分一致。 ----
  function kbFiltersActive() { return !!(kbList.query.trim() || kbList.kind || kbList.lang); }
  function kbItemLang(item) { return item.language || "未判定"; }
  function kbFiltered() {
    const query = kbList.query.trim().toLowerCase();
    return sortKbItems(kbList.items.filter((item) =>
      (!query || item.file.toLowerCase().indexOf(query) >= 0)
      && (!kbList.kind || kbKind(item) === kbList.kind)
      && (!kbList.lang || kbItemLang(item) === kbList.lang)), kbList.sort);
  }
  function kbRefreshKindOptions() {
    const select = $("kbListKind");
    if (!select) return;
    const kinds = Array.from(new Set(kbList.items.map(kbKind))).sort();
    if (kbList.kind && kinds.indexOf(kbList.kind) < 0) kbList.kind = "";
    select.textContent = "";
    const all = mk("option", "", "すべて");
    all.value = "";
    select.appendChild(all);
    kinds.forEach((kind) => { const option = mk("option", "", kind); option.value = kind; select.appendChild(option); });
    select.value = kbList.kind;
  }
  function kbResetFilters() {
    kbList.query = ""; kbList.kind = ""; kbList.lang = ""; kbList.page = 1;
    $("kbListSearch").value = "";
    $("kbListKind").value = "";
    $("kbListLang").value = "";
    renderKbList("");
  }

  // ---- 一括削除・全削除 ----
  function updateKbBulkUi(filteredTotal) {
    const selectedBtn = $("kbListDeleteSelected");
    if (!selectedBtn) return;
    const active = kbFiltersActive();
    selectedBtn.textContent = "選んだ" + kbList.selected.size + "件を削除";
    selectedBtn.disabled = kbList.busy || kbList.selected.size === 0;
    const allBtn = $("kbListDeleteAll");
    allBtn.textContent = (active ? "絞り込み結果の全" : "このnamespaceの全") + filteredTotal + "件を削除";
    allBtn.disabled = kbList.busy || filteredTotal === 0;
    $("kbListReset").disabled = !active || kbList.busy;
    $("kbListFilterNote").textContent = active ? kbList.items.length + "件中 " + filteredTotal + "件を表示" : "";
  }
  async function bulkDeleteKb(files) {
    const ns = kbList.ns;
    const note = $("kbListBulkNote");
    kbList.busy = true;
    updateKbBulkUi(kbFiltered().length);
    let deleted = 0;
    let notFound = 0;
    const failed = [];
    let processed = 0;
    try {
      for (let i = 0; i < files.length; i += KB_BULK_BATCH) {
        const group = files.slice(i, i + KB_BULK_BATCH);
        note.textContent = "削除中… " + processed + " / " + files.length + "件";
        let data;
        try {
          data = await api("/admin/kb/delete-documents", { namespace: ns, files: group });
        } catch (e) {
          // 通信や権限の失敗は、続けても同じ失敗になるので、ここで止める
          group.forEach((file) => failed.push({ file, error: e.message }));
          break;
        }
        processed += group.length;
        const gone = new Set();
        data.results.forEach((r) => {
          if (r.status === "deleted") { deleted++; gone.add(r.file); }
          else if (r.status === "not_found") { notFound++; gone.add(r.file); }
          else failed.push(r);
        });
        kbList.items = kbList.items.filter((item) => !gone.has(item.file));
        gone.forEach((file) => kbList.selected.delete(file));
      }
    } finally {
      kbList.busy = false;
    }
    const untouched = files.length - processed - failed.filter((f) => !f.status).length;
    note.textContent = "";
    kbRefreshKindOptions();
    renderKbList("");
    loadKbOverview();
    const parts = [deleted + "件を削除しました"];
    if (notFound) parts.push("既に無かったもの" + notFound + "件");
    if (failed.length) parts.push("削除できなかったもの" + failed.length + "件（" + failed[0].file + ": " + (failed[0].error || "不明なエラー") + "）");
    if (untouched > 0) parts.push("処理していないもの" + untouched + "件");
    showToast(parts.join("・"), failed.length || untouched > 0 ? "error" : "success");
  }

  function renderKbList(message) {
    const tbody = $("kbListTable").querySelector("tbody");
    tbody.textContent = "";
    const filtered = kbFiltered();
    const pages = Math.max(1, Math.ceil(filtered.length / kbList.size));
    kbList.page = Math.min(kbList.page, pages);
    const start = (kbList.page - 1) * kbList.size;
    const slice = filtered.slice(start, start + kbList.size);
    if (slice.length === 0) {
      const tr = document.createElement("tr");
      const text = message || (kbFiltersActive() ? "条件に合うナレッジがありません。「条件をリセット」で全件に戻せます" : "登録済みのナレッジはありません");
      const td = mk("td", "", text);
      td.colSpan = 6;
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
    const pageBoxes = [];
    slice.forEach((item) => {
      const tr = document.createElement("tr");
      const checkCell = mk("td", "kb-check");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.setAttribute("aria-label", item.file + " を選ぶ");
      box.checked = kbList.selected.has(item.file);
      box.addEventListener("change", () => {
        if (box.checked) kbList.selected.add(item.file); else kbList.selected.delete(item.file);
        syncKbCheckAll(pageBoxes);
        updateKbBulkUi(filtered.length);
      });
      pageBoxes.push([item.file, box]);
      checkCell.appendChild(box);
      tr.appendChild(checkCell);
      const name = mk("td", "kb-name");
      name.appendChild(iconSpan("kb-doc-icon", "file"));
      name.appendChild(document.createTextNode(item.file));
      name.title = item.file;
      tr.appendChild(name);
      tr.appendChild(mk("td", "", kbKind(item)));
      tr.appendChild(mk("td", "", kbItemLang(item)));
      tr.appendChild(mk("td", "", item.updatedAt ? new Date(item.updatedAt * 1000).toLocaleString() : "-"));
      const actions = mk("td");
      const del = modalButton("削除", "danger", async () => {
        if (kbList.busy) return;
        if (!confirm(item.file + " を削除しますか？（元に戻せません）")) return;
        del.disabled = true;
        try {
          const result = await api("/admin/kb/delete-document", { namespace: kbList.ns, file: item.file });
          showToast(item.file + " を削除しました（" + result.deletedChunks + "チャンク）", "success");
          kbList.items = kbList.items.filter((x) => x.file !== item.file);
          kbList.selected.delete(item.file);
          kbRefreshKindOptions();
          renderKbList("");
          loadKbOverview();
        } catch (e) {
          showToast("削除に失敗しました: " + e.message, "error");
          del.disabled = false;
        }
      });
      actions.appendChild(del);
      tr.appendChild(actions);
      tbody.appendChild(tr);
    });
    const checkAll = $("kbListCheckAll");
    checkAll.onchange = () => {
      pageBoxes.forEach((pair) => {
        pair[1].checked = checkAll.checked;
        if (checkAll.checked) kbList.selected.add(pair[0]); else kbList.selected.delete(pair[0]);
      });
      updateKbBulkUi(filtered.length);
    };
    syncKbCheckAll(pageBoxes);
    updateKbBulkUi(filtered.length);
    const from = filtered.length === 0 ? 0 : start + 1;
    $("kbListCount").textContent = from + "–" + (start + slice.length) + " / " + filtered.length + " 件";
    $("kbListPageNo").textContent = kbList.page + " / " + pages;
    $("kbListPrev").disabled = kbList.page <= 1;
    $("kbListNext").disabled = kbList.page >= pages;
  }
  // 見出しのチェック: このページが全部選ばれていれば入り、一部なら中間（indeterminate）
  function syncKbCheckAll(pageBoxes) {
    const checkAll = $("kbListCheckAll");
    const on = pageBoxes.filter((pair) => pair[1].checked).length;
    checkAll.checked = pageBoxes.length > 0 && on === pageBoxes.length;
    checkAll.indeterminate = on > 0 && on < pageBoxes.length;
    checkAll.disabled = pageBoxes.length === 0;
  }

  if ($("kbListNs")) {
    $("kbListNs").addEventListener("change", () => { kbList.ns = $("kbListNs").value; localStorage.setItem(KB_NS_STORAGE, kbList.ns); kbList.kind = ""; kbList.lang = ""; $("kbListLang").value = ""; loadKbList(); });
    $("kbListKind").addEventListener("change", () => { kbList.kind = $("kbListKind").value; kbList.page = 1; renderKbList(""); });
    $("kbListLang").addEventListener("change", () => { kbList.lang = $("kbListLang").value; kbList.page = 1; renderKbList(""); });
    $("kbListReset").addEventListener("click", kbResetFilters);
    $("kbListDeleteSelected").addEventListener("click", () => {
      if (kbList.busy) return;
      const files = Array.from(kbList.selected);
      if (files.length === 0) return;
      const sample = files.slice(0, 3).join("、") + (files.length > 3 ? " ほか" : "");
      if (!confirm("「" + kbList.ns + "」から " + files.length + "件（" + sample + "）を削除します。元に戻せません。よろしいですか？")) return;
      bulkDeleteKb(files);
    });
    $("kbListDeleteAll").addEventListener("click", () => {
      if (kbList.busy) return;
      const files = kbFiltered().map((item) => item.file);
      if (files.length === 0) return;
      const scope = kbFiltersActive() ? "絞り込み結果の" : "すべての";
      const answer = prompt("「" + kbList.ns + "」の" + scope + files.length + "件を削除します。元に戻せません。続けるには「削除」と入力してください", "");
      if (answer !== "削除") { showToast("削除をやめました。何も消していません", "success"); return; }
      bulkDeleteKb(files);
    });
    $("kbListSearch").addEventListener("input", () => { kbList.query = $("kbListSearch").value; kbList.page = 1; renderKbList(""); });
    $("kbListSize").addEventListener("change", () => { kbList.size = Number($("kbListSize").value) || 20; kbList.page = 1; renderKbList(""); });
    $("kbListPrev").addEventListener("click", () => { kbList.page -= 1; renderKbList(""); });
    $("kbListNext").addEventListener("click", () => { kbList.page += 1; renderKbList(""); });
    $("kbListRefresh").addEventListener("click", () => { kbList.ready ? loadKbList() : initKbList(); });
    $("kbListSort").addEventListener("change", () => {
      const parts = $("kbListSort").value.split("-");
      setKbSort(parts[0], parts[1] === "desc" ? -1 : 1);
    });
    // 見出しのクリック: 同じ列なら、昇順と降順を入れ替える。違う列なら、その列の昇順（更新日時だけは、新しい順から）。
    document.querySelectorAll("#kbListTable th[data-sort-key]").forEach((th) => {
      th.tabIndex = 0;
      th.setAttribute("role", "button");
      th.title = "クリックで並べ替え";
      const toggle = () => {
        const key = th.dataset.sortKey;
        if (kbList.sort.key === key) setKbSort(key, kbList.sort.dir * -1);
        else setKbSort(key, key === "updated" ? -1 : 1);
      };
      th.addEventListener("click", toggle);
      th.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); } });
    });
    syncKbSortUi();
  }

  // チャットの「外部サービスも使う」スイッチ。管理者が「チャットで使う」をオンにしたサービスが
  // 1つでもあるときだけ表示する（外部へは通信せず、D1の接続状態だけを見る）。
  async function refreshMcpAvailability() {
    const wrap = $("mcpToggleWrap");
    if (!wrap) return;
    try {
      const data = await api("/me/mcp", {});
      wrap.style.display = data.available ? "flex" : "none";
      $("mcpToggleLabel").textContent = "外部サービスも使う（" + data.providers.map((p) => p.label).join("・") + "）";
    } catch (e) {
      wrap.style.display = "none";
    }
  }

  // ---------- 管理タブ：KBロールバック ----------
  $("rollbackBtn").addEventListener("click", async () => {
    const opId = $("rollbackOpId").value.trim();
    if (!opId) { $("rollbackResult").textContent = "opIdを入力してください"; return; }
    if (!confirm("opId=" + opId + " で登録された内容をすべて削除します。元に戻せません。よろしいですか？")) return;
    $("rollbackResult").textContent = "実行中…";
    try {
      const data = await api("/admin/kb/rollback", { opId });
      $("rollbackResult").textContent = "完了: " + data.deletedFiles + "ファイル・" + data.deletedChunks + "チャンクを削除しました";
      loadKbHistory(); loadKbOverview();
    } catch (e) {
      $("rollbackResult").textContent = "エラー: " + e.message;
    }
  });
})();
</script>
</body>
</html>`;
}
