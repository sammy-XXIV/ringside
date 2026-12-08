import { createHash } from "crypto";
import * as anchor from "@anchor-lang/core";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import idl from "../idl/ringside.json";

export const PROGRAM_ID = new PublicKey(idl.address);
export type BetSide = 0 | 1;
export type ClaimKind = "owner" | "bet" | "treasury";

function pda(...seeds: Buffer[]): PublicKey { return PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0]; }
export const configAddress = () => pda(Buffer.from("config"));
export const agentAddress = (key: PublicKey) => pda(Buffer.from("agent"), key.toBuffer());
export const matchAddress = (id: bigint | number) => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(id));
  return pda(Buffer.from("match"), bytes);
};
export const vaultAddress = (match: PublicKey) => pda(Buffer.from("vault"), match.toBuffer());
export const betAddress = (match: PublicKey, bettor: PublicKey, side: BetSide) =>
  pda(Buffer.from("bet"), match.toBuffer(), bettor.toBuffer(), Buffer.from([side]));

/** Exact Rust preimage: match[32] || turn[1] || side[1] || action[1] || salt[32]. */
export function commitment(match: PublicKey, turn: number, side: BetSide, action: number, salt: Uint8Array): number[] {
  if (salt.length !== 32 || turn < 1 || turn > 15 || action < 0 || action > 255) throw new Error("Invalid commitment input");
  return [...createHash("sha256").update(Buffer.concat([match.toBuffer(), Buffer.from([turn, side, action]), Buffer.from(salt)])).digest()];
}

export class RingsideClient {
  readonly program: any;
  constructor(readonly provider: anchor.AnchorProvider) {
    const url = provider.connection.rpcEndpoint.toLowerCase();
    if (!url.includes("devnet") && !url.includes("127.0.0.1") && !url.includes("localhost")) throw new Error("Ringside only supports devnet or a local validator");
    this.program = new anchor.Program(idl as anchor.Idl, provider);
  }
  get signer() { return this.provider.wallet.publicKey; }
  config() { return this.program.account.config.fetch(configAddress()); }
  agent(address: PublicKey) { return this.program.account.agent.fetch(address); }
  match(address: PublicKey) { return this.program.account.match.fetch(address); }

  registerAgent(agentKey: PublicKey, name: string, fingerprint: Uint8Array) {
    if (fingerprint.length !== 32) throw new Error("Fingerprint must be a SHA-256 digest");
    return this.program.methods.registerAgent(agentKey, name, [...fingerprint]).accounts({ agent: agentAddress(agentKey), owner: this.signer, systemProgram: SystemProgram.programId }).rpc();
  }
  async createMatch(agentA: PublicKey, agentB: PublicKey) {
    const config = await this.config();
    const match = matchAddress(BigInt(config.nextMatchId.toString()));
    const mint = config.mint as PublicKey;
    const signature = await this.program.methods.createMatch().accounts({ config: configAddress(), admin: this.signer, agentA, agentB, matchAccount: match, vault: vaultAddress(match), mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).rpc();
    return { match, signature };
  }
  async enterMatch(match: PublicKey, ownerTokens: PublicKey) {
    const config = await this.config();
    return this.program.methods.enterMatch().accounts({ config: configAddress(), matchAccount: match, owner: this.signer, ownerTokens, vault: vaultAddress(match), mint: config.mint, tokenProgram: TOKEN_PROGRAM_ID }).rpc();
  }
  async placeBet(match: PublicKey, side: BetSide, amount: number, bettorTokens: PublicKey) {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Bet must be a positive integer");
    const [config, matchData] = await Promise.all([this.config(), this.match(match)]);
    return this.program.methods.placeBet(side, new anchor.BN(amount)).accounts({ config: configAddress(), matchAccount: match, agent: side === 0 ? matchData.agentA : matchData.agentB, bet: betAddress(match, this.signer, side), bettor: this.signer, bettorTokens, vault: vaultAddress(match), mint: config.mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).rpc();
  }
  async startMatch(match: PublicKey) {
    const m = await this.match(match);
    return this.program.methods.startMatch().accounts({ matchAccount: match, agentA: m.agentA, agentB: m.agentB, caller: this.signer }).rpc();
  }
  commitMove(match: PublicKey, hash: number[]) {
    return this.program.methods.commitMove(hash).accounts({ matchAccount: match, agentKey: this.signer }).rpc();
  }
  async revealMove(match: PublicKey, action: number, salt: Uint8Array) {
    const m = await this.match(match);
    return this.program.methods.revealMove(action, [...salt]).accounts({ matchAccount: match, agentA: m.agentA, agentB: m.agentB, agentKey: this.signer }).rpc();
  }
  async resolveTimeout(match: PublicKey) {
    const m = await this.match(match);
    return this.program.methods.resolveTimeout().accounts({ matchAccount: match, agentA: m.agentA, agentB: m.agentB, caller: this.signer }).rpc();
  }
  async claim(match: PublicKey, kind: ClaimKind, recipient: PublicKey, bet?: PublicKey) {
    const config = await this.config();
    return this.program.methods.claim({ [kind]: {} }).accounts({ config: configAddress(), matchAccount: match, vault: vaultAddress(match), recipient, mint: config.mint, claimant: this.signer, tokenProgram: TOKEN_PROGRAM_ID, bet: bet ?? null }).rpc();
  }
}
