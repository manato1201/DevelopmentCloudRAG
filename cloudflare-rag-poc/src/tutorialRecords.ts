import type { AuthedUser, Env } from "./types";
import { requireAdmin } from "./auth";
import { jsonResponse, clampInt } from "./http";
import { sanitizeMetrics } from "./tutorialFeedback";

// チュートリアル生成の記録（2026-12-01、migrations/0041）。パネルが保存したチュートリアルを、管理画面で読めるようにする。
//   POST /tutorial-records/submit        … 保存（認証済みの全ユーザー。自分の行だけ。同じ tutorialKey は上書き）
//   POST /admin/tutorial-records/list    … 一覧（admin 専用。本文は返さない）
//   POST /admin/tutorial-records/get     … 1 件の本文（admin 専用）

export const MAX_MARKDOWN = 300_000;
const MAX_TEXT = 300;
const MAX_REQUIREMENTS = 2_000;
const SOURCE_MODES = ["testgeometry", "auto", "model"];

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function handleTutorialRecordSubmit(req: Request, env: Env, user: AuthedUser): Promise<Response> {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonResponse(400, { error: "JSONボディが必要です" });
  const tutorialKey = text(body.tutorialKey, 200);
  if (!tutorialKey) return jsonResponse(400, { error: "tutorialKey は必須です" });
  const markdown = typeof body.markdown === "string" ? body.markdown.slice(0, MAX_MARKDOWN) : "";
  if (!markdown.trim()) return jsonResponse(400, { error: "markdown が空です" });
  const sourceMode = SOURCE_MODES.includes(String(body.sourceMode)) ? String(body.sourceMode) : null;
  const metricsJson = JSON.stringify(sanitizeMetrics(body.metrics));
  const t = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO tutorial_records
       (user_id, tutorial_key, title, topic, requirements, level, model, source_mode, houdini_version, completed,
        markdown, metrics_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, tutorial_key) DO UPDATE SET
       title = excluded.title, topic = excluded.topic, requirements = excluded.requirements, level = excluded.level,
       model = excluded.model, source_mode = excluded.source_mode, houdini_version = excluded.houdini_version,
       completed = excluded.completed, markdown = excluded.markdown, metrics_json = excluded.metrics_json,
       updated_at = excluded.updated_at`,
  )
    .bind(
      user.userId,
      tutorialKey,
      text(body.title, MAX_TEXT),
      text(body.topic, MAX_TEXT),
      text(body.requirements, MAX_REQUIREMENTS),
      text(body.level, 20) || null,
      text(body.model, 60) || null,
      sourceMode,
      text(body.houdiniVersion, 20) || null,
      body.completed === false ? 0 : 1,
      markdown,
      metricsJson,
      t,
      t,
    )
    .run();
  return jsonResponse(200, { status: "ok", truncated: typeof body.markdown === "string" && body.markdown.length > MAX_MARKDOWN });
}

interface RecordRow {
  record_id: number;
  user_id: string;
  displayName: string | null;
  tutorial_key: string;
  title: string;
  topic: string;
  requirements: string;
  level: string | null;
  model: string | null;
  source_mode: string | null;
  houdini_version: string | null;
  completed: number;
  chars?: number;
  markdown?: string;
  metrics_json: string;
  created_at: number;
  updated_at: number;
}

function shape(row: RecordRow) {
  let metrics: Record<string, unknown> = {};
  try {
    metrics = JSON.parse(row.metrics_json) as Record<string, unknown>;
  } catch {
    metrics = {};
  }
  return {
    id: row.record_id,
    userId: row.user_id,
    displayName: row.displayName,
    tutorialKey: row.tutorial_key,
    title: row.title,
    topic: row.topic,
    requirements: row.requirements,
    level: row.level,
    model: row.model,
    sourceMode: row.source_mode,
    houdiniVersion: row.houdini_version,
    completed: row.completed === 1,
    chars: row.chars ?? (row.markdown ? row.markdown.length : 0),
    metrics,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.markdown !== undefined ? { markdown: row.markdown } : {}),
  };
}

const COLUMNS = `t.record_id, t.user_id, u.display_name AS displayName, t.tutorial_key, t.title, t.topic, t.requirements,
       t.level, t.model, t.source_mode, t.houdini_version, t.completed, t.metrics_json, t.created_at, t.updated_at`;

export async function handleTutorialRecordList(req: Request, env: Env, user: AuthedUser): Promise<Response> {
  requireAdmin(user);
  const body = (await req.json().catch(() => ({}))) as { limit?: number; q?: string; user?: string; days?: number };
  const limit = clampInt(body.limit, 100, 1, 500);
  const where: string[] = [];
  const params: (string | number)[] = [];
  const q = text(body.q, 100);
  if (q) {
    where.push("(t.title LIKE ? OR t.topic LIKE ?)");
    params.push(`%${q}%`, `%${q}%`);
  }
  const who = text(body.user, 100);
  if (who) {
    where.push("u.display_name LIKE ?");
    params.push(`%${who}%`);
  }
  if (body.days != null) {
    where.push("t.updated_at >= ?");
    params.push(Math.floor(Date.now() / 1000) - clampInt(body.days, 30, 1, 3650) * 86400);
  }
  params.push(limit);
  const res = await env.DB.prepare(
    `SELECT ${COLUMNS}, LENGTH(t.markdown) AS chars
     FROM tutorial_records t LEFT JOIN users u ON u.user_id = t.user_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY t.updated_at DESC LIMIT ?`,
  )
    .bind(...params)
    .all<RecordRow>();
  return jsonResponse(200, { status: "ok", records: (res.results ?? []).map(shape) });
}

export async function handleTutorialRecordGet(req: Request, env: Env, user: AuthedUser): Promise<Response> {
  requireAdmin(user);
  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return jsonResponse(400, { error: "id が必要です" });
  const row = await env.DB.prepare(
    `SELECT ${COLUMNS}, t.markdown FROM tutorial_records t LEFT JOIN users u ON u.user_id = t.user_id WHERE t.record_id = ?`,
  )
    .bind(id)
    .first<RecordRow>();
  if (!row) return jsonResponse(404, { error: "記録が見つかりません" });
  return jsonResponse(200, { status: "ok", record: shape(row) });
}
