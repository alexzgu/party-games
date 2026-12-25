<script lang="ts">
  // The "?" rules popup.
  import HowTo from '../../components/HowTo.svelte';
  import { DUEL_MOVES, MOVES, RUSH_SECONDS } from './match';
</script>

<HowTo>
  <ol>
    <li><b>Swipe</b> a sweet onto its neighbour, or tap one and then the other. Line up <b>three or more</b> alike and they pop.</li>
    <li>What falls into place can pop too. Each fall in a row is worth more.</li>
    <li>Line up <b>four</b> for an arrow sweet: it clears its whole line. An <b>L, T or cross</b> makes a sparkler that blows up everything round it. <b>Five</b> in a line makes a rainbow: swap it with a sweet to clear every one like it.</li>
    <li>Swap <b>two special sweets</b> with each other and both go off.</li>
    <li><b>Classic</b>: {MOVES} moves, score all you can. <b>Rush</b>: {RUSH_SECONDS} seconds, as many moves as you like.</li>
    <li><b>Duel</b>: two players, one board, {DUEL_MOVES} moves each, taking turns. Make a special sweet and you go again for free.</li>
  </ol>
</HowTo>
