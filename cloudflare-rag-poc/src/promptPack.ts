import type { AuthedUser, Env } from "./types";
import { requireAdmin } from "./auth";
import { jsonResponse } from "./http";

// Claude への指示文の本文（2026-12-01、migrations/0042）。
// パネル（houdini/python_panels/prompt_store.py）は、指示文の代わりに鍵 {{P:名前}}（引数つきは {{P:名前?a=1&b=2}}）を送る。
// /claude/messages（claude.ts）が、Claude に送る直前に、D1 の本文へ置き換える。本文の {{A:名前}} には引数が入る。
// 置き換えた結果に鍵が残っていれば、もう一度置き換える（MAX_DEPTH まで）。置き換えるのは system・tools・利用者側（role=user）の
// 文字だけ。アシスタントの応答（思考のブロックなど）は、そのまま返す（書き換えると、前のターンの思考が使えなくなる）。
//   POST /admin/prompt-pack/put   … 本文を入れる（admin。{entries: {鍵: 本文}, prune?: true で、送らなかった鍵を消す）
//   POST /admin/prompt-pack/list  … 鍵の一覧（admin。本文は返さず、長さと更新時刻だけ）
// 本文の決まり（Python の prompt_store.render と同じ）: 無い鍵は、エラーにする（黙って空にすると、指示の抜けた生成になる）。

export const TOKEN_RE = /\{\{P:([A-Za-z0-9_.\-]+)(?:\?([^{}]*))?\}\}/g;
const ARG_RE = /\{\{A:([A-Za-z0-9_]+)\}\}/g;
const KEY_RE = /^[A-Za-z0-9_.\-]{1,120}$/;
export const MAX_DEPTH = 6;
const MAX_ENTRY_CHARS = 200_000;
const CACHE_MS = 60_000;
// 鍵を 1 つでも置き換えたとき、system の最後に足す本文（あれば）。指示文そのものを書き写させないための一文
export const GUARD_KEY = "guard.no_disclosure";

export class PromptPackError extends Error {}

let cache: { at: number; pack: Map<string, string> } | null = null;

export function clearPromptPackCache(): void {
  cache = null;
}

export async function loadPromptPack(env: Env): Promise<Map<string, string>> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.pack;
  const res = await env.DB.prepare("SELECT key, text FROM prompt_pack").all<{ key: string; text: string }>();
  const pack = new Map((res.results ?? []).map((r) => [r.key, r.text]));
  cache = { at: Date.now(), pack };
  return pack;
}

function parseArgs(query: string): Record<string, string> {
  const args: Record<string, string> = {};
  if (!query) return args;
  for (const part of query.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const k = decodeURIComponent((eq < 0 ? part : part.slice(0, eq)).replace(/\+/g, " "));
    const v = eq < 0 ? "" : decodeURIComponent(part.slice(eq + 1).replace(/\+/g, " "));
    args[k] = v;
  }
  return args;
}

export function hasTokens(text: string): boolean {
  TOKEN_RE.lastIndex = 0;
  return TOKEN_RE.test(text);
}

/** 文字列の鍵を本文に置き換える。無い鍵は PromptPackError。 */
export function expandText(text: string, pack: Map<string, string>): string {
  let out = text;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    if (!hasTokens(out)) return out;
    out = out.replace(TOKEN_RE, (_m, key: string, query: string | undefined) => {
      const body = pack.get(key);
      if (body === undefined) throw new PromptPackError(`指示文が見つかりません: ${key}（管理者: scripts/prompt_pack.py publish）`);
      const args = parseArgs(query ?? "");
      return body.replace(ARG_RE, (_a, name: string) => args[name] ?? "");
    });
  }
  return out;
}

// JSON の中の文字列を、すべて置き換える（ツールの定義用）
function expandDeep(value: unknown, pack: Map<string, string>): unknown {
  if (typeof value === "string") return expandText(value, pack);
  if (Array.isArray(value)) return value.map((v) => expandDeep(v, pack));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = expandDeep(v, pack);
    return out;
  }
  return value;
}

// 利用者側の内容（text と tool_result の中の text）だけを置き換える。画像・思考などには触れない
function expandUserContent(content: unknown, pack: Map<string, string>): unknown {
  if (typeof content === "string") return expandText(content, pack);
  if (!Array.isArray(content)) return content;
  return content.map((block) => {
    if (!block || typeof block !== "object") return block;
    const b = block as Record<string, unknown>;
    if (b.type === "text" && typeof b.text === "string") return { ...b, text: expandText(b.text, pack) };
    if (b.type === "tool_result") return { ...b, content: expandUserContent(b.content, pack) };
    return block;
  });
}

function containsTokens(value: unknown): boolean {
  if (typeof value === "string") return hasTokens(value);
  if (Array.isArray(value)) return value.some(containsTokens);
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).some(containsTokens);
  return false;
}

export interface PromptRequest {
  system?: unknown;
  tools?: unknown;
  messages: { role: string; content: unknown }[];
}

/** リクエストの鍵を置き換えた、新しいリクエストの部分を返す。鍵が 1 つも無ければ、そのまま（D1 も読まない）。 */
export async function expandPromptRequest<T extends PromptRequest>(env: Env, body: T, packOverride?: Map<string, string>): Promise<T> {
  const userMessages = body.messages.filter((m) => m.role === "user");
  if (!containsTokens(body.system) && !containsTokens(body.tools) && !containsTokens(userMessages)) return body;
  const pack = packOverride ?? (await loadPromptPack(env));
  let system = expandDeep(body.system, pack) as T["system"];
  const guard = pack.get(GUARD_KEY);
  if (guard) {
    if (typeof system === "string") system = `${system}\n\n${guard}` as T["system"];
    else if (Array.isArray(system)) system = [...system, { type: "text", text: guard }] as T["system"];
    else system = guard as T["system"];
  }
  return {
    ...body,
    system,
    tools: body.tools === undefined ? undefined : (expandDeep(body.tools, pack) as T["tools"]),
    messages: body.messages.map((m) => (m.role === "user" ? { ...m, content: expandUserContent(m.content, pack) } : m)),
  };
}

export async function handlePromptPackPut(req: Request, env: Env, user: AuthedUser): Promise<Response> {
  requireAdmin(user);
  const body = (await req.json().catch(() => null)) as { entries?: Record<string, unknown>; prune?: boolean } | null;
  const entries = body?.entries;
  if (!entries || typeof entries !== "object") return jsonResponse(400, { error: "entries（{鍵: 本文}）が必要です" });
  const rows: [string, string][] = [];
  for (const [key, text] of Object.entries(entries)) {
    if (!KEY_RE.test(key)) return jsonResponse(400, { error: `鍵の形が正しくありません: ${key}` });
    if (typeof text !== "string" || text.length > MAX_ENTRY_CHARS) return jsonResponse(400, { error: `本文が正しくありません: ${key}` });
    rows.push([key, text]);
  }
  const now = Math.floor(Date.now() / 1000);
  const statements = rows.map(([key, text]) =>
    env.DB.prepare(
      "INSERT INTO prompt_pack (key, text, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at WHERE prompt_pack.text <> excluded.text",
    ).bind(key, text, now),
  );
  for (let i = 0; i < statements.length; i += 50) await env.DB.batch(statements.slice(i, i + 50));
  let pruned = 0;
  if (body?.prune) {
    const existing = await env.DB.prepare("SELECT key FROM prompt_pack").all<{ key: string }>();
    const keep = new Set(rows.map(([k]) => k));
    const stale = (existing.results ?? []).map((r) => r.key).filter((k) => !keep.has(k));
    for (const key of stale) await env.DB.prepare("DELETE FROM prompt_pack WHERE key = ?").bind(key).run();
    pruned = stale.length;
  }
  clearPromptPackCache();
  return jsonResponse(200, { status: "ok", written: rows.length, pruned });
}

export async function handlePromptPackList(_req: Request, env: Env, user: AuthedUser): Promise<Response> {
  requireAdmin(user);
  const res = await env.DB.prepare("SELECT key, LENGTH(text) AS chars, updated_at FROM prompt_pack ORDER BY key").all<{
    key: string;
    chars: number;
    updated_at: number;
  }>();
  return jsonResponse(200, { status: "ok", entries: res.results ?? [] });
}
