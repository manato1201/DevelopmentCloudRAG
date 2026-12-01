import type { AuthedUser, Env } from "./types";
import { requireAdmin } from "./auth";
import { jsonResponse, clampInt } from "./http";
import { sendSlackAlert } from "./alerts";

// トークンの追加申請（2026-12-01、migrations/0041）。
//   POST /me/budget/request             … 追加を申請する（認証済みの全ユーザー。未処理は 1 人 1 種類 1 件まで、重ねたら書き換え）
//   POST /me/budget/requests            … 自分の申請（最近 10 件）。パネルで「申請中」「承認済み」を出す
//   POST /admin/budget-requests/list    … 申請の一覧（admin 専用）
//   POST /admin/budget-requests/decide  … 承認・却下（admin 専用）。承認は /admin/keys/charge と同じく used_tokens を戻す

export const BUDGET_TYPES = ["claude", "rag"] as const;
export type BudgetType = (typeof BUDGET_TYPES)[number];
export const DEFAULT_REQUEST_TOKENS: Record<BudgetType, number> = { claude: 100_000, rag: 50_000 };
export const MAX_REQUEST_TOKENS = 2_000_000;
const MAX_REASON = 500;
const MAX_NOTE = 500;

function budgetType(raw: unknown): BudgetType | null {
  return (BUDGET_TYPES as readonly string[]).includes(String(raw)) ? (raw as BudgetType) : null;
}

export function requestedAmount(raw: unknown, type: BudgetType): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_REQUEST_TOKENS[type];
  return Math.min(MAX_REQUEST_TOKENS, Math.max(1_000, Math.trunc(n)));
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

const now = () => Math.floor(Date.now() / 1000);

export async function handleBudgetRequest(req: Request, env: Env, user: AuthedUser): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { budgetType?: unknown; amount?: unknown; reason?: unknown };
  const type = budgetType(body.budgetType ?? "claude");
  if (!type) return jsonResponse(400, { error: "budgetType は claude か rag です" });
  const amount = requestedAmount(body.amount, type);
  const reason = text(body.reason, MAX_REASON);
  const t = now();

  const pending = await env.DB.prepare(
    "SELECT request_id FROM budget_requests WHERE user_id = ? AND budget_type = ? AND status = 'pending' ORDER BY request_id DESC LIMIT 1",
  )
    .bind(user.userId, type)
    .first<{ request_id: number }>();

  let requestId: number;
  let updated = false;
  if (pending) {
    await env.DB.prepare("UPDATE budget_requests SET amount_tokens = ?, reason = ?, updated_at = ? WHERE request_id = ?")
      .bind(amount, reason, t, pending.request_id)
      .run();
    requestId = pending.request_id;
    updated = true;
  } else {
    const res = await env.DB.prepare(
      `INSERT INTO budget_requests (user_id, budget_type, amount_tokens, reason, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
    )
      .bind(user.userId, type, amount, reason, t, t)
      .run();
    requestId = Number(res.meta?.last_row_id ?? 0);
    // 新しい申請だけ知らせる（書き換えは知らせない）。Slack 未設定なら何もしない
    try {
      await sendSlackAlert(
        env,
        `🪙 トークンの追加申請: ${user.displayName || user.userId}（${type}・${amount.toLocaleString("en-US")} トークン）` +
          (reason ? `\n理由: ${reason}` : "") +
          "\n管理画面の「追加申請」で承認・却下できます",
      );
    } catch {
      // 通知の失敗で申請を失敗にしない
    }
  }
  return jsonResponse(200, { status: "ok", requestId, updated, amount, budgetType: type });
}

interface RequestRow {
  request_id: number;
  user_id: string;
  displayName?: string | null;
  budget_type: string;
  amount_tokens: number;
  reason: string;
  status: string;
  decided_amount: number | null;
  admin_note: string;
  created_at: number;
  updated_at: number;
  decided_at: number | null;
}

function shape(row: RequestRow) {
  return {
    id: row.request_id,
    userId: row.user_id,
    displayName: row.displayName ?? null,
    budgetType: row.budget_type,
    amount: row.amount_tokens,
    reason: row.reason,
    status: row.status,
    decidedAmount: row.decided_amount,
    adminNote: row.admin_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    decidedAt: row.decided_at,
  };
}

const COLUMNS = `r.request_id, r.user_id, r.budget_type, r.amount_tokens, r.reason, r.status, r.decided_amount,
       r.admin_note, r.created_at, r.updated_at, r.decided_at`;

export async function handleMyBudgetRequests(_req: Request, env: Env, user: AuthedUser): Promise<Response> {
  const res = await env.DB.prepare(`SELECT ${COLUMNS} FROM budget_requests r WHERE r.user_id = ? ORDER BY r.request_id DESC LIMIT 10`)
    .bind(user.userId)
    .all<RequestRow>();
  return jsonResponse(200, { status: "ok", requests: (res.results ?? []).map(shape) });
}

export async function handleBudgetRequestList(req: Request, env: Env, user: AuthedUser): Promise<Response> {
  requireAdmin(user);
  const body = (await req.json().catch(() => ({}))) as { status?: string; limit?: number };
  const limit = clampInt(body.limit, 100, 1, 500);
  const filter = ["pending", "approved", "rejected"].includes(String(body.status)) ? String(body.status) : "";
  const res = await env.DB.prepare(
    `SELECT ${COLUMNS}, u.display_name AS displayName
     FROM budget_requests r LEFT JOIN users u ON u.user_id = r.user_id
     ${filter ? "WHERE r.status = ?" : ""}
     ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.request_id DESC
     LIMIT ?`,
  )
    .bind(...(filter ? [filter, limit] : [limit]))
    .all<RequestRow>();
  const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM budget_requests WHERE status = 'pending'").first<{ n: number }>();
  return jsonResponse(200, { status: "ok", requests: (res.results ?? []).map(shape), pending: pending?.n ?? 0 });
}

export async function handleBudgetRequestDecide(req: Request, env: Env, user: AuthedUser): Promise<Response> {
  requireAdmin(user);
  const body = (await req.json().catch(() => ({}))) as { requestId?: unknown; approve?: unknown; amount?: unknown; note?: unknown };
  const requestId = Number(body.requestId);
  if (!Number.isInteger(requestId) || requestId <= 0) return jsonResponse(400, { error: "requestId が必要です" });
  if (typeof body.approve !== "boolean") return jsonResponse(400, { error: "approve（true / false）が必要です" });

  const row = await env.DB.prepare(`SELECT ${COLUMNS} FROM budget_requests r WHERE r.request_id = ?`).bind(requestId).first<RequestRow>();
  if (!row) return jsonResponse(404, { error: "申請が見つかりません" });
  if (row.status !== "pending") return jsonResponse(409, { error: "この申請は処理済みです" });
  const type = budgetType(row.budget_type) ?? "claude";
  const amount = body.approve ? requestedAmount(body.amount ?? row.amount_tokens, type) : null;
  const note = text(body.note, MAX_NOTE);
  const t = now();

  // 先に状態を変える（WHERE status='pending' で二重承認を防ぐ）。変わったときだけ補充する
  const changed = await env.DB.prepare(
    `UPDATE budget_requests SET status = ?, decided_amount = ?, admin_note = ?, decided_by = ?, decided_at = ?, updated_at = ?
     WHERE request_id = ? AND status = 'pending'`,
  )
    .bind(body.approve ? "approved" : "rejected", amount, note, user.userId, t, t, requestId)
    .run();
  if (!changed.meta?.changes) return jsonResponse(409, { error: "この申請は処理済みです" });

  if (body.approve && amount) {
    await env.DB.prepare("UPDATE token_budgets SET used_tokens = MAX(0, used_tokens - ?) WHERE user_id = ? AND budget_type = ?")
      .bind(amount, row.user_id, type)
      .run();
  }
  return jsonResponse(200, { status: "ok", decided: body.approve ? "approved" : "rejected", amount });
}
