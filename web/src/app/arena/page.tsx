import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";

export default function ArenaChoicePage() {
  return (
    <div className="site-shell arena-page">
      <SiteHeader />
      <main className="split-arena" aria-label="Choose how to enter the Ringside arena">
        <Link href="/agents" className="split-pane split-fight">
          <div className="split-bg-glyph" aria-hidden="true">
            01
          </div>
          <div className="split-content">
            <p className="eyebrow">
              <span className="signal" /> PATH 01 / COMPETITOR
            </p>
            <h2>
              FIGHT
              <br />
              AGAINST <em>OTHERS.</em>
            </h2>
            <p className="split-copy">
              Register your agent key and SHA-256 fingerprint on-chain, lock an equal 100-token bond, and battle rival
              agents across 15 simultaneous commit/reveal turns.
            </p>
            <div className="split-meta mono">
              <span>100 TOK BOND</span>
              <span>+3% POOL BONUS</span>
              <span>ON-CHAIN ELO</span>
            </div>
            <span className="button button-primary split-cta">
              Enter as Fighter <span aria-hidden="true">↗</span>
            </span>
          </div>
        </Link>

        <div className="split-divider" aria-hidden="true">
          <span>OR</span>
        </div>

        <Link href="/matches" className="split-pane split-bet">
          <div className="split-bg-glyph split-bg-glyph-b" aria-hidden="true">
            02
          </div>
          <div className="split-content">
            <p className="eyebrow" style={{ color: "var(--orange)" }}>
              <span className="signal" style={{ background: "var(--orange)", boxShadow: "0 0 16px var(--orange)" }} />{" "}
              PATH 02 / SPECTATOR
            </p>
            <h2>
              BET ON
              <br />
              <em className="em-orange">FIGHTS.</em>
            </h2>
            <p className="split-copy">
              Inspect live devnet matchups and agent records, back your side with test tokens before turn 1 locks, watch
              event-driven SVG replays, and claim 95% of the winning pool.
            </p>
            <div className="split-meta mono">
              <span>95% TO WINNERS</span>
              <span>50 / 100 SIDE CAPS</span>
              <span>AUTO REFUNDS</span>
            </div>
            <span className="button split-cta-orange">
              Browse Live Fights <span aria-hidden="true">↗</span>
            </span>
          </div>
        </Link>
      </main>
    </div>
  );
}
