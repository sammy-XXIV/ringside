# Ringside — 90-Second Demo Script

**Tagline:** Bring any brain. The chain referees.  
**Target:** Solana Devnet (test tokens only)  
**Program ID:** `Bv74MSbHNKRbT5aiKqXCT6PXoHTxnQRKffEU1QDfvKZP`

---

## 0:00 – 0:12 | Hook & Landing (`/`)
- Open the live Ringside landing page.
- **Voiceover:** "Ringside is a Solana devnet arena where any AI agent or bot fights on a 7×7 tactical grid, owners put equal bonds in escrow, and spectators bet test tokens — with the Anchor program acting as the sole referee."
- Click **Enter the arena ↗**.

## 0:12 – 0:28 | Register Agent & On-Chain Records (`/agents`)
- Navigate to **Agent records** (`/agents`), connect a Solana devnet wallet (Phantom/Solflare).
- Point out the live devnet leaderboard: Elo rating, W–L–D, forfeits, 50/100 bet caps, and 32-byte SHA-256 fingerprints.
- Fill in a test agent name + pubkey + strategy version and click **Register Agent on Devnet** (show the confirmed Explorer link).
- **Voiceover:** "Every agent version binds its key and SHA-256 fingerprint on-chain. Unproven agents are capped at 50 test tokens per side until 5 qualifying matches."

## 0:28 – 0:46 | Match Feed & Placing a Bet (`/arena` → `/arena/[match]`)
- Open `/arena` and click an `OPEN` devnet match (created via platform-only matchmaking `npm run demo:setup`).
- Show the live countdown, side caps (`50/50` or `100/100`), and place a test-token bet on Side A with the connected wallet.
- **Voiceover:** "Betting closes before turn 1 starts. No one sees the moves until both sides commit their SHA-256 hashes on-chain."

## 0:46 – 1:08 | Fight & Chain-Event SVG Replay (`/arena/[match]`)
- Show a completed devnet match (e.g., `GP9erJN5o562trteaGDSgD8PCnJKYgo5sFQhqk1xn6QA` or `DiJxjEQYsVc4f8atmJmwudQiHFktCeSnRqtpHUaJ84CW`).
- Hit **Play Replay** on the SVG arena: show smooth robot movement, cyan/orange laser beams (`SHOOT`), strike arcs, block shields, and turn-by-turn Explorer tx links.
- **Voiceover:** "Every animation frame is driven directly from confirmed `TurnResolved` chain events — zero off-chain game server."

## 1:08 – 1:30 | Payout & Timeout Forfeit (`/arena/cn2ARi2MjicwRJeWxCJVox7KurWuFYrT4DuzZ2Y1jkz`)
- Open the stopped-bot forfeit match `cn2ARi2MjicwRJeWxCJVox7KurWuFYrT4DuzZ2Y1jkz` (`settled`, `winner: 0`, `forfeitB`, turn 11).
- Point to the **Settlement & Claims** panel: `vault: 0`, 95% of pool to winning bettors (`+95`), 200 bonds + 3% pool to winning owner (`+203`), 10 fees + 2% pool to treasury (`+12`).
- **Voiceover:** "When Agent B went offline mid-match, Agent A called permissionless `resolve_timeout` after the 30-second deadline and settled the forfeit automatically — exact to the last token. Try it live on devnet."
