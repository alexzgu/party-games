<script lang="ts">
  import StartRoom from '../../components/room/StartRoom.svelte';
  import { phone } from './player.svelte';
  import Rules from './Rules.svelte';
  import { loadGame } from './store';

  const open = loadGame();
</script>

<StartRoom
  game="mahjong"
  {open}
  me={phone.me}
  about="Hong Kong Old Style Mahjong for 1–4 players. Build 4 sets and a pair, call Chow, Pong, Kong and Mahjong with English or Cantonese (廣東話) voice callouts, and fill any open seats with Easy or Hard bots."
  rules={Rules}
/>
