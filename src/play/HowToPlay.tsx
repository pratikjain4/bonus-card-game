export function HowToPlay() {
  return (
    <details className="pg-rules">
      <summary>How to play</summary>
      <ul>
        <li>Each round everyone is dealt the same number of cards.</li>
        <li>Starting left of the dealer, each player gives an estimate of how many tricks they expect to win. The dealer goes last and may not make the estimates add up to the number of tricks.</li>
        <li>The player with the highest estimate (who names the wildcard) leads the first trick. You must follow the led suit if you can; otherwise play anything. The highest card of the led suit wins the trick (Ace is high). The highest estimate in each round picks a <b>wildcard suit</b>: if you have none of the led suit you may play any card (a pass) or a wildcard, which beats every other suit; the higher wildcard wins.</li>
        <li>Score: win exactly your estimate = <b>10 + tricks</b>; miss = just the tricks you won.</li>
        <li>The last round is blind: one card each, and nobody can see any card. Estimate blindly, the highest estimate names the wildcard, then each card is turned over as it is played.</li>
      </ul>
    </details>
  );
}
