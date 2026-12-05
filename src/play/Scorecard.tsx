import {
  calculateRoundScore,
  getPlayerStats,
  isExactEstimateHit,
  type Player,
  type RoundData,
} from '../game/bonusRules';
import { SUIT_SYMBOL, isRedSuit } from './cards';
import { trumpForRound } from './engine';

interface ScorecardProps {
  players: Player[];
  rounds: RoundData[];
  dealerOf: (roundIndex: number) => number;
  currentRound: number;
}

/** The full tracking table: estimate / actual / points for every round and player, plus totals. */
export function Scorecard({ players, rounds, dealerOf, currentRound }: ScorecardProps) {
  const stats = getPlayerStats(rounds, players, true);
  return (
    <div className="pg-score-wrap">
      <table className="pg-score">
        <thead>
          <tr>
            <th className="pg-sc-round">Game of</th>
            {players.map((p) => (
              <th key={p.id}>
                <span className="pg-dot" style={{ background: p.color }} />
                <span className="pg-sc-name">{p.name}</span>
              </th>
            ))}
          </tr>
          <tr className="pg-sc-sub">
            <th />
            {players.map((p) => (
              <th key={p.id}>
                <div className="pg-sc-subgrid">
                  <span>Est</span>
                  <span>Act</span>
                  <span>BONUS</span>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rounds.map((r, i) => {
            const trump = trumpForRound(i, r.cards);
            const done = Boolean(r.completed);
            return (
              <tr key={i} className={i === currentRound ? 'is-current' : done ? 'is-done' : ''}>
                <td className="pg-sc-round">
                  <span className="pg-badge">{r.cards}</span>
                  {trump ? (
                    <span className={`pg-sc-trump ${isRedSuit(trump) ? 'is-red' : ''}`}>{SUIT_SYMBOL[trump]}</span>
                  ) : (
                    <span className="pg-sc-blind" title="Blind round: one face-down card each, no trump">blind</span>
                  )}
                </td>
                {players.map((p, pi) => {
                  const e = r.entries[p.id];
                  const pts = done ? calculateRoundScore(e.estimate, e.actual) : null;
                  const hit = done && isExactEstimateHit(e.estimate, e.actual);
                  const isDealer = dealerOf(i) === pi;
                  return (
                    <td key={p.id}>
                      <div className="pg-sc-cell">
                        <span className={`pg-box ${isDealer ? 'is-dealer' : ''}`} title={isDealer ? 'Dealer (estimates last)' : undefined}>
                          {e.estimate ?? ''}
                          {isDealer && <small>D</small>}
                        </span>
                        <span className="pg-box">{e.actual ?? ''}</span>
                        <span className={`pg-box pg-pts ${hit ? 'is-hit' : ''}`}>{pts ?? ''}</span>
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td className="pg-sc-round">Total</td>
            {players.map((p) => (
              <td key={p.id}>
                <div className="pg-sc-total">
                  <b>{stats[p.id].total}</b>
                  <small>( {stats[p.id].hits} Bonus )</small>
                </div>
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
