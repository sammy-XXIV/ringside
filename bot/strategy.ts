import { ACTION, Game, isLegal, Side } from "../sdk/rules";

export type BotView = { game: Game; side: Side };
const distance = (a: {x: number; y: number}, b: {x: number; y: number}) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function lineShot(game: Game, side: Side): number | null {
  const own = side === "A" ? game.a : game.b;
  const enemy = side === "A" ? game.b : game.a;
  if (own.shots === 0) return null;
  const dx = enemy.position.x - own.position.x, dy = enemy.position.y - own.position.y;
  if (dx !== 0 && dy !== 0) return null;
  const direction = dx > 0 ? ACTION.SHOOT_RIGHT : dx < 0 ? ACTION.SHOOT_LEFT : dy > 0 ? ACTION.SHOOT_DOWN : ACTION.SHOOT_UP;
  const stepX = Math.sign(dx), stepY = Math.sign(dy);
  for (let x = own.position.x + stepX, y = own.position.y + stepY; x !== enemy.position.x || y !== enemy.position.y; x += stepX, y += stepY) {
    if (x === 3 && (y === 1 || y === 5)) return null;
  }
  return direction;
}

/** Replace this function to make your own agent. It sees only settled public state. */
export function chooseAction({ game, side }: BotView): number {
  const own = side === "A" ? game.a : game.b;
  const enemy = side === "A" ? game.b : game.a;
  if (distance(own.position, enemy.position) === 1) {
    if (enemy.position.x > own.position.x) return ACTION.STRIKE_RIGHT;
    if (enemy.position.x < own.position.x) return ACTION.STRIKE_LEFT;
    if (enemy.position.y > own.position.y) return ACTION.STRIKE_DOWN;
    return ACTION.STRIKE_UP;
  }
  const shot = lineShot(game, side);
  if (shot !== null) return shot;
  const target = game.packAvailable && own.health <= 70 ? { x: 3, y: 3 } : enemy.position;
  const moves = [ACTION.MOVE_UP, ACTION.MOVE_DOWN, ACTION.MOVE_LEFT, ACTION.MOVE_RIGHT].filter((code) => isLegal(game, side, code));
  const after = (code: number) => ({ x: own.position.x + (code === 3 ? 1 : code === 2 ? -1 : 0), y: own.position.y + (code === 1 ? 1 : code === 0 ? -1 : 0) });
  moves.sort((a, b) => distance(after(a), target) - distance(after(b), target) || (side === "A" ? a - b : b - a));
  return moves[0] ?? ACTION.BLOCK;
}
