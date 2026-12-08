import { createHash, randomBytes } from "crypto";
import { spawn, ChildProcess } from "child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join, resolve } from "path";
import * as readline from "readline";
import * as anchor from "@anchor-lang/core";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, sendAndConfirmTransaction, SystemProgram, SYSVAR_CLOCK_PUBKEY, Transaction } from "@solana/web3.js";
import { getAccount, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { agentAddress, BetSide, commitment, PROGRAM_ID, RingsideClient } from "../sdk/client";
import { fromChain, Side } from "../sdk/rules";
import {
  actionLabel,
  classifyHumanOutcome,
  COMMIT_BUFFER_SECONDS,
  commitTimeCheck,
  compareWithChain,
  formatReport,
  loadHistory,
  ManualMatchRecord,
  nextHumanSide,
  parseHumanAction,
  renderBoard,
  saveMatchRecord,
  summarizeReport,
  TurnLog,
} from "./manual";

type Pending = { match: string; turn: number; side: BetSide; action: number; salt: string; commitSignature?: string; revealSignature?: string };

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const stateName = (v: object) => Object.keys(v)[0];
const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };

function saveAtomic(path: string, value: unknown) {
  mkdirSync(resolve(path, ".."), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(tmp, path);
}

function loadKey(path: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

function keyAt(directory: string, name: string): { key: Keypair; path: string } {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `${name}.json`);
  if (existsSync(path)) return { key: loadKey(path), path };
  const key = Keypair.generate();
  writeFileSync(path, JSON.stringify([...key.secretKey]), { mode: 0o600, flag: "wx" });
  return { key, path };
}

function makeClient(connection: Connection, key: Keypair) {
  return new RingsideClient(new anchor.AnchorProvider(connection, new anchor.Wallet(key), { commitment: "confirmed" }));
}

async function chainTime(connection: Connection): Promise<number> {
  const clock = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY);
  if (!clock) throw new Error("Clock sysvar unavailable");
  return Number(clock.data.readBigInt64LE(32));
}

async function ensureSol(connection: Connection, admin: Keypair, recipient: Keypair) {
  if (await connection.getBalance(recipient.publicKey) >= 0.02 * LAMPORTS_PER_SOL) return;
  await sendAndConfirmTransaction(
    connection,
    new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: recipient.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL })),
    [admin]
  );
}

async function ensureTokens(connection: Connection, admin: Keypair, mint: PublicKey, owner: Keypair): Promise<PublicKey> {
  const ata = await getOrCreateAssociatedTokenAccount(connection, admin, mint, owner.publicKey);
  const info = await getAccount(connection, ata.address);
  if (Number(info.amount) < 150) await mintTo(connection, admin, mint, ata.address, admin, 500);
  return ata.address;
}

async function fetchTurnEvents(connection: Connection, client: RingsideClient, matchKey: PublicKey, neededTurn?: number): Promise<Map<number, { actionA: number; actionB: number }>> {
  const parser = new anchor.EventParser(PROGRAM_ID, client.program.coder);
  const sigs = await connection.getSignaturesForAddress(matchKey, { limit: neededTurn ? 6 : 40 }, "confirmed");
  const out = new Map<number, { actionA: number; actionB: number }>();
  for (const s of sigs) {
    if (s.err) continue;
    const tx = await connection.getTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    const logs = tx?.meta?.logMessages;
    if (!logs) continue;
    for (const ev of parser.parseLogs(logs)) {
      if (ev.name === "turnResolved" || ev.name === "TurnResolved") {
        const d: any = ev.data;
        const turn = Number(d.turn);
        out.set(turn, { actionA: Number(d.actionA ?? d.action_a), actionB: Number(d.actionB ?? d.action_b) });
      }
    }
    if (neededTurn && out.has(neededTurn)) break;
  }
  return out;
}

async function promptMove(
  rl: readline.Interface,
  game: ReturnType<typeof fromChain>,
  humanSide: Side,
  connection: Connection,
  deadline: number
): Promise<{ action: number; label: string } | null> {
  let warnedLow = false;
  let warnedCrit = false;
  let closed = false;

  const askOnce = (): Promise<string | null> =>
    new Promise((done) => {
      const onLine = (line: string) => { cleanup(); done(line); };
      const onClose = () => { cleanup(); closed = true; done(null); };
      const timer = setInterval(async () => {
        try {
          const left = deadline - (await chainTime(connection));
          if (left <= COMMIT_BUFFER_SECONDS) {
            cleanup();
            console.log(`\n[DEADLINE] ${commitTimeCheck(left).warning}`);
            done(null);
          } else if (left <= 8 && !warnedCrit) {
            warnedCrit = true;
            console.log(`\n[WARN] ${commitTimeCheck(left).warning}`);
            process.stdout.write("Your move> ");
          } else if (left <= 12 && !warnedLow) {
            warnedLow = true;
            console.log(`\n[WARN] ${commitTimeCheck(left).warning}`);
            process.stdout.write("Your move> ");
          }
        } catch {
          // ignore transient clock poll errors while prompting
        }
      }, 1500);
      const cleanup = () => {
        clearInterval(timer);
        rl.removeListener("line", onLine);
        rl.removeListener("close", onClose);
      };
      rl.once("line", onLine);
      rl.once("close", onClose);
      process.stdout.write("Your move (move|strike|shoot up|down|left|right | block)> ");
    });

  while (!closed) {
    const leftNow = deadline - (await chainTime(connection));
    const check = commitTimeCheck(leftNow);
    if (!check.canSubmit) {
      console.log(`[DEADLINE] ${check.warning}`);
      return null;
    }
    const line = await askOnce();
    if (line === null) return null;
    const parsed = parseHumanAction(line, game, humanSide);
    if (!parsed.ok) {
      console.log(`Invalid input: ${parsed.error}`);
      continue;
    }
    const leftAfter = deadline - (await chainTime(connection));
    const finalCheck = commitTimeCheck(leftAfter);
    if (!finalCheck.canSubmit) {
      console.log(`[DEADLINE] ${finalCheck.warning} Action NOT submitted.`);
      return null;
    }
    return { action: parsed.action, label: parsed.label };
  }
  return null;
}

async function main() {
  const historyPath = option("--history") || join(process.cwd(), "bot", "state", "manual-matches.json");
  if (process.argv.includes("--help")) {
    console.log("Usage: npm run play -- [--match <pubkey>] [--report] [--rpc https://api.devnet.solana.com]");
    return;
  }
  if (process.argv.includes("--report")) {
    console.log(formatReport(summarizeReport(loadHistory(historyPath))));
    return;
  }

  const rpc = option("--rpc") || process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
  if (!rpc.toLowerCase().includes("devnet")) throw new Error("Manual play mode is restricted to Solana devnet (test tokens only)");

  const adminPath = process.env.ANCHOR_WALLET || join(homedir(), ".config", "solana", "ringside", "admin.json");
  if (!existsSync(adminPath)) throw new Error(`Operator keypair not found at ${adminPath}. Set ANCHOR_WALLET.`);
  const admin = loadKey(adminPath);
  const keyDir = process.env.RINGSIDE_MANUAL_KEY_DIR || join(homedir(), ".config", "solana", "ringside", "manual");
  const humanOwner = keyAt(keyDir, "human-owner");
  const humanAgent = keyAt(keyDir, "human-agent");
  const aiOwner = keyAt(keyDir, "ai-owner");
  const aiAgent = keyAt(keyDir, "ai-agent");
  const bettorA = keyAt(keyDir, "bettor-a");
  const bettorB = keyAt(keyDir, "bettor-b");

  const connection = new Connection(rpc, "confirmed");
  const operator = makeClient(connection, admin);
  const config = await operator.config();
  const mint = config.mint as PublicKey;

  const history = loadHistory(historyPath);
  let humanSide: Side = nextHumanSide(history);
  let matchKey: PublicKey;

  if (option("--match")) {
    matchKey = new PublicKey(option("--match")!);
    const m = await operator.match(matchKey);
    humanSide = m.keyA.equals(humanAgent.key.publicKey) ? "A" : m.keyB.equals(humanAgent.key.publicKey) ? "B" : (() => { throw new Error("Human agent is not in this match"); })();
    console.log(`Resuming devnet match ${matchKey.toBase58()} as side ${humanSide}`);
  } else {
    for (const holder of [humanOwner, humanAgent, aiOwner, aiAgent, bettorA, bettorB]) await ensureSol(connection, admin, holder.key);
    const humanFp = createHash("sha256").update("human-terminal-v1").digest();
    const aiModel = process.env.OPENAI_MODEL || "gpt-6.2-sol";
    const aiFp = createHash("sha256").update(readFileSync(join(process.cwd(), "bot", "ai.ts"))).update(aiModel).digest();
    if (!await connection.getAccountInfo(agentAddress(humanAgent.key.publicKey))) {
      await makeClient(connection, humanOwner.key).registerAgent(humanAgent.key.publicKey, "Human", humanFp);
    }
    if (!await connection.getAccountInfo(agentAddress(aiAgent.key.publicKey))) {
      await makeClient(connection, aiOwner.key).registerAgent(aiAgent.key.publicKey, "AI Bot", aiFp);
    }
    const humanAta = await ensureTokens(connection, admin, mint, humanOwner.key);
    const aiAta = await ensureTokens(connection, admin, mint, aiOwner.key);
    const bettorAAta = await ensureTokens(connection, admin, mint, bettorA.key);
    const bettorBAta = await ensureTokens(connection, admin, mint, bettorB.key);

    // Platform-only matchmaking via operator.createMatch; alternates human starting side across matches.
    const aAgentPda = humanSide === "A" ? agentAddress(humanAgent.key.publicKey) : agentAddress(aiAgent.key.publicKey);
    const bAgentPda = humanSide === "A" ? agentAddress(aiAgent.key.publicKey) : agentAddress(humanAgent.key.publicKey);
    const created = await operator.createMatch(aAgentPda, bAgentPda);
    matchKey = created.match;
    await makeClient(connection, humanOwner.key).enterMatch(matchKey, humanAta);
    await makeClient(connection, aiOwner.key).enterMatch(matchKey, aiAta);
    await makeClient(connection, bettorA.key).placeBet(matchKey, 0, 10, bettorAAta);
    await makeClient(connection, bettorB.key).placeBet(matchKey, 1, 10, bettorBAta);
    console.log(`Created devnet match ${matchKey.toBase58()} | You are side ${humanSide} (alternated across matches)`);
  }

  // Launch AI opponent in an isolated child process. Never pass human input or pending state to it.
  let aiModelFailed = false;
  let aiFailureDetail = "";
  const aiProc: ChildProcess = spawn(
    process.execPath,
    [join(process.cwd(), "dist", "bot", "run.js"), "--match", matchKey.toBase58(), "--keypair", aiAgent.path, "--strategy", "ai", "--rpc", rpc],
    { env: process.env, stdio: ["ignore", "pipe", "pipe"] }
  );
  aiProc.stderr?.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8");
    if (text.includes("AiStrategyError") || text.includes("OPENAI_API_KEY") || text.includes("Model request failed") || text.includes("Model returned")) {
      aiModelFailed = true;
      aiFailureDetail = text.trim().slice(0, 200);
    }
  });
  aiProc.on("exit", (code) => {
    if (code && code !== 0 && !aiModelFailed) {
      aiModelFailed = true;
      aiFailureDetail = `AI process exited with code ${code}`;
    }
  });

  const humanClient = makeClient(connection, humanAgent.key);
  const sideIdx: BetSide = humanSide === "A" ? 0 : 1;
  const statePath = join(process.cwd(), "bot", "state", `manual-${matchKey.toBase58()}-${humanAgent.key.publicKey.toBase58()}.json`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const moves: TurnLog[] = [];
  let lastRenderedTurn = -1;
  let lastTurnSummary: string | undefined;
  let lastStatus = "";

  try {
    while (true) {
      const m = await humanClient.match(matchKey);
      const state = stateName(m.state);
      const phase = stateName(m.phase);
      const now = await chainTime(connection);
      const game = fromChain(m.game, m.winner);

      // Update revealed turn log only after on-chain turn counter advances (both reveals confirmed).
      if (m.game.turn > moves.length) {
        const events = await fetchTurnEvents(connection, humanClient, matchKey, m.game.turn);
        for (let t = moves.length + 1; t <= m.game.turn; t++) {
          const ev = events.get(t);
          if (ev) {
            const hAct = humanSide === "A" ? ev.actionA : ev.actionB;
            const aAct = humanSide === "A" ? ev.actionB : ev.actionA;
            moves.push({ turn: t, humanAction: hAct, aiAction: aAct, humanLabel: actionLabel(hAct), aiLabel: actionLabel(aAct) });
            lastTurnSummary = `Turn ${t}: You played ${actionLabel(hAct)} | AI played ${actionLabel(aAct)}`;
          }
        }
      }

      if (state === "settled" || state === "refunded") {
        console.log("\n" + renderBoard(game, humanSide, { matchKey: matchKey.toBase58(), state, phase, turn: m.game.turn, secondsLeft: null, lastTurnSummary }));
        const reason = stateName(m.finishReason);
        const humanOutcome = classifyHumanOutcome(humanSide, state, m.winner, reason);
        const record: ManualMatchRecord = {
          match: matchKey.toBase58(),
          rpc,
          timestamp: new Date().toISOString(),
          humanSide,
          aiSide: humanSide === "A" ? "B" : "A",
          aiModel: process.env.OPENAI_MODEL || "gpt-6.2-sol",
          state,
          winner: m.winner,
          reason,
          turns: m.game.turn,
          humanOutcome,
          valid: !aiModelFailed && humanOutcome !== "aborted",
          ...(aiModelFailed ? { invalidReason: aiFailureDetail || "ai_model_error" } : humanOutcome === "aborted" ? { invalidReason: `aborted:${reason}` } : {}),
          moves,
        };
        const updated = saveMatchRecord(historyPath, record);
        saveAtomic(join(process.cwd(), "bot", "state", `manual-${matchKey.toBase58()}.result.json`), record);

        // Compare saved record against a fresh on-chain fetch.
        const fresh = await humanClient.match(matchKey);
        const chainView = { state: stateName(fresh.state), winner: fresh.winner, reason: stateName(fresh.finishReason), turns: fresh.game.turn };
        const check = compareWithChain(record, chainView);
        console.log(`\nMatch finished: ${state} | winner=${m.winner} | reason=${reason} | turns=${m.game.turn} | your outcome=${humanOutcome}`);
        console.log(`Validity: ${record.valid ? "VALID" : `INVALID (${record.invalidReason}) — excluded from 20-match report, on-chain result preserved`}`);
        console.log(`Saved file: ${historyPath}`);
        console.log(check.matches ? `PASS saved result matches on-chain match ${matchKey.toBase58()}` : `FAIL mismatch: ${check.diffs.join(", ")}`);
        console.log("\n" + formatReport(summarizeReport(updated)));
        break;
      }

      const status = `${state}/${phase} turn ${m.game.turn + 1}`;
      if (status !== lastStatus) {
        if (state === "open") {
          const wait = Math.max(0, Number(m.bettingDeadline) - now);
          console.log(`Waiting for betting window to close (${wait}s)...`);
        }
        lastStatus = status;
      }

      if (state === "waiting" && now > Number(m.waitingDeadline)) {
        await humanClient.resolveTimeout(matchKey).catch(() => {});
      } else if (state === "open" && now >= Number(m.bettingDeadline)) {
        if (now <= Number(m.bettingDeadline) + 30) await humanClient.startMatch(matchKey).catch(() => {});
        else await humanClient.resolveTimeout(matchKey).catch(() => {});
      } else if (state === "playing") {
        const deadline = Number(m.phaseDeadline);
        if (now > deadline) {
          await humanClient.resolveTimeout(matchKey).catch(() => {});
        } else if (phase === "commit" && !m.committed[sideIdx]) {
          const turn = m.game.turn + 1;
          let pending: Pending | undefined = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : undefined;
          if (!pending || pending.match !== matchKey.toBase58() || pending.turn !== turn || pending.side !== sideIdx) {
            if (lastRenderedTurn !== turn) {
              console.log("\n" + renderBoard(game, humanSide, { matchKey: matchKey.toBase58(), state, phase, turn, secondsLeft: deadline - now, lastTurnSummary }));
              lastRenderedTurn = turn;
            }
            const chosen = await promptMove(rl, game, humanSide, connection, deadline);
            if (chosen) {
              pending = { match: matchKey.toBase58(), turn, side: sideIdx, action: chosen.action, salt: randomBytes(32).toString("hex") };
              saveAtomic(statePath, pending); // Durable before commit transaction.
            }
          }
          if (pending && pending.turn === turn && !pending.commitSignature) {
            const left = deadline - (await chainTime(connection));
            if (commitTimeCheck(left).canSubmit) {
              const sig = await humanClient.commitMove(matchKey, commitment(matchKey, turn, sideIdx, pending.action, Buffer.from(pending.salt, "hex")));
              saveAtomic(statePath, { ...pending, commitSignature: sig });
              console.log(`Committed turn ${turn} (${actionLabel(pending.action)}): ${sig}`);
            } else {
              console.log(`[DEADLINE] ${commitTimeCheck(left).warning}`);
            }
          }
        } else if (phase === "reveal" && !m.revealed[sideIdx]) {
          if (!existsSync(statePath)) throw new Error("Committed move has no saved salt; cannot safely reveal");
          const pending = JSON.parse(readFileSync(statePath, "utf8")) as Pending;
          if (pending.match !== matchKey.toBase58() || pending.turn !== m.game.turn + 1 || pending.side !== sideIdx) {
            throw new Error("Saved move does not match the current turn");
          }
          const sig = await humanClient.revealMove(matchKey, pending.action, Buffer.from(pending.salt, "hex"));
          saveAtomic(statePath, { ...pending, revealSignature: sig });
          console.log(`Revealed turn ${pending.turn}: ${sig}`);
        }
      }
      await pause(750);
    }
  } finally {
    rl.close();
    if (!aiProc.killed) aiProc.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
