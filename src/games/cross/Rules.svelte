<script lang="ts">
  // The "?" rules popup in the Jaywalkers header.
  import HowTo from '../../components/HowTo.svelte';
  import { HEARTS, WIN } from './state';
</script>

<HowTo>
  <ol>
    <li><b>Hop</b> with the arrows under the board. Alone you can also tap the board to hop ahead or swipe to turn; on a keyboard use <b>WASD</b> (yellow) and the <b>arrow keys</b> (blue).</li>
    <li>Dodge the cars, ride the logs, stay out of the water. Reaching the other side is a <b>crossing</b>: then turn round and go back. Traffic speeds up with each one.</li>
    <li><b>Solo</b>: {HEARTS} hearts, as many crossings as you can.</li>
    <li><b>Together</b>: a duck that goes down waits on the middle strip until its friend comes beside it. Both down ends the run.</li>
    <li><b>Versus</b>: first to {WIN} crossings wins. Hop into the other duck to <b>shove</b> it, into traffic if you like.</li>
  </ol>
</HowTo>
