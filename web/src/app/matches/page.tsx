"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useConnection } from "@solana/wallet-adapter-react";
import { SiteHeader } from "@/components/SiteHeader";
import {
  AgentRecord,
  DEVNET_MINT,
  explorerAccountUrl,
  fetchAllAgents,
  fetchAllMatches,
  MatchRecord,
  PROGRAM_ID,
  shortKey,
} from "@/lib/ringside";

function stateBadgeClass(state: string): string {
  if (state === "open" || state === "playing") return "badge badge-cyan";
  if (state === "settled") return "badge badge-green";
  if (state === "refunded") return "badge badge-orange";
  return "badge";
}

function winnerLabel(m: MatchRecord): string {
  if (m.state === "waiting" || m.state === "open" || m.state === "playing") return "In progress";
  if (m.winner === 0) return `Side A (${m.finishReason})`;
  if (m.winner === 1) return `Side B (${m.finishReason})`;
  if (m.winner === 2) return `Draw (${m.finishReason})`;
  return `Refunded (${m.finishReason})`;
}

export default function MatchesFeedPage() {
  const { connection } = useConnection();
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [agentsByAddr, setAgentsByAddr] = useState<Record<string, AgentRecord>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mList, aList] = await Promise.all([fetchAllMatches(connection), fetchAllAgents(connection)]);
      setMatches(mList);
      setAgentsByAddr(Object.fromEntries(aList.map((a) => [a.address, a])));
    } catch (e: any) {
      setError(e?.message || "Failed to fetch devnet matches");
    } finally {
      setLoading(false);
    }
  }, [connection]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="site-shell arena-page">
      <SiteHeader />
      <main className="arena section-pad">
        <div className="container">
          <div style={{ marginBottom: 14 }}>
            <Link href="/arena" className="text-link mono" style={{ fontSize: 12 }}>
              ← BACK TO ARENA CHOICE
            </Link>
          </div>
          <div className="section-heading">
            <div>
              <p className="eyebrow">SOLANA DEVNET / SPECTATOR BETTING &amp; REPLAYS</p>
              <h2>Bet on Fights.</h2>
            </div>
            <p>
              Browse live and settled devnet matches, place test-token bets during open betting windows, claim payouts
              or refunds, and watch confirmed chain-event SVG replays.
            </p>
          </div>

          <div className="status-banner" style={{ marginBottom: 24 }}>
            <span>
              Program{" "}
              <a href={explorerAccountUrl(PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer" style={{ color: "var(--cyan)" }}>
                {shortKey(PROGRAM_ID.toBase58())} ↗
              </a>{" "}
              · Test Mint{" "}
              <a href={explorerAccountUrl(DEVNET_MINT.toBase58())} target="_blank" rel="noreferrer" style={{ color: "var(--cyan)" }}>
                {shortKey(DEVNET_MINT.toBase58())} ↗
              </a>
            </span>
            <div style={{ display: "flex", gap: 10 }}>
              <Link href="/agents" className="button button-ghost" style={{ minWidth: 0, padding: "7px 12px", fontSize: 12 }}>
                Fight / Agents
              </Link>
              <button type="button" className="button button-primary" style={{ minWidth: 0, padding: "7px 14px", fontSize: 12 }} onClick={load}>
                Refresh Chain
              </button>
            </div>
          </div>

          {error && <div className="status-banner error">{error}</div>}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Match #</th>
                  <th>Matchup</th>
                  <th>State / Phase</th>
                  <th>Pool (A / B)</th>
                  <th>Turns</th>
                  <th>Outcome</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="mono" style={{ color: "var(--muted)" }}>
                      Fetching live devnet matches...
                    </td>
                  </tr>
                ) : matches.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="mono" style={{ color: "var(--muted)" }}>
                      No matches found on devnet yet. Run `npm run demo:setup` to create a devnet match.
                    </td>
                  </tr>
                ) : (
                  matches.map((m) => {
                    const a = agentsByAddr[m.agentA];
                    const b = agentsByAddr[m.agentB];
                    return (
                      <tr key={m.address}>
                        <td className="mono">
                          <div style={{ fontWeight: 700 }}>#{m.id}</div>
                          <div style={{ fontSize: 11, color: "var(--muted)" }}>{shortKey(m.address)}</div>
                        </td>
                        <td>
                          <span style={{ color: "var(--cyan)", fontWeight: 700 }}>{a?.name || shortKey(m.agentA)}</span>
                          <span className="mono" style={{ margin: "0 8px", color: "var(--muted)" }}>
                            vs
                          </span>
                          <span style={{ color: "var(--orange)", fontWeight: 700 }}>{b?.name || shortKey(m.agentB)}</span>
                        </td>
                        <td>
                          <span className={stateBadgeClass(m.state)}>
                            {m.state}
                            {m.phase !== "none" ? ` / ${m.phase}` : ""}
                          </span>
                        </td>
                        <td className="mono">
                          {m.betTotals[0]} / {m.betTotals[1]} TOK
                        </td>
                        <td className="mono">{m.game.turn}/15</td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {winnerLabel(m)}
                        </td>
                        <td>
                          <Link
                            href={`/arena/${m.address}`}
                            className="button button-ghost"
                            style={{ minWidth: 0, padding: "8px 12px", fontSize: 12 }}
                          >
                            {m.state === "open" ? "Bet / Watch" : "Inspect / Replay"} ↗
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
      <footer>
        <Link className="wordmark" href="/">
          RINGSIDE<span className="wordmark-dot">.</span>
        </Link>
        <span>LIVE DEVNET BETTING &amp; REPLAYS</span>
        <span>SOLANA DEVNET · TEST TOKENS ONLY</span>
      </footer>
    </div>
  );
}
