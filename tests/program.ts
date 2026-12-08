import { strict as assert } from "assert";
import { createHash, randomBytes } from "crypto";
import { readFileSync } from "fs";
import * as anchor from "@anchor-lang/core";
import { Keypair, PublicKey, SystemProgram, Connection, LAMPORTS_PER_SOL, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { createAccount, createMint, getAccount, mintTo, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import idl from "../idl/ringside.json";

const endpoint = "http://127.0.0.1:8899";
const connection = new Connection(endpoint, "confirmed");
const walletPath = process.env.ANCHOR_WALLET || "/home/sammyxxiv/.config/solana/ringside/admin.json";
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(walletPath, "utf8"))));
const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(admin), { commitment: "confirmed" });
anchor.setProvider(provider);
const program: any = new anchor.Program(idl as anchor.Idl, provider);
const pda = (...seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, program.programId)[0];
const key = (n: number) => Buffer.from([n]);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fund(account: Keypair) {
  const sig = await connection.requestAirdrop(account.publicKey, 2 * LAMPORTS_PER_SOL);
  await connection.confirmTransaction(sig, "confirmed");
}

async function balance(account: PublicKey) {
  return Number((await getAccount(connection, account)).amount);
}

async function rejected(label: string, work: () => Promise<unknown>, expected?: string) {
  let failure: unknown;
  try { await work(); } catch (error) { failure = error; }
  assert(failure, `${label} was accepted`);
  if (expected) assert(String(failure).includes(expected), `${label} failed for a different reason: ${failure}`);
  console.log(`PASS ${label}`);
}

async function chainTime() {
  const clock = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY);
  assert(clock, "Clock sysvar missing");
  return Number(clock.data.readBigInt64LE(32));
}

function commitment(matchKey: PublicKey, turn: number, side: number, action: number, salt: Buffer) {
  return [...createHash("sha256").update(Buffer.concat([matchKey.toBuffer(), Buffer.from([turn, side, action]), salt])).digest()];
}

describe("Ringside local validator", function () {
  this.timeout(900_000);

  it("escrows, rejects invalid transactions, resolves a forfeit, and pays once", async () => {
    await fund(admin);
    const ownerA = Keypair.generate(), ownerB = Keypair.generate();
    const agentKeyA = Keypair.generate(), agentKeyB = Keypair.generate();
    const bettorA = Keypair.generate(), bettorB = Keypair.generate();
    const stranger = Keypair.generate(), lateBettor = Keypair.generate();
    for (const signer of [ownerA, ownerB, agentKeyA, agentKeyB, bettorA, bettorB, stranger, lateBettor]) await fund(signer);

    const mint = await createMint(connection, admin, admin.publicKey, null, 0);
    const treasury = await createAccount(connection, admin, mint, admin.publicKey);
    const ownerTokensA = await createAccount(connection, admin, mint, ownerA.publicKey);
    const ownerTokensB = await createAccount(connection, admin, mint, ownerB.publicKey);
    const bettorTokensA = await createAccount(connection, admin, mint, bettorA.publicKey);
    const bettorTokensB = await createAccount(connection, admin, mint, bettorB.publicKey);
    const lateBettorTokens = await createAccount(connection, admin, mint, lateBettor.publicKey);
    for (const token of [ownerTokensA, ownerTokensB, bettorTokensA, bettorTokensB, lateBettorTokens]) await mintTo(connection, admin, mint, token, admin, 500);

    const config = pda(Buffer.from("config"));
    const agentA = pda(Buffer.from("agent"), agentKeyA.publicKey.toBuffer());
    const agentB = pda(Buffer.from("agent"), agentKeyB.publicKey.toBuffer());
    const matchAccount = pda(Buffer.from("match"), Buffer.alloc(8));
    const vault = pda(Buffer.from("vault"), matchAccount.toBuffer());
    const betA = pda(Buffer.from("bet"), matchAccount.toBuffer(), bettorA.publicKey.toBuffer(), key(0));
    const betB = pda(Buffer.from("bet"), matchAccount.toBuffer(), bettorB.publicKey.toBuffer(), key(1));

    await program.methods.initialize().accounts({ config, admin: admin.publicKey, mint, treasury, systemProgram: SystemProgram.programId }).rpc();
    const fingerprintA = [...createHash("sha256").update("Alpha-v1 instructions and model settings").digest()];
    const fingerprintB = [...createHash("sha256").update("Bravo-v1 instructions and model settings").digest()];
    await program.methods.registerAgent(agentKeyA.publicKey, "Alpha", fingerprintA).accounts({ agent: agentA, owner: ownerA.publicKey, systemProgram: SystemProgram.programId }).signers([ownerA]).rpc();
    await program.methods.registerAgent(agentKeyB.publicKey, "Bravo", fingerprintB).accounts({ agent: agentB, owner: ownerB.publicKey, systemProgram: SystemProgram.programId }).signers([ownerB]).rpc();
    assert.deepEqual((await program.account.agent.fetch(agentA)).fingerprint, fingerprintA);
    const create = () => program.methods.createMatch().accounts({ config, admin: admin.publicKey, agentA, agentB, matchAccount, vault, mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId });
    await rejected("platform-only matchmaking", () => program.methods.createMatch().accounts({ config, admin: stranger.publicKey, agentA, agentB, matchAccount, vault, mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).signers([stranger]).rpc());
    await create().rpc();
    await rejected("agent in two unfinished matches", () => program.methods.createMatch().accounts({ config, admin: admin.publicKey, agentA, agentB, matchAccount: pda(Buffer.from("match"), Buffer.from([1,0,0,0,0,0,0,0])), vault: pda(Buffer.from("vault"), pda(Buffer.from("match"), Buffer.from([1,0,0,0,0,0,0,0])).toBuffer()), mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).rpc(), "AgentBusy");
    await program.methods.enterMatch().accounts({ config, matchAccount, owner: ownerA.publicKey, ownerTokens: ownerTokensA, vault, mint, tokenProgram: TOKEN_PROGRAM_ID }).signers([ownerA]).rpc();
    await program.methods.enterMatch().accounts({ config, matchAccount, owner: ownerB.publicKey, ownerTokens: ownerTokensB, vault, mint, tokenProgram: TOKEN_PROGRAM_ID }).signers([ownerB]).rpc();
    assert.equal(await balance(vault), 210);

    const place = (side: number, amount: number, agent: PublicKey, bet: PublicKey, bettor: Keypair, bettorTokens: PublicKey) =>
      program.methods.placeBet(side, new anchor.BN(amount)).accounts({ config, matchAccount, agent, bet, bettor: bettor.publicKey, bettorTokens, vault, mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).signers([bettor]).rpc();
    await rejected("unproven agent bet above 50", () => place(0, 51, agentA, betA, bettorA, bettorTokensA), "BetLimit");
    await place(0, 50, agentA, betA, bettorA, bettorTokensA);
    await place(1, 50, agentB, betB, bettorB, bettorTokensB);
    assert.equal(await balance(vault), 310);
    const info = await program.account.match.fetch(matchAccount);
    while (await chainTime() < info.bettingDeadline.toNumber()) await sleep(500);
    await rejected("late bet", () => place(0, 1, agentA, pda(Buffer.from("bet"), matchAccount.toBuffer(), lateBettor.publicKey.toBuffer(), key(0)), lateBettor, lateBettorTokens), "DeadlinePassed");
    await program.methods.startMatch().accounts({ matchAccount, agentA, agentB, caller: admin.publicKey }).rpc();

    const saltA = randomBytes(32), saltB = randomBytes(32);
    const commitA = commitment(matchAccount, 1, 0, 255, saltA);
    const commitB = commitment(matchAccount, 1, 1, 12, saltB);
    await rejected("wrong agent key", () => program.methods.commitMove(commitA).accounts({ matchAccount, agentKey: stranger.publicKey }).signers([stranger]).rpc(), "WrongSigner");
    await program.methods.commitMove(commitA).accounts({ matchAccount, agentKey: agentKeyA.publicKey }).signers([agentKeyA]).rpc();
    await program.methods.commitMove(commitB).accounts({ matchAccount, agentKey: agentKeyB.publicKey }).signers([agentKeyB]).rpc();
    const reveal = (action: number, salt: Buffer, agentKey: Keypair) => program.methods.revealMove(action, [...salt]).accounts({ matchAccount, agentA, agentB, agentKey: agentKey.publicKey }).signers([agentKey]).rpc();
    await rejected("changed move at reveal", () => reveal(11, saltB, agentKeyB), "BadReveal");
    await reveal(12, saltB, agentKeyB);
    await reveal(255, saltA, agentKeyA);
    const result = await program.account.match.fetch(matchAccount);
    assert("settled" in result.state);
    assert.equal(result.winner, 1);
    assert.equal((await program.account.agent.fetch(agentA)).forfeits, 1);
    console.log(`PASS on-chain illegal-action forfeit: winner B, vault ${await balance(vault)}`);

    const claim = (kind: string, claimant: Keypair, recipient: PublicKey, bet?: PublicKey) => program.methods.claim({ [kind]: {} }).accounts({ config, matchAccount, vault, recipient, mint, claimant: claimant.publicKey, tokenProgram: TOKEN_PROGRAM_ID, bet: bet ?? null }).signers([claimant]).rpc();
    await claim("bet", bettorB, bettorTokensB, betB);
    assert.equal(await balance(bettorTokensB), 545); // initial 500 - 50 + 95
    await rejected("double bettor claim", () => claim("bet", bettorB, bettorTokensB, betB), "AlreadyClaimed");
    await claim("owner", ownerB, ownerTokensB);
    assert.equal(await balance(ownerTokensB), 598); // 500 - 105 + 203
    await rejected("double owner claim", () => claim("owner", ownerB, ownerTokensB), "AlreadyClaimed");
    await claim("treasury", admin, treasury);
    assert.equal(await balance(treasury), 12); // 2 from pool + 10 fees
    await claim("treasury", admin, treasury);
    assert.equal(await balance(vault), 0);
    await rejected("double treasury claim", () => claim("treasury", admin, treasury), "AlreadyClaimed");
    console.log("PASS settlement: bettor 95 of 100 pool; owner 200 bonds + 3 pool; treasury 2 pool + 10 fees; vault 0");

    // Four more finished matches make both agents proven (the first forfeit counts).
    // Each match uses a real 30-second betting window on the validator.
    await mintTo(connection, admin, mint, ownerTokensA, admin, 1000);
    async function nextMatch(stake: number) {
      const nextId = (await program.account.config.fetch(config)).nextMatchId.toArrayLike(Buffer, "le", 8);
      const match = pda(Buffer.from("match"), nextId);
      const matchVault = pda(Buffer.from("vault"), match.toBuffer());
      const aBet = pda(Buffer.from("bet"), match.toBuffer(), bettorA.publicKey.toBuffer(), key(0));
      const bBet = pda(Buffer.from("bet"), match.toBuffer(), bettorB.publicKey.toBuffer(), key(1));
      await program.methods.createMatch().accounts({ config, admin: admin.publicKey, agentA, agentB, matchAccount: match, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).rpc();
      await program.methods.enterMatch().accounts({ config, matchAccount: match, owner: ownerA.publicKey, ownerTokens: ownerTokensA, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID }).signers([ownerA]).rpc();
      await program.methods.enterMatch().accounts({ config, matchAccount: match, owner: ownerB.publicKey, ownerTokens: ownerTokensB, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID }).signers([ownerB]).rpc();
      await program.methods.placeBet(0, new anchor.BN(stake)).accounts({ config, matchAccount: match, agent: agentA, bet: aBet, bettor: bettorA.publicKey, bettorTokens: bettorTokensA, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).signers([bettorA]).rpc();
      await program.methods.placeBet(1, new anchor.BN(stake)).accounts({ config, matchAccount: match, agent: agentB, bet: bBet, bettor: bettorB.publicKey, bettorTokens: bettorTokensB, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).signers([bettorB]).rpc();
      const opened = await program.account.match.fetch(match);
      while (await chainTime() < opened.bettingDeadline.toNumber()) await sleep(500);
      await program.methods.startMatch().accounts({ matchAccount: match, agentA, agentB, caller: admin.publicKey }).rpc();
      const firstSalt = randomBytes(32), secondSalt = randomBytes(32);
      await program.methods.commitMove(commitment(match, 1, 0, 255, firstSalt)).accounts({ matchAccount: match, agentKey: agentKeyA.publicKey }).signers([agentKeyA]).rpc();
      await program.methods.commitMove(commitment(match, 1, 1, 12, secondSalt)).accounts({ matchAccount: match, agentKey: agentKeyB.publicKey }).signers([agentKeyB]).rpc();
      await program.methods.revealMove(12, [...secondSalt]).accounts({ matchAccount: match, agentA, agentB, agentKey: agentKeyB.publicKey }).signers([agentKeyB]).rpc();
      await program.methods.revealMove(255, [...firstSalt]).accounts({ matchAccount: match, agentA, agentB, agentKey: agentKeyA.publicKey }).signers([agentKeyA]).rpc();
      assert.equal((await program.account.match.fetch(match)).winner, 1);
      return { match, matchVault, bBet };
    }
    for (let i = 0; i < 4; i++) {
      await nextMatch(50);
      console.log(`PASS qualifying match ${i + 2}/5`);
    }
    const completedA = await program.account.agent.fetch(agentA);
    assert.equal(completedA.wins + completedA.losses, 5);
    assert.equal(completedA.badges & 2, 2);
    const exact = await nextMatch(100);
    assert.equal(await balance(exact.matchVault), 410);
    const bettorBefore = await balance(bettorTokensB), ownerBefore = await balance(ownerTokensB), treasuryBefore = await balance(treasury);
    const exactClaim = (kind: string, claimant: Keypair, recipient: PublicKey, bet?: PublicKey) => program.methods.claim({ [kind]: {} }).accounts({ config, matchAccount: exact.match, vault: exact.matchVault, recipient, mint, claimant: claimant.publicKey, tokenProgram: TOKEN_PROGRAM_ID, bet: bet ?? null }).signers([claimant]).rpc();
    await exactClaim("bet", bettorB, bettorTokensB, exact.bBet);
    await exactClaim("owner", ownerB, ownerTokensB);
    await exactClaim("treasury", admin, treasury);
    await exactClaim("treasury", admin, treasury);
    assert.equal((await balance(bettorTokensB)) - bettorBefore, 190);
    assert.equal((await balance(ownerTokensB)) - ownerBefore, 206);
    assert.equal((await balance(treasury)) - treasuryBefore, 14);
    assert.equal(await balance(exact.matchVault), 0);
    console.log("PASS exact 100/100 pool: winning bettor +190; owner +206 (200 bonds +6 pool); treasury +14 (4 pool +10 fees); vault 0");

    const sameOwnerKey = Keypair.generate();
    await program.methods.registerAgent(sameOwnerKey.publicKey, "Same owner", [...createHash("sha256").update("same owner").digest()]).accounts({ agent: pda(Buffer.from("agent"), sameOwnerKey.publicKey.toBuffer()), owner: ownerA.publicKey, systemProgram: SystemProgram.programId }).signers([ownerA]).rpc();
    const sameOwnerMatchId = (await program.account.config.fetch(config)).nextMatchId.toArrayLike(Buffer, "le", 8);
    const sameOwnerMatch = pda(Buffer.from("match"), sameOwnerMatchId);
    await rejected("same-owner match", () => program.methods.createMatch().accounts({ config, admin: admin.publicKey, agentA, agentB: pda(Buffer.from("agent"), sameOwnerKey.publicKey.toBuffer()), matchAccount: sameOwnerMatch, vault: pda(Buffer.from("vault"), sameOwnerMatch.toBuffer()), mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).rpc(), "SameOwnerOrKey");

    async function refundMatch(withBetB: boolean) {
      const id = (await program.account.config.fetch(config)).nextMatchId.toArrayLike(Buffer, "le", 8);
      const match = pda(Buffer.from("match"), id);
      const matchVault = pda(Buffer.from("vault"), match.toBuffer());
      const aBet = pda(Buffer.from("bet"), match.toBuffer(), bettorA.publicKey.toBuffer(), key(0));
      const bBet = pda(Buffer.from("bet"), match.toBuffer(), bettorB.publicKey.toBuffer(), key(1));
      await program.methods.createMatch().accounts({ config, admin: admin.publicKey, agentA, agentB, matchAccount: match, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).rpc();
      await program.methods.enterMatch().accounts({ config, matchAccount: match, owner: ownerA.publicKey, ownerTokens: ownerTokensA, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID }).signers([ownerA]).rpc();
      await program.methods.enterMatch().accounts({ config, matchAccount: match, owner: ownerB.publicKey, ownerTokens: ownerTokensB, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID }).signers([ownerB]).rpc();
      await program.methods.placeBet(0, new anchor.BN(50)).accounts({ config, matchAccount: match, agent: agentA, bet: aBet, bettor: bettorA.publicKey, bettorTokens: bettorTokensA, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).signers([bettorA]).rpc();
      if (withBetB) await program.methods.placeBet(1, new anchor.BN(50)).accounts({ config, matchAccount: match, agent: agentB, bet: bBet, bettor: bettorB.publicKey, bettorTokens: bettorTokensB, vault: matchVault, mint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).signers([bettorB]).rpc();
      const opened = await program.account.match.fetch(match);
      while (await chainTime() < opened.bettingDeadline.toNumber()) await sleep(500);
      await program.methods.startMatch().accounts({ matchAccount: match, agentA, agentB, caller: admin.publicKey }).rpc();
      return { match, matchVault, aBet, bBet };
    }
    async function claimRefund(m: {match: PublicKey, matchVault: PublicKey, aBet: PublicKey, bBet: PublicKey}, withBetB: boolean) {
      const balances = [await balance(ownerTokensA), await balance(ownerTokensB), await balance(bettorTokensA), await balance(bettorTokensB)];
      const pay = (kind: string, claimant: Keypair, recipient: PublicKey, bet?: PublicKey) => program.methods.claim({ [kind]: {} }).accounts({ config, matchAccount: m.match, vault: m.matchVault, recipient, mint, claimant: claimant.publicKey, tokenProgram: TOKEN_PROGRAM_ID, bet: bet ?? null }).signers([claimant]).rpc();
      await pay("owner", ownerA, ownerTokensA);
      await pay("owner", ownerB, ownerTokensB);
      await pay("bet", bettorA, bettorTokensA, m.aBet);
      if (withBetB) await pay("bet", bettorB, bettorTokensB, m.bBet);
      assert.equal(await balance(ownerTokensA) - balances[0], 105);
      assert.equal(await balance(ownerTokensB) - balances[1], 105);
      assert.equal(await balance(bettorTokensA) - balances[2], 50);
      assert.equal(await balance(bettorTokensB) - balances[3], withBetB ? 50 : 0);
      assert.equal(await balance(m.matchVault), 0);
      await rejected("unauthorized treasury withdrawal on refund", () => pay("treasury", stranger, treasury), "ClaimNotReady");
    }
    const recordsBefore = [await program.account.agent.fetch(agentA), await program.account.agent.fetch(agentB)];
    const oneSided = await refundMatch(false);
    assert("refunded" in (await program.account.match.fetch(oneSided.match)).state);
    await claimRefund(oneSided, false);
    assert.equal((await program.account.agent.fetch(agentA)).draws, recordsBefore[0].draws);
    console.log("PASS one-sided pool refunds bets, bonds, fees with no record change");

    const doubleMiss = await refundMatch(true);
    const commitDeadline = (await program.account.match.fetch(doubleMiss.match)).phaseDeadline.toNumber();
    while (await chainTime() <= commitDeadline) await sleep(500);
    await program.methods.resolveTimeout().accounts({ matchAccount: doubleMiss.match, agentA, agentB, caller: stranger.publicKey }).signers([stranger]).rpc();
    assert("refunded" in (await program.account.match.fetch(doubleMiss.match)).state);
    await claimRefund(doubleMiss, true);
    assert.equal((await program.account.agent.fetch(agentA)).draws, recordsBefore[0].draws);
    console.log("PASS double commit timeout refunds with no record change");

    const mixed = await refundMatch(true);
    const illegalSalt = randomBytes(32), blockSalt = randomBytes(32);
    await program.methods.commitMove(commitment(mixed.match, 1, 0, 255, illegalSalt)).accounts({ matchAccount: mixed.match, agentKey: agentKeyA.publicKey }).signers([agentKeyA]).rpc();
    await program.methods.commitMove(commitment(mixed.match, 1, 1, 12, blockSalt)).accounts({ matchAccount: mixed.match, agentKey: agentKeyB.publicKey }).signers([agentKeyB]).rpc();
    await program.methods.revealMove(255, [...illegalSalt]).accounts({ matchAccount: mixed.match, agentA, agentB, agentKey: agentKeyA.publicKey }).signers([agentKeyA]).rpc();
    const revealDeadline = (await program.account.match.fetch(mixed.match)).phaseDeadline.toNumber();
    while (await chainTime() <= revealDeadline) await sleep(500);
    await program.methods.resolveTimeout().accounts({ matchAccount: mixed.match, agentA, agentB, caller: stranger.publicKey }).signers([stranger]).rpc();
    const mixedResult = await program.account.match.fetch(mixed.match);
    assert("refunded" in mixedResult.state);
    assert.equal(mixedResult.winner, 2);
    await claimRefund(mixed, true);
    assert.equal((await program.account.agent.fetch(agentA)).draws, recordsBefore[0].draws + 1);
    console.log("PASS illegal reveal plus opponent timeout draws and refunds");
  });
});
