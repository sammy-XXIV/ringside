"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { fetchTokenBalance } from "@/lib/ringside";

const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false }
);

export function SiteHeader({ showWallet = true }: { showWallet?: boolean }) {
  const pathname = usePathname();
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [sol, setSol] = useState<number | null>(null);
  const [tokens, setTokens] = useState<number | null>(null);

  useEffect(() => {
    if (!publicKey || !showWallet) {
      setSol(null);
      setTokens(null);
      return;
    }
    let alive = true;
    const load = async () => {
      try {
        const [lamports, tok] = await Promise.all([
          connection.getBalance(publicKey),
          fetchTokenBalance(connection, publicKey),
        ]);
        if (alive) {
          setSol(lamports / LAMPORTS_PER_SOL);
          setTokens(tok);
        }
      } catch {
        // ignore transient RPC errors in header balance poll
      }
    };
    load();
    const id = setInterval(load, 12000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [publicKey, connection, showWallet]);

  return (
    <header className="nav-wrap">
      <Link className="wordmark" href="/" aria-label="Ringside home">
        <span className="mark" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        RINGSIDE<span className="wordmark-dot">.</span>
      </Link>
      <nav aria-label="Main navigation">
        <Link href="/arena" aria-current={pathname === "/arena" ? "page" : undefined}>
          The arena
        </Link>
        <Link href="/matches" aria-current={pathname.startsWith("/matches") || pathname.startsWith("/arena/") ? "page" : undefined}>
          Bet on fights
        </Link>
        <Link href="/agents" aria-current={pathname.startsWith("/agents") ? "page" : undefined}>
          Fight / Agents
        </Link>
      </nav>
      <div className="nav-right">
        {showWallet ? (
          <>
            <span className="devnet-pill">
              DEVNET{publicKey && tokens !== null ? ` · ${tokens} TOK · ${sol?.toFixed(2)} SOL` : " · TEST TOKENS"}
            </span>
            <WalletMultiButton />
          </>
        ) : (
          <Link className="nav-cta" href="/arena">
            Enter the arena <span aria-hidden="true">↗</span>
          </Link>
        )}
      </div>
    </header>
  );
}
