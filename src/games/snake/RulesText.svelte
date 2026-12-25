<script lang="ts">
  // The rules, shared by the "?" popup and the two-phone waiting screen.
  import { WIN_ROUNDS } from './duo';
  import { BONUS_EVERY, BONUS_POINTS } from './state';
</script>

<ol>
  <li><b>Steer</b> by swiping anywhere on the board, tapping the arrows below, or using the arrow keys or <b>WASD</b>.</li>
  <li>Eat red apples for <b>+1</b> to grow longer. The snake speeds up a little with every apple.</li>
  <li>Every {BONUS_EVERY} apples, a <b>golden apple</b> appears for <b>+{BONUS_POINTS}</b>. Grab it before its countdown ring runs out.</li>
  <li>Pick <b>Walls</b> (hitting an edge ends the run) or <b>Wrap</b> (pop out the opposite edge), and choose <b>Chill</b>, <b>Classic</b>, or <b>Turbo</b> speed.</li>
  <li>Each speed and edge mode saves its own <b>Best</b> score. Press <b>Space</b> (or tap Pause) any time for a break.</li>
  <li><b>Two players</b> use a phone each or share one, green with the left arrows or <b>WASD</b>, blue with the right ones or the <b>arrow keys</b>. <b>Together</b>: share the apples; if one crashes, the other plays on. <b>Versus</b>: make the other crash first; {WIN_ROUNDS} rounds win.</li>
</ol>
