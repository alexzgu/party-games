<script lang="ts">
  import { onLibraryNote } from '../lib/libraryBus';

  // The small note about sharing (a failed Community share, a save that sent nothing, a shared
  // pack's additions waiting for Share changes, where a split put the rest: library.ts
  // `libraryNote`), on whatever page the player is by then
  // (a make page has usually gone back to the pack list). It fades on its own, later the more there
  // is to read; saving never waits.
  let note = $state('');
  $effect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onLibraryNote((n) => {
      note = n;
      clearTimeout(timer);
      timer = setTimeout(() => (note = ''), Math.min(20_000, 2500 + 50 * n.length));
    });
    return () => { stop(); clearTimeout(timer); };
  });
</script>

<p class="note" class:long={note.length > 80} role="status">{note}</p>

<style>
  .note {
    position: fixed; left: calc((100% + var(--safe-left) - var(--safe-right)) / 2); bottom: calc(var(--safe-bottom) + 96px); z-index: var(--z-toast); transform: translateX(-50%);
    max-width: calc(100vw - var(--safe-left) - var(--safe-right) - 2 * var(--s-4)); margin: 0; padding: var(--s-2) var(--s-4); border-radius: var(--r-pill);
    background: var(--bg-raised); border: 1.5px solid var(--line-strong); color: var(--text-dim); font-size: 0.88rem;
    box-shadow: var(--shadow); pointer-events: none;
  }
  /* What to fix in the pack can be long: it scrolls rather than leave the screen. */
  .long { width: min(34rem, calc(100vw - var(--safe-left) - var(--safe-right) - 2 * var(--s-4))); max-height: min(50dvh, calc(100dvh - var(--safe-top) - var(--safe-bottom) - 112px)); overflow-y: auto; overflow-wrap: anywhere; border-radius: var(--r-md); pointer-events: auto; }
  .note:empty { display: none; }
</style>
