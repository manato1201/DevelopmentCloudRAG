// Slack から Reference を引く・答え方を選ぶ・回答に Reference と HoudiniReference の URL を添える（2026-12-01、src/slackReference.ts）のテスト。
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ref = await import("../src/slackReference");
const bot = await import("../src/slackBot");

// ---- 文の頭で機能を選ぶ ----
assert.deepEqual(bot.parseSlackRequest("ref Vellum Solver"), { kind: "ref", query: "Vellum Solver" });
assert.deepEqual(bot.parseSlackRequest("リファレンス scatter"), { kind: "ref", query: "scatter" });
assert.deepEqual(bot.parseSlackRequest("open 布をかぶせるには"), { kind: "ask", mode: "open", query: "布をかぶせるには" });
assert.deepEqual(bot.parseSlackRequest("推測: 雲の作り方"), { kind: "ask", mode: "open", query: "雲の作り方" });
assert.deepEqual(bot.parseSlackRequest("Vellum の使い方"), { kind: "ask", mode: "grounded", query: "Vellum の使い方" });

// ---- 名前から項目を選ぶ ----
const rows = [
  { kind: "node", key: "sop/vellumsolver", title: "Vellum Solver" },
  { kind: "node", key: "dop/vellumsolver", title: "Vellum Solver" },
  { kind: "node", key: "sop/vellumconstraints", title: "Vellum Constraints" },
  { kind: "vex", key: "vex/pcfilter", title: "pcfilter" },
  { kind: "shelf", key: "shelf/geometry_knife", title: "Knife" },
];
assert.equal(ref.pickReference(rows, "Vellum Solver").best.key, "sop/vellumsolver", "exact title, SOP first by order");
assert.equal(ref.pickReference(rows, "dop/vellumsolver").best.key, "dop/vellumsolver", "an exact key wins");
assert.equal(ref.pickReference(rows, "vellumcon").best.key, "sop/vellumconstraints", "prefix");
assert.equal(ref.pickReference(rows, "nothing-like-this").best, null);

// ---- URL ----
assert.equal(ref.docUrl("node", "sop/vellumsolver", "Vellum Solver"), "https://www.sidefx.com/docs/houdini/nodes/sop/vellumsolver.html");
assert.equal(ref.docUrl("vex", "vex/pcfilter", "pcfilter"), "https://www.sidefx.com/docs/houdini/vex/functions/pcfilter.html");
assert.ok(ref.docUrl("shelf", "shelf/geometry_knife", "Knife").startsWith("https://www.sidefx.com/search/?q="));

// ---- 説明と、同じ結果にする条件 ----
const body = {
  what: "布や髪を動かす中心のノード", use: "布が球にかぶさる", example: "grid を球の上に置く", example_point: "球は 3 番目の入力", when: "布・髪",
  references: [{ title: "Vellum のコツ", url: "https://example.com/tips", source: "HoudiniReference" }, { title: "bad", url: "javascript:x" }],
  conditions: {
    frame: 40, sim: true, display: "final",
    nodes: [
      { name: "cloth", type: "grid", label: "Grid", parms: [{ name: "size", label: "Size", value: "2, 2" }], inputs: [] },
      { name: "ball", type: "sphere", label: "Sphere", parms: [], inputs: [] },
      { name: "constraints", type: "vellumconstraints", label: "Vellum Constraints", parms: [], inputs: [{ index: 0, from: "cloth", output: 0, label: "Vellum Geometry" }] },
      { name: "solver", type: "vellumsolver", label: "Vellum Solver", parms: [], inputs: [
        { index: 1, from: "constraints", output: 1, label: "Constraint Geometry", output_label: "Constraint Geometry" },
        { index: 2, from: "ball", output: 0, label: "Collision Geometry" }] },
      { name: "scene", type: "merge", label: "Merge", parms: [], inputs: [{ index: 0, from: "cloth" }] },
      { name: "final", type: "merge", label: "Merge", parms: [], inputs: [{ index: 0, from: "solver" }, { index: 1, from: "ball" }] },
      { name: "w", type: "attribwrangle", label: "Attribute Wrangle", parms: [{ name: "snippet", label: "VEXpression", value: "@P.y += 1;" }], inputs: [] },
    ],
  },
};
const text = ref.formatReference(rows[0], body);
assert.ok(text.includes("<https://www.sidefx.com/docs/houdini/nodes/sop/vellumsolver.html|公式ドキュメント>"));
assert.ok(text.includes("2 番目の出力（Constraint Geometry） → 2 番目の入力（Constraint Geometry）"));
assert.ok(text.includes("40 フレーム目を見る"));
assert.ok(text.includes("<https://example.com/tips|Vellum のコツ>"), "HoudiniReference URL");
assert.ok(!text.includes("javascript:"), "only http(s) links");
assert.ok(!text.includes("`scene`"), "the merge only for the before image is left out");
const codeCond = ref.formatConditions({ display: "w", nodes: [body.conditions.nodes[6]] });
assert.ok(codeCond.includes("```") && codeCond.includes("@P.y += 1;"), "VEX code in a code block");

// ---- 回答に出てきた項目 ----
const hits = ref.mentionedReferences(rows, "まず Vellum Constraints で拘束を作り、Vellum Solver で動かします。pcfilter(h, 'P') も使えます。");
assert.deepEqual(hits.map((h) => h.key), ["sop/vellumconstraints", "sop/vellumsolver", "vex/pcfilter"]);
assert.deepEqual(ref.mentionedReferences(rows, "Knifeless"), [], "word boundaries");

// ---- D1 から引く ----
const MIG = fileURLToPath(new URL("../migrations/", import.meta.url));
const db = new DatabaseSync(":memory:");
for (const f of readdirSync(MIG).filter((n) => n.endsWith(".sql")).sort()) { try { db.exec(readFileSync(MIG + f, "utf8")); } catch { /* fts5 など */ } }
const D1 = { prepare(sql) { return { a: [], bind(...x) { this.a = x; return this; }, async first() { return db.prepare(sql).get(...this.a) ?? null; }, async all() { return { results: db.prepare(sql).all(...this.a) }; }, async run() { db.prepare(sql).run(...this.a); return {}; } }; } };
db.prepare("INSERT INTO reference_entries (kind, key, title, body, media, version, updated_at) VALUES (?, ?, ?, ?, '[]', 1, 1)").run("node", "sop/vellumsolver", "Vellum Solver", JSON.stringify(body));
const env = { DB: D1 };
const reply = await ref.referenceReply(env, "vellum solver");
assert.ok(reply.startsWith("*Vellum Solver*"));
assert.ok((await ref.referenceReply(env, "")).includes("例:"));
assert.ok((await ref.referenceReply(env, "zzzz")).includes("SideFX のドキュメントで探す"));
const footer = await ref.referencesFooter(env, "Vellum Solver を使います");
assert.ok(footer.includes("*Vellum Solver*") && footer.includes("HoudiniReference: <https://example.com/tips|"));
assert.equal(await ref.referencesFooter(env, "関係ない文"), "");
const withRefs = await bot.withReferences(env, "Vellum Solver を使います", "回答");
assert.ok(withRefs.startsWith("回答") && withRefs.includes("*Reference*"));
console.log("ok slack_reference");
