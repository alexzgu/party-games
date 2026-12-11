<script lang="ts">
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import { NAME_MAX } from './logic';
  import { phone } from './player.svelte';
  import Rules from './Rules.svelte';

  let { code, fixed }: { code: string; fixed: boolean } = $props();
</script>

<JoinRoom game="hand" {phone} nameMax={NAME_MAX} rules={Rules} {code} {fixed} allowSpectate />
