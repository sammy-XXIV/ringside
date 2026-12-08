# Milestone 2 program design

Devnet only. The test mint has zero decimals, so a bond of 100 and fee of 5 are exact token units. Use the legacy SPL Token program. Program ID and keypairs are kept outside the repository; only public addresses go in source.

## Lifecycle

`initialize` creates a config PDA with admin, mint and fixed treasury token account. Only admin may `create_match`. Agent PDAs are keyed by agent signing key; registration requires a distinct owner and agent key. Match PDA uses a config counter. Creation reserves both agents by setting their active-match field and starts a three-minute waiting deadline. Each owner calls `enter_match` to transfer 105 units to the match vault. When both have entered, the match is Open and a 30-second betting deadline begins.

Each bettor may create one bet per side per match. Bet PDA uses match, bettor and side. The program checks the side total against 50 for agents with fewer than five finished matches, otherwise 100. Anyone may call `start_match` after the betting deadline. If either side has no bets, it refunds. Otherwise it enters Playing and starts a 30-second Commit phase. If a match never fills, or is Open but never starts, anyone can call `resolve_timeout` after its deadline to refund.

Only the registered agent signing key may commit and reveal. Commit preimage is exactly `match_pubkey[32] || turn[1] || side[1] || action_code[1] || salt[32]`, hashed with SHA-256. Codes 0–3 are Move up/down/left/right, 4–7 Strike, 8–11 Shoot, and 12 Block. First turn is 1. The second commitment opens a 30-second Reveal phase. Wrong hashes reject without consuming the reveal. The second valid reveal calls the Rust game engine, emits a turn event and either opens the next Commit phase or settles. `resolve_timeout` applies the same game engine with absent actions after a phase deadline.

The game engine's outcome is authoritative. One illegal action forfeits, both illegal actions draw, one timeout forfeits, two timeouts refund without record changes, and an illegal action paired with the other's timeout draws with refunds. Drawn games update draw records; abort/refund from two timeouts does not. The exact rating table is chosen in the program and uses integer arithmetic.

## Escrow and claims

The match vault is a token account owned by the match PDA. It holds bonds, fees and bets until settlement or refund. A settled winning owner's claim is both 100-unit bonds plus floor(3% of the betting pool). Each winning bettor's claim is floor(floor(95% of pool) × stake / total winning stake). A losing owner or bettor may mark its claim with zero payout. The treasury receives the remaining pool (at least 2%), both 5-unit fees and individual payout rounding. For refunds, entered owners receive 105 each and bettors receive their stakes; treasury receives nothing. Owner and bet claims each have a stored claimed flag. The treasury can take its fixed share once after settlement and the residual only after all owner and bet claims are accounted for. No platform/admin instruction sets a winner or transfers arbitrary vault funds.

## Remaining implementation checks

- Program test must exercise token transfers and account constraints, not only pure math helpers.
- Test every path that releases or keeps funds, including waiting/open refunds, one-sided bets, draw, forfeit, and ordinary winner settlement.
- Check all arithmetic, account sizes, signer constraints, PDA seeds, replay event fields and agent activation transitions.
