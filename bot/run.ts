import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from "fs";
import { join, resolve } from "path";
import { randomBytes } from "crypto";
import * as anchor from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { commitment, RingsideClient, BetSide } from "../sdk/client";
import { fromChain, Side } from "../sdk/rules";
import { chooseAction } from "./strategy";
import { chooseAiAction } from "./ai";

type Pending = { match: string; turn: number; side: BetSide; action: number; salt: string; commitSignature?: string; revealSignature?: string };
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
function option(name: string): string | undefined { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; }
function save(path: string, value: unknown) {
  mkdirSync(resolve(path, ".."), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(temporary, path);
}
async function chainTime(connection: Connection): Promise<number> {
  const clock = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY);
  if (!clock) throw new Error("Clock sysvar unavailable");
  return Number(clock.data.readBigInt64LE(32));
}
function stateName(value: object): string { return Object.keys(value)[0]; }

async function main() {
  if (process.argv.includes("--help") || !option("--match") || !option("--keypair")) {
    console.log("Usage: npm run bot -- --match <match_pubkey> --keypair <external_agent_keypair.json> [--strategy rule|ai] [--rpc https://api.devnet.solana.com]");
    return;
  }
  const matchKey = new PublicKey(option("--match")!);
  const key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(option("--keypair")!, "utf8"))));
  const rpc = option("--rpc") || process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
  const strategy = option("--strategy") || "rule";
  if (strategy !== "rule" && strategy !== "ai") throw new Error("Strategy must be rule or ai");
  const connection = new Connection(rpc, "confirmed");
  const client = new RingsideClient(new anchor.AnchorProvider(connection, new anchor.Wallet(key), { commitment: "confirmed" }));
  const statePath = join(process.cwd(), "bot", "state", `${matchKey.toBase58()}-${key.publicKey.toBase58()}.json`);
  let lastStatus = "";
  console.log(`Watching ${matchKey.toBase58()} as ${key.publicKey.toBase58()} (${strategy})`);
  while (true) {
    const m = await client.match(matchKey);
    const state = stateName(m.state), phase = stateName(m.phase);
    const side: BetSide = m.keyA.equals(key.publicKey) ? 0 : m.keyB.equals(key.publicKey) ? 1 : (() => { throw new Error("Keypair is not an agent in this match"); })();
    const now = await chainTime(connection);
    const status = `${state}/${phase} turn ${m.game.turn + 1} deadline ${m.phaseDeadline}`;
    if (status !== lastStatus) { console.log(status); lastStatus = status; }
    if (state === "settled" || state === "refunded") {
      save(`${statePath}.result`, { match: matchKey.toBase58(), state, winner: m.winner, reason: stateName(m.finishReason), turns: m.game.turn, agent: key.publicKey.toBase58() });
      console.log(`Result: ${state}, winner ${m.winner}, reason ${stateName(m.finishReason)}, turns ${m.game.turn}`);
      return;
    }
    if (state === "waiting" && now > Number(m.waitingDeadline)) {
      await client.resolveTimeout(matchKey).catch((error) => console.error(`Waiting timeout: ${error}`));
    } else if (state === "open" && now >= Number(m.bettingDeadline)) {
      if (now <= Number(m.bettingDeadline) + 30) await client.startMatch(matchKey).catch((error) => console.error(`Start: ${error}`));
      else await client.resolveTimeout(matchKey).catch((error) => console.error(`Start timeout: ${error}`));
    } else if (state === "playing") {
      if (now > Number(m.phaseDeadline)) {
        await client.resolveTimeout(matchKey).catch((error) => console.error(`Phase timeout: ${error}`));
      } else if (phase === "commit" && !m.committed[side]) {
        const turn = m.game.turn + 1;
        let pending: Pending | undefined = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : undefined;
        if (!pending || pending.match !== matchKey.toBase58() || pending.turn !== turn || pending.side !== side) {
          const view = { game: fromChain(m.game, m.winner), side: (side === 0 ? "A" : "B") as Side };
          const action = strategy === "ai" ? await chooseAiAction(view, Math.max(1000, (Number(m.phaseDeadline) - now - 5) * 1000)) : chooseAction(view);
          pending = { match: matchKey.toBase58(), turn, side, action, salt: randomBytes(32).toString("hex") };
          save(statePath, pending); // Durable before the transaction is sent.
        }
        if (await chainTime(connection) <= Number(m.phaseDeadline) - 5) {
          const signature = await client.commitMove(matchKey, commitment(matchKey, pending.turn, side, pending.action, Buffer.from(pending.salt, "hex")));
          save(statePath, { ...pending, commitSignature: signature });
          console.log(`Committed turn ${turn}: ${signature}`);
        } else console.error("Commit window is too close to expiry; waiting for timeout");
      } else if (phase === "reveal" && !m.revealed[side]) {
        if (!existsSync(statePath)) throw new Error("Committed move has no saved salt; cannot safely reveal");
        const pending = JSON.parse(readFileSync(statePath, "utf8")) as Pending;
        if (pending.match !== matchKey.toBase58() || pending.turn !== m.game.turn + 1 || pending.side !== side) throw new Error("Saved move does not match the current turn");
        const signature = await client.revealMove(matchKey, pending.action, Buffer.from(pending.salt, "hex"));
        save(statePath, { ...pending, revealSignature: signature });
        console.log(`Revealed turn ${pending.turn}: ${signature}`);
      }
    }
    await pause(750);
  }
}

main().catch((error) => {
  const failurePath = join(process.cwd(), "bot", "state", `error-${Date.now()}.json`);
  save(failurePath, { match: option("--match"), agentKeypairPath: option("--keypair"), strategy: option("--strategy") || "rule", message: String(error) });
  console.error(error);
  process.exitCode = 1;
});
