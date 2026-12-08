import { Bot } from 'lucide-react';
import {
  calculateRoundScore,
  getPlayerStats,
  isExactEstimateHit,
  type Player,
  type RoundData,
} from '../game/bonusRules';

interface ScorecardProps {
  players: Player[];
  rounds: RoundData[];
  dealerOf: (roundIndex: number) => number;
  currentRound: number;
  /** Ids of computer players, shown with a bot icon. */
  botIds?: string[];
}

/** The full tracking table: estimate / actual / points for every round and player, plus totals. */
export function Scorecard({ players, rounds, dealerOf, currentRound, botIds = [] }: ScorecardProps) {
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
                {botIds.includes(p.id) && <Bot size={14} className="pg-bot-icon" aria-label="computer player" />}
              </th>
            ))}
          </tr>
          <tr className="pg-sc-sub">
            <th className="pg-sc-round" />
            {players.map((p) => (
              <th key={p.id}>
                <div className="pg-sc-subgrid">
                  <span>Estimate</span>
                  <span>Actual</span>
                  <span>BONUS</span>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rounds.map((r, i) => {
            const done = Boolean(r.completed);
            return (
              <tr key={i} className={i === currentRound ? 'is-current' : done ? 'is-done' : r.skipped ? 'is-skipped' : ''}>
                <td className="pg-sc-round">
                  <div className="pg-sc-rcell">
                    <span className="pg-badge">{r.cards}</span>
                    {r.cards === 0 && (
                      <span className="pg-sc-blind" title="Blind round: one face-down card each">blind</span>
                    )}
                    {done ? (
                      <span className="pg-sc-status is-done">( Completed )</span>
                    ) : r.skipped ? (
                      <span className="pg-sc-status">( Skipped )</span>
                    ) : i === currentRound ? (
                      <span className="pg-sc-status is-live">( In Progress )</span>
                    ) : null}
                  </div>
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
