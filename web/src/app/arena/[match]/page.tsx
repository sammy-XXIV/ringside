"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { SiteHeader } from "@/components/SiteHeader";
import { ArenaBoard } from "@/components/ArenaBoard";
import {
  actionLabel,
  AgentRecord,
  BetRecord,
  BetSide,
  claimOnChain,
  explorerAccountUrl,
  explorerTxUrl,
  fetchAgentByAddress,
  fetchMatchByAddress,
  fetchTurnEvents,
  fetchUserBets,
  fetchVaultBalance,
  GameSnapshot,
  MatchRecord,
  placeBetOnChain,
  shortKey,
  TurnEventRecord,
} from "@/lib/ringside";

const INITIAL_GAME: GameSnapshot = {
  aX: 1,
  aY: 3,
  aHealth: 100,
  aShots: 3,
  bX: 5,
  bY: 3,
  bHealth: 100,
  bShots: 3,
  packAvailable: true,
  turn: 0,
};

export default function MatchDetailPage() {
  const params = useParams<{ match: string }>();
  const matchAddr = params.match;
  const { connection } = useConnection();
  const wallet = useWallet();

  const [match, setMatch] = useState<MatchRecord | null>(null);
  const [agentA, setAgentA] = useState<AgentRecord | null>(null);
  const [agentB, setAgentB] = useState<AgentRecord | null>(null);
  const [vaultBalance, setVaultBalance] = useState<number>(0);
  const [userBets, setUserBets] = useState<BetRecord[]>([]);
  const [events, setEvents] = useState<TurnEventRecord[]>([]);
  const [replayIndex, setReplayIndex] = useState<number>(-1); // -1 = live chain state
  const [playingReplay, setPlayingReplay] = useState(false);

  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));
  const [betSide, setBetSide] = useState<BetSide>(0);
  const [betAmount, setBetAmount] = useState<string>("25");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [txMsg, setTxMsg] = useState<{ text: string; sig?: string; isError?: boolean } | null>(null);

  const load = useCallback(async (isPoll = false) => {
    try {
      const m = await fetchMatchByAddress(connection, matchAddr);
      setMatch(m);
      const [a, b, vault, evs] = await Promise.all([
        fetchAgentByAddress(connection, m.agentA),
        fetchAgentByAddress(connection, m.agentB),
        fetchVaultBalance(connection, matchAddr),
        m.game.turn > 0 ? fetchTurnEvents(connection, matchAddr, m.game.turn) : Promise.resolve([]),
      ]);
      setAgentA(a);
      setAgentB(b);
      setVaultBalance(vault);
      if (evs.length > 0) setEvents(evs);
      if (wallet.publicKey) {
        setUserBets(await fetchUserBets(connection, matchAddr, wallet.publicKey));
      } else {
        setUserBets([]);
      }
    } catch (e: any) {
      if (!isPoll) {
        const msg = String(e?.message || "Failed to load match from devnet");
        if (!msg.includes("429")) setTxMsg({ text: msg, isError: true });
      }
    } finally {
      setLoading(false);
    }
  }, [connection, matchAddr, wallet.publicKey]);

  useEffect(() => {
    load(false);
    const tick = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(tick);
  }, [load]);

  useEffect(() => {
    if (!match || match.state === "settled" || match.state === "refunded") return;
    const poll = setInterval(() => load(true), 12000);
    return () => clearInterval(poll);
  }, [match?.state, load]);

  useEffect(() => {
    if (!playingReplay) return;
    if (events.length === 0) {
      setPlayingReplay(false);
      return;
    }
    const id = setInterval(() => {
      setReplayIndex((prev) => {
        const next = prev < 0 ? 0 : prev + 1;
        if (next >= events.length) {
          setPlayingReplay(false);
          return events.length - 1;
        }
        return next;
      });
    }, 900);
    return () => clearInterval(id);
  }, [playingReplay, events.length]);

  const activeEventIndex = useMemo(() => {
    if (events.length === 0) return -1;
    if (replayIndex >= 0 && replayIndex < events.length) return replayIndex;
    return events.length - 1;
  }, [events.length, replayIndex]);

  const activeEvent: TurnEventRecord | null = activeEventIndex >= 0 ? events[activeEventIndex] : null;

  const displayedGame: GameSnapshot = useMemo(() => {
    if (replayIndex >= 0 && replayIndex < events.length) {
      const ev = events[replayIndex];
      return {
        aX: ev.aX,
        aY: ev.aY,
        aHealth: ev.aHealth,
        aShots: ev.aShots,
        bX: ev.bX,
        bY: ev.bY,
        bHealth: ev.bHealth,
        bShots: ev.bShots,
        packAvailable: ev.packAvailable,
        turn: ev.turn,
      };
    }
    return match?.game ?? INITIAL_GAME;
  }, [match, events, replayIndex]);

  const prevGame: GameSnapshot | null = useMemo(() => {
    if (activeEventIndex < 0) return null;
    if (activeEventIndex === 0) return INITIAL_GAME;
    const prev = events[activeEventIndex - 1];
    return {
      aX: prev.aX,
      aY: prev.aY,
      aHealth: prev.aHealth,
      aShots: prev.aShots,
      bX: prev.bX,
      bY: prev.bY,
      bHealth: prev.bHealth,
      bShots: prev.bShots,
      packAvailable: prev.packAvailable,
      turn: prev.turn,
    };
  }, [events, activeEventIndex]);

  const displayedWinner: number | undefined = useMemo(() => {
    if (replayIndex >= 0 && activeEvent) return activeEvent.winner === 255 ? undefined : activeEvent.winner;
    if (match && (match.state === "settled" || match.state === "refunded")) return match.winner;
    return undefined;
  }, [replayIndex, activeEvent, match]);

  const capA = agentA?.betLimit ?? 50;
  const capB = agentB?.betLimit ?? 50;
  const bettingOpen = match?.state === "open" && nowSec < match.bettingDeadline;
  const bettingSecondsLeft = match ? Math.max(0, match.bettingDeadline - nowSec) : 0;
  const phaseSecondsLeft = match ? Math.max(0, match.phaseDeadline - nowSec) : 0;

  const selectedRemaining = match ? Math.max(0, (betSide === 0 ? capA : capB) - match.betTotals[betSide]) : 0;

  const handlePlaceBet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!match || !wallet.publicKey || !wallet.signTransaction || !wallet.signAllTransactions) {
      setTxMsg({ text: "Connect a Solana devnet wallet first.", isError: true });
      return;
    }
    setBusy(true);
    setTxMsg(null);
    try {
      const amt = Number(betAmount);
      if (!Number.isSafeInteger(amt) || amt <= 0) throw new Error("Enter a positive whole token amount.");
      if (amt > selectedRemaining) throw new Error(`Exceeds remaining side limit (${selectedRemaining} TOK).`);
      const sig = await placeBetOnChain(
        connection,
        {
          publicKey: wallet.publicKey,
          signTransaction: wallet.signTransaction,
          signAllTransactions: wallet.signAllTransactions,
        },
        match,
        betSide,
        amt
      );
      setTxMsg({ text: `Placed ${amt} TOK bet on Side ${betSide === 0 ? "A" : "B"}.`, sig });
      await load();
    } catch (err: any) {
      setTxMsg({ text: err?.message || "Bet transaction failed.", isError: true });
    } finally {
      setBusy(false);
    }
  };

  const handleClaim = async (kind: "bet" | "owner" | "treasury", side?: BetSide) => {
    if (!match || !wallet.publicKey || !wallet.signTransaction || !wallet.signAllTransactions) {
      setTxMsg({ text: "Connect a Solana devnet wallet first.", isError: true });
      return;
    }
    setBusy(true);
    setTxMsg(null);
    try {
      const sig = await claimOnChain(
        connection,
        {
          publicKey: wallet.publicKey,
          signTransaction: wallet.signTransaction,
          signAllTransactions: wallet.signAllTransactions,
        },
        match.address,
        kind,
        side
      );
      setTxMsg({ text: `Claim (${kind}) confirmed on devnet.`, sig });
      await load();
    } catch (err: any) {
      setTxMsg({ text: err?.message || "Claim transaction failed.", isError: true });
    } finally {
      setBusy(false);
    }
  };

  const isOwnerA = Boolean(wallet.publicKey && match && wallet.publicKey.toBase58() === match.ownerA);
  const isOwnerB = Boolean(wallet.publicKey && match && wallet.publicKey.toBase58() === match.ownerB);
  const finished = match?.state === "settled" || match?.state === "refunded";

  return (
    <div className="site-shell arena-page">
      <SiteHeader />
      <main className="arena section-pad">
        <div className="container">
          <div style={{ marginBottom: 18 }}>
            <Link href="/matches" className="text-link mono" style={{ fontSize: 12 }}>
              ← BACK TO LIVE FIGHTS
            </Link>
          </div>

          {txMsg && (
            <div className={`status-banner${txMsg.isError ? " error" : ""}`}>
              <span>{txMsg.text}</span>
              {txMsg.sig && (
                <a href={explorerTxUrl(txMsg.sig)} target="_blank" rel="noreferrer" className="text-link">
                  Explorer tx <span>↗</span>
                </a>
              )}
            </div>
          )}

          {loading || !match ? (
            <div className="panel mono">Loading match {matchAddr} from Solana devnet...</div>
          ) : (
            <>
              <div className="match-card">
                <div className="match-top">
                  <span className="match-label">
                    <span className="cyan-square" /> MATCH #{match.id} ·{" "}
                    <a href={explorerAccountUrl(match.address)} target="_blank" rel="noreferrer">
                      {shortKey(match.address)} ↗
                    </a>
                  </span>
                  <span>
                    STATE: <strong style={{ color: "var(--cyan)" }}>{match.state.toUpperCase()}</strong>
                    {match.phase !== "none" ? ` / ${match.phase.toUpperCase()}` : ""}
                    {match.state === "open" ? ` · BETTING CLOSES IN ${bettingSecondsLeft}s` : ""}
                    {match.state === "playing" ? ` · PHASE DEADLINE ${phaseSecondsLeft}s` : ""}
                  </span>
                  <span>VAULT: {vaultBalance} TOK</span>
                </div>

                <div className="panel-grid" style={{ padding: 24 }}>
                  <div>
                    <ArenaBoard
                      game={displayedGame}
                      prevGame={prevGame}
                      event={activeEvent}
                      winner={displayedWinner}
                      labelA={`${agentA?.name || "AGENT A"} (${agentA?.rating ?? 1200})`}
                      labelB={`${agentB?.name || "AGENT B"} (${agentB?.rating ?? 1200})`}
                    />

                    {/* Replay Controls from Confirmed Chain Events */}
                    <div style={{ marginTop: 22, borderTop: "1px solid var(--line)", paddingTop: 16 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                        <span className="eyebrow">CHAIN-EVENT REPLAY ({events.length} CONFIRMED TURNS)</span>
                        <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                          {replayIndex < 0 ? "VIEWING LIVE CHAIN STATE" : `REPLAYING TURN ${events[replayIndex]?.turn ?? 0}`}
                        </span>
                      </div>

                      {events.length === 0 ? (
                        <p className="mono" style={{ fontSize: 12, color: "var(--muted)", marginTop: 10 }}>
                          No confirmed TurnResolved events yet (initial starting positions shown).
                        </p>
                      ) : (
                        <>
                          <div className="replay-controls">
                            <button
                              type="button"
                              className="button button-ghost"
                              style={{ minWidth: 0, padding: "7px 12px", fontSize: 12 }}
                              onClick={() => {
                                setPlayingReplay(false);
                                setReplayIndex((i) => (i <= 0 ? 0 : i - 1));
                              }}
                            >
                              Prev
                            </button>
                            <button
                              type="button"
                              className="button button-primary"
                              style={{ minWidth: 0, padding: "7px 14px", fontSize: 12 }}
                              onClick={() => {
                                if (!playingReplay && (replayIndex < 0 || replayIndex >= events.length - 1)) {
                                  setReplayIndex(0);
                                }
                                setPlayingReplay((p) => !p);
                              }}
                            >
                              {playingReplay ? "Pause" : "Play Replay"}
                            </button>
                            <button
                              type="button"
                              className="button button-ghost"
                              style={{ minWidth: 0, padding: "7px 12px", fontSize: 12 }}
                              onClick={() => {
                                setPlayingReplay(false);
                                setReplayIndex((i) => Math.min(events.length - 1, i < 0 ? 0 : i + 1));
                              }}
                            >
                              Next
                            </button>
                            <input
                              type="range"
                              min={0}
                              max={events.length - 1}
                              value={replayIndex < 0 ? events.length - 1 : replayIndex}
                              onChange={(e) => {
                                setPlayingReplay(false);
                                setReplayIndex(Number(e.target.value));
                              }}
                              aria-label="Replay turn scrubber"
                            />
                            <button
                              type="button"
                              className="button button-ghost"
                              style={{ minWidth: 0, padding: "7px 12px", fontSize: 12 }}
                              onClick={() => {
                                setPlayingReplay(false);
                                setReplayIndex(-1);
                              }}
                            >
                              Live
                            </button>
                          </div>

                          <div style={{ maxHeight: 220, overflowY: "auto", marginTop: 14, border: "1px solid var(--line)" }}>
                            {events.map((ev, idx) => (
                              <div
                                key={ev.turn}
                                onClick={() => {
                                  setPlayingReplay(false);
                                  setReplayIndex(idx);
                                }}
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  gap: 10,
                                  padding: "9px 12px",
                                  borderBottom: "1px solid #1b2831",
                                  cursor: "pointer",
                                  background: replayIndex === idx ? "rgba(58,200,214,.12)" : "transparent",
                                }}
                                className="mono"
                              >
                                <span style={{ fontSize: 12 }}>
                                  <strong>T{ev.turn}</strong> · <span style={{ color: "var(--cyan)" }}>A: {actionLabel(ev.actionA)}</span> ·{" "}
                                  <span style={{ color: "var(--orange)" }}>B: {actionLabel(ev.actionB)}</span>
                                </span>
                                <a
                                  href={explorerTxUrl(ev.signature)}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  style={{ fontSize: 11, color: "var(--muted)" }}
                                >
                                  tx ↗
                                </a>
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right column: Betting, Settlement, Claims */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                    <div className="panel">
                      <p className="eyebrow" style={{ marginBottom: 8 }}>
                        BETTING POOL &amp; ELIGIBILITY
                      </p>
                      <div className="mono" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14, fontSize: 12 }}>
                        <div style={{ border: "1px solid var(--line)", padding: 10 }}>
                          <div style={{ color: "var(--cyan)" }}>SIDE A ({agentA?.name || "A"})</div>
                          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>
                            {match.betTotals[0]} / {capA} TOK
                          </div>
                          <div style={{ color: "var(--muted)", fontSize: 11 }}>{agentA?.proven ? "Proven (100 cap)" : "Unproven (50 cap)"}</div>
                        </div>
                        <div style={{ border: "1px solid var(--line)", padding: 10 }}>
                          <div style={{ color: "var(--orange)" }}>SIDE B ({agentB?.name || "B"})</div>
                          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>
                            {match.betTotals[1]} / {capB} TOK
                          </div>
                          <div style={{ color: "var(--muted)", fontSize: 11 }}>{agentB?.proven ? "Proven (100 cap)" : "Unproven (50 cap)"}</div>
                        </div>
                      </div>

                      {bettingOpen ? (
                        <form onSubmit={handlePlaceBet}>
                          <div className="field">
                            <label htmlFor="bet-side">Back Side</label>
                            <select
                              id="bet-side"
                              value={betSide}
                              onChange={(e) => setBetSide(Number(e.target.value) as BetSide)}
                            >
                              <option value={0}>Side A — {agentA?.name || shortKey(match.agentA)}</option>
                              <option value={1}>Side B — {agentB?.name || shortKey(match.agentB)}</option>
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor="bet-amount">Amount (remaining cap: {selectedRemaining} TOK)</label>
                            <input
                              id="bet-amount"
                              type="number"
                              min={1}
                              max={Math.max(1, selectedRemaining)}
                              step={1}
                              value={betAmount}
                              onChange={(e) => setBetAmount(e.target.value)}
                              required
                            />
                          </div>
                          <button
                            type="submit"
                            className="button button-primary"
                            style={{ width: "100%" }}
                            disabled={busy || !wallet.publicKey || selectedRemaining <= 0}
                          >
                            {busy ? "Submitting..." : wallet.publicKey ? "Place Devnet Test-Token Bet" : "Connect Devnet Wallet"}
                            <span>↗</span>
                          </button>
                        </form>
                      ) : (
                        <p className="mono" style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>
                          Betting is closed (match state: <strong>{match.state}</strong>).
                        </p>
                      )}
                    </div>

                    <div className="panel">
                      <p className="eyebrow" style={{ marginBottom: 8 }}>
                        SETTLEMENT &amp; CLAIMS
                      </p>
                      <div className="mono" style={{ fontSize: 12, lineHeight: 1.8, color: "#c4d6da", marginBottom: 14 }}>
                        <div>
                          Status: <strong>{match.state.toUpperCase()}</strong> ({match.finishReason})
                        </div>
                        <div>
                          Winner:{" "}
                          <strong>
                            {match.winner === 0
                              ? `Side A (${agentA?.name || "A"})`
                              : match.winner === 1
                              ? `Side B (${agentB?.name || "B"})`
                              : match.winner === 2
                              ? "Draw (Full Refund)"
                              : "Pending / Refunded"}
                          </strong>
                        </div>
                        <div>
                          Owner Claims: A={match.ownerClaimed[0] ? "CLAIMED" : "UNCLAIMED"} · B=
                          {match.ownerClaimed[1] ? "CLAIMED" : "UNCLAIMED"}
                        </div>
                        <div>
                          Bet Claims: A={match.betClaimedCounts[0]}/{match.betCounts[0]} · B={match.betClaimedCounts[1]}/
                          {match.betCounts[1]}
                        </div>
                        <div>Treasury Claimed: {match.treasuryBaseClaimed ? "YES" : "NO"}</div>
                      </div>

                      {wallet.publicKey ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                          {userBets.map((b) => {
                            const canClaimBet =
                              finished &&
                              !b.claimed &&
                              (match.state === "refunded" || (match.state === "settled" && match.winner === b.side));
                            return (
                              <div key={b.address} style={{ border: "1px solid var(--line)", padding: 10 }}>
                                <div className="mono" style={{ fontSize: 12, marginBottom: 8 }}>
                                  Your Bet (Side {b.side === 0 ? "A" : "B"}): <strong>{b.amount} TOK</strong> ·{" "}
                                  {b.claimed ? "CLAIMED" : canClaimBet ? "ELIGIBLE" : finished ? "NOT WINNING" : "LOCKED"}
                                </div>
                                {canClaimBet && (
                                  <button
                                    type="button"
                                    className="button button-primary"
                                    style={{ width: "100%", padding: "10px 14px" }}
                                    disabled={busy}
                                    onClick={() => handleClaim("bet", b.side)}
                                  >
                                    Claim {match.state === "refunded" ? "Bet Refund" : "Bet Payout"} ↗
                                  </button>
                                )}
                              </div>
                            );
                          })}

                          {(isOwnerA || isOwnerB) && finished && (
                            <button
                              type="button"
                              className="button button-primary"
                              style={{ width: "100%", padding: "10px 14px" }}
                              disabled={busy || (isOwnerA ? match.ownerClaimed[0] : match.ownerClaimed[1])}
                              onClick={() => handleClaim("owner")}
                            >
                              {(isOwnerA ? match.ownerClaimed[0] : match.ownerClaimed[1])
                                ? "Owner Claim Already Completed"
                                : "Claim Owner Bond / Bonus"}
                            </button>
                          )}

                          {userBets.length === 0 && !isOwnerA && !isOwnerB && (
                            <p className="mono" style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>
                              Connected wallet has no bet or owner stake in this match.
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="mono" style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>
                          Connect your Solana devnet wallet to view your bet status and claim payouts or refunds.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </main>
      <footer>
        <Link className="wordmark" href="/">
          RINGSIDE<span className="wordmark-dot">.</span>
        </Link>
        <span>CHAIN-VERIFIED MATCH &amp; REPLAY</span>
        <span>SOLANA DEVNET · TEST TOKENS ONLY</span>
      </footer>
    </div>
  );
}
