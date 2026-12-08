import { strict as assert } from "assert";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import * as anchor from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { RingsideClient } from "../sdk/client";

async function main() {
  const argument = (name: string) => { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1]; };
  const demo = JSON.parse(readFileSync(join(process.cwd(), "bot", "state", "demo-latest.json"), "utf8"));
  const walletPath = process.env.ANCHOR_WALLET;
  if (!walletPath) throw new Error("Set ANCHOR_WALLET to the external operator keypair path");
  const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(walletPath, "utf8"))));
  const client = new RingsideClient(new anchor.AnchorProvider(new Connection(demo.rpc, "confirmed"), new anchor.Wallet(admin), { commitment: "confirmed" }));
  const match = await client.match(new PublicKey(demo.match));
  const actual = { state: Object.keys(match.state)[0], winner: match.winner, reason: Object.keys(match.finishReason)[0], turns: match.game.turn };
  const files = readdirSync(join(process.cwd(), "bot", "state")).filter((name) => name.startsWith(`${demo.match}-`) && name.endsWith(".result"));
  assert.equal(files.length, Number(argument("--expect-count") ?? 2), "Unexpected number of bot result files");
  if (argument("--winner") !== undefined) assert.equal(actual.winner, Number(argument("--winner")));
  for (const file of files) {
    const saved = JSON.parse(readFileSync(join(process.cwd(), "bot", "state", file), "utf8"));
    assert.equal(saved.match, demo.match);
    for (const field of ["state", "winner", "reason", "turns"] as const) assert.equal(saved[field], actual[field], `${file}: ${field}`);
  }
  console.log(`PASS ${files.length} saved result(s) match on-chain match ${demo.match}: ${JSON.stringify(actual)}`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
