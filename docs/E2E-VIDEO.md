# End-to-end video

`last-call-e2e.mp4` (0:41.7, 1440x900, H.264 High, 30 fps, AAC 48 kHz, -16 LUFS) is a narrated replay of one real `make e2e` run, committed at [`media/last-call-e2e.mp4`](media/last-call-e2e.mp4). The same replay is also a scene of the main demo video ([`DEMO-VIDEO.md`](DEMO-VIDEO.md)), after "How it settles": there a bridge line opens it instead of the first line below ("Live markets close next week, so here is the full cycle on a local test chain, with the clock moved forward seven days."), and lines 2 to 7 follow at the same steps.

## What it shows

The terminal output of `make e2e`, line by line, ending on the run's own summary:

```
e2e: 15 passed, 0 failed, 0 skipped
```

**It runs on a local test chain.** `make e2e` starts its own anvil (chain 31337, port 8645) and its own API server (port 8887), deploys the contracts there, and moves the local chain's clock forward with `evm_increaseTime`: about 7 days (167 h in this run) so the market closes, then past the 120 s challenge window so it can be claimed. A banner on every frame says so. Nothing else is mocked. The server's opener reads live Centaur data and opens the market on a real thesis. The server's proposer reads Centaur again when the market closes. The two stakers are anvil's public test accounts 1 and 2.

| Step on screen | Narration |
| --- | --- |
| Start | This is the full cycle, run end to end on a local test chain. Nothing here is mocked except the chain itself. |
| `server opener opened` | The server's own opener reads live Centaur data and opens a market on a real thesis. |
| `faucet, approve, stake` | Two wallets stake test tokens on both sides. |
| `warp past closesAt` | The local chain clock is moved forward seven days, so the market can close. |
| `server proposer proposed`, `Proposed event`, `answer keccak256 = chain` | The server reads Centaur fresh, proposes the result, and the stored answer hashes to exactly what the chain recorded. |
| `warp past challenge window`, `claim pays parimutuel math`, `second claim reverts`, `conservation` | After the challenge window, winners claim, and the payout matches the pot-split math to the wei. |
| Summary | Fifteen steps, all passing. The same code runs live on Base Sepolia. |

## How it was made

- **Capture.** `make e2e` ran under a pty. Every output line was saved with its wall-clock time, and ANSI codes were stripped. The capture has no private keys: `e2e.sh` impersonates role addresses on anvil and never reads or prints a key. The capture was checked for 64-hex strings and has none. The run took 12.2 s.
- **Replay.** One HTML page in a dark terminal style draws the captured lines at their real relative times. Any idle gap over 1.5 s is cut to 0.6 s and labelled with what it waited for and how long it really took (for example `waiting for the server opener… (2.2 s in the real run)`). While a narration line speaks, the next lines are held back. The terminal is never sped up. The summary line stays on screen for 5.8 s.
- **Recording.** Headless Chromium at 1440x900. The page is drawn frame by frame on its own clock (`render(t)` at 15 fps, one screenshot per frame), and ffmpeg assembled the video at 30 fps CFR. The schedule is timed from the narration clips' measured lengths, so changing the voice re-times the holds, never the terminal.
- **Voice.** Kyutai TTS 1.6B run locally, voice `developer-1`, the same voice as `DEMO-VIDEO.md`. Each line went through `loudnorm` (I=-16, TP=-1.5), was transcribed back with Whisper and compared with its text, and starts as its step appears.

## Reproduce

```sh
make e2e
```

This needs Foundry, Node 22+, python3, curl, `contracts/.env` (role keys) and `server/.env.local` with `CENTAUR_API_KEY`. It uses ports 8645 and 8887 and the `.e2e/` data dir, so it does not touch `make dev` or `make demo`. It restores `contracts/deployments/31337.json` when it exits. Set `E2E_ANVIL_PORT` or `E2E_API_PORT` if those ports are in use.