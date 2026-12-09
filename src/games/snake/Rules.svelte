<script lang="ts">
  // The "?" rules popup in the Snake header.
  import HowTo from '../../components/HowTo.svelte';
  import { BONUS_EVERY, BONUS_POINTS } from './state';
</script>

<HowTo>
  <ol>
    <li><b>Steer</b> by swiping anywhere on the board, tapping the arrows below, or using the arrow keys or <b>WASD</b>.</li>
    <li>Eat red apples for <b>+1</b> to grow longer. The snake speeds up a little with every apple.</li>
    <li>Every {BONUS_EVERY} apples, a <b>golden apple</b> appears for <b>+{BONUS_POINTS}</b>. Grab it before its countdown ring runs out.</li>
    <li>Pick <b>Walls</b> (hitting an edge ends the run) or <b>Wrap</b> (pop out the opposite edge), and choose <b>Chill</b>, <b>Classic</b>, or <b>Turbo</b> speed.</li>
    <li>Each speed and edge mode saves its own <b>Best</b> score. Press <b>Space</b> or <b>P</b> (or tap Pause) any time for a break.</li>
  </ol>
</HowTo>
