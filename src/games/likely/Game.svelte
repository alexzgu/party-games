<script lang="ts">
  // Most Likely To entry. Sub-routes: #/likely (play, host or join), #/likely/host,
  // #/likely/join?code=ABCD, #/likely/aloud (one phone read aloud), #/likely/settings (packs and
  // rules), #/likely/pack?id=<pack> (see and edit a pack), #/likely/make.
  import { route, go, back } from '../../lib/router.svelte';
  import { brokerFromAddress } from '../../lib/room/broker';
  import StartRoom from '../../components/room/StartRoom.svelte';
  import Host from './Host.svelte';
  import Phone from './Phone.svelte';
  import Aloud from './Aloud.svelte';
  import HostSettings from './HostSettings.svelte';
  import PackEditor from './PackEditor.svelte';
  import Make from './Make.svelte';
  import Rules from './Rules.svelte';
  import { loadGame, loadSettings } from './store';
  import { host } from './host.svelte';
  import { phone } from './player.svelte';

  const sub = $derived(route.path.split('/')[2]);
  // Before any child screen opens a link, so host and phones use the broker the address names.
  brokerFromAddress(route.params);
  const play = {
    tip: 'Read the prompts aloud from this phone; on three, everyone points',
    about: 'One phone reads the prompts aloud and on three, everyone points at someone.',
  };

  /** A pack just made joins the picked ones (like an expansion), and settings show it. */
  function packMade(ids: string[]) {
    const s = loadSettings();
    host.settings({ ...s, packs: [...new Set([...s.packs, ...ids])] });
    back('/likely/settings');
  }
</script>

<div class="game">
  {#if sub === 'host'}<Host />
  {:else if sub === 'join'}<Phone />
  {:else if sub === 'aloud'}<Aloud />
  {:else if sub === 'settings'}
    <HostSettings onback={() => back('/likely/host')} onedit={(id) => go(`/likely/pack?id=${encodeURIComponent(id)}`)} onmake={() => go('/likely/make')} />
  {:else if sub === 'pack'}<PackEditor id={route.params.get('id') ?? ''} onback={() => back('/likely/settings')} />
  {:else if sub === 'make'}<Make onsaved={packMade} onback={() => back('/likely/settings')} />
  {:else}<StartRoom game="likely" open={host.game ?? loadGame()} me={phone.me} rules={Rules} {play} packs="Pick, make or import prompt packs, and set the room's rules"
    about="Or everyone votes on their own phone, including the host (3–12 players)." />{/if}
</div>

<style>
  .game { --accent: var(--c-likely); display: contents; }
</style>
