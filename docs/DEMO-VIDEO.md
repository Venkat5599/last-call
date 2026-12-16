# Demo video

Two cuts, both made by an agent driving a real browser. The main cut is committed at [`media/last-call-demo.mp4`](media/last-call-demo.mp4); the 60 s cut is not in the repo. Both are narrated in one voice, Kyutai TTS (the `developer-1` voice), and the main cut includes the full `make e2e` cycle from [`E2E-VIDEO.md`](E2E-VIDEO.md) on a local test chain.

| Cut | Length | Format |
| --- | --- | --- |
| `last-call-demo.mp4` | 3:00.6 | 1440x900, H.264 High, 30 fps, AAC 48 kHz, -16 LUFS |
| `last-call-demo-60s.mp4` | 0:56.1 | same |

## Script

| # | Where | What is on screen | Narration |
| --- | --- | --- | --- |
| 1 | https://last-call-delta-seven.vercel.app | Hero, slow scroll to How it works | Traders post calls, and their followers wonder: will the people backing this call stay in? Last Call turns that into a market. Centaur's record settles it, and nobody at Last Call picks the winner. |
| 2 | Click Open the app (`/app/`) | Live markets on Base Sepolia | These markets are live on Base Sepolia. The server opened each one by itself from real Centaur theses. This one asks: will at least 1 of the 19 traders holding this NVIDIA call close their position within 7 days? |
| 3 | First NVIDIA market (`#/market?id=0`) | The call, wrong-if, holders, then back up to the estimate, its reasons and the pool bar | You see the trader's own reason, what would prove it wrong, and the 19 traders with a real position on it. The estimate starts from 88 days of Centaur history: this happened 46% of the time across 317 past cases. The agent only estimates. It never sets prices and never picks the winner. Stakes go into one pot, and the winners split it. |
| 4 | How it settles (`#/rules`) | Rules, then the replay table | Every rule is public. Test tokens only. Any result can be challenged for 2 hours. And if no result ever comes, anyone can release the stakes after 7 days. |
| E2E | Replay of one real `make e2e` run (see `E2E-VIDEO.md`), LOCAL CHAIN banner on every frame | Terminal, step by step, to `e2e: 15 passed, 0 failed, 0 skipped` | Live markets close next week, so here is the full cycle on a local test chain, with the clock moved forward seven days. Then the e2e lines 2 to 7 at their steps: The server's own opener reads live Centaur data and opens a market on a real thesis. / Two wallets stake test tokens on both sides. / The local chain clock is moved forward seven days, so the market can close. / The server reads Centaur fresh, proposes the result, and the stored answer hashes to exactly what the chain recorded. / After the challenge window, winners claim, and the payout matches the pot-split math to the wei. / Fifteen steps, all passing. The same code runs live on Base Sepolia. |
| 5 | Local copy, http://localhost:8080/app/ (`make demo`) | Market 2 (open) with the test wallet connected on the local chain, Wallet page, Get 1,000 test tokens, back to market 2, Yes, Stake 10 on yes, both transactions Confirmed | On a clickable local copy, anyone can stake test tokens on either side. |
| 6 | Results, then market 0 (settled) | Check the answer, Match | When a market closes, the server reads Centaur fresh and puts the answer's fingerprint on-chain. Anyone can check it right here in the browser: Match. Winners claim their share of the pot. |
| 7 | Results, then market 1 (challenge upheld) | "No result: everyone refunded", the proposal and the challenger `0x90F79b…b906` | And if the server ever posts a wrong result, an independent verifier that anyone can run catches it, challenges it, and the market refunds everyone. You don't have to trust us. |
| 8 | Landing hero | | Last Call. Bet on whether a trader's own backers bail. Centaur's data decides, and anyone can check it. |

The 60 s cut uses scenes 1, 3, 6, 7 and 8 with shorter lines:

1. Will the traders backing a call stay in? Last Call turns that into a market, and Centaur's record settles it. Nobody at Last Call picks the winner.
3. Each market shows the trader's reason, what would prove it wrong, and the traders holding a real position. The estimate comes from Centaur history. The agent only estimates; it never picks the winner.
6. When a market closes, the answer's fingerprint goes on-chain. Anyone can check it right here in the browser: Match.
7. If the server ever posts a wrong result, an independent verifier catches it, challenges it, and the market refunds everyone.
8. Last Call. Centaur's data decides, and anyone can check it.

## How it was made

- **Order and timeline (main cut).** 1 Last Call 0:00, 2 Live markets 0:14.7, 3 One market 0:30.4, 4 How it settles 0:56.7, E2E full cycle on a local test chain 1:10.5, 5 Stake on the local copy 1:52.5, 6 Settled, check the answer 2:21.6, 7 Wrong result caught 2:36.9, 8 Last Call 2:50.6 to 3:00.6. The bridge line opens the e2e segment in place of its own first line; its LOCAL CHAIN banner stays on every frame.
- **Stack.** Scenes 1 to 4 and 8 are the live Vercel site (Base Sepolia). The e2e segment is the `make e2e` replay. Scenes 5 to 7 are the local stack from `make demo` (see `DEMO.md`): market 2 open, market 0 settled, market 1 refunded after the verifier's challenge. The local chain clock runs about a week ahead, so its dates read 23 to 30 Dec.
- **Browser.** Headless Chromium over CDP, viewport 1440x900 at device scale 1 (`Emulation.setDeviceMetricsOverride`).
- **Wallet.** A copy of `dashboard/e2e/test-wallet.js` pointed at `http://127.0.0.1:8545` and anvil's public account 5 (`0x9965…A4dc`), injected with `Page.addScriptToEvaluateOnNewDocument` before the page loads. Anvil signs, because its default accounts are unlocked. The dashboard shows "Test wallet, Connected" and "Local chain, chain 31337". The faucet and the stake on camera are real transactions on the local chain (approve, then stake; both Confirmed).
- **Clicks.** Real `Input.dispatchMouseEvent` presses at each element's own coordinates. Headless Chromium has no pointer, so a white dot with a dark ring is drawn into the page at the coordinates the clicks go to. It moves with an eased animation and pulses on each click. Scrolls are eased `scrollTop` animations driven by `requestAnimationFrame`.
- **Capture.** `Page.startScreencast` sent no frames through the harness, so two threads call `Page.captureScreenshot` (JPEG q90) in a loop at about 13 to 16 fps. Each frame is saved with its wall-clock timestamp, and each frame is held for the time it was really on screen. Assembly is at 30 fps CFR.
- **Voice.** One clip per line from Kyutai TTS 1.6B (MLX, 8-bit, voice `developer-1`), run locally, the same voice in both cuts and in the e2e video. Each clip is resampled to 48 kHz and run through `loudnorm` (I=-16, TP=-1.5); one gain stage then sets each whole file to -16 LUFS integrated. Every clip was checked for length against its text (2.4 to 3.5 words per second), internal silences (none over 0.75 s), clipping (peaks at -1.5 dBFS), and transcribed back with Whisper (small.en, MLX) and compared word by word with the script. Kyutai's script fixes its random seed, so a retake uses another seed: s3, c7 and n3 shipped as retakes. Each scene's picture is at least as long as its narration plus 0.4 s. Scene 5 cuts out the faucet's wait (about 35 s) with a 0.3 s crossfade.
- **Edit.** ffmpeg: per-scene trims, a lower-third scene title for the first 5 s (white on a dark translucent bar), 0.3 s `xfade`/`acrossfade` between scenes, fade in and out. No music.
- **Checks.** `ffprobe` for the streams and durations (audio and video lengths match). One frame every 5 s from each final file, read by eye (no broken pages, no skeletons, right scene order, LOCAL CHAIN banner on every e2e frame). `silencedetect` finds a gap before every line: no two lines overlap, the closest pair is 0.6 s apart.