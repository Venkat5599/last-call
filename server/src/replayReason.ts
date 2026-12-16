// Reason replay: how often a running thesis was proven wrong within 7, 14 and 30 days.
// Usage: npm run replay:reason [-- --fresh] [-- --ids 150]
// Adds a `reason` section to data/replay.json and keeps everything else in the file.
//
// Centaur's /theses list only serves running theses (status=invalidated|expired|... return 0 rows,
// checked live 16 Dec 2026), so ended theses are found by reading a seeded random sample of thesis
// ids with /theses/{id}. Ids that 404 were deleted; ids that answer with another thesisId were merged.
import fs from "node:fs";
import path from "node:path";
import { CentaurClient, type CentaurPort } from "./centaur/client.js";
import type { ThesisDetail } from "./centaur/types.js";
import { MIN_SAMPLE, TARGET_HIGH, TARGET_LOW, type ReplayFile } from "./core/kw.js";
import {
  chooseReasonWindow,
  historyOf,
  PROVEN_WRONG,
  REASON_MIN_BACKERS,
  REASON_QUESTION,
  REASON_WINDOWS_DAYS,
  sampleIds,
  tallyReasonReplay,
  thesisEnd,
  type ReasonHistory,
  type ReasonReplay,
} from "./core/reason.js";
import { loadConfig } from "./config.js";

export const HORIZONS = ["structural", "swing"] as const;

export async function runReasonReplay(
  centaur: CentaurPort,
  opts: { now?: number; ids?: number; minId?: number; maxId?: number; log?: (s: string) => void } = {},
): Promise<Omit<ReasonReplay, "requests">> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? Date.now();
  let maxId = opts.maxId;
  if (maxId === undefined) {
    maxId = 0;
    for (const status of ["active", "emerging"]) for (const t of await centaur.listTheses({ status, limit: 50 })) maxId = Math.max(maxId, t.id);
  }
  const minId = opts.minId ?? 1;
  if (maxId < minId) throw new Error("reason replay: no thesis ids to sample");
  const ids = sampleIds(minId, maxId, opts.ids ?? 150);

  let notFound = 0;
  let merged = 0;
  const found: ThesisDetail[] = [];
  for (const id of ids) {
    const d = await centaur.getThesis(id);
    if (!d) {
      notFound++;
      continue;
    }
    if (d.thesisId !== id || d.thesis.id !== id) {
      merged++;
      continue;
    }
    found.push(d);
  }
  const hist: ReasonHistory[] = found.map(historyOf).filter((h) => Number.isFinite(h.startMs));
  const used6 = hist.filter((h) => h.backers >= REASON_MIN_BACKERS);
  log(`ids read ${ids.length}: found ${found.length}, 404 ${notFound}, merged ${merged}; with ${REASON_MIN_BACKERS}+ backers ${used6.length}`);
  if (!used6.length) throw new Error("reason replay found zero usable theses; refusing to publish an empty table");

  const count = (xs: (string | null)[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x ?? "none"] = (m[x ?? "none"] ?? 0) + 1), m), {});
  const examples: Record<string, number[]> = {};
  for (const d of found) {
    const e = thesisEnd(d.thesis);
    if (!e) continue;
    const list = (examples[e.reason] ??= []);
    if (list.length < 3) list.push(d.thesis.id);
  }

  const rows = tallyReasonReplay(hist, now);
  const rowsAnyBackers = tallyReasonReplay(hist, now, { minBackers: 0 });
  const any7 = rowsAnyBackers.find((r) => r.group === "all" && r.windowDays === 7)!;
  const any30 = rowsAnyBackers.find((r) => r.group === "all" && r.windowDays === 30)!;
  const choice: Record<string, ReturnType<typeof chooseReasonWindow>> = {};
  for (const h of HORIZONS) choice[h] = chooseReasonWindow(rows, h);
  const used = Object.values(choice).some(Boolean);
  const all = (w: number) => rows.find((r) => r.group === "all" && r.windowDays === w)!;
  const notes = [
    `Rows with fewer than ${MIN_SAMPLE} windows are usable: false and never used. The opener needs a usable row for the thesis horizon with a rate between ${TARGET_LOW}% and ${TARGET_HIGH}%.`,
    `All horizons: proven wrong within 7 days ${all(7).yes} of ${all(7).sample} windows (${all(7).yesPct ?? "-"}%), 14 days ${all(14).yes} of ${all(14).sample} (${all(14).yesPct ?? "-"}%), 30 days ${all(30).yes} of ${all(30).sample} (${all(30).yesPct ?? "-"}%).`,
    `For the record, every sampled thesis whatever its backer count (${hist.length} theses, not used): proven wrong within 7 days ${any7.yes} of ${any7.sample} windows (${any7.yesPct ?? "-"}%), within 30 days ${any30.yes} of ${any30.sample} (${any30.yesPct ?? "-"}%).`,
    used
      ? `Reason markets open: ${HORIZONS.filter((h) => choice[h]).map((h) => `${h} theses within ${choice[h]!.windowDays} days (${choice[h]!.baseRate.pct}%, n=${choice[h]!.baseRate.sample})`).join("; ")}.`
      : `No horizon has a usable 7, 14 or 30 day rate between ${TARGET_LOW}% and ${TARGET_HIGH}%, so the opener opens no Reason markets. Theses are rarely proven wrong within a month; a market on it would be a near-certain "no".`,
    "Survivorship: deleted theses (404) cannot be read, so they are missing; merged ids are skipped. Theses are counted from firstVoicedAt, whatever their status then (emerging and stale included), and only by today's backer count.",
    "Windows of the same thesis are consecutive, not independent; sample sizes overstate the evidence.",
  ];
  return {
    generatedAt: new Date(now).toISOString(),
    question: REASON_QUESTION,
    used,
    method: [
      "Centaur's /theses list returns only running theses (status=invalidated, target_hit, expired and played_out each returned 0 rows), so ended theses are found by reading a seeded random sample of thesis ids from 1 to the highest live id with /theses/{id}.",
      `A thesis counts when it has at least ${REASON_MIN_BACKERS} backers (backers.total) and a firstVoicedAt. It ended when end is set: end.at is when, end.reason is how; "${PROVEN_WRONG}" means proven wrong.`,
      `For W in ${REASON_WINDOWS_DAYS.join(", ")} days, start times step by W from firstVoicedAt while the thesis is still running and the window is fully in the past. A window is yes when the thesis was proven wrong inside it.`,
      "Groups: all theses, and by horizon (structural, swing). The opener uses the row for the thesis horizon.",
    ],
    notes,
    sample: {
      idRange: { min: minId, max: maxId },
      idsRead: ids.length,
      found: found.length,
      notFound,
      merged,
      used: hist.length,
      usedWith6Backers: used6.length,
      byStatus: count(found.map((d) => d.thesis.status)),
      byEndReason: count(found.map((d) => thesisEnd(d.thesis)?.reason ?? "running")),
      byHorizon: count(used6.map((h) => h.horizon)),
      examples,
    },
    rows,
    rowsAnyBackers,
    choice,
  };
}

async function main() {
  const cfg = loadConfig();
  const cacheDir = path.join(cfg.dataDir, "cache");
  if (process.argv.includes("--fresh")) fs.rmSync(cacheDir, { recursive: true, force: true });
  const idsArg = process.argv.indexOf("--ids");
  const nIds = idsArg > 0 ? Number(process.argv[idsArg + 1]) : 150;
  const client = new CentaurClient({ apiKey: cfg.centaurApiKey, baseUrl: cfg.centaurBaseUrl, diskCacheDir: cacheDir, hourlyBudget: 200 });
  const out = await runReasonReplay(client, { ids: nIds, log: (s) => console.log(s) });
  const dest = path.join(cfg.dataDir, "replay.json");
  const file = JSON.parse(fs.readFileSync(dest, "utf8")) as ReplayFile;
  // A rerun reads the same ids from the page cache; count the requests that built the cached pages too.
  const prev = file.reason;
  const sameSample = prev && prev.sample.idRange.max === out.sample.idRange.max && prev.sample.idsRead === out.sample.idsRead;
  const reason: ReasonReplay = { ...out, requests: client.requestCount + (sameSample && fs.existsSync(cacheDir) ? prev!.requests : 0) };
  file.reason = reason;
  fs.writeFileSync(dest, JSON.stringify(file, null, 2) + "\n");
  console.log(`requests sent: ${client.requestCount}`);
  console.log("group       W(d)  yes/sample  rate   theses");
  for (const r of reason.rows)
    console.log(`  ${r.group.padEnd(10)} ${String(r.windowDays).padEnd(4)} ${`${r.yes}/${r.sample}`.padEnd(10)} ${r.yesPct ?? "-"}%${r.usable ? "" : " (unusable)"}${r.inBand ? " in band" : ""}  ${r.theses}`);
  console.log("any backer count (not used):");
  for (const r of reason.rowsAnyBackers)
    console.log(`  ${r.group.padEnd(10)} ${String(r.windowDays).padEnd(4)} ${`${r.yes}/${r.sample}`.padEnd(10)} ${r.yesPct ?? "-"}%  ${r.theses}`);
  console.log(JSON.stringify(reason.sample));
  for (const n of reason.notes) console.log(n);
  console.log(`wrote ${dest} (reason)`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
