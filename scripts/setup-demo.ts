import { createHash } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import * as anchor from "@anchor-lang/core";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction } from "@solana/web3.js";
import { createAccount, createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { agentAddress, configAddress, RingsideClient } from "../sdk/client";

function loadKey(path: string): Keypair { return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")))); }
function keyAt(directory: string, name: string): { key: Keypair; path: string } {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `${name}.json`);
  if (existsSync(path)) return { key: loadKey(path), path };
  const key = Keypair.generate();
  writeFileSync(path, JSON.stringify([...key.secretKey]), { mode: 0o600, flag: "wx" });
  return { key, path };
}
function client(connection: Connection, key: Keypair) {
  return new RingsideClient(new anchor.AnchorProvider(connection, new anchor.Wallet(key), { commitment: "confirmed" }));
}
async function fund(connection: Connection, admin: Keypair, recipient: Keypair, local: boolean) {
  if (await connection.getBalance(recipient.publicKey) >= 0.02 * LAMPORTS_PER_SOL) return;
  if (local) {
    const sig = await connection.requestAirdrop(recipient.publicKey, 0.1 * LAMPORTS_PER_SOL);
    await connection.confirmTransaction(sig, "confirmed");
  } else {
    await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: recipient.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL })), [admin]);
  }
}

async function main() {
  const rpc = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
  const local = rpc.includes("127.0.0.1") || rpc.includes("localhost");
  if (!local && !rpc.includes("devnet")) throw new Error("Only devnet and local validator are supported");
  const directory = process.env.RINGSIDE_DEMO_KEY_DIR || join(homedir(), ".config", "solana", "ringside", "demo");
  const adminPath = process.env.ANCHOR_WALLET || join(homedir(), ".config", "solana", "ringside", "admin.json");
  const admin = loadKey(adminPath);
  const connection = new Connection(rpc, "confirmed");
  const operator = client(connection, admin);
  if (local && await connection.getBalance(admin.publicKey) < 2 * LAMPORTS_PER_SOL) {
    const sig = await connection.requestAirdrop(admin.publicKey, 5 * LAMPORTS_PER_SOL);
    await connection.confirmTransaction(sig, "confirmed");
  }
  if (!local && await connection.getBalance(admin.publicKey) < 0.5 * LAMPORTS_PER_SOL) throw new Error(`Fund operator ${admin.publicKey.toBase58()} with devnet SOL from faucet.solana.com`);

  const ownerA = keyAt(directory, "owner-a"), ownerB = keyAt(directory, "owner-b");
  const agentA = keyAt(directory, "agent-a"), agentB = keyAt(directory, "agent-b");
  const bettorA = keyAt(directory, "bettor-a"), bettorB = keyAt(directory, "bettor-b");
  for (const holder of [ownerA, ownerB, agentA, agentB, bettorA, bettorB]) await fund(connection, admin, holder.key, local);

  let mint: PublicKey, treasury: PublicKey;
  if (await connection.getAccountInfo(configAddress())) {
    const config = await operator.config();
    mint = config.mint;
    treasury = config.treasury;
  } else {
    mint = await createMint(connection, admin, admin.publicKey, null, 0);
    treasury = await createAccount(connection, admin, mint, admin.publicKey);
    await operator.program.methods.initialize().accounts({ config: configAddress(), admin: admin.publicKey, mint, treasury, systemProgram: SystemProgram.programId }).rpc();
  }
  const strategySource = readFileSync(join(process.cwd(), "bot", "strategy.ts"));
  const fingerprint = createHash("sha256").update(strategySource).update("rule-v1").digest();
  for (const [owner, agent, name] of [[ownerA, agentA, "Rule A"], [ownerB, agentB, "Rule B"]] as const) {
    if (!await connection.getAccountInfo(agentAddress(agent.key.publicKey))) await client(connection, owner.key).registerAgent(agent.key.publicKey, name, fingerprint);
  }
  const tokenAccounts = [];
  for (const holder of [ownerA, ownerB, bettorA, bettorB]) {
    const token = await getOrCreateAssociatedTokenAccount(connection, admin, mint, holder.key.publicKey);
    await mintTo(connection, admin, mint, token.address, admin, 1000);
    tokenAccounts.push(token.address);
  }
  const { match } = await operator.createMatch(agentAddress(agentA.key.publicKey), agentAddress(agentB.key.publicKey));
  await client(connection, ownerA.key).enterMatch(match, tokenAccounts[0]);
  await client(connection, ownerB.key).enterMatch(match, tokenAccounts[1]);
  await client(connection, bettorA.key).placeBet(match, 0, 50, tokenAccounts[2]);
  await client(connection, bettorB.key).placeBet(match, 1, 50, tokenAccounts[3]);
  const output = { rpc, match: match.toBase58(), mint: mint.toBase58(), treasury: treasury.toBase58(), agentA: agentA.path, agentB: agentB.path, bettorA: bettorA.key.publicKey.toBase58(), bettorB: bettorB.key.publicKey.toBase58() };
  mkdirSync(join(process.cwd(), "bot", "state"), { recursive: true });
  writeFileSync(join(process.cwd(), "bot", "state", "demo-latest.json"), JSON.stringify(output, null, 2));
  console.log(JSON.stringify(output, null, 2));
  console.log(`npm run bot -- --match ${match.toBase58()} --keypair ${agentA.path} --rpc ${rpc}`);
  console.log(`npm run bot -- --match ${match.toBase58()} --keypair ${agentB.path} --rpc ${rpc}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
