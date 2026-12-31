<script lang="ts">
  // Hong Kong Old Style Mahjong rules and quick Fan reference shown in the "?" popup.
</script>

<div class="rules">
  <p>
    <b>Build 4 sets + 1 pair (14 tiles)</b> and call <b>Mahjong (食糊)</b> first! Empty seats auto-fill with bots, so 1–4 players can jump right in.
  </p>

  <ul>
    <li><b>Your turn:</b> Draw 1 tile, then tap a tile twice (or tap Discard) to throw one away.</li>
    <li><b>Claiming discards:</b>
      <ul>
        <li><b>上 Chow:</b> Complete a 3-tile run (e.g. 3–4–5 of the same suit) from the player to your left only.</li>
        <li><b>碰 Pong:</b> Complete 3 identical tiles from <i>any</i> player.</li>
        <li><b>槓 Kong:</b> Complete 4 identical tiles and draw a bonus tile from the dead wall.</li>
      </ul>
    </li>
    <li><b>Claim priority:</b> <b>Mahjong &gt; Kong / Pong &gt; Chow</b>. If two players call Mahjong, the seat closest counter-clockwise wins.</li>
    <li><b>Self-draw (自摸):</b> Completing your hand on your own draw earns +1 Fan and splits the payout across all three opponents!</li>
  </ul>

  <div class="sheet">
    <h3>Quick Hong Kong Fan Guide</h3>
    <dl>
      <div><dt>0 Fan</dt><dd><b>Chicken Hand (雞糊)</b> — any valid 4 sets + 1 pair (allowed when Min Fan is 0)</dd></div>
      <div><dt>1 Fan</dt><dd><b>Dragon Pong</b> (中/發/白), <b>Seat or Round Wind Pong</b>, <b>All Chows (平糊)</b>, <b>All Simples (斷么九)</b>, <b>Self-Draw (自摸)</b>, <b>Concealed Hand (門前清)</b></dd></div>
      <div><dt>3 Fan</dt><dd><b>All Pongs (對對糊)</b>, <b>Half Flush (混一色)</b> — one suit + honors</dd></div>
      <div><dt>4 Fan</dt><dd><b>Seven Pairs (七對子)</b>, <b>Mixed Terminals &amp; Honors (混么九)</b></dd></div>
      <div><dt>7 Fan</dt><dd><b>Pure Suit (清一色)</b> — all tiles from a single numbered suit</dd></div>
      <div><dt>13 Fan</dt><dd><b>Limit Hands:</b> Thirteen Orphans (十三么), Big Three Dragons, Big Four Winds, All Honors, All Terminals, Nine Gates, Four Concealed Pongs</dd></div>
    </dl>
  </div>
</div>

<style>
  .rules { display: grid; gap: var(--s-3); line-height: var(--leading); }
  .rules p { margin: 0; }
  ul { margin: 0; padding-left: 1.2em; display: grid; gap: var(--s-2); }
  .sheet {
    display: grid;
    gap: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    border: 1px solid var(--line);
  }
  .sheet h3 {
    margin: 0;
    font-size: 0.95rem;
    color: var(--accent);
  }
  dl { margin: 0; display: grid; gap: var(--s-2); }
  dl > div { display: grid; grid-template-columns: 4.4em minmax(0, 1fr); gap: var(--s-2); align-items: baseline; }
  dt { font-family: var(--font-display); font-weight: 800; color: var(--c-gold); font-size: 0.88rem; }
  dd { margin: 0; font-size: 0.88rem; color: var(--text-dim); }
  dd b { color: var(--text); }
</style>
