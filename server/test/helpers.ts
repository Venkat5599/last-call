import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ChainIndex } from "../src/chain/index.js";
import type { ReplayFile } from "../src/core/kw.js";
import type { Ctx } from "../src/jobs/context.js";
import { Store } from "../src/store.js";
import { backer, detail, FakeCentaur, FakeChain, thesis } from "./fakes.js";

export function replayWith(rows: ReplayFile["rows"]): ReplayFile {
  return {
    generatedAt: "2026-12-15T00:00:00.000Z",
    window: { start: "2026-09-17T00:00:00.000Z", end: "2026-12-15T00:00:00.000Z", days: 89 },
    question: "Will at least K of the N holders close their position within W?",
    method: [],
    theses: { considered: 1, used: 1, rebuildChecked: 1, rebuildMatched: 1, anomalies: 0 },
    requests: 0,
    rows,
    shareBased: { question: "", used: false, note: "", rows: [] },
    survivorship: "Holders are counted among today's backers only.",
    notes: [],
  };
}
export const inBand = replayWith([{ windowHours: 72, k: 3, yes: 22, sample: 50, yesPct: 44, usable: true }]);
export const noBand = replayWith([{ windowHours: 72, k: 3, yes: 1, sample: 500, yesPct: 0.2, usable: true }]);

export function setup(replay: ReplayFile | null = inBand) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lc-jobs-"));
  const centaur = new FakeCentaur();
  const chain = new FakeChain();
  const index = new ChainIndex(chain);
  const store = new Store(dataDir, chain.lastCall);
  const logs: string[] = [];
  const ctx: Ctx = { dataDir, publicBaseUrl: "http://localhost:8787", maxOpenPerRun: 3, centaur, chain, index, store, replay: () => replay, log: (s) => logs.push(s) };
  // Thesis 573: 9 backers, 7 hold long. Opposing thesis 600 has 5 backers.
  centaur.add(
    detail(thesis(573, { debate: { crux: "c", counterpartIds: [600] } }), [
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => backer(i, "long")),
      backer(8, null),
      backer(9, "short"),
    ]),
  );
  centaur.add(detail(thesis(600, { side: "short" }), [1, 2, 3, 4, 5].map((i) => backer(100 + i, "short"))));
  // Thesis 700: only 3 holders, never eligible.
  centaur.add(detail(thesis(700), [1, 2, 3].map((i) => backer(i, "long"))));
  return { dataDir, centaur, chain, index, store, ctx, logs };
}

