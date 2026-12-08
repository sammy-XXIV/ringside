"use client";

import React, { useMemo } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { DEVNET_RPC } from "@/lib/ringside";

export function SolanaProvider({ children }: { children: React.ReactNode }) {
  // Wallet Standard auto-detects Phantom, Solflare, Backpack, etc. on Devnet without extra adapter bloat.
  const wallets = useMemo(() => [], []);
  const Conn = ConnectionProvider as React.ComponentType<any>;
  const Wallets = WalletProvider as React.ComponentType<any>;
  const Modal = WalletModalProvider as React.ComponentType<any>;

  return (
    <Conn endpoint={DEVNET_RPC}>
      <Wallets wallets={wallets} autoConnect>
        <Modal>{children}</Modal>
      </Wallets>
    </Conn>
  );
}
