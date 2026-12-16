import type { Row } from "./verify.js";

const hash = (h: boolean | null) => (h === null ? "-" : h ? "ok" : "MISMATCH");

/** Plain text table: id, kind, status, proposed, independent, hash ok, verdict, action; reasons below. */
export function formatTable(rows: Row[]): string {
  const head = ["id", "kind", "status", "proposed", "independent", "hash ok", "verdict", "action"];
  const body = rows.map((r) => [String(r.id), r.kind, r.status, r.proposed ?? "-", r.independent ?? "-", hash(r.hashOk), r.verdict, r.action]);
  const w = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(w[i])).join("  ").trimEnd();
  const out = [line(head), line(w.map((n) => "-".repeat(n))), ...body.map(line)];
  if (!rows.length) out.push("(no proposed markets)");
  for (const r of rows) {
    for (const y of r.why) out.push(`  market ${r.id}: ${y}`);
    for (const y of r.warnings) out.push(`  market ${r.id}: warning: ${y}`);
    for (const t of r.txs) out.push(`  market ${r.id}: tx ${t}`);
  }
  return out.join("\n");
}
