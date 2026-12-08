import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import { resolve } from "path";
import { ACTION, Game, isLegal, Side } from "../sdk/rules";

export const COMMIT_BUFFER_SECONDS = 6;
export const WARN_LOW_SECONDS = 12;
export const WARN_CRITICAL_SECONDS = 8;

const DIRS: Record<string, number> = { up: 0, down: 1, left: 2, right: 3 };
const LABELS = [
  "move up", "move down", "move left", "move right",
  "strike up", "strike down", "strike left", "strike right",
  "shoot up", "shoot down", "shoot left", "shoot right",
  "block",
];

export function actionLabel(code: number | null | undefined): string {
  if (code === null || code === undefined || code === 255) return "missed";
  return LABELS[code] ?? `illegal(${code})`;
}

export type ParseResult = { ok: true; action: number; label: string } | { ok: false; error: string };

export function parseHumanAction(raw: string, game: Game, side: Side): ParseResult {
  const tokens = raw.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { ok: false, error: "Enter: move|strike|shoot <up|down|left|right>, or block" };
  let action: number;
  if (tokens[0] === "block") {
    if (tokens.length !== 1) return { ok: false, error: "'block' takes no direction" };
    action = ACTION.BLOCK;
  } else if (tokens[0] === "move" || tokens[0] === "strike" || tokens[0] === "shoot") {
    if (tokens.length !== 2 || !(tokens[1] in DIRS)) {
      return { ok: false, error: `Expected '${tokens[0]} <up|down|left|right>'` };
    }
    const base = tokens[0] === "move" ? 0 : tokens[0] === "strike" ? 4 : 8;
    action = base + DIRS[tokens[1]];
  } else {
    return { ok: false, error: `Unknown command '${tokens[0]}'. Use move, strike, shoot, or block.` };
  }
  if (!isLegal(game, side, action)) {
    if (action >= 8 && action <= 11) return { ok: false, error: "Illegal: no shots remaining." };
    return { ok: false, error: `Illegal: '${LABELS[action]}' is blocked by wall or board edge.` };
  }
  return { ok: true, action, label: LABELS[action] };
}

export function commitTimeCheck(secondsLeft: number): { canSubmit: boolean; warning: string | null } {
  if (secondsLeft <= COMMIT_BUFFER_SECONDS) {
    return { canSubmit: false, warning: `Too late to safely submit (${secondsLeft}s left; ${COMMIT_BUFFER_SECONDS}s network buffer reserved).` };
  }
  if (secondsLeft <= WARN_CRITICAL_SECONDS) {
    return { canSubmit: true, warning: `CRITICAL: ${secondsLeft}s left before commit deadline!` };
  }
  if (secondsLeft <= WARN_LOW_SECONDS) {
    return { canSubmit: true, warning: `Warning: ${secondsLeft}s left before commit deadline.` };
  }
  return { canSubmit: true, warning: null };
}

export type BoardMeta = {
  matchKey: string;
  state: string;
  phase: string;
  turn: number;
  secondsLeft: number | null;
  lastTurnSummary?: string;
};

export function renderBoard(game: Game, humanSide: Side, meta: BoardMeta): string {
  const aiSide: Side = humanSide === "A" ? "B" : "A";
  const lines: string[] = [];
  lines.push(`=== RINGSIDE DEVNET | Match ${meta.matchKey} ===`);
  lines.push(
    `Turn ${Math.min(meta.turn, 15)}/15 | State: ${meta.state}/${meta.phase}` +
      (meta.secondsLeft !== null ? ` | Countdown: ${Math.max(0, meta.secondsLeft)}s` : "")
  );
  lines.push(
    `  A ${humanSide === "A" ? "(YOU)" : "(AI) "} : HP ${game.a.health}/100 | Shots ${game.a.shots}/3 | Pos (${game.a.position.x},${game.a.position.y})`
  );
  lines.push(
    `  B ${humanSide === "B" ? "(YOU)" : "(AI) "} : HP ${game.b.health}/100 | Shots ${game.b.shots}/3 | Pos (${game.b.position.x},${game.b.position.y})`
  );
  lines.push(`  Health Pack (3,3): ${game.packAvailable ? "AVAILABLE (+)" : "USED"} | Walls (#): (3,1), (3,5)`);
  lines.push("");
  lines.push("    0 1 2 3 4 5 6");
  for (let y = 0; y < 7; y++) {
    const row: string[] = [];
    for (let x = 0; x < 7; x++) {
      const isA = game.a.position.x === x && game.a.position.y === y;
      const isB = game.b.position.x === x && game.b.position.y === y;
      const isWall = x === 3 && (y === 1 || y === 5);
      const isPack = game.packAvailable && x === 3 && y === 3;
      row.push(isA ? "A" : isB ? "B" : isWall ? "#" : isPack ? "+" : ".");
    }
    lines.push(`  ${y} ${row.join(" ")}`);
  }
  lines.push(`  You are ${humanSide} | Opponent (${aiSide}) is AI`);
  if (meta.lastTurnSummary) lines.push(`  Last turn: ${meta.lastTurnSummary}`);
  return lines.join("\n");
}

export type TurnLog = {
  turn: number;
  humanAction: number | null;
  aiAction: number | null;
  humanLabel: string;
  aiLabel: string;
};

export type HumanOutcome = "win" | "loss" | "draw" | "human_forfeit" | "ai_forfeit" | "aborted";

export type ManualMatchRecord = {
  match: string;
  rpc: string;
  timestamp: string;
  humanSide: Side;
  aiSide: Side;
  aiModel: string;
  state: string;
  winner: number;
  reason: string;
  turns: number;
  humanOutcome: HumanOutcome;
  valid: boolean;
  invalidReason?: string;
  moves: TurnLog[];
};

export function classifyHumanOutcome(humanSide: Side, state: string, winner: number, reason: string): HumanOutcome {
  const humanIndex = humanSide === "A" ? 0 : 1;
  const aiIndex = humanSide === "A" ? 1 : 0;
  const isForfeitReason = reason === "forfeitA" || reason === "forfeitB" || reason === "timeout";
  if (state === "refunded") {
    return reason === "draw" ? "draw" : "aborted";
  }
  if (winner === 2) return "draw";
  if (winner === humanIndex) return isForfeitReason ? "ai_forfeit" : "win";
  if (winner === aiIndex) return isForfeitReason ? "human_forfeit" : "loss";
  return "aborted";
}

export function nextHumanSide(history: ManualMatchRecord[]): Side {
  return history.length % 2 === 0 ? "A" : "B";
}

export function loadHistory(filePath: string): ManualMatchRecord[] {
  if (!existsSync(filePath)) return [];
  return JSON.parse(readFileSync(filePath, "utf8")) as ManualMatchRecord[];
}

export function saveMatchRecord(filePath: string, record: ManualMatchRecord): ManualMatchRecord[] {
  const history = loadHistory(filePath).filter((m) => m.match !== record.match);
  history.push(record);
  mkdirSync(resolve(filePath, ".."), { recursive: true });
  const tmp = `${filePath}.tmp`;
  writeFileSync(tmp, JSON.stringify(history, null, 2), { mode: 0o600 });
  renameSync(tmp, filePath);
  return history;
}

export function compareWithChain(
  saved: Pick<ManualMatchRecord, "state" | "winner" | "reason" | "turns">,
  chain: { state: string; winner: number; reason: string; turns: number }
): { matches: boolean; diffs: string[] } {
  const diffs: string[] = [];
  for (const key of ["state", "winner", "reason", "turns"] as const) {
    if (saved[key] !== chain[key]) diffs.push(`${key}: saved=${saved[key]} chain=${chain[key]}`);
  }
  return { matches: diffs.length === 0, diffs };
}

export type ExperimentReport = {
  totalRecorded: number;
  validCount: number;
  invalidExcluded: number;
  targetValid: number;
  ready: boolean;
  humanWins: number;
  humanLosses: number;
  draws: number;
  forfeits: number;
  humanForfeits: number;
  aiForfeits: number;
  averageTurns: number;
};

export function summarizeReport(history: ManualMatchRecord[], targetValid = 20): ExperimentReport {
  const valid = history.filter((m) => m.valid);
  const sample = valid.slice(0, targetValid);
  const invalidExcluded = history.length - valid.length;
  let humanWins = 0, humanLosses = 0, draws = 0, humanForfeits = 0, aiForfeits = 0, totalTurns = 0;
  for (const m of sample) {
    totalTurns += m.turns;
    if (m.humanOutcome === "win") humanWins++;
    else if (m.humanOutcome === "loss") humanLosses++;
    else if (m.humanOutcome === "draw") draws++;
    else if (m.humanOutcome === "human_forfeit") { humanForfeits++; humanLosses++; }
    else if (m.humanOutcome === "ai_forfeit") { aiForfeits++; humanWins++; }
  }
  return {
    totalRecorded: history.length,
    validCount: valid.length,
    invalidExcluded,
    targetValid,
    ready: valid.length >= targetValid,
    humanWins,
    humanLosses,
    draws,
    forfeits: humanForfeits + aiForfeits,
    humanForfeits,
    aiForfeits,
    averageTurns: sample.length > 0 ? Number((totalTurns / sample.length).toFixed(2)) : 0,
  };
}

export function formatReport(report: ExperimentReport): string {
  const header = report.ready
    ? `=== 20-MATCH HUMAN vs AI REPORT (${report.targetValid} valid matches) ===`
    : `=== HUMAN vs AI PROGRESS (${report.validCount}/${report.targetValid} valid matches) ===`;
  return [
    header,
    `  Human wins:    ${report.humanWins} (including ${report.aiForfeits} AI forfeit(s))`,
    `  Human losses:  ${report.humanLosses} (including ${report.humanForfeits} human forfeit(s))`,
    `  Draws:         ${report.draws}`,
    `  Total forfeits:${report.forfeits}`,
    `  Average turns: ${report.averageTurns}`,
    `  Invalid excluded: ${report.invalidExcluded} (AI model call failures excluded from report)`,
  ].join("\n");
}
