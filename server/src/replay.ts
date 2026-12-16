// Replay: base rates for Backers markets over the last 90 days of Centaur history.
// Usage: npm run replay [-- --fresh]   (--fresh clears the raw page cache first)
import fs from "node:fs";
import path from "node:path";
import { CentaurClient, type CentaurPort } from "./centaur/client.js";
import type { ThesisDetail } from "./centaur/types.js";
import { countHolders, holdsAt, MAX_BACKERS, MIN_HOLDERS, rebuildIntervals } from "./core/holders.js";
import {
  chooseKW,
  inBandRows,
  MIN_SAMPLE,
  QUESTION,
  rowsFromTally,
  SHARE_RULES,
  shareRowsFromTally,
  SURVIVORSHIP_NOTE,
  tallyReplay,
  TARGET_HIGH,
  TARGET_LOW,
  WINDOWS_HOURS,
  type ReplayFile,
  type ThesisHistory,
} from "./core/kw.js";
import { loadConfig } from "./config.js";

const DAY = 86_400_000;

export async function runReplay(
  centaur: CentaurPort,
  opts: { now?: number; log?: (s: string) => void } = {},
): Promise<Omit<ReplayFile, "requests">> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? Date.now();
  // /events looks back 90 days at most; start on a day boundary inside that window.
  const windowStart = Math.ceil((now - 89 * DAY) / DAY) * DAY;
  const startIso = new Date(windowStart).toISOString();

  const listed = new Map<number, Awaited<ReturnType<CentaurPort["listTheses"]>>[number]>();
  for (const status of ["active", "emerging"]) {
    for (const t of await centaur.listTheses({ status, limit: 50 })) listed.set(t.id, t);
  }
  const wanted = [...listed.values()].filter((t) => t.backerCount >= MIN_HOLDERS && t.backerCount <= MAX_BACKERS);
  log(`theses listed ${listed.size}, with 6-50 backers ${wanted.length}`);

  const details: ThesisDetail[] = [];
  for (const t of wanted) {
    const d = await centaur.getThesis(t.id);
    if (!d || d.backers.total > MAX_BACKERS || d.backers.items.length < d.backers.total) continue;
    details.push(d);
  }

  const byAsset = new Map<number, ThesisDetail[]>();
  for (const d of details) byAsset.set(d.thesis.assetId, [...(byAsset.get(d.thesis.assetId) ?? []), d]);

  const histories: ThesisHistory[] = [];
  let checked = 0;
  let matched = 0;
  let anomalies = 0;
  for (const [assetId, ds] of byAsset) {
    const traderIds = [...new Set(ds.flatMap((d) => d.backers.items.map((b) => b.traderId)))];
    const events = await centaur.getEvents({ traderIds, assetIds: [assetId], startTime: startIso, types: ["open", "close"] });
    const open = await centaur.getOpenPositions({ traderIds, assetIds: [assetId] });
    for (const d of ds) {
      const ids = d.backers.items.map((b) => b.traderId);
      const idSet = new Set(ids);
      const rb = rebuildIntervals(
        events.filter((e) => idSet.has(e.traderId)),
        open.filter((o) => idSet.has(o.traderId)),
        assetId,
        d.thesis.side,
      );
      anomalies += rb.anomalies;
      // Check the rebuild against Centaur's own current holders.
      const live = new Set(countHolders(d).map((h) => h.traderId));
      const rebuilt = new Set(ids.filter((id) => holdsAt(rb.byTrader.get(id), now)));
      checked++;
      if (live.size === rebuilt.size && [...live].every((id) => rebuilt.has(id))) matched++;
      histories.push({ thesisId: d.thesis.id, traderIds: ids, intervals: rb.byTrader });
    }
  }
  log(`rebuilt ${histories.length} theses, current holders matched on ${matched}/${checked}`);
  if (!histories.length) throw new Error("replay found zero theses; refusing to publish an empty table");

  const rows = rowsFromTally(tallyReplay(histories, windowStart, now));
  const shareRows = shareRowsFromTally(tallyReplay(histories, windowStart, now, WINDOWS_HOURS, SHARE_RULES));
  const inBand = inBandRows(rows);
  const pick = chooseKW(rows, MIN_HOLDERS);
  const shareInBand = shareRows.filter((r) => r.usable && r.yesPct! >= TARGET_LOW && r.yesPct! <= TARGET_HIGH);
  const notes = [
    `Rows with a sample under ${MIN_SAMPLE} are marked usable: false and are never used.`,
    inBand.length
      ? `${inBand.length} of ${rows.length} fixed (K, W) pairs have a usable rate between ${TARGET_LOW}% and ${TARGET_HIGH}%.`
      : `No fixed (K, W) pair has a usable rate between ${TARGET_LOW}% and ${TARGET_HIGH}%, so the opener opens no Backers markets.`,
    pick
      ? `The opener takes the shortest such window: K=${pick.k} within ${pick.windowHours} hours, yes ${pick.baseRate.pct}% over ${pick.baseRate.sample} windows.`
      : "The opener has no row to use.",
    `Share-based K: ${shareInBand.length} of ${shareRows.length} pairs in the band. Published for the record, not used.`,
    SURVIVORSHIP_NOTE,
  ];
  return {
    generatedAt: new Date(now).toISOString(),
    window: { start: startIso, end: new Date(now).toISOString(), days: Math.round((now - windowStart) / DAY) },
    question: QUESTION,
    method: [
      "Live theses (status active and emerging) with 6 to 50 backers, each read with backerLimit=50 so the backer list is complete.",
      "For each thesis, each backer's positions on the thesis asset and side are rebuilt from /events (open, close) and /positions/open. A close with no open means the position was held from before the window; an open position means it was never closed.",
      `For each window W in ${WINDOWS_HOURS.join(", ")} hours, start times step by W through the window (windows do not overlap within a thesis). At each start, the holders are the backers holding the thesis side. Starts with fewer than 6 holders are skipped.`,
      "Main table: for fixed K = 1, 2 and 3, a start counts as yes when at least K of those holders no longer hold the thesis side W hours later, using the same outcome function as the proposer.",
      "Secondary table (not used): K = ceil(share x N) with share 1/4, 1/3 and 1/2, counted the same way.",
    ],
    theses: { considered: wanted.length, used: histories.length, rebuildChecked: checked, rebuildMatched: matched, anomalies },
    rows,
    shareBased: {
      question: "Will at least a share (1/4, 1/3 or 1/2) of the N holders close within W? Not used.",
      used: false,
      note: "Measured for the record. Markets use fixed K, because share-based K gives no usable rate between 30% and 70% at the shorter windows.",
      rows: shareRows,
    },
    survivorship: SURVIVORSHIP_NOTE,
    notes,
  };
}

async function main() {
  const cfg = loadConfig();
  const cacheDir = path.join(cfg.dataDir, "cache");
  if (process.argv.includes("--fresh")) fs.rmSync(cacheDir, { recursive: true, force: true });
  const client = new CentaurClient({ apiKey: cfg.centaurApiKey, baseUrl: cfg.centaurBaseUrl, diskCacheDir: cacheDir, hourlyBudget: 600 });
  const out = await runReplay(client, { log: (s) => console.log(s) });
  const file: ReplayFile = { ...out, requests: client.requestCount };
  const dest = path.join(cfg.dataDir, "replay.json");
  // Keep the Reason section (written by `npm run replay:reason`).
  try {
    const prev = JSON.parse(fs.readFileSync(dest, "utf8")) as ReplayFile;
    if (prev.reason) file.reason = prev.reason;
  } catch {
    /* first run */
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(file, null, 2) + "\n");
  console.log(`requests sent: ${client.requestCount}`);
  const fmt = (r: { yes: number; sample: number; yesPct: number | null; usable: boolean }) =>
    `${`${r.yes}/${r.sample}`.padEnd(10)} ${r.yesPct ?? "-"}%${r.usable ? "" : " (unusable)"}`;
  console.log("main (fixed K): W(h)  K  yes/sample  rate");
  for (const r of file.rows) console.log(`  ${String(r.windowHours).padEnd(5)} ${r.k}  ${fmt(r)}`);
  console.log("share-based (not used): W(h)  share  yes/sample  rate");
  for (const r of file.shareBased.rows) console.log(`  ${String(r.windowHours).padEnd(5)} ${r.share.padEnd(5)}  ${fmt(r)}`);
  for (const n of file.notes) console.log(n);
  console.log(`wrote ${dest}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
