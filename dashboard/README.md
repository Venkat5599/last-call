# Last Call dashboard

The app served at `/app/`: markets, market detail, results, how it settles, wallet. It reads the server API and the chain; it holds no data of its own. Test tokens only.

## Run

```bash
npm install
cp .env.example .env.development.local   # dev only: VITE_API_BASE, default http://localhost:8787
npm run dev                 # http://localhost:5173/app/
VITE_API_BASE= npm run build  # dist/, base path /app/, calls /api on its own origin (or use `make build`)
npm test                    # vitest + Testing Library, fixtures live in tests/ and e2e/ only
npm run typecheck
```

A production build with no `VITE_API_BASE` calls `/api` on the origin that serves it; only `vite dev` falls back to `http://localhost:8787`. Do not put `VITE_API_BASE` in `.env`, which builds read too. "Back to site" goes to `/` in a build; in `vite dev` it goes to `VITE_SITE_URL` (default `http://localhost:8080/`, the landing that `scripts/dev.sh` serves), because Vite answers `/` with a redirect back to `/app/`.

Dates, countdowns, the Open tab and every action's enabled state follow chain time: the latest block's timestamp is read on load, every 15 s and after each transaction, so a local chain moved ahead with `evm_increaseTime` shows the same state the contract enforces.

The contract ABIs are read from `../contracts/abi/*.json` at build time; `tests/lib.test.ts` checks the typed fragments in `src/lib/abi.ts` against them.

## Where things come from

| On screen | Source |
|---|---|
| Questions, theses, holders, estimate, citations, replay | Server API (`/api/markets`, `/api/markets/:id`, `/api/replay`) |
| Pools, status, answer hash, your stake, balance, caps, bond, fee | The chain, through a viem public client built from `/api/config` |
| "Check the answer" | `/api/markets/:id/answer`, hashed with keccak256 in the browser and compared with `markets(id).answerHash` |

A market the server leaves unanswered (no proposal 7 days after close, or a challenge unanswered 7 days after its window) can be released by anyone with "Release stakes" (`expire`); stakers then use Refund, which also expires the market on its own.

Every write is simulated first, so a refusal shows the contract's reason in plain words and costs nothing. Approvals are for the exact amount.

## Checking it without the server

`e2e/fixture-server.mjs` starts anvil on :8555, deploys the contracts from `contracts/out`, opens five markets (open with 7 and 14 day windows, closed waiting on a result, proposed, settled, refunded) and serves a stand-in API on :8788. `e2e/test-wallet.js` is an injected EIP-1193 wallet that relays to that anvil. Both are for local visual checks only and are never imported by `src/`.

```bash
node e2e/fixture-server.mjs
VITE_API_BASE=http://localhost:8788 npm run dev
```

## Credits

UI primitives in `src/components/ui` come from the shadcn dashboard template (MIT, see `LICENSE-template`), built on base-ui. Fonts: Inter, Instrument Sans and Geist Mono (SIL Open Font License). Libraries: React, Vite, Tailwind CSS, viem, zustand, lucide-react, html-to-image.
