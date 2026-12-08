"use client";

import React from "react";
import { actionLabel, GameSnapshot, TurnEventRecord } from "@/lib/ringside";

const CELL = 70;
const SIZE = CELL * 7; // 490
const DIRS: [number, number][] = [
  [0, -1], // up
  [0, 1],  // down
  [-1, 0], // left
  [1, 0],  // right
];

function isWall(x: number, y: number): boolean {
  return x === 3 && (y === 1 || y === 5);
}

function center(x: number, y: number): [number, number] {
  return [x * CELL + CELL / 2, y * CELL + CELL / 2];
}

function rayEnd(ax: number, ay: number, tx: number, ty: number, dirIdx: number): [number, number] {
  const [dx, dy] = DIRS[dirIdx];
  let cx = ax;
  let cy = ay;
  while (true) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx < 0 || nx > 6 || ny < 0 || ny > 6) {
      return [cx * CELL + CELL / 2 + dx * (CELL / 2 - 4), cy * CELL + CELL / 2 + dy * (CELL / 2 - 4)];
    }
    if (isWall(nx, ny)) {
      return [nx * CELL + CELL / 2 - dx * (CELL / 2 - 4), ny * CELL + CELL / 2 - dy * (CELL / 2 - 4)];
    }
    if (nx === tx && ny === ty) {
      return center(nx, ny);
    }
    cx = nx;
    cy = ny;
  }
}

function RobotA() {
  return (
    <g aria-label="Robot A">
      {/* Glow aura */}
      <circle cx={35} cy={35} r={24} fill="rgba(158,245,237,0.12)" />
      {/* Angular tactical chassis */}
      <polygon points="35,12 52,24 48,50 22,50 18,24" fill="#0d2b33" stroke="#9ef5ed" strokeWidth={2} />
      {/* Shoulder guards */}
      <rect x={12} y={24} width={7} height={16} rx={2} fill="#14444e" stroke="#9ef5ed" strokeWidth={1.4} />
      <rect x={51} y={24} width={7} height={16} rx={2} fill="#14444e" stroke="#9ef5ed" strokeWidth={1.4} />
      {/* Visor slit */}
      <rect x={24} y={23} width={22} height={6} rx={2} fill="#9ef5ed" />
      {/* Energy core */}
      <polygon points="35,34 40,39 35,44 30,39" fill="#3ac8d6" />
      {/* Side tag */}
      <text x={35} y={60} textAnchor="middle" fill="#9ef5ed" fontSize={9} fontFamily="'IBM Plex Mono', monospace" fontWeight={700}>
        A
      </text>
    </g>
  );
}

function RobotB() {
  return (
    <g aria-label="Robot B">
      {/* Glow aura */}
      <circle cx={35} cy={35} r={24} fill="rgba(228,166,121,0.13)" />
      {/* Heavy hex chassis */}
      <polygon points="24,14 46,14 54,28 48,50 22,50 16,28" fill="#2e1c12" stroke="#e4a679" strokeWidth={2} />
      {/* Twin crests */}
      <polygon points="18,16 25,11 26,18" fill="#e4a679" />
      <polygon points="52,16 45,11 44,18" fill="#e4a679" />
      {/* Dual optic eyes */}
      <rect x={23} y={24} width={9} height={5} rx={1.5} fill="#f6c79c" />
      <rect x={38} y={24} width={9} height={5} rx={1.5} fill="#f6c79c" />
      {/* Chest vent */}
      <line x1={26} y1={38} x2={44} y2={38} stroke="#e4a679" strokeWidth={2} />
      <line x1={29} y1={43} x2={41} y2={43} stroke="#e4a679" strokeWidth={1.5} />
      {/* Side tag */}
      <text x={35} y={60} textAnchor="middle" fill="#e4a679" fontSize={9} fontFamily="'IBM Plex Mono', monospace" fontWeight={700}>
        B
      </text>
    </g>
  );
}

export function ArenaBoard({
  game,
  prevGame,
  event,
  winner,
  labelA = "AGENT A",
  labelB = "AGENT B",
}: {
  game: GameSnapshot;
  prevGame?: GameSnapshot | null;
  event?: TurnEventRecord | null;
  winner?: number;
  labelA?: string;
  labelB?: string;
}) {
  const dmgA = prevGame ? Math.max(0, prevGame.aHealth - game.aHealth) : 0;
  const dmgB = prevGame ? Math.max(0, prevGame.bHealth - game.bHealth) : 0;
  const healA = prevGame ? Math.max(0, game.aHealth - prevGame.aHealth) : 0;
  const healB = prevGame ? Math.max(0, game.bHealth - prevGame.bHealth) : 0;

  const renderActionOverlay = (
    action: number | undefined,
    ax: number,
    ay: number,
    tx: number,
    ty: number,
    color: string,
    keyPrefix: string
  ) => {
    if (action === undefined || action === 255) return null;
    // BLOCK (12)
    if (action === 12) {
      const [cx, cy] = center(ax, ay);
      return (
        <g key={`${keyPrefix}-block`} className="fx-fade">
          <polygon
            points={`${cx},${cy - 28} ${cx + 25},${cy - 14} ${cx + 25},${cy + 14} ${cx},${cy + 28} ${cx - 25},${cy + 14} ${cx - 25},${cy - 14}`}
            fill="none"
            stroke={color}
            strokeWidth={2.5}
            strokeDasharray="6 3"
          />
        </g>
      );
    }
    // STRIKE (4..7)
    if (action >= 4 && action <= 7) {
      const [dx, dy] = DIRS[action - 4];
      const sx = ax + dx;
      const sy = ay + dy;
      if (sx < 0 || sx > 6 || sy < 0 || sy > 6) return null;
      const [cx, cy] = center(sx, sy);
      return (
        <g key={`${keyPrefix}-strike`} className="fx-fade">
          <circle cx={cx} cy={cy} r={22} fill="none" stroke={color} strokeWidth={2} strokeDasharray="10 6" opacity={0.8} />
          <path d={`M ${cx - 16} ${cy - 14} Q ${cx + 4} ${cy} ${cx + 16} ${cy + 14}`} stroke={color} strokeWidth={3.5} fill="none" strokeLinecap="round" />
          <path d={`M ${cx + 14} ${cy - 14} Q ${cx} ${cy + 2} ${cx - 14} ${cy + 14}`} stroke="#ffffff" strokeWidth={1.6} fill="none" strokeLinecap="round" opacity={0.85} />
        </g>
      );
    }
    // SHOOT (8..11)
    if (action >= 8 && action <= 11) {
      const [x1, y1] = center(ax, ay);
      const [x2, y2] = rayEnd(ax, ay, tx, ty, action - 8);
      return (
        <g key={`${keyPrefix}-shoot`} className="fx-beam">
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={7} strokeLinecap="round" opacity={0.28} />
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={x2} cy={y2} r={6} fill={color} opacity={0.9} />
        </g>
      );
    }
    return null;
  };

  const winnerBanner =
    winner === 0
      ? { text: `${labelA} WINS`, color: "#9ef5ed" }
      : winner === 1
      ? { text: `${labelB} WINS`, color: "#e4a679" }
      : winner === 2
      ? { text: "MATCH DRAW", color: "#c5d6da" }
      : null;

  return (
    <div>
      {/* Fighter HUD bars */}
      <div className="fighter-hud">
        <div style={{ border: "1px solid rgba(158,245,237,.35)", padding: 14, background: "#09131a" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong style={{ color: "var(--cyan)", fontFamily: "'Bebas Neue', sans-serif", fontSize: 24 }}>{labelA}</strong>
            <span className="mono" style={{ fontSize: 12 }}>
              HP {game.aHealth}/100 · SHOTS {game.aShots}/3
            </span>
          </div>
          <div className="hp-bar">
            <div className="hp-fill-a" style={{ width: `${Math.max(0, Math.min(100, game.aHealth))}%` }} />
          </div>
          {event && (
            <div className="mono" style={{ fontSize: 11, color: "var(--cyan)", marginTop: 6 }}>
              TURN {event.turn}: {actionLabel(event.actionA)}
            </div>
          )}
        </div>
        <div style={{ border: "1px solid rgba(228,166,121,.35)", padding: 14, background: "#14100d" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong style={{ color: "var(--orange)", fontFamily: "'Bebas Neue', sans-serif", fontSize: 24 }}>{labelB}</strong>
            <span className="mono" style={{ fontSize: 12 }}>
              HP {game.bHealth}/100 · SHOTS {game.bShots}/3
            </span>
          </div>
          <div className="hp-bar">
            <div className="hp-fill-b" style={{ width: `${Math.max(0, Math.min(100, game.bHealth))}%` }} />
          </div>
          {event && (
            <div className="mono" style={{ fontSize: 11, color: "var(--orange)", marginTop: 6 }}>
              TURN {event.turn}: {actionLabel(event.actionB)}
            </div>
          )}
        </div>
      </div>

      {/* Original Tactical SVG Arena */}
      <div style={{ maxWidth: 490, margin: "0 auto", position: "relative" }}>
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          width="100%"
          role="img"
          aria-label={`Ringside 7 by 7 arena turn ${game.turn}`}
          style={{ display: "block", background: "#070d13", border: "1px solid #2b424c" }}
        >
          <defs>
            <pattern id="wallHatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="10" height="10" fill="#131e26" />
              <line x1="0" y1="0" x2="0" y2="10" stroke="#283d48" strokeWidth="4" />
            </pattern>
          </defs>

          {/* 7x7 Grid Cells */}
          {Array.from({ length: 7 }, (_, y) =>
            Array.from({ length: 7 }, (_, x) => {
              const gx = x * CELL;
              const gy = y * CELL;
              const wall = isWall(x, y);
              return (
                <g key={`${x}-${y}`}>
                  <rect
                    x={gx + 2}
                    y={gy + 2}
                    width={CELL - 4}
                    height={CELL - 4}
                    fill={wall ? "url(#wallHatch)" : "#0a1118"}
                    stroke={wall ? "#486370" : "#1e2d36"}
                    strokeWidth={wall ? 1.5 : 1}
                  />
                  {wall ? (
                    <>
                      <rect x={gx + 10} y={gy + 10} width={CELL - 20} height={CELL - 20} fill="none" stroke="#5c7b88" strokeWidth={1} strokeDasharray="3 3" />
                      <text x={gx + CELL / 2} y={gy + CELL / 2 + 4} textAnchor="middle" fill="#7c98a5" fontSize={12} fontFamily="'IBM Plex Mono', monospace">
                        WALL
                      </text>
                    </>
                  ) : (
                    <text x={gx + CELL - 6} y={gy + CELL - 6} textAnchor="end" fill="#3f5560" fontSize={9} fontFamily="'IBM Plex Mono', monospace">
                      {x},{y}
                    </text>
                  )}
                </g>
              );
            })
          )}

          {/* Health Pack at (3,3) */}
          {game.packAvailable && (
            <g transform={`translate(${3 * CELL}, ${3 * CELL})`} aria-label="Health pack">
              <circle cx={35} cy={35} r={20} fill="rgba(110,231,183,0.12)" stroke="#6ee7b7" strokeWidth={1.2} strokeDasharray="4 3" />
              <rect x={31} y={23} width={8} height={24} rx={1.5} fill="#6ee7b7" />
              <rect x={23} y={31} width={24} height={8} rx={1.5} fill="#6ee7b7" />
            </g>
          )}

          {/* Action Overlays from Confirmed Chain Events */}
          {event && (
            <g key={`fx-turn-${event.turn}`}>
              {renderActionOverlay(event.actionA, game.aX, game.aY, game.bX, game.bY, "#9ef5ed", "a")}
              {renderActionOverlay(event.actionB, game.bX, game.bY, game.aX, game.aY, "#e4a679", "b")}
            </g>
          )}

          {/* Robot A (smooth transform slide) */}
          <g className="robot-sprite" style={{ transform: `translate(${game.aX * CELL}px, ${game.aY * CELL}px)` }}>
            <RobotA />
            {dmgA > 0 && (
              <g key={`dmg-a-${game.turn}`} className="fx-pop">
                <circle cx={35} cy={35} r={26} fill="none" stroke="#f87171" strokeWidth={2.5} />
                <text x={35} y={14} textAnchor="middle" fill="#fca5a5" fontSize={14} fontFamily="'IBM Plex Mono', monospace" fontWeight={700}>
                  -{dmgA}
                </text>
              </g>
            )}
            {healA > 0 && (
              <g key={`heal-a-${game.turn}`} className="fx-pop">
                <text x={35} y={14} textAnchor="middle" fill="#6ee7b7" fontSize={14} fontFamily="'IBM Plex Mono', monospace" fontWeight={700}>
                  +{healA}
                </text>
              </g>
            )}
          </g>

          {/* Robot B (smooth transform slide) */}
          <g className="robot-sprite" style={{ transform: `translate(${game.bX * CELL}px, ${game.bY * CELL}px)` }}>
            <RobotB />
            {dmgB > 0 && (
              <g key={`dmg-b-${game.turn}`} className="fx-pop">
                <circle cx={35} cy={35} r={26} fill="none" stroke="#f87171" strokeWidth={2.5} />
                <text x={35} y={14} textAnchor="middle" fill="#fca5a5" fontSize={14} fontFamily="'IBM Plex Mono', monospace" fontWeight={700}>
                  -{dmgB}
                </text>
              </g>
            )}
            {healB > 0 && (
              <g key={`heal-b-${game.turn}`} className="fx-pop">
                <text x={35} y={14} textAnchor="middle" fill="#6ee7b7" fontSize={14} fontFamily="'IBM Plex Mono', monospace" fontWeight={700}>
                  +{healB}
                </text>
              </g>
            )}
          </g>

          {/* Winner Banner */}
          {winnerBanner && (
            <g className="fx-fade">
              <rect x={85} y={214} width={320} height={62} fill="rgba(7,11,16,0.9)" stroke={winnerBanner.color} strokeWidth={2} />
              <text
                x={245}
                y={254}
                textAnchor="middle"
                fill={winnerBanner.color}
                fontSize={30}
                fontFamily="'Bebas Neue', sans-serif"
                letterSpacing="2"
              >
                {winnerBanner.text}
              </text>
            </g>
          )}
        </svg>
      </div>

      <div className="mono" style={{ display: "flex", justifyContent: "center", gap: 18, fontSize: 11, color: "var(--muted)", flexWrap: "wrap", marginTop: 12 }}>
        <span>A = ({game.aX},{game.aY})</span>
        <span>B = ({game.bX},{game.bY})</span>
        <span>WALLS = (3,1),(3,5)</span>
        <span>PACK = {game.packAvailable ? "AVAILABLE" : "USED"}</span>
        <span>TURN {game.turn}/15</span>
      </div>
    </div>
  );
}
