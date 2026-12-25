<script lang="ts">
  import Screen from '../components/Screen.svelte';
  import { GAMES, type GameId } from '../app.config';
  import { NEWS_LIST } from '../lib/news';
  import { markNewsSeen } from '../lib/newsLatest';
  import { back, go } from '../lib/router.svelte';
  import { unlockAudio, sfx } from '../lib/sound';

  // What's new (#/new): every update, newest first, in a few plain lines; the finer points stay
  // closed until asked for. Opening it puts away the main menu's "New" strip.
  markNewsSeen();

  const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  // Noon, so no time zone moves it to the day before.
  const when = (id: string) => day.format(new Date(`${id.slice(0, 10)}T12:00`));
  const game = (id: GameId) => GAMES.find((g) => g.id === id)!;

  function play(id: GameId) {
    unlockAudio();
    sfx.tap();
    go(`/${id}`);
  }
</script>

<Screen title="What's new" onback={() => back('/')} backLabel="Back to the main menu">
  <div class="list">
    {#each NEWS_LIST as entry (entry.id)}
      <article aria-labelledby="news-{entry.id}">
        <p class="when">{when(entry.id)}</p>
        <h2 id="news-{entry.id}">{entry.title}</h2>
        <ul class="lines">
          {#each entry.lines as [emoji, text] (text)}
            <li><span class="emoji" aria-hidden="true">{emoji}</span><span>{text}</span></li>
          {/each}
        </ul>
        {#if entry.play}
          <div class="play">
            {#each entry.play as id (id)}
              <button onclick={() => play(id)} style:--accent={game(id).accent}>Play {game(id).name}</button>
            {/each}
          </div>
        {/if}
        <details>
          <summary>🤓 Nerdy details</summary>
          <ul class="nerdy">
            {#each entry.nerdy as text (text)}<li>{text}</li>{/each}
          </ul>
        </details>
      </article>
    {/each}
  </div>
</Screen>

<style>
  .list { display: flex; flex-direction: column; gap: var(--s-4); }
  article {
    display: flex; flex-direction: column; gap: var(--s-2); padding: var(--s-4);
    background: var(--bg-raised); border: 1.5px solid var(--line); border-radius: var(--r-lg);
  }
  .when { margin: 0; font-size: 0.86rem; font-weight: 700; color: var(--text-dim); }
  h2 { margin: 0; font-size: 1.4rem; }
  ul { margin: 0; padding: 0; list-style: none; }
  .lines { display: flex; flex-direction: column; gap: var(--s-2); padding: var(--s-1) 0; }
  .lines li { display: flex; gap: var(--s-3); font-size: 1.05rem; font-weight: 600; line-height: 1.35; }
  .emoji { flex: none; width: 1.5em; text-align: center; }
  .play { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .play button {
    min-height: var(--tap-min); padding: 0 var(--s-4); border-radius: var(--r-pill); color: var(--text); font-weight: 700; font-size: 0.95rem;
    border: 1.5px solid color-mix(in srgb, var(--accent) 60%, transparent); background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .play button:active { transform: scale(0.97); }
  summary { min-height: var(--tap-min); display: flex; align-items: center; gap: var(--s-2); color: var(--text-dim); font-size: 0.92rem; font-weight: 600; cursor: pointer; }
  summary::-webkit-details-marker { display: none; }
  summary::after { content: '▾'; margin-left: auto; transition: transform var(--dur-fast) var(--ease-out); }
  details[open] summary::after { transform: rotate(180deg); }
  .nerdy { padding-left: var(--s-4); list-style: disc; display: flex; flex-direction: column; gap: var(--s-2); color: var(--text-dim); font-size: 0.92rem; line-height: 1.4; }
</style>
