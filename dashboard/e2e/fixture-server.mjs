// Test-only: a local chain plus a stand-in for the server API, for looking at the dashboard
// before the real server runs. Never imported by src/. Data here is invented for the check.
//
//   node e2e/fixture-server.mjs        (needs ~/.foundry/bin/anvil and contracts/out built)
//   VITE_API_BASE=http://localhost:8788 npm run dev
//
// It starts anvil on :8555, deploys TestToken + LastCall from contracts/out, opens four
// markets (open, proposed, settled, refunding), stakes on them, and serves /api/* on :8788
// with pools and status read from the chain.
import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { homedir } from "node:os"
import path from "node:path"
import { createPublicClient, createWalletClient, http, keccak256, parseUnits, toBytes, formatUnits } from "viem"
import { anvil } from "viem/chains"

const RPC_PORT = 8555
const API_PORT = 8788
const RPC = `http://127.0.0.1:${RPC_PORT}`
const root = path.resolve(import.meta.dirname, "../../contracts")
const art = (f, n) => JSON.parse(readFileSync(path.join(root, "out", f, `${n}.json`), "utf8"))
const LC = art("LastCall.sol", "LastCall")
const TT = art("TestToken.sol", "TestToken")

const node = spawn(path.join(homedir(), ".foundry/bin/anvil"), ["--port", String(RPC_PORT), "--silent"], { stdio: "inherit" })
process.on("exit", () => node.kill())
process.on("SIGINT", () => process.exit(0))

const chain = { ...anvil, rpcUrls: { default: { http: [RPC] } } }
const pub = createPublicClient({ chain, transport: http(RPC) })
for (let i = 0; i < 50; i++) {
  try {
    await pub.getChainId()
    break
  } catch {
    await new Promise((r) => setTimeout(r, 200))
  }
}
const accounts = await pub.request({ method: "eth_accounts" })
const [owner, opener, agent, proposer, s1, s2, s3, challenger] = accounts
const w = (account) => createWalletClient({ account, chain, transport: http(RPC) })
const wait = (hash) => pub.waitForTransactionReceipt({ hash })

async function deploy(a, args) {
  const hash = await w(owner).deployContract({ abi: a.abi, bytecode: a.bytecode.object, args })
  return (await wait(hash)).contractAddress
}
const token = await deploy(TT, [])
const lastCall = await deploy(LC, [token, opener, agent, proposer, owner, 3600n])

const call = async (from, address, abi, functionName, args = []) => {
  const { request, result } = await pub.simulateContract({ account: from, address, abi, functionName, args })
  const r = await wait(await w(from).writeContract(request))
  if (r.status !== "success") throw new Error(`${functionName} reverted`)
  return result
}
const T = (n) => parseUnits(String(n), 18)
for (const a of [s1, s2, s3, challenger]) {
  await call(a, token, TT.abi, "faucet")
  await call(a, token, TT.abi, "approve", [lastCall, T(1000)])
}
const now = async () => Number((await pub.getBlock()).timestamp)

const API = {}
async function open(m, closesIn) {
  const closesAt = BigInt((await now()) + closesIn)
  const id = await call(opener, lastCall, LC.abi, "openMarket", [BigInt(m.thesisId), 0, m.openingHolders, m.threshold, closesAt])
  await call(agent, lastCall, LC.abi, "postEstimate", [id, m.estimate.pct * 100, keccak256(toBytes(m.estimate.reasons.join("\n")))])
  API[Number(id)] = { ...m, id: Number(id), closesAt: new Date(Number(closesAt) * 1000).toISOString() }
  return id
}

const base = (n) => ({
  kind: "backers",
  side: "long",
  challengeEndsAt: null,
  outcome: null,
  status: "open",
  proposal: null,
  context: null,
  crux: null,
  mustBeTrue: "",
  ...n,
  question: `Will at least ${n.threshold} of the ${n.openingHolders} holders close their position within ${n.windowH / 24} days?`,
})
const names = ["Ana Ruiz", "Ben Okafor", "Chen Li", "Dara Novak", "Eli Haddad", "Fay Morgan", "Gus Lindqvist", "Hana Sato", "Ivo Petrov", "Jo Mensah", "Kai Brandt", "Lea Fontaine", "Milo Carter", "Nia Osei", "Omar Aziz", "Pia Keller", "Quinn Hale", "Rui Costa"]
const holders = (n, left) => names.slice(0, n).map((name, i) => ({ traderId: 100 + i, name, stillHolding: i < left ? false : i === n - 1 ? null : true }))

// 1. Open
const a = await open(
  base({
    thesisId: 4412, asset: "NVIDIA", title: "Data-center orders keep growing through the quarter", openingHolders: 18, threshold: 1, windowH: 168, holdersNow: 18,
    statement: "The largest buyers keep raising their orders; supply, not demand, sets the pace.",
    wrongIf: "Guidance for data-center revenue is cut at the next report.",
    mustBeTrue: "Spending plans from the largest buyers stay flat or rise.",
    crux: "Whether resellers are building up inventory they cannot move.",
    holders: holders(18, 0),
    estimate: { pct: 44, reasons: ["The replay rate for at least 1 holder within 7 days is 47.6% over 319 cases.", "None of the 18 opening holders has closed yet.", "The opposing call has 9 backers, up from 6."] },
    baseRate: { pct: 47.6, sample: 319 },
    context: { text: "Two recent filings point in different directions on reseller stock.", citations: [
      { title: "Quarterly report, data-center segment", url: "https://www.sec.gov/fixture/1", publishedOn: "2026-12-01" },
      { title: "A post about it", url: "https://x.com/fixture/status/1", publishedOn: "2026-12-02" },
      { title: "Supply chain survey", url: "https://example.org/survey", publishedOn: "2026-12-05" },
    ] },
  }),
  6 * 86400 + 4 * 3600,
)
await call(s1, lastCall, LC.abi, "stake", [a, true, T(60)])
await call(s2, lastCall, LC.abi, "stake", [a, false, T(85)])
await call(s3, lastCall, LC.abi, "stake", [a, true, T(25)])
const a2 = await open(base({ thesisId: 4520, asset: "Bitcoin", side: "short", title: "Funding stays negative into the weekly close", openingHolders: 9, threshold: 2, windowH: 336, holdersNow: 8, statement: "Shorts keep paying; the squeeze has not come.", wrongIf: "Price closes the week above the prior high.", holders: holders(9, 1), estimate: { pct: 38, reasons: ["1 of 9 holders has closed so far.", "The replay rate for at least 2 within 14 days is 40% over 300 cases."] }, baseRate: { pct: 40, sample: 300 } }), 12 * 86400 + 20 * 3600)
await call(s1, lastCall, LC.abi, "stake", [a2, false, T(15)])

// 2. Proposed (closes in a few seconds, then the proposer posts the answer hash)
const answers = {}
async function closeAndPropose(id, outcome) {
  while ((await now()) < Number((await pub.readContract({ address: lastCall, abi: LC.abi, functionName: "markets", args: [id] })).closesAt)) {
    await new Promise((r) => setTimeout(r, 1000))
    await pub.request({ method: "evm_mine" })
  }
  const m = API[Number(id)]
  const body = JSON.stringify({ marketId: Number(id), thesisId: m.thesisId, readAt: new Date().toISOString(), holders: m.holders.map((h) => ({ traderId: h.traderId, holding: h.stillHolding === false ? null : { direction: m.side } })), outcome })
  answers[Number(id)] = body
  const hash = keccak256(toBytes(body))
  await call(proposer, lastCall, LC.abi, "propose", [id, outcome === "yes" ? 1 : outcome === "no" ? 2 : 3, hash, `${process.env.FIXTURE_ORIGIN ?? `http://localhost:${API_PORT}`}/api/markets/${Number(id)}/answer`])
  m.proposal = { outcome, answerHash: hash, answerUri: `/api/markets/${Number(id)}/answer` }
}
const b = await open(base({ thesisId: 3901, asset: "Tesla", title: "Deliveries beat the lowered bar", openingHolders: 12, threshold: 2, windowH: 168, holdersNow: 7, statement: "Expectations were cut enough that a normal quarter clears them.", wrongIf: "Deliveries come in below the lowered consensus.", holders: holders(12, 5), estimate: { pct: 47, reasons: ["5 of 12 holders closed in the last 24 hours."] }, baseRate: { pct: 44, sample: 27 } }), 15)
await call(s2, lastCall, LC.abi, "stake", [b, true, T(40)])
await call(s3, lastCall, LC.abi, "stake", [b, false, T(30)])
// 3. Settled through a challenge the fresh read confirmed
const c = await open(base({ thesisId: 3777, asset: "Solana", title: "Network fees hold above last month", openingHolders: 15, threshold: 3, windowH: 336, holdersNow: 8, statement: "Activity keeps fees up.", wrongIf: "Average daily fees fall below last month's.", holders: holders(15, 7), estimate: { pct: 36, reasons: ["The replay rate is 36% over 40 cases."] }, baseRate: { pct: 36, sample: 40 } }), 15)
await call(s1, lastCall, LC.abi, "stake", [c, true, T(70)])
await call(s2, lastCall, LC.abi, "stake", [c, false, T(30)])
// 4. Refunding through a challenge the fresh read upheld
const d = await open(base({ thesisId: 3650, asset: "Ether", side: "short", title: "Staking outflows continue", openingHolders: 8, threshold: 1, windowH: 168, holdersNow: 8, statement: "Withdrawals outpace deposits.", wrongIf: "Net deposits turn positive for a week.", holders: holders(8, 0), estimate: { pct: 50, reasons: ["The replay rate is 50% over 22 cases."] }, baseRate: { pct: 50, sample: 22 } }), 15)
await call(s3, lastCall, LC.abi, "stake", [d, true, T(20)])
await call(s1, lastCall, LC.abi, "stake", [d, false, T(20)])
// 5. Closed, no proposal yet: Release stakes waits for the 7 day timeout
const e = await open(base({ thesisId: 3302, asset: "Apple", title: "Services margin holds", openingHolders: 10, threshold: 1, windowH: 168, holdersNow: 9, statement: "Services keep growing faster than hardware.", wrongIf: "Services margin falls two quarters in a row.", holders: holders(10, 1), estimate: { pct: 46, reasons: ["1 of 10 holders has closed so far."] }, baseRate: { pct: 47.6, sample: 319 } }), 15)
await call(s2, lastCall, LC.abi, "stake", [e, true, T(10)])

await closeAndPropose(b, "yes")
await closeAndPropose(c, "yes")
await call(challenger, lastCall, LC.abi, "challenge", [c])
await call(proposer, lastCall, LC.abi, "resolveChallenge", [c, true])
await closeAndPropose(d, "no")
await call(challenger, lastCall, LC.abi, "challenge", [d])
await call(proposer, lastCall, LC.abi, "resolveChallenge", [d, false])

const STATUS = ["open", "proposed", "challenged", "settled", "refunding"]
const OUTCOME = [null, "yes", "no", "invalid"]
async function view(id) {
  const m = API[id]
  const c = await pub.readContract({ address: lastCall, abi: LC.abi, functionName: "markets", args: [BigInt(id)] })
  const out = {
    ...m,
    pool: { yes: formatUnits(c.yesPool, 18), no: formatUnits(c.noPool, 18) },
    status: STATUS[c.status],
    outcome: c.status === 3 || c.status === 4 ? (c.status === 4 ? "invalid" : OUTCOME[c.proposed]) : null,
    challengeEndsAt: c.challengeEndsAt ? new Date(Number(c.challengeEndsAt) * 1000).toISOString() : null,
  }
  return out
}
const summary = (v) => {
  const { statement, wrongIf, mustBeTrue, crux, holders, context, proposal, baseRate, windowH, ...rest } = v
  return rest
}

const pct = (y, n) => Math.round((1000 * y) / n) / 10
const replay = {
  generatedAt: new Date().toISOString(),
  window: { days: 90 },
  question: "Will at least K of the N holders close their position within W?",
  rows: [24, 72, 168, 336, 720].flatMap((h, i) => [1, 2, 3].map((k, j) => {
    const sample = h === 720 && k === 3 ? 12 : [319, 319, 319, 300, 280][i] - j * 7
    const rate = [0.105, 0.29, 0.476, 0.61, 0.74][i] / (1 + j * 1.4)
    const yes = Math.round(sample * rate)
    return { windowHours: h, k, yes, sample, yesPct: pct(yes, sample), usable: sample >= 20 }
  })),
  shareBased: {
    question: "Will at least a share (1/4, 1/3, 1/2) of the N holders close within W?",
    used: false,
    note: "Published for the record. Not used by the opener or the agent.",
    rows: [24, 168, 720].flatMap((h, i) => [["1/4", 0.02], ["1/3", 0.01], ["1/2", 0.004]].map(([share, r]) => {
      const sample = 319
      const yes = Math.round(sample * r * (1 + i * 3))
      return { windowHours: h, share, yes, sample, yesPct: pct(yes, sample), usable: true }
    })),
  },
  survivorship: "Holders are counted among today's backers only, so traders who stopped backing before today are not in the history. This can bias the rates.",
  notes: ["Rows with a sample under 20 are marked usable: false and are never used.", "3 of 15 (K, W) pairs have a usable rate between 30% and 70%."],
}

createServer(async (req, res) => {
  res.setHeader("access-control-allow-origin", "*")
  const url = new URL(req.url, "http://x")
  const send = (code, body, raw = false) => {
    res.writeHead(code, { "content-type": "application/json" })
    res.end(raw ? body : JSON.stringify(body))
  }
  try {
    // Test-only time controls, for checking the dashboard against chain time (QA D-01, D-02):
    //   /__warp?sec=N  moves the chain N seconds ahead and mines a block
    //   /__expire?id=N anyone's expire(N), once the 7 day resolve timeout has passed
    if (url.pathname === "/__warp") {
      await pub.request({ method: "evm_increaseTime", params: [Number(url.searchParams.get("sec") ?? 0)] })
      await pub.request({ method: "evm_mine" })
      return send(200, { chainTime: new Date((await now()) * 1000).toISOString() })
    }
    if (url.pathname === "/__expire") {
      await call(s3, lastCall, LC.abi, "expire", [BigInt(url.searchParams.get("id") ?? -1)])
      return send(200, { expired: Number(url.searchParams.get("id")) })
    }
    if (url.pathname === "/api/config") return send(200, { chainId: 31337, rpcUrl: RPC, lastCall, token, challengeWindowSec: 3600 })
    if (url.pathname === "/api/health") return send(200, { ok: true, chainId: 31337, lastCall, centaur: "ok", lastOpenRun: null, lastProposeRun: null })
    if (url.pathname === "/api/replay") return send(200, replay)
    if (url.pathname === "/api/markets") {
      const all = await Promise.all(Object.keys(API).map((id) => view(Number(id))))
      const s = url.searchParams.get("status") ?? "all"
      return send(200, all.filter((m) => s === "all" || m.status === s).map(summary))
    }
    const ans = url.pathname.match(/^\/api\/markets\/(\d+)\/answer$/)
    if (ans) return answers[ans[1]] ? send(200, answers[ans[1]], true) : send(404, { error: { message: "No answer stored for this market." } })
    const one = url.pathname.match(/^\/api\/markets\/(\d+)$/)
    if (one && API[one[1]]) {
      const v = await view(Number(one[1]))
      const { windowH, ...rest } = v
      return send(200, rest)
    }
    send(404, { error: { message: "Not found." } })
  } catch (e) {
    send(500, { error: { message: String(e) } })
  }
}).listen(API_PORT, () => console.log(`fixture API on http://localhost:${API_PORT}, chain on ${RPC}, LastCall ${lastCall}, stakers ${s1} ${s2}`))
