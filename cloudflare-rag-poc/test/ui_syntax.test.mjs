// The admin UI is one big HTML string with an inline script: TypeScript cannot check that script, so a typo only
// shows up in the browser. Parse it (without running it) and check the knowledge-registration progress pieces.
import assert from "node:assert/strict";
import vm from "node:vm";

const { chatUiHtml } = await import("../src/chatUi");
const html = chatUiHtml();
const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => m[1])
  .filter((code) => code.trim().length > 0);
assert.ok(scripts.length >= 1, "an inline script exists");
for (const code of scripts) new vm.Script(code); // throws SyntaxError on a typo

const code = scripts.join("\n");
// the registration progress: per-item fraction, never going backwards, no fake 50%
assert.match(code, /S\.frac\[index\] = Math\.max\(S\.frac\[index\] \|\| 0/);
assert.match(
  code,
  /progress-bar" \+ \(indeterminate \? " indeterminate" : ""\)/,
);
assert.ok(
  !/finished \+ \(S\.status\.indexOf\("running"\) >= 0 \? 0\.5 : 0\)/.test(
    code,
  ),
  "the fake 50% for the running item is gone",
);
assert.match(code, /onFraction/);
assert.match(code, /runningFrac === undefined/);
assert.match(html, /\.progress-bar\.indeterminate/);
// 動きの追補（Y2）: Pulse（処理中）・Wiggle（エラー）・Push（タブ）。動きを減らす設定のときだけ動かす
const motion = html.match(
  /@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?[\n]  \}/,
);
assert.ok(
  motion,
  "the motion rules live inside prefers-reduced-motion: no-preference",
);
assert.match(motion[0], /\.msg\.skeleton i \{ animation: pulse-soft/);
assert.match(motion[0], /#status\.wiggle/);
assert.match(motion[0], /\.tabpanel\.push-next/);
assert.match(motion[0], /\.tabpanel\.push-prev/);
const outside = html.replace(motion[0], "");
for (const name of [
  "pulse-soft",
  "wiggle-soft",
  "push-in-next",
  "push-in-prev",
]) {
  assert.ok(
    !outside.includes("animation: " + name),
    name + " is only applied inside the reduced-motion guard",
  );
}
assert.match(code, /classList\.add\("wiggle"\)/);
assert.match(code, /nextIndex > previousIndex \? "push-next" : "push-prev"/);
console.log("ui_syntax tests passed");

// 段階①（2026-10-25）: どのユーザーで入っているかの表示と、折りたたみ
assert.match(html, /id="whoami"/);
assert.match(code, /function showWhoAmI\(/);
assert.match(code, /showWhoAmI\(data\);/);
assert.match(code, /if \(!unlocked\) showWhoAmI\(null\);/);
assert.match(code, /function enableFolding\(/);
assert.match(code, /ragPocFolded/);
assert.match(html, /\.section\.collapsed > \*:not\(\.card-head\):not\(h2\)/);

// 段階③（2026-10-27）: 説明のレベル（おまかせ＝成長）
assert.match(html, /id="level"/);
assert.doesNotMatch(
  html,
  /id="explain"/,
  "the level and the explanation depth are one selector now",
);
assert.match(html, /説明: おまかせ（使うほど深く）/);
assert.match(
  code,
  /level: levelFilter\(\), explain: levelEl\.value \|\| undefined/,
  "one selector feeds both the knowledge filter and the explanation depth",
);
assert.match(code, /const LEVELS = \["basic", "applied", "advanced"\]/);
assert.match(code, /ragPocExplain/);
assert.match(code, /data\.explain\.introduced/);

// 段階④（2026-10-27）: 実証実験の集計（管理者だけ）
assert.match(
  html,
  /<button data-subtab="pilot" class="admin-only-section"[^>]*>実証実験<\/button>/,
);
// 2026-12-02: 管理タブの左の一覧は、まとまりの見出しを付けて、よく見る順（概要 → ユーザーと API キー → …）
assert.match(html, /<div class="subnav-group admin-only-section">日々の確認<\/div>/);
assert.ok(html.indexOf('data-subtab="overview"') < html.indexOf('data-subtab="knowledge"'), "overview comes before knowledge");
assert.match(code, /currentUserRole === "admin" \? "overview" : "knowledge"/, "the first admin page depends on the role");
assert.match(
  html,
  /<div class="admin-subpanel admin-only-section" data-subtab="pilot">/,
  "the pilot panel is hidden from editors",
);
assert.match(code, /async function loadPilotSummary\(/);
assert.match(code, /api\("\/admin\/pilot\/summary"/);
assert.match(code, /btn\.dataset\.subtab === "pilot"/);
assert.match(code, /pilot-participants-/);

// ヘッダーの整理(2026-11-17): 使用頻度の低い操作は「設定」メニューの中。ID は変えない。動きは 1 回きり・動きを減らす設定では止める。
const menuHtml = html.match(/<div id="settingsMenu"[\s\S]*?<nav class="tabs">/);
assert.ok(menuHtml, "the settings menu exists in the header");
for (const id of ["myConnBtn", "themeToggle", "wallpaperSelect", "glassToggle"]) {
  assert.match(menuHtml[0], new RegExp(`id="${id}"`), `${id} lives in the settings menu`);
}
assert.match(html, /id="settingsBtn"[^>]*aria-expanded="false"[^>]*aria-controls="settingsMenu"/);
assert.match(html, /event\.key === "Escape" && menu\.classList\.contains\("open"\)/);
const settingsMotion = html.match(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.settings-menu \{ transition:[^\n]*/);
assert.ok(settingsMotion, "the settings menu transition is inside prefers-reduced-motion: no-preference");
assert.ok(!/infinite/.test(settingsMotion[0]), "no infinite loop is added");
// 管理の鍵一覧は 6 列
assert.equal((html.match(/<table class="admin-table" id="keysTable"><thead><tr>([\s\S]*?)<\/tr>/)[1].match(/<th/g) || []).length, 6);

// 2026-12-02: 入口は、真ん中のカードで API キーを入れる。入ったあとは、ヘッダーのキー欄を出さない（設定 → 入れ直す）
assert.match(html, /id="apiKeyGate"/);
assert.match(html, /id="apiKeyGateBtn"/);
assert.match(html, /id="changeKeyBtn"/);
assert.match(html, /id="authGateMsg"/);
// 会話が空のときの案内と、押すとそのまま聞ける質問の例
assert.match(html, /id="chatWelcome"/);
assert.match(html, /data-q="SOP と DOP の違いは？"/);
