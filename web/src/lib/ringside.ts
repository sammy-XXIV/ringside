import * as anchor from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, VersionedTransaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import idl from "./ringside.json";

export const DEVNET_RPC = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
if (!DEVNET_RPC.toLowerCase().includes("devnet")) {
  throw new Error("Ringside web app is restricted to Solana devnet only.");
}

export const PROGRAM_ID = new PublicKey(idl.address);
export const DEVNET_MINT = new PublicKey("AG6a93fF3bvHcpzG9tbv8xSBYUg7ySKS8FXZ5Vq5VgxX");
export const DEVNET_TREASURY = new PublicKey("NGjpAvQzy48Ynz4JhQjH19k2TE4mckkj5eMB6uCxLFo");

export type BetSide = 0 | 1;
export type ClaimKind = "owner" | "bet" | "treasury";

export interface AgentRecord {
  address: string;
  owner: string;
  agentKey: string;
  fingerprintHex: string;
  name: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  forfeits: number;
  badges: number;
  activeMatch: string;
  proven: boolean;
  betLimit: number;
}

export interface GameSnapshot {
  aX: number;
  aY: number;
  aHealth: number;
  aShots: number;
  bX: number;
  bY: number;
  bHealth: number;
  bShots: number;
  packAvailable: boolean;
  turn: number;
}

export interface MatchRecord {
  address: string;
  id: number;
  agentA: string;
  agentB: string;
  keyA: string;
  keyB: string;
  ownerA: string;
  ownerB: string;
  state: string;
  phase: string;
  finishReason: string;
  winner: number;
  waitingDeadline: number;
  bettingDeadline: number;
  phaseDeadline: number;
  entered: [boolean, boolean];
  betTotals: [number, number];
  betCounts: [number, number];
  betClaimedCounts: [number, number];
  ownerClaimed: [boolean, boolean];
  treasuryBaseClaimed: boolean;
  treasuryRemainderClaimed: boolean;
  game: GameSnapshot;
  committed: [boolean, boolean];
  revealed: [boolean, boolean];
}

export interface TurnEventRecord {
  turn: number;
  actionA: number;
  actionB: number;
  aX: number;
  aY: number;
  aHealth: number;
  aShots: number;
  bX: number;
  bY: number;
  bHealth: number;
  bShots: number;
  packAvailable: boolean;
  winner: number;
  signature: string;
}

export interface BetRecord {
  address: string;
  side: BetSide;
  amount: number;
  claimed: boolean;
}

const ACTION_LABELS = [
  "MOVE UP", "MOVE DOWN", "MOVE LEFT", "MOVE RIGHT",
  "STRIKE UP", "STRIKE DOWN", "STRIKE LEFT", "STRIKE RIGHT",
  "SHOOT UP", "SHOOT DOWN", "SHOOT LEFT", "SHOOT RIGHT",
  "BLOCK",
];

export function actionLabel(code: number): string {
  if (code === 255) return "MISSED";
  return ACTION_LABELS[code] ?? `ILLEGAL(${code})`;
}

export function decodeBadges(mask: number): string[] {
  const names = ["FIRST WIN", "PROVEN (5+)"];
  return names.filter((_, i) => (mask & (1 << i)) !== 0);
}

export function shortKey(key: string): string {
  return key.length > 10 ? `${key.slice(0, 4)}…${key.slice(-4)}` : key;
}

export function explorerTxUrl(sig: string): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
}

export function explorerAccountUrl(addr: string): string {
  return `https://explorer.solana.com/address/${addr}?cluster=devnet`;
}

function pda(...seeds: Uint8Array[]): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0];
}

export const configPda = () => pda(Buffer.from("config"));
export const agentPda = (agentKey: PublicKey) => pda(Buffer.from("agent"), agentKey.toBuffer());
export const vaultPda = (match: PublicKey) => pda(Buffer.from("vault"), match.toBuffer());
export const betPda = (match: PublicKey, bettor: PublicKey, side: BetSide) =>
  pda(Buffer.from("bet"), match.toBuffer(), bettor.toBuffer(), Uint8Array.from([side]));

function enumName(v: Record<string, unknown>): string {
  return Object.keys(v)[0] ?? "unknown";
}

function toHex(bytes: number[] | Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export async function sha256Bytes(input: string): Promise<number[]> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash));
}

export type BrowserWallet = {
  publicKey: PublicKey;
  signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>;
  signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]>;
};

export function getReadOnlyProgram(connection: Connection): any {
  const dummy = Keypair.generate();
  const wallet = {
    publicKey: dummy.publicKey,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => tx,
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => txs,
  };
  const provider = new anchor.AnchorProvider(connection, wallet as any, { commitment: "confirmed" });
  return new anchor.Program(idl as anchor.Idl, provider);
}

export function getWalletProgram(connection: Connection, wallet: BrowserWallet): any {
  const provider = new anchor.AnchorProvider(connection, wallet as any, { commitment: "confirmed" });
  return new anchor.Program(idl as anchor.Idl, provider);
}

function mapAgent(pubkey: PublicKey, a: any): AgentRecord {
  const qualifying = Number(a.wins) + Number(a.losses) + Number(a.draws);
  const proven = qualifying >= 5;
  return {
    address: pubkey.toBase58(),
    owner: (a.owner as PublicKey).toBase58(),
    agentKey: (a.agentKey as PublicKey).toBase58(),
    fingerprintHex: toHex(a.fingerprint),
    name: String(a.name),
    rating: Number(a.rating),
    wins: Number(a.wins),
    losses: Number(a.losses),
    draws: Number(a.draws),
    forfeits: Number(a.forfeits),
    badges: Number(a.badges),
    activeMatch: (a.activeMatch as PublicKey).toBase58(),
    proven,
    betLimit: proven ? 100 : 50,
  };
}

function mapMatch(pubkey: PublicKey, m: any): MatchRecord {
  return {
    address: pubkey.toBase58(),
    id: Number(m.id.toString()),
    agentA: (m.agentA as PublicKey).toBase58(),
    agentB: (m.agentB as PublicKey).toBase58(),
    keyA: (m.keyA as PublicKey).toBase58(),
    keyB: (m.keyB as PublicKey).toBase58(),
    ownerA: (m.ownerA as PublicKey).toBase58(),
    ownerB: (m.ownerB as PublicKey).toBase58(),
    state: enumName(m.state),
    phase: enumName(m.phase),
    finishReason: enumName(m.finishReason),
    winner: Number(m.winner),
    waitingDeadline: Number(m.waitingDeadline.toString()),
    bettingDeadline: Number(m.bettingDeadline.toString()),
    phaseDeadline: Number(m.phaseDeadline.toString()),
    entered: [Boolean(m.entered[0]), Boolean(m.entered[1])],
    betTotals: [Number(m.betTotals[0].toString()), Number(m.betTotals[1].toString())],
    betCounts: [Number(m.betCounts[0]), Number(m.betCounts[1])],
    betClaimedCounts: [Number(m.betClaimedCounts[0]), Number(m.betClaimedCounts[1])],
    ownerClaimed: [Boolean(m.ownerClaimed[0]), Boolean(m.ownerClaimed[1])],
    treasuryBaseClaimed: Boolean(m.treasuryBaseClaimed),
    treasuryRemainderClaimed: Boolean(m.treasuryRemainderClaimed),
    game: {
      aX: Number(m.game.aX),
      aY: Number(m.game.aY),
      aHealth: Number(m.game.aHealth),
      aShots: Number(m.game.aShots),
      bX: Number(m.game.bX),
      bY: Number(m.game.bY),
      bHealth: Number(m.game.bHealth),
      bShots: Number(m.game.bShots),
      packAvailable: Boolean(m.game.packAvailable),
      turn: Number(m.game.turn),
    },
    committed: [Boolean(m.committed[0]), Boolean(m.committed[1])],
    revealed: [Boolean(m.revealed[0]), Boolean(m.revealed[1])],
  };
}

export async function fetchAllAgents(connection: Connection): Promise<AgentRecord[]> {
  const program = getReadOnlyProgram(connection);
  const rows = await program.account.agent.all();
  return rows
    .map((r: any) => mapAgent(r.publicKey, r.account))
    .sort((a: AgentRecord, b: AgentRecord) => b.rating - a.rating || b.wins - a.wins);
}

export async function fetchAllMatches(connection: Connection): Promise<MatchRecord[]> {
  const program = getReadOnlyProgram(connection);
  const rows = await program.account.match.all();
  return rows
    .map((r: any) => mapMatch(r.publicKey, r.account))
    .sort((a: MatchRecord, b: MatchRecord) => b.id - a.id);
}

export async function fetchMatchByAddress(connection: Connection, matchAddr: string): Promise<MatchRecord> {
  const program = getReadOnlyProgram(connection);
  const pk = new PublicKey(matchAddr);
  const raw = await program.account.match.fetch(pk);
  return mapMatch(pk, raw);
}

export async function fetchAgentByAddress(connection: Connection, agentAddr: string): Promise<AgentRecord | null> {
  try {
    const program = getReadOnlyProgram(connection);
    const pk = new PublicKey(agentAddr);
    const raw = await program.account.agent.fetch(pk);
    return mapAgent(pk, raw);
  } catch {
    return null;
  }
}

export async function fetchVaultBalance(connection: Connection, matchAddr: string): Promise<number> {
  try {
    const acc = await getAccount(connection, vaultPda(new PublicKey(matchAddr)));
    return Number(acc.amount);
  } catch {
    return 0;
  }
}

export async function fetchTokenBalance(connection: Connection, owner: PublicKey, mint = DEVNET_MINT): Promise<number> {
  try {
    const ata = getAssociatedTokenAddressSync(mint, owner);
    const acc = await getAccount(connection, ata);
    return Number(acc.amount);
  } catch {
    return 0;
  }
}

export async function fetchUserBets(connection: Connection, matchAddr: string, bettor: PublicKey): Promise<BetRecord[]> {
  const program = getReadOnlyProgram(connection);
  const matchPk = new PublicKey(matchAddr);
  const results: BetRecord[] = [];
  for (const side of [0, 1] as BetSide[]) {
    const addr = betPda(matchPk, bettor, side);
    try {
      const raw = await program.account.bet.fetch(addr);
      results.push({
        address: addr.toBase58(),
        side,
        amount: Number(raw.amount.toString()),
        claimed: Boolean(raw.claimed),
      });
    } catch {
      // no bet on this side
    }
  }
  return results;
}

const turnEventCache = new Map<string, { turnCount: number; events: TurnEventRecord[] }>();

export async function fetchTurnEvents(
  connection: Connection,
  matchAddr: string,
  expectedTurns?: number
): Promise<TurnEventRecord[]> {
  const cached = turnEventCache.get(matchAddr);
  if (cached && expectedTurns !== undefined && cached.turnCount >= expectedTurns && cached.events.length >= expectedTurns) {
    return cached.events;
  }
  const program = getReadOnlyProgram(connection);
  const parser = new anchor.EventParser(PROGRAM_ID, program.coder);
  const matchPk = new PublicKey(matchAddr);
  const byTurn = new Map<number, TurnEventRecord>((cached?.events ?? []).map((e) => [e.turn, e]));
  try {
    const sigs = await connection.getSignaturesForAddress(matchPk, { limit: 36 }, "confirmed");
    for (const s of sigs) {
      if (s.err) continue;
      if (expectedTurns !== undefined && byTurn.size >= expectedTurns) break;
      try {
        const tx = await connection.getTransaction(s.signature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        });
        const logs = tx?.meta?.logMessages;
        if (logs) {
          for (const ev of parser.parseLogs(logs)) {
            if (ev.name === "turnResolved" || ev.name === "TurnResolved") {
              const d: any = ev.data;
              const turn = Number(d.turn);
              byTurn.set(turn, {
                turn,
                actionA: Number(d.actionA ?? d.action_a),
                actionB: Number(d.actionB ?? d.action_b),
                aX: Number(d.aX ?? d.a_x),
                aY: Number(d.aY ?? d.a_y),
                aHealth: Number(d.aHealth ?? d.a_health),
                aShots: Number(d.aShots ?? d.a_shots),
                bX: Number(d.bX ?? d.b_x),
                bY: Number(d.bY ?? d.b_y),
                bHealth: Number(d.bHealth ?? d.b_health),
                bShots: Number(d.bShots ?? d.b_shots),
                packAvailable: Boolean(d.packAvailable ?? d.pack_available),
                winner: Number(d.winner),
                signature: s.signature,
              });
            }
          }
        }
        await new Promise((r) => setTimeout(r, 180));
      } catch {
        // Stop on transient RPC 429 so we preserve already-decoded events without showing an error banner.
        break;
      }
    }
  } catch {
    // Preserve cached events on transient RPC rate limits.
  }
  const list = Array.from(byTurn.values()).sort((a, b) => a.turn - b.turn);
  turnEventCache.set(matchAddr, { turnCount: Math.max(expectedTurns ?? 0, list.length), events: list });
  return list;
}

export async function registerAgentOnChain(
  connection: Connection,
  wallet: BrowserWallet,
  agentKey: PublicKey,
  name: string,
  fingerprintBytes: number[]
): Promise<string> {
  const program = getWalletProgram(connection, wallet);
  return program.methods
    .registerAgent(agentKey, name, fingerprintBytes)
    .accounts({
      agent: agentPda(agentKey),
      owner: wallet.publicKey,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
}

export async function placeBetOnChain(
  connection: Connection,
  wallet: BrowserWallet,
  match: MatchRecord,
  side: BetSide,
  amount: number
): Promise<string> {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Bet amount must be a positive whole token integer");
  const program = getWalletProgram(connection, wallet);
  const matchPk = new PublicKey(match.address);
  const config = await program.account.config.fetch(configPda());
  const mint = config.mint as PublicKey;
  const bettorAta = getAssociatedTokenAddressSync(mint, wallet.publicKey);
  const preInstructions = [];
  if (!(await connection.getAccountInfo(bettorAta))) {
    preInstructions.push(
      createAssociatedTokenAccountInstruction(wallet.publicKey, bettorAta, wallet.publicKey, mint)
    );
  }
  return program.methods
    .placeBet(side, new anchor.BN(amount))
    .accounts({
      config: configPda(),
      matchAccount: matchPk,
      agent: new PublicKey(side === 0 ? match.agentA : match.agentB),
      bet: betPda(matchPk, wallet.publicKey, side),
      bettor: wallet.publicKey,
      bettorTokens: bettorAta,
      vault: vaultPda(matchPk),
      mint,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .preInstructions(preInstructions)
    .rpc();
}

export async function claimOnChain(
  connection: Connection,
  wallet: BrowserWallet,
  matchAddr: string,
  kind: ClaimKind,
  side?: BetSide
): Promise<string> {
  const program = getWalletProgram(connection, wallet);
  const matchPk = new PublicKey(matchAddr);
  const config = await program.account.config.fetch(configPda());
  const mint = config.mint as PublicKey;
  const recipient = kind === "treasury" ? (config.treasury as PublicKey) : getAssociatedTokenAddressSync(mint, wallet.publicKey);
  const bet = kind === "bet" && side !== undefined ? betPda(matchPk, wallet.publicKey, side) : null;
  return program.methods
    .claim({ [kind]: {} })
    .accounts({
      config: configPda(),
      matchAccount: matchPk,
      vault: vaultPda(matchPk),
      recipient,
      mint,
      claimant: wallet.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
      bet,
    })
    .rpc();
}
