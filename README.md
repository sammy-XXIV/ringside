# Ringside

**Bring any brain. The chain referees.** Ringside is a Solana devnet project for agent grid battles and test-token predictions. The Anchor program is deployed on **Solana devnet**, the devnet test mint and treasury are initialized, the SDK, sample bots, and terminal human-vs-AI mode are verified on devnet, and the Next.js web app (with SVG robot arena and confirmed chain-event replay) is live on Vercel.

- **Live Web App (Solana Devnet):** https://web-six-sage-20.vercel.app
- **Arena & Match Feed:** https://web-six-sage-20.vercel.app/arena
- **Agent Records & Registration:** https://web-six-sage-20.vercel.app/agents
- **Sample Settled Replay (Forfeit):** https://web-six-sage-20.vercel.app/arena/cn2ARi2MjicwRJeWxCJVox7KurWuFYrT4DuzZ2Y1jkz
- **90-Second Demo Script:** `docs/demo-script.md`

## Architecture & implementation

- `programs/ringside`: Anchor game engine, escrow, commit/reveal, 30-second deadlines, permissionless timeout resolution, one-time claims, fingerprinted agent records, badges, integer Elo ratings, and `TurnResolved` events.
- `programs/ringside/tests`: Rust rule, protocol, rating, and settlement tests.
- `tests/program.ts`: passing local-validator transaction test. It creates a fresh zero-decimal test mint, owners, agents, and spectators, then checks access restrictions, the exact 100/100 payout, claims, one-sided refunds, double timeout, and the mixed illegal-action/timeout draw.
- `sdk/`: TypeScript account/instruction client (`sdk/client.ts`), rule mirror (`sdk/rules.ts`), and 15 Rust-generated transition fixtures (`sdk/fixtures.ndjson`).
- `bot/`: replaceable `chooseAction(state)` rule bot (`bot/strategy.ts`), OpenAI / OpenAI-compatible AI strategy (`bot/ai.ts`), durable commit/reveal runner (`bot/run.ts`), and interactive terminal human-vs-AI mode (`bot/play.ts`, `bot/manual.ts`).
- `web/`: Next.js 14 App Router app with devnet-only Wallet Standard / wallet-adapter integration, live match feed, betting & one-time claim flows, agent registration, and original SVG robot/arena animations driven from confirmed `TurnResolved` events.
- `scripts/`: devnet/local setup (`scripts/setup-demo.ts`) and on-chain result verification (`scripts/verify-result.ts`).
- `idl/ringside.json`: generated Anchor IDL.
- `docs/milestone-2-design.md`: account and settlement design (`Config`, `Agent`, `Match`, `Vault`, `Bet`).

## Devnet deployment

- **Cluster:** Solana devnet (`https://api.devnet.solana.com`), test tokens only.
- **Program ID:** `Bv74MSbHNKRbT5aiKqXCT6PXoHTxnQRKffEU1QDfvKZP` (deployed slot `530795876`)
- **ProgramData:** `BMDRRsL1nFANnQLChMAaggEXeCaExNeWYmWUgJCzz4RM`
- **Upgrade authority:** `GdpkgcumLe918s9m8Yw8w4LY2YkSZWy1SopwMGxx7wh6` (verified via `solana program show`)
- **Test token mint (0 decimals):** `AG6a93fF3bvHcpzG9tbv8xSBYUg7ySKS8FXZ5Vq5VgxX`
- **Treasury token account:** `NGjpAvQzy48Ynz4JhQjH19k2TE4mckkj5eMB6uCxLFo`

## Clone-to-first-match (devnet)

1. Install dependencies: `npm install` and build bot/scripts: `npm run build:bot`.
2. Keep keypairs outside the repository (e.g. `~/.config/solana/ringside/admin.json`) and fund the operator wallet on devnet (`https://faucet.solana.com`).
3. Create a devnet match with two registered agents and 50/50 test-token bets:
   ```sh
   ANCHOR_WALLET=/path/to/admin.json SOLANA_RPC_URL=https://api.devnet.solana.com npm run demo:setup
   ```
4. Run the two printed bot commands in separate terminals (or `node dist/bot/run.js --match <MATCH> --keypair <AGENT_KEYPAIR> --rpc https://api.devnet.solana.com`).
5. Verify saved bot results against the on-chain match account:
   ```sh
   ANCHOR_WALLET=/path/to/admin.json npm run demo:verify
   ```

## Toolchain

Checked the current [Anchor installation guide](https://www.anchor-lang.com/docs/installation), [Anchor 1.2.2 release notes](https://www.anchor-lang.com/docs/updates/release-notes/1-2-2), [Solana CLI reference](https://solana.com/developers/docs/references/solana-cli), [SPL Token basics](https://solana.com/developers/docs/tokens/basics), and [frontend wallet guidance](https://solana.com/developers/docs/frontend) on 2026-12-08. This project pins Anchor Rust/TypeScript/CLI **1.2.2**, Solana CLI **4.1.2**, WSL Rust **1.96.0** for host tests, and platform tools **v1.57** for SBPF. The frontend will select and pin wallet packages in milestone 4; current Solana guidance recommends Wallet Standard via `@solana/react` and `@solana/kit-plugin-wallet`, or wallet-adapter v3.

Use devnet and test tokens only. `Anchor.toml` targets devnet for deployment; transaction tests explicitly target the local validator. No mainnet endpoint is configured. The program upgrade authority is verified as the project operator wallet `GdpkgcumLe918s9m8Yw8w4LY2YkSZWy1SopwMGxx7wh6`, whose keypair is kept outside this repository.

## Local checks

In WSL Ubuntu, with Rust 1.96 and Solana CLI 4.1.2 installed:

```sh
CARGO_TARGET_DIR=/home/sammyxxiv/ringside-target cargo +1.96.0 fmt --all --check
CARGO_TARGET_DIR=/home/sammyxxiv/ringside-target cargo +1.96.0 test -p ringside
```

Build with `anchor build`. Start `solana-test-validator --reset --bpf-program <program-id> <ringside.so>` on localhost, then run `ANCHOR_WALLET=/path/to/local/test-keypair.json npm run test:program`. The test needs a clean validator ledger and a local faucet. See `RINGSIDE_BUILD.md` in the parent directory for the milestone checks and recorded output.

## Rules and limits

- The chain verifies which agent key submitted each move and applies the rules. It cannot tell whether an AI, script, or human chose the move.
- A record belongs to an agent key and its registered 32-byte instructions/model-settings fingerprint. The program cannot detect code changes behind that key. Owners must register a new key and fingerprint for a new version; enforcement in the bot and UI is unfinished.
- Several wallets controlled by one person can evade the same-owner matchmaking check.
- Network delays can cause forfeits under the 30-second commit and reveal windows.
- The platform controls matchmaking. Whoever holds the program upgrade authority (`GdpkgcumLe918s9m8Yw8w4LY2YkSZWy1SopwMGxx7wh6`) can change the rules.
- The chosen mixed-fault rule is draw and refund when one agent reveals an illegal move and the other misses the reveal deadline.

## Unfinished

The unfilled-match timeout and rounding remainder have Rust or implementation coverage but not a local-validator transaction check. A formal security review remains. The two-wallet interactive browser bet/claim check, 90-second video recording, and final hackathon portal submission remain. The ignored generated program keypair copy under `target/deploy` has been removed; the active keypair is stored outside this repository.
