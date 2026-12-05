import { Bot, Users } from 'lucide-react';
import { PlayFooter, Topbar } from './Topbar';
import { SuitIcon } from './SuitIcon';
import './play.css';

/** The first screen of "play the game": against the computer, or with friends online. */
export function ModeSelect({ onBots, onGroup, onExit }: { onBots: () => void; onGroup: () => void; onExit: () => void }) {
  return (
    <div className="pg-root">
      <Topbar subtitle="Choose how to play" onBrand={onExit} />
      <div className="pg-setup">
        <div className="pg-setup-suits" aria-hidden="true">
          <span><SuitIcon suit="S" /></span><span className="r"><SuitIcon suit="H" /></span><span><SuitIcon suit="C" /></span><span className="r"><SuitIcon suit="D" /></span>
        </div>
        <h1>Bonus Card Game</h1>
        <p className="pg-lead">
          Estimate how many tricks you will win, then play your cards. Match your estimate and get <b>10 bonus points</b>.
        </p>
        <div className="pg-modes">
          <button className="pg-mode" onClick={onBots}>
            <span className="pg-mode-icon"><Bot size={26} /></span>
            <span className="pg-mode-text">
              <b>Play vs Bots</b>
              <small>Play on your own against 3 – 6 computer players.</small>
            </span>
          </button>
          <button className="pg-mode" onClick={onGroup}>
            <span className="pg-mode-icon"><Users size={26} /></span>
            <span className="pg-mode-text">
              <b>Group Play</b>
              <small>Play with friends on their own devices: create a room and share the link.</small>
            </span>
          </button>
        </div>
        <div className="pg-actions">
          <button className="pg-btn" onClick={onExit}>Back to scorecard</button>
        </div>
      </div>
      <PlayFooter note="Pick a mode to start" />
    </div>
  );
}
