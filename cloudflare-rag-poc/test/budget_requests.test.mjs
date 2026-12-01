// トークンの追加申請（src/budgetRequests.ts）と、チュートリアルの記録（src/tutorialRecords.ts）のテスト（node:sqlite の偽 D1）。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  handleBudgetRequest,
  handleBudgetRequestDecide,
  handleBudgetRequestList,
  handleMyBudgetRequests,
  requestedAmount,
} from "../src/budgetRequests";
import { handleTutorialRecordGet, handleTutorialRecordList, handleTutorialRecordSubmit, MAX_MARKDOWN } from "../src/tutorialRecords";

const db = new DatabaseSync(":memory:");
db.exec("CREATE TABLE users (user_id TEXT PRIMARY KEY, display_name TEXT)");
db.exec("CREATE TABLE token_budgets (user_id TEXT, budget_type TEXT, limit_tokens INTEGER, used_tokens INTEGER, reset_at INTEGER, reset_interval_hours INTEGER)");
db.exec(readFileSync(new URL("../migrations/0041_budget_requests_tutorial_records.sql", import.meta.url), "utf8"));
db.prepare("INSERT INTO users VALUES ('u1', 'Alice')").run();
db.prepare("INSERT INTO token_budgets VALUES ('u1', 'claude', 200000, 200000, NULL, NULL)").run();

const D1 = {
  prepare(sql) {
    return {
      a: [],
      bind(...x) {
        this.a = x;
        return this;
      },
      async run() {
        const r = db.prepare(sql).run(...this.a);
        return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
      },
      async first() {
        return db.prepare(sql).get(...this.a) ?? null;
      },
      async all() {
        return { results: db.prepare(sql).all(...this.a) };
      },
    };
  },
};
const env = { DB: D1 };
const member = { userId: "u1", role: "member", allowedNamespaces: [], displayName: "Alice" };
const admin = { userId: "admin", role: "admin", allowedNamespaces: [] };
const req = (body) => new Request("https://x/", { method: "POST", body: JSON.stringify(body) });
const call = async (fn, body, user) => (await fn(req(body), env, user)).json();

// 申請量: 既定・下限・上限
assert.equal(requestedAmount(undefined, "claude"), 100000);
assert.equal(requestedAmount(10, "claude"), 1000);
assert.equal(requestedAmount(1e9, "rag"), 2000000);

// 申請 → 重ねて送ると、未処理の 1 件を書き換える
const first = await call(handleBudgetRequest, { budgetType: "claude", amount: 50000, reason: "課題の途中で切れた" }, member);
assert.equal(first.status, "ok");
assert.equal(first.updated, false);
const second = await call(handleBudgetRequest, { budgetType: "claude", amount: 80000, reason: "もう少し" }, member);
assert.equal(second.updated, true);
assert.equal(second.requestId, first.requestId);
assert.equal((await call(handleBudgetRequest, { budgetType: "nope" }, member)).error !== undefined, true);

// 自分の申請
const mine = await call(handleMyBudgetRequests, {}, member);
assert.equal(mine.requests.length, 1);
assert.equal(mine.requests[0].amount, 80000);
assert.equal(mine.requests[0].status, "pending");

// 一覧・承認は管理者だけ
await assert.rejects(() => handleBudgetRequestList(req({}), env, member));
await assert.rejects(() => handleBudgetRequestDecide(req({ requestId: first.requestId, approve: true }), env, member));
const list = await call(handleBudgetRequestList, { status: "pending" }, admin);
assert.equal(list.pending, 1);
assert.equal(list.requests[0].displayName, "Alice");

// 承認すると、その量だけ使用量を戻す。二重承認はできない
const decided = await call(handleBudgetRequestDecide, { requestId: first.requestId, approve: true, amount: 60000, note: "OK" }, admin);
assert.equal(decided.decided, "approved");
assert.equal(db.prepare("SELECT used_tokens FROM token_budgets WHERE user_id='u1'").get().used_tokens, 140000);
const again = await handleBudgetRequestDecide(req({ requestId: first.requestId, approve: true }), env, admin);
assert.equal(again.status, 409);
assert.equal(db.prepare("SELECT used_tokens FROM token_budgets WHERE user_id='u1'").get().used_tokens, 140000);

// 処理済みのあとは、新しい申請になる。却下は使用量を変えない
const third = await call(handleBudgetRequest, { budgetType: "claude" }, member);
assert.notEqual(third.requestId, first.requestId);
await call(handleBudgetRequestDecide, { requestId: third.requestId, approve: false }, admin);
assert.equal(db.prepare("SELECT used_tokens FROM token_budgets WHERE user_id='u1'").get().used_tokens, 140000);
assert.equal((await call(handleMyBudgetRequests, {}, member)).requests[0].status, "rejected");

// ── チュートリアルの記録 ──
const saved = await call(
  handleTutorialRecordSubmit,
  { tutorialKey: "k1", title: "RBD 入門", topic: "RBD", requirements: "Test Geometry を使う", level: "basic", sourceMode: "testgeometry", markdown: "# RBD\n手順", metrics: { cost_usd: 0.42, iterations: 30, nested: { x: 1 } } },
  member,
);
assert.equal(saved.status, "ok");
// 同じ tutorialKey は上書き
await call(handleTutorialRecordSubmit, { tutorialKey: "k1", title: "RBD 入門 2", markdown: "# RBD 2", sourceMode: "weird" }, member);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tutorial_records").get().n, 1);
assert.equal((await handleTutorialRecordSubmit(req({ tutorialKey: "k2", markdown: "  " }), env, member)).status, 400);
const big = await call(handleTutorialRecordSubmit, { tutorialKey: "k3", markdown: "x".repeat(MAX_MARKDOWN + 10) }, member);
assert.equal(big.truncated, true);

await assert.rejects(() => handleTutorialRecordList(req({}), env, member));
const records = await call(handleTutorialRecordList, { q: "RBD" }, admin);
assert.equal(records.records.length, 1);
assert.equal(records.records[0].title, "RBD 入門 2");
assert.equal(records.records[0].sourceMode, null);
assert.equal(records.records[0].markdown, undefined, "一覧に本文は載せない");
assert.equal(records.records[0].chars, "# RBD 2".length);
const one = await call(handleTutorialRecordGet, { id: records.records[0].id }, admin);
assert.equal(one.record.markdown, "# RBD 2");
assert.equal(one.record.displayName, "Alice");
assert.equal((await handleTutorialRecordGet(req({ id: 999 }), env, admin)).status, 404);
