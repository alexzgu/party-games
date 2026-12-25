<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Screen from '../../components/Screen.svelte';
  import Toggle from '../../components/Toggle.svelte';
  import { albums } from '../../lib/pictures/albums.svelte';
  import { BUILTIN_DECKS, builtinDeck } from '../../lib/pictures/builtin';
  import type { RevealStyle } from '../../lib/pictures/types';
  import { host } from './host.svelte';
  import { ROUND_CHOICES, STEP_CHOICES, type Settings } from './state';
  import { loadSettings } from './store';

  let { onback, onalbums }: { onback: () => void; onalbums: () => void } = $props();

  let s = $state<Settings>(untrack(() => ({ ...(host.game?.settings ?? loadSettings()), decks: [...(host.game?.settings ?? loadSettings()).decks] })));

  $effect(() => {
    untrack(() => {
      void albums.load().then((list) => {
        if (!s.albumId && list.length) update({ albumId: list[0].id });
      });
    });
  });

  function update(patch: Partial<Settings>) {
    s = { ...s, ...patch, decks: patch.decks ? [...patch.decks] : [...s.decks] };
    host.settings(s);
  }

  function setSource(source: Settings['source']) {
    const albumId = source === 'photos' ? (s.albumId ?? albums.list[0]?.id) : s.albumId;
    const style = source === 'photos' && s.style === 'tiles' ? 'blur' : s.style;
    update({ source, style, ...(albumId ? { albumId } : {}) });
  }

  function toggleDeck(id: string) {
    if (s.decks.includes(id)) {
      if (s.decks.length > 1) update({ decks: s.decks.filter((d) => d !== id) });
    } else {
      update({ decks: [...s.decks, id] });
    }
  }

  const chosenAlbum = $derived(albums.list.find((a) => a.id === s.albumId) ?? null);
</script>

<Screen title="Picture Reveal settings" {onback}>
  <div class="settings">
    <section class="group">
      <h2>Picture source</h2>
      <div class="seg">
        <button type="button" class:on={s.source === 'builtin'} onclick={() => setSource('builtin')}>Built-in</button>
        <button type="button" class:on={s.source === 'draw'} onclick={() => setSource('draw')}>Draw &amp; Reveal</button>
        <button type="button" class:on={s.source === 'photos'} onclick={() => setSource('photos')}>My Photos</button>
      </div>

      {#if s.source === 'builtin'}
        <div class="chips">
          {#each BUILTIN_DECKS as d (d.id)}
            <button
              type="button"
              class="chip"
              aria-pressed={s.decks.includes(d.id)}
              onclick={() => toggleDeck(d.id)}
            >
              {d.name} <small>({builtinDeck(d.id).length})</small>
            </button>
          {/each}
        </div>
      {:else if s.source === 'draw'}
        <p class="muted">Everyone gets a secret word on their phone and draws it first. Then the room guesses each drawing as it reveals.</p>
      {:else}
        <p class="privacy">🔒 Your photos stay on this device. They’re never uploaded.</p>
        <Toggle bind:checked={() => !!s.share, (on) => update({ share: on ? true : undefined })} label="Show my photos on everyone’s phones"
          hint="On: each photo goes straight to the phones in your room while you play, and nowhere else. Off: only this device shows them." />
        {#if albums.list.length}
          <div class="chips">
            {#each albums.list as alb (alb.id)}
              <button
                type="button"
                class="chip"
                aria-pressed={s.albumId === alb.id}
                onclick={() => update({ albumId: alb.id })}
              >
                {alb.name} <small>({alb.items.length})</small>
              </button>
            {/each}
          </div>
          {#if !chosenAlbum || chosenAlbum.items.length < 1}
            <p class="warn">Pick an album with at least 1 photo before starting.</p>
          {/if}
        {:else}
          <p class="warn">No local photo albums yet. Create one to play with your own photos.</p>
        {/if}
        <Button size="sm" variant="secondary" onclick={onalbums}>Manage photo albums</Button>
      {/if}
    </section>

    <section class="group">
      <h2>Reveal style</h2>
      <div class="seg">
        {#each [['tiles', 'Tiles'], ['blur', 'Blur'], ['zoom', 'Zoom']] as [id, label]}
          <button type="button" class:on={s.style === id} onclick={() => update({ style: id as RevealStyle })}>{label}</button>
        {/each}
      </div>
    </section>

    <section class="group">
      <h2>Rounds</h2>
      <div class="seg">
        {#each ROUND_CHOICES as count}
          <button type="button" class:on={s.rounds === count} onclick={() => update({ rounds: count })}>{count}</button>
        {/each}
      </div>
    </section>

    <section class="group">
      <h2>Stage pace</h2>
      <div class="seg">
        {#each STEP_CHOICES as sec}
          <button type="button" class:on={s.stepSec === sec} onclick={() => update({ stepSec: sec })}>{sec}s</button>
        {/each}
      </div>
      <p class="muted">How long each of the 5 reveal stages stays on screen before sharpening automatically.</p>
    </section>

    <Button size="lg" onclick={onback}>Done</Button>
  </div>
</Screen>

<style>
  .settings { display: grid; gap: var(--s-4); padding-bottom: var(--s-5); }
  .group { display: grid; gap: var(--s-2); }
  .group h2 { margin: 0; font-size: 1rem; color: var(--text-dim); }
  .seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: var(--s-2); }
  .seg button {
    min-height: var(--tap-md); border-radius: var(--r-md);
    background: var(--surface); border: 2px solid var(--line); font-weight: 700;
  }
  .seg button.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--surface)); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip {
    min-height: var(--tap-min); padding: 0 var(--s-3); border-radius: var(--r-pill);
    background: var(--surface); border: 2px solid var(--line); font-weight: 700;
  }
  .chip[aria-pressed='true'] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--surface)); }
  .chip small { color: var(--text-dim); font-size: 0.85rem; }
  .privacy { margin: 0; font-size: 0.9rem; color: var(--text-dim); }
  .warn { margin: 0; color: var(--bad-ink); font-weight: 600; font-size: 0.92rem; }
</style>
