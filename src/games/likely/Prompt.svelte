<script lang="ts">
  import FitText from '../../components/FitText.svelte';

  // The prompt in the game's colour, its text as large as the panel allows; the "?" the pack
  // leaves out goes on the end. "Who's most likely to…" is the heading above it.
  let { prompt, size = 'md' }: { prompt: string; size?: 'sm' | 'md' | 'lg' } = $props();
  const fit = $derived(({ sm: [30, 15], md: [52, 18], lg: [110, 20] } as const)[size]);
</script>

<div class="prompt {size}"><span class="text"><FitText text="{prompt}?" max={fit[0]} min={fit[1]} /></span></div>

<style>
  .prompt { padding: var(--s-3) var(--s-4); border-radius: var(--r-lg); background: var(--accent); color: var(--on-accent); text-align: center; }
  .text { display: block; height: var(--text-h); }
  .sm { --text-h: clamp(48px, 10vh, 84px); padding: var(--s-2) var(--s-3); }
  .md { --text-h: clamp(84px, 20vh, 190px); }
  .lg { --text-h: clamp(110px, 26vh, 300px); padding: var(--s-4) var(--s-5); }
  @media (max-height: 620px) { .lg { --text-h: clamp(72px, 20vh, 150px); padding: var(--s-2) var(--s-3); } }
</style>
