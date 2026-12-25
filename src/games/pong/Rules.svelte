<script lang="ts">
  // The "?" rules popup.
  import HowTo from '../../components/HowTo.svelte';
  import { WIN } from './logic';
</script>

<HowTo>
  <ol>
    <li><b>Two players</b>: put the phone flat between you and take an end each. Alone, play the bot, <b>Easy</b> or <b>Hard</b>.</li>
    <li>Slide a finger anywhere on <b>your half</b>; your paddle follows it. Keep the ball out of your end.</li>
    <li>Catch the ball near the <b>edge</b> of your paddle to send it off at an angle. Every hit makes it <b>faster</b>.</li>
    <li>First to <b>{WIN}</b> wins. Whoever scores gets the next ball.</li>
    <li>With a keyboard: <b>left and right arrows</b> move the near paddle, <b>A and D</b> the far one, <b>Space</b> pauses.</li>
  </ol>
</HowTo>
