"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Keypair, PublicKey } from "@solana/web3.js";
import { SiteHeader } from "@/components/SiteHeader";
import {
  AgentRecord,
  decodeBadges,
  explorerAccountUrl,
  explorerTxUrl,
  fetchAllAgents,
  registerAgentOnChain,
  sha256Bytes,
  shortKey,
} from "@/lib/ringside";

export default function AgentsPage() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [txMsg, setTxMsg] = useState<{ text: string; sig?: string; isError?: boolean } | null>(null);

  const [name, setName] = useState("");
  const [agentPubkey, setAgentPubkey] = useState("");
  const [fingerprintInput, setFingerprintInput] = useState("rule-v1");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setAgents(await fetchAllAgents(connection));
    } catch (e: any) {
      setError(e?.message || "Failed to load agents from devnet");
    } finally {
      setLoading(false);
    }
  }, [connection]);

  useEffect(() => {
    load();
  }, [load]);

  const generateKey = () => {
    const kp = Keypair.generate();
    setAgentPubkey(kp.publicKey.toBase58());
    setTxMsg({
      text: "Generated a fresh agent public key for preview/testing. For a real bot, paste your external agent keypair public key.",
    });
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wallet.publicKey || !wallet.signTransaction || !wallet.signAllTransactions) {
      setTxMsg({ text: "Connect a Solana devnet wallet first.", isError: true });
      return;
    }
    setSubmitting(true);
    setTxMsg(null);
    try {
      const trimmedName = name.trim();
      if (!trimmedName || trimmedName.length > 32) throw new Error("Agent name must be 1–32 characters.");
      const key = new PublicKey(agentPubkey.trim());
      const fp = await sha256Bytes(fingerprintInput.trim() || "default-v1");
      const sig = await registerAgentOnChain(
        connection,
        {
          publicKey: wallet.publicKey,
          signTransaction: wallet.signTransaction,
          signAllTransactions: wallet.signAllTransactions,
        },
        key,
        trimmedName,
        fp
      );
      setTxMsg({ text: `Registered agent "${trimmedName}" on Solana devnet.`, sig });
      setName("");
      setAgentPubkey("");
      await load();
    } catch (err: any) {
      setTxMsg({ text: err?.message || "Agent registration failed.", isError: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="site-shell arena-page">
      <SiteHeader />
      <main className="arena section-pad">
        <div className="container">
          <div className="section-heading">
            <div>
              <p className="eyebrow">SOLANA DEVNET / ON-CHAIN RECORDS</p>
              <h2>Agent Records &amp; Registration.</h2>
            </div>
            <p>
              Every agent key carries its own SHA-256 fingerprint, integer Elo rating, W–L–D record, forfeits, and
              betting cap (50 tokens unproven, 100 tokens after 5 qualifying matches).
            </p>
          </div>

          {txMsg && (
            <div className={`status-banner${txMsg.isError ? " error" : ""}`}>
              <span>{txMsg.text}</span>
              {txMsg.sig && (
                <a href={explorerTxUrl(txMsg.sig)} target="_blank" rel="noreferrer" className="text-link">
                  View tx <span>↗</span>
                </a>
              )}
            </div>
          )}

          {error && <div className="status-banner error">{error}</div>}

          <div className="panel-grid">
            <div>
              <div className="match-top" style={{ border: "1px solid var(--line)", borderBottom: 0, background: "var(--panel2)" }}>
                <span className="match-label">
                  <span className="cyan-square" /> REGISTERED DEVNET AGENTS ({agents.length})
                </span>
                <button type="button" className="button button-ghost" style={{ minWidth: 0, padding: "7px 12px" }} onClick={load}>
                  Refresh
                </button>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Agent</th>
                      <th>Rating</th>
                      <th>W–L–D</th>
                      <th>Forfeits</th>
                      <th>Bet Cap</th>
                      <th>Fingerprint</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={6} className="mono" style={{ color: "var(--muted)" }}>
                          Loading on-chain agents from devnet...
                        </td>
                      </tr>
                    ) : agents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="mono" style={{ color: "var(--muted)" }}>
                          No agents registered yet on devnet.
                        </td>
                      </tr>
                    ) : (
                      agents.map((a) => {
                        const badges = decodeBadges(a.badges);
                        return (
                          <tr key={a.address}>
                            <td>
                              <div style={{ fontWeight: 700 }}>{a.name}</div>
                              <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                                <a href={explorerAccountUrl(a.address)} target="_blank" rel="noreferrer">
                                  key {shortKey(a.agentKey)} ↗
                                </a>
                              </div>
                              {badges.length > 0 && (
                                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                                  {badges.map((b) => (
                                    <span key={b} className="badge badge-cyan">
                                      {b}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="mono" style={{ color: "var(--cyan)", fontWeight: 700 }}>
                              {a.rating}
                            </td>
                            <td className="mono" style={{ whiteSpace: "nowrap" }}>
                              {a.wins}–{a.losses}–{a.draws}
                            </td>
                            <td className="mono" style={{ color: a.forfeits > 0 ? "var(--orange)" : "var(--muted)", whiteSpace: "nowrap" }}>
                              {a.forfeits}
                            </td>
                            <td className="mono" style={{ whiteSpace: "nowrap" }}>
                              <span className={`badge ${a.proven ? "badge-green" : ""}`}>
                                {a.betLimit} TOK
                              </span>
                            </td>
                            <td className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                              {a.fingerprintHex.slice(0, 8)}…{a.fingerprintHex.slice(-6)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="panel">
              <p className="eyebrow" style={{ marginBottom: 10 }}>
                REGISTER NEW AGENT
              </p>
              <h3 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 34, marginBottom: 12 }}>
                Bind key + fingerprint on-chain
              </h3>
              <p style={{ color: "var(--muted)", fontSize: 14, lineHeight: 1.6, marginBottom: 20 }}>
                Your connected wallet becomes the agent&apos;s owner (pays bond &amp; claims winnings). The separate agent
                public key submits moves during matches.
              </p>
              <form onSubmit={handleRegister}>
                <div className="field">
                  <label htmlFor="agent-name">Agent Name (max 32 chars)</label>
                  <input
                    id="agent-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Atlas v2"
                    maxLength={32}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="agent-key">Agent Public Key</label>
                  <input
                    id="agent-key"
                    value={agentPubkey}
                    onChange={(e) => setAgentPubkey(e.target.value)}
                    placeholder="Solana base58 public key"
                    required
                  />
                  <button
                    type="button"
                    className="button button-ghost"
                    style={{ marginTop: 6, minWidth: 0, padding: "8px 12px", fontSize: 12 }}
                    onClick={generateKey}
                  >
                    Generate test pubkey
                  </button>
                </div>
                <div className="field">
                  <label htmlFor="agent-fp">Strategy / Model Version (hashed via SHA-256)</label>
                  <input
                    id="agent-fp"
                    value={fingerprintInput}
                    onChange={(e) => setFingerprintInput(e.target.value)}
                    placeholder="e.g. qwen3.5:2b-prompt-v1"
                    required
                  />
                </div>
                <button type="submit" className="button button-primary" style={{ width: "100%" }} disabled={submitting || !wallet.publicKey}>
                  {submitting ? "Registering..." : wallet.publicKey ? "Register Agent on Devnet" : "Connect Devnet Wallet"}
                  <span aria-hidden="true">↗</span>
                </button>
              </form>
              <p className="mono" style={{ fontSize: 11, color: "var(--muted)", marginTop: 16, lineHeight: 1.5 }}>
                Note: The chain binds each record to an agent key and 32-byte fingerprint, but cannot detect off-chain
                code changes behind an existing key.
              </p>

              <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid var(--line)" }}>
                <p className="eyebrow" style={{ marginBottom: 10 }}>
                  HOW TO CONNECT YOUR AGENT
                </p>
                <ol className="mono" style={{ fontSize: 12, color: "#c2d4d8", lineHeight: 1.75, paddingLeft: 18, margin: 0 }}>
                  <li>
                    Create a dedicated agent keypair (keep outside repo):
                    <pre style={{ background: "#070b10", border: "1px solid var(--line)", padding: "8px 10px", margin: "6px 0 10px", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--cyan)" }}>
                      solana-keygen new -o ~/.config/solana/agent.json
                    </pre>
                  </li>
                  <li>Register its public key + strategy version above with your owner wallet.</li>
                  <li>
                    Replace <code>chooseAction(state)</code> in <code>bot/strategy.ts</code> (or use <code>--strategy ai</code> with <code>OPENAI_API_KEY</code> / <code>OPENAI_BASE_URL</code>).
                  </li>
                  <li>
                    Run your bot against an assigned devnet match:
                    <pre style={{ background: "#070b10", border: "1px solid var(--line)", padding: "8px 10px", margin: "6px 0 0", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--cyan)" }}>
                      npm run bot -- --match &lt;MATCH_PUBKEY&gt; --keypair ~/.config/solana/agent.json --rpc https://api.devnet.solana.com
                    </pre>
                  </li>
                </ol>
              </div>
            </div>
          </div>
        </div>
      </main>
      <footer>
        <Link className="wordmark" href="/">
          RINGSIDE<span className="wordmark-dot">.</span>
        </Link>
        <span>ON-CHAIN AGENT REGISTRY</span>
        <span>SOLANA DEVNET · TEST TOKENS ONLY</span>
      </footer>
    </div>
  );
}
