<script lang="ts">
  import StartRoom from '../../components/room/StartRoom.svelte';
  import Rules from './Rules.svelte';
  import { phone } from './player.svelte';
  import { loadGame } from './store';

  const open = loadGame();
</script>

<StartRoom
  game="raid"
  {open}
  me={phone.me}
  about="Pick Striker, Tank or Medic, read the boss’s callouts together, and coordinate Shields, Strikes and Revives across 3 intense phases. Play with 1–10 phones (or add bots solo!)."
  rules={Rules}
/>
