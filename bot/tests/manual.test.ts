import { strict as assert } from "assert";
import { initialGame } from "../../sdk/rules";
import {
  classifyHumanOutcome,
  COMMIT_BUFFER_SECONDS,
  commitTimeCheck,
  compareWithChain,
  formatReport,
  ManualMatchRecord,
  nextHumanSide,
  parseHumanAction,
  renderBoard,
  summarizeReport,
} from "../manual";

function sampleRecord(overrides: Partial<ManualMatchRecord> = {}): ManualMatchRecord {
  return {
    match: "Match111111111111111111111111111111111111111",
    rpc: "https://api.devnet.solana.com",
    timestamp: "2026-12-08T12:00:00.000Z",
    humanSide: "A",
    aiSide: "B",
    aiModel: "gpt-6.2-sol",
    state: "settled",
    winner: 0,
    reason: "knockout",
    turns: 8,
    humanOutcome: "win",
    valid: true,
    moves: [],
    ...overrides,
  };
}

describe("manual play helpers (milestone 3a)", () => {
  it("parses valid move, strike, shoot, and block commands", () => {
    const g = initialGame();
    assert.deepEqual(parseHumanAction("move right", g, "A"), { ok: true, action: 3, label: "move right" });
    assert.deepEqual(parseHumanAction("  STRIKE   UP ", g, "A"), { ok: true, action: 4, label: "strike up" });
    assert.deepEqual(parseHumanAction("shoot left", g, "B"), { ok: true, action: 10, label: "shoot left" });
    assert.deepEqual(parseHumanAction("block", g, "A"), { ok: true, action: 12, label: "block" });
  });

  it("rejects malformed and locally illegal inputs", () => {
    const g = initialGame();
    assert.equal(parseHumanAction("block up", g, "A").ok, false);
    assert.equal(parseHumanAction("move diagonal", g, "A").ok, false);
    assert.equal(parseHumanAction("jump up", g, "A").ok, false);

    // Out of bounds
    g.a.position = { x: 0, y: 0 };
    assert.equal(parseHumanAction("move up", g, "A").ok, false);
    assert.equal(parseHumanAction("move left", g, "A").ok, false);

    // Wall at (3,1)
    g.a.position = { x: 2, y: 1 };
    assert.equal(parseHumanAction("move right", g, "A").ok, false);

    // No shots remaining
    g.a.shots = 0;
    assert.equal(parseHumanAction("shoot right", g, "A").ok, false);
  });

  it("enforces commit safety buffer and low-time warnings", () => {
    assert.equal(commitTimeCheck(20).canSubmit, true);
    assert.equal(commitTimeCheck(20).warning, null);
    assert.equal(commitTimeCheck(10).canSubmit, true);
    assert.ok(commitTimeCheck(10).warning?.includes("Warning"));
    assert.equal(commitTimeCheck(7).canSubmit, true);
    assert.ok(commitTimeCheck(7).warning?.includes("CRITICAL"));
    assert.equal(commitTimeCheck(COMMIT_BUFFER_SECONDS).canSubmit, false);
    assert.equal(commitTimeCheck(0).canSubmit, false);
  });

  it("renders 7x7 board with walls, health pack, fighters, and countdown", () => {
    const out = renderBoard(initialGame(), "A", {
      matchKey: "TestMatch",
      state: "playing",
      phase: "commit",
      turn: 1,
      secondsLeft: 24,
    });
    assert.ok(out.includes("Turn 1/15 | State: playing/commit | Countdown: 24s"));
    assert.ok(out.includes("A (YOU)"));
    assert.ok(out.includes("B (AI)"));
    assert.ok(out.includes("#"));
    assert.ok(out.includes("+"));
  });

  it("alternates human starting side across matches", () => {
    assert.equal(nextHumanSide([]), "A");
    assert.equal(nextHumanSide([sampleRecord({ humanSide: "A" })]), "B");
    assert.equal(nextHumanSide([sampleRecord(), sampleRecord()]), "A");
  });

  it("compares saved result against on-chain state", () => {
    const saved = sampleRecord({ state: "settled", winner: 0, reason: "forfeitB", turns: 11 });
    assert.equal(compareWithChain(saved, { state: "settled", winner: 0, reason: "forfeitB", turns: 11 }).matches, true);
    assert.equal(compareWithChain(saved, { state: "settled", winner: 1, reason: "forfeitA", turns: 11 }).matches, false);
  });

  it("excludes invalid AI-failure matches from the 20-match report while keeping accurate stats", () => {
    const history: ManualMatchRecord[] = [];
    for (let i = 0; i < 10; i++) history.push(sampleRecord({ match: `W${i}`, humanOutcome: "win", turns: 10, valid: true }));
    for (let i = 0; i < 6; i++) history.push(sampleRecord({ match: `L${i}`, humanOutcome: "loss", turns: 12, valid: true }));
    for (let i = 0; i < 2; i++) history.push(sampleRecord({ match: `D${i}`, humanOutcome: "draw", turns: 15, valid: true }));
    history.push(sampleRecord({ match: "HF", humanOutcome: "human_forfeit", turns: 4, valid: true }));
    history.push(sampleRecord({ match: "AF", humanOutcome: "ai_forfeit", turns: 6, valid: true }));
    // Two invalid matches due to AI model call failure (still recorded on-chain as ai_forfeit)
    history.push(sampleRecord({ match: "INV1", humanOutcome: "ai_forfeit", turns: 1, valid: false, invalidReason: "AiStrategyError" }));
    history.push(sampleRecord({ match: "INV2", humanOutcome: "ai_forfeit", turns: 2, valid: false, invalidReason: "AiStrategyError" }));

    const report = summarizeReport(history, 20);
    assert.equal(report.ready, true);
    assert.equal(report.validCount, 20);
    assert.equal(report.invalidExcluded, 2);
    assert.equal(report.humanWins, 11); // 10 wins + 1 valid AI forfeit
    assert.equal(report.humanLosses, 7); // 6 losses + 1 human forfeit
    assert.equal(report.draws, 2);
    assert.equal(report.forfeits, 2);
    assert.equal(report.averageTurns, 10.6);
    assert.ok(formatReport(report).includes("20-MATCH HUMAN vs AI REPORT"));
    assert.equal(classifyHumanOutcome("A", "settled", 0, "forfeitB"), "ai_forfeit");
    assert.equal(classifyHumanOutcome("B", "settled", 0, "forfeitB"), "human_forfeit");
  });
});
