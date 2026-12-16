import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { keccak256 } from "viem";
import { answerPath, hashBytes, readAnswerBytes, serializeAnswer, storeAnswer, type Answer } from "../src/core/answer.js";
import { filterCitations, isXLink, stripXLinks } from "../src/core/citations.js";

const answer: Answer = {
  kind: "backers",
  marketId: 3,
  thesisId: 573,
  chainId: 31337,
  lastCall: "0xaa",
  readAt: "2026-12-16T00:00:00.000Z",
  readBlock: { number: 1234, timestamp: 1_797_379_200, time: "2026-12-16T00:00:00.000Z" },
  closesAt: "2026-12-15T23:00:00.000Z",
  side: "long",
  assetId: 818,
  openingHolders: 2,
  threshold: 1,
  holders: [
    { traderId: 1, name: "Ünïcode name", holding: { direction: "long" }, source: "thesis-backers", stillHolding: true },
    { traderId: 2, name: "B", holding: null, source: "positions-open", stillHolding: false },
  ],
  closed: 1,
  stillHolding: 1,
  outcome: "yes",
};

describe("answer hashing", () => {
  it("round-trips: the hash on chain matches the stored bytes", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lc-ans-"));
    const { hash, file } = storeAnswer(dir, answer);
    expect(file).toBe(answerPath(dir, 3));
    const bytes = readAnswerBytes(dir, 3)!;
    expect(keccak256(new Uint8Array(bytes))).toBe(hash);
    expect(hashBytes(serializeAnswer(answer))).toBe(hash);
    expect(JSON.parse(bytes.toString("utf8"))).toEqual(answer);
  });

  it("any change to the stored bytes changes the hash", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lc-ans-"));
    const { hash, file } = storeAnswer(dir, answer);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace('"yes"', '"no"'));
    expect(hashBytes(new Uint8Array(readAnswerBytes(dir, 3)!))).not.toBe(hash);
  });
});

describe("X link filtering", () => {
  it("detects x.com, twitter.com and subdomains", () => {
    for (const u of ["https://x.com/a", "https://www.x.com/a", "http://twitter.com/a/status/1", "https://mobile.twitter.com/a", "https://t.co/abc"])
      expect(isXLink(u)).toBe(true);
    for (const u of ["https://example.com/x.com", "https://xcom.example", "https://box.com/a", "https://finance.yahoo.com/x"])
      expect(isXLink(u)).toBe(false);
  });

  it("drops X citations and strips X links from text", () => {
    const c = filterCitations([
      { title: "a", url: "https://example.com", publishedOn: "" },
      { title: "b", url: "https://x.com/z", publishedOn: "" },
    ]);
    expect(c.map((x) => x.title)).toEqual(["a"]);
    expect(filterCitations([{ title: "n", url: "https://example.com", publishedOn: null }])[0].publishedOn).toBe("");
    expect(stripXLinks("See https://x.com/a/status/1 and https://example.com/b.")).toBe("See and https://example.com/b.");
  });
});
