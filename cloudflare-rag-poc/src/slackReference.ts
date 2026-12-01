import type { Env } from "./types";

// Slack から、Houdini パネルの Reference（ノード・VEX・シェルフの説明）を引く（2026-12-01）。
//   /rag ref <名前>   … 説明（何をする・使いどころ・実例）、同じ結果にする条件（つなぎ方・VEX のコード）、
//                       公式ドキュメントの URL、HoudiniReference の関連（URL つき）を返す
//   回答の後ろ        … 回答に出てきたノードの Reference と、HoudiniReference の URL を添える（referencesInAnswer）
// 説明は、開発側が作って公開したもの（reference_entries。migrations/0038）。ここでは読むだけ。

const NL = String.fromCharCode(10);
const DOC_NODES = "https://www.sidefx.com/docs/houdini/nodes";
const DOC_VEX = "https://www.sidefx.com/docs/houdini/vex/functions";
const DOC_SEARCH = "https://www.sidefx.com/search/?q=";
const KIND_LABEL: Record<string, string> = { node: "ノード", vex: "VEX 関数", apex: "APEX", shelf: "シェルフツール" };
const KIND_ORDER: Record<string, number> = { node: 0, vex: 1, shelf: 2, apex: 3 };
export const SLACK_REFERENCE_MAX = 3800;

export interface RefRow { kind: string; key: string; title: string }

function esc(text: string): string {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function norm(text: string): string {
  return String(text ?? "").toLowerCase().replace(/::[0-9.]+/g, "").replace(/[^a-z0-9]/g, "");
}

export function docUrl(kind: string, key: string, title: string): string {
  if (kind === "node" && key.includes("/")) return `${DOC_NODES}/${key.replace(/::[0-9.]+$/, "")}.html`;
  if (kind === "vex") return `${DOC_VEX}/${key.replace(/^vex\//, "")}.html`;
  return DOC_SEARCH + encodeURIComponent(title || key);
}

// 名前（表示名・キー・キーの末尾）から、いちばん合う項目と、ほかの候補を選ぶ。完全一致 → 前方一致 → 部分一致の順。
export function pickReference(rows: RefRow[], query: string): { best: RefRow | null; others: RefRow[] } {
  const q = norm(query);
  const raw = String(query ?? "").trim().toLowerCase();
  if (!q) return { best: null, others: [] };
  const scored = rows
    .map((r) => {
      const leaf = norm(r.key.split("/").pop() || "");
      const title = norm(r.title);
      let score = 0;
      if (r.key.toLowerCase() === raw) score = 100;
      else if (title === q || leaf === q) score = 90;
      else if (title.startsWith(q) || leaf.startsWith(q)) score = 60;
      else if (title.includes(q) || leaf.includes(q)) score = 40;
      return { r, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (KIND_ORDER[a.r.kind] ?? 9) - (KIND_ORDER[b.r.kind] ?? 9) || a.r.title.length - b.r.title.length);
  return { best: scored[0]?.r ?? null, others: scored.slice(1, 6).map((x) => x.r) };
}

interface Condition {
  frame?: number; sim?: boolean; display?: string; note?: string; tab_hidden?: string[];
  nodes?: Array<{ name?: string; type?: string; label?: string; preset?: boolean; parms?: Array<{ name?: string; label?: string; value?: string }>;
    inputs?: Array<{ index?: number; label?: string; from?: string; output?: number; output_label?: string }>; vop?: Condition["nodes"] }>;
}

const CODE_PARMS = new Set(["snippet", "vexsrc", "code", "python", "script", "expr", "vex_code", "vexpression"]);

function nodeLines(node: NonNullable<Condition["nodes"]>[number], indent = ""): string[] {
  const head = node.preset
    ? `${indent}• 最初からある *${esc(node.label || node.type || "")}*（${esc(node.name || "")}）に、つなぐ`
    : `${indent}• *${esc(node.label || node.type || "")}*（${esc(node.type || "")}）を置き、名前を \`${esc(node.name || "")}\` にする`;
  const lines = [head];
  for (const c of node.inputs ?? []) {
    const out = `${(c.output ?? 0) + 1} 番目の出力${c.output_label ? `（${esc(c.output_label)}）` : ""}`;
    const inp = `${(c.index ?? 0) + 1} 番目の入力${c.label ? `（${esc(c.label)}）` : ""}`;
    lines.push(`${indent}　　つなぐ: \`${esc(c.from || "")}\` の ${out} → ${inp}`);
  }
  for (const p of node.parms ?? []) {
    if (CODE_PARMS.has(String(p.name || "").toLowerCase())) {
      lines.push(`${indent}　　${esc(p.label || p.name || "")} に、次のコードを書く:`, "```" + NL + String(p.value || "").replace(/```/g, "'''") + NL + "```");
    } else {
      lines.push(`${indent}　　${esc(p.label || p.name || "")}（\`${esc(p.name || "")}\`）= ${esc(p.value || "")}`);
    }
  }
  for (const v of node.vop ?? []) lines.push(...nodeLines(v, indent + "　　"));
  return lines;
}

// 表示するノードに届くもの（適用前の画像のためだけのノードは、除く）。
function usedNames(cond: Condition): Set<string> {
  const byName = new Map((cond.nodes ?? []).map((n) => [n.name || "", n]));
  const seen = new Set<string>();
  const stack = [cond.display || ""];
  while (stack.length) {
    const name = stack.pop() as string;
    if (seen.has(name) || !byName.has(name)) continue;
    seen.add(name);
    for (const c of byName.get(name)?.inputs ?? []) if (c.from) stack.push(c.from);
  }
  return seen.size ? seen : new Set((cond.nodes ?? []).map((n) => n.name || ""));
}

export function formatConditions(cond: unknown): string {
  if (!cond || typeof cond !== "object") return "";
  const c = cond as Condition;
  if (!Array.isArray(c.nodes) || c.nodes.length === 0) return "";
  const used = usedNames(c);
  const lines = ["*同じ結果にする条件*（Reference の画像を撮ったネットワーク。Houdini 22）"];
  if ((c.tab_hidden ?? []).length) lines.push(`⚠ Tab メニューに出ない古いノードがあります: ${esc((c.tab_hidden ?? []).join("、"))}`);
  for (const node of c.nodes) if (used.has(node.name || "")) lines.push(...nodeLines(node));
  let last = `• 表示フラグを \`${esc(c.display || "")}\` に付ける`;
  if (c.sim) last += `。1 フレーム目から ${c.frame} フレーム目まで再生して、${c.frame} フレーム目を見る`;
  else if ((c.frame ?? 1) > 1) last += `。${c.frame} フレーム目を見る`;
  lines.push(last);
  return lines.join(NL);
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

export function formatReference(row: RefRow, body: Record<string, unknown>): string {
  const s = (k: string) => String(body[k] ?? "").trim();
  const parts = [
    `*${esc(row.title)}*（${KIND_LABEL[row.kind] ?? row.kind}${row.kind === "node" && row.key.includes("/") ? ` / ${esc(row.key.split("/")[0].toUpperCase())}` : ""}）　<${docUrl(row.kind, row.key, row.title)}|公式ドキュメント>`,
  ];
  const sections: Array<[string, string]> = [["何をする", s("what")], ["どういったものに使うか", s("use")], ["実例", [s("example"), s("example_point")].filter(Boolean).join(" ")], ["使いどころ", s("when")]];
  for (const [title, text] of sections) if (text) parts.push(`*${title}*${NL}${esc(clip(text, 600))}`);
  const refs = Array.isArray(body.references) ? (body.references as Array<Record<string, unknown>>) : [];
  const refLines = refs
    .filter((r) => /^https?:\/\//.test(String(r.url ?? "")))
    .slice(0, 5)
    .map((r) => `• <${String(r.url)}|${esc(clip(String(r.title || r.url), 70))}>${r.source ? `（${esc(String(r.source))}）` : ""}`);
  const refBlock = refLines.length ? `*HoudiniReference の関連*（出典は、それぞれの元のページ）${NL}${refLines.join(NL)}` : "";
  const condBlock = formatConditions(body.conditions);
  const head = parts.join(NL + NL);
  // 長いときは、条件を縮める（説明と URL は残す）
  const room = SLACK_REFERENCE_MAX - head.length - refBlock.length - 8;
  const cond = condBlock.length > room ? condBlock.slice(0, Math.max(0, room - 40)) + `${NL}…（長いため、ここまで。続きは Houdini パネルの Reference タブで）` : condBlock;
  return [head, cond, refBlock].filter(Boolean).join(NL + NL);
}

export async function loadReferenceIndex(env: Env): Promise<RefRow[]> {
  const res = await env.DB.prepare("SELECT kind, key, title FROM reference_entries").all<RefRow>();
  return res.results ?? [];
}

// /rag ref <名前> の返事。
export async function referenceReply(env: Env, query: string): Promise<string> {
  const q = String(query ?? "").trim();
  if (!q) return "調べる名前を書いてください。例: `/rag ref Vellum Solver`・`/rag ref scatter`・`/rag ref pcfilter`";
  const { best, others } = pickReference(await loadReferenceIndex(env), q);
  if (!best) return `「${esc(q)}」に合う Reference の項目はありません。<${DOC_SEARCH}${encodeURIComponent(q)}|SideFX のドキュメントで探す>`;
  const row = await env.DB.prepare("SELECT body FROM reference_entries WHERE kind = ? AND key = ?").bind(best.kind, best.key).first<{ body: string }>();
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(row?.body || "{}"); } catch { /* 空のまま */ }
  let text = formatReference(best, body);
  if (others.length) text += `${NL}${NL}_ほかの候補: ${others.map((o) => `${esc(o.title)}（${KIND_LABEL[o.kind] ?? o.kind}）`).join(" ／ ")}_`;
  return text;
}

// 回答に出てきたノードなど（Reference の表示名が、回答の文に出てくるもの）。出てきた順に、最大 limit 件。
export function mentionedReferences(rows: RefRow[], answer: string, limit = 3): RefRow[] {
  const text = String(answer ?? "");
  const lower = text.toLowerCase();
  const hits: Array<{ r: RefRow; at: number }> = [];
  for (const r of rows) {
    const title = String(r.title || "").trim();
    if (title.length < 4 || r.kind === "apex") continue;
    const re = new RegExp(`(^|[^A-Za-z0-9_])${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`, "i");
    const m = re.exec(text);
    if (m) hits.push({ r, at: m.index });
    else if (r.kind === "vex" && lower.includes(`${title.toLowerCase()}(`)) hits.push({ r, at: lower.indexOf(`${title.toLowerCase()}(`) });
  }
  hits.sort((a, b) => a.at - b.at || (KIND_ORDER[a.r.kind] ?? 9) - (KIND_ORDER[b.r.kind] ?? 9));
  const out: RefRow[] = [];
  for (const h of hits) if (!out.some((o) => o.title.toLowerCase() === h.r.title.toLowerCase())) out.push(h.r);
  return out.slice(0, limit);
}

// 回答の後ろに添える欄（Reference の項目と、HoudiniReference の URL）。出てくる項目が無ければ空。
export async function referencesFooter(env: Env, answer: string): Promise<string> {
  let rows: RefRow[];
  try { rows = await loadReferenceIndex(env); } catch { return ""; }
  const hits = mentionedReferences(rows, answer);
  if (!hits.length) return "";
  const lines = ["*Reference*（Houdini パネルの Reference タブと同じ説明。`/rag ref 名前` で詳しく見られます）"];
  for (const h of hits) {
    const row = await env.DB.prepare("SELECT body FROM reference_entries WHERE kind = ? AND key = ?").bind(h.kind, h.key).first<{ body: string }>();
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(row?.body || "{}"); } catch { /* 空のまま */ }
    const what = clip(String(body.what ?? "").trim(), 90);
    lines.push(`• *${esc(h.title)}*（${KIND_LABEL[h.kind] ?? h.kind}）${what ? ` … ${esc(what)}` : ""}　<${docUrl(h.kind, h.key, h.title)}|公式>`);
    const refs = (Array.isArray(body.references) ? (body.references as Array<Record<string, unknown>>) : []).filter((r) => /^https?:\/\//.test(String(r.url ?? ""))).slice(0, 2);
    for (const r of refs) lines.push(`　　HoudiniReference: <${String(r.url)}|${esc(clip(String(r.title || r.url), 60))}>`);
  }
  return lines.join(NL);
}
