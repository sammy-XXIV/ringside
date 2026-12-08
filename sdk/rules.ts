/** Preview/replay mirror. The on-chain Rust engine remains authoritative. */
export type Side = "A" | "B";
export type Outcome = Side | "Draw" | "Aborted" | null;
export type Position = { x: number; y: number };
export type Fighter = { position: Position; health: number; shots: number };
export type Game = { a: Fighter; b: Fighter; packAvailable: boolean; turn: number; outcome: Outcome };

export const ACTION = {
  MOVE_UP: 0, MOVE_DOWN: 1, MOVE_LEFT: 2, MOVE_RIGHT: 3,
  STRIKE_UP: 4, STRIKE_DOWN: 5, STRIKE_LEFT: 6, STRIKE_RIGHT: 7,
  SHOOT_UP: 8, SHOOT_DOWN: 9, SHOOT_LEFT: 10, SHOOT_RIGHT: 11,
  BLOCK: 12,
} as const;

export function initialGame(): Game {
  return {
    a: { position: { x: 1, y: 3 }, health: 100, shots: 3 },
    b: { position: { x: 5, y: 3 }, health: 100, shots: 3 },
    packAvailable: true, turn: 0, outcome: null,
  };
}

function step(p: Position, direction: number): Position | null {
  const next = [
    { x: p.x, y: p.y - 1 }, { x: p.x, y: p.y + 1 },
    { x: p.x - 1, y: p.y }, { x: p.x + 1, y: p.y },
  ][direction];
  return next && next.x >= 0 && next.x < 7 && next.y >= 0 && next.y < 7 ? next : null;
}

function same(a: Position, b: Position) { return a.x === b.x && a.y === b.y; }
function wall(p: Position) { return p.x === 3 && (p.y === 1 || p.y === 5); }
function copy(game: Game): Game { return { ...game, a: { ...game.a, position: { ...game.a.position } }, b: { ...game.b, position: { ...game.b.position } } }; }

export function isLegal(game: Game, side: Side, action: number): boolean {
  const fighter = side === "A" ? game.a : game.b;
  if (action >= 0 && action <= 3) {
    const target = step(fighter.position, action);
    return target !== null && !wall(target);
  }
  if (action >= 4 && action <= 7) return true;
  if (action >= 8 && action <= 11) return fighter.shots > 0;
  return action === 12;
}

function attackDamage(attacker: Position, target: Position, action: number): number {
  if (action >= 4 && action <= 7) {
    const adjacent = step(attacker, action - 4);
    return adjacent && same(adjacent, target) ? 20 : 0;
  }
  if (action >= 8 && action <= 11) {
    let square = attacker;
    while (true) {
      const next = step(square, action - 8);
      if (!next || wall(next)) return 0;
      if (same(next, target)) return 10;
      square = next;
    }
  }
  return 0;
}

/** null action means missed deadline; codes above 12 are illegal reveals. */
export function resolveTurn(input: Game, actionA: number | null, actionB: number | null): Game {
  if (input.outcome !== null || input.turn >= 15) throw new Error("GameFinished");
  const game = copy(input);
  const aMissed = actionA === null, bMissed = actionB === null;
  const aInvalid = actionA !== null && !isLegal(input, "A", actionA);
  const bInvalid = actionB !== null && !isLegal(input, "B", actionB);
  if (aMissed || bMissed || aInvalid || bInvalid) {
    game.turn++;
    if (aMissed && bMissed) game.outcome = "Aborted";
    else if ((aInvalid && bInvalid) || (aMissed && bInvalid) || (bMissed && aInvalid)) game.outcome = "Draw";
    else game.outcome = aMissed || aInvalid ? "B" : "A";
    return game;
  }
  const a = actionA!, b = actionB!;
  const oldA = game.a.position, oldB = game.b.position;
  const targetA = a <= 3 ? step(oldA, a)! : oldA;
  const targetB = b <= 3 ? step(oldB, b)! : oldB;
  if (!same(targetA, targetB) && !(same(targetA, oldB) && same(targetB, oldA))) {
    game.a.position = targetA;
    game.b.position = targetB;
  }
  if (game.packAvailable && same(game.a.position, { x: 3, y: 3 })) {
    game.a.health = Math.min(100, game.a.health + 20);
    game.packAvailable = false;
  } else if (game.packAvailable && same(game.b.position, { x: 3, y: 3 })) {
    game.b.health = Math.min(100, game.b.health + 20);
    game.packAvailable = false;
  }
  const toB = attackDamage(game.a.position, game.b.position, a);
  const toA = attackDamage(game.b.position, game.a.position, b);
  if (a >= 8 && a <= 11) game.a.shots--;
  if (b >= 8 && b <= 11) game.b.shots--;
  game.a.health = Math.max(0, game.a.health - (a === 12 ? Math.floor(toA / 2) : toA));
  game.b.health = Math.max(0, game.b.health - (b === 12 ? Math.floor(toB / 2) : toB));
  game.turn++;
  if (game.a.health === 0 && game.b.health === 0) game.outcome = "Draw";
  else if (game.a.health === 0) game.outcome = "B";
  else if (game.b.health === 0) game.outcome = "A";
  else if (game.turn === 15) game.outcome = game.a.health > game.b.health ? "A" : game.b.health > game.a.health ? "B" : "Draw";
  return game;
}

export function fromChain(state: any, winner = 255): Game {
  return {
    a: { position: { x: state.aX, y: state.aY }, health: state.aHealth, shots: state.aShots },
    b: { position: { x: state.bX, y: state.bY }, health: state.bHealth, shots: state.bShots },
    packAvailable: state.packAvailable, turn: state.turn,
    outcome: winner === 0 ? "A" : winner === 1 ? "B" : winner === 2 ? "Draw" : null,
  };
}
