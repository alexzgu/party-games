<script lang="ts">
  // Who's That? — active 2-phone match mounted inside DuetRoom so leaving/rejoining resets state cleanly.
  // Privacy invariant: neither phone ever sends its secret face ID until a game-ending guess/reveal.
  // My Photos thumbnails are shrunk to <=160x160 and sent directly peer-to-peer to this one friend only.
  import { onDestroy, onMount } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import Screen from '../../components/Screen.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import { stepAside } from '../../lib/fizz/fizz.svelte';
  import { haptic } from '../../lib/haptics';
  import { record } from '../../lib/history';
  import { albums, type PhotoAlbum } from '../../lib/pictures/albums.svelte';
  import { pick } from '../../lib/random';
  import type { Duet } from '../../lib/room/duet.svelte';
  import { back } from '../../lib/router.svelte';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import FaceCard from './FaceCard.svelte';
  import Portrait from './Portrait.svelte';
  import Rules from './Rules.svelte';
  import {
    buildVerdict,
    builtinFaces,
    isEligibleAlbum,
    MIN_ALBUM_PHOTOS,
    parseDuetMsg,
    popUndo,
    pushUndo,
    remainingFaces,
    selectAlbumFaceIds,
    toggleFlip,
    type BoardFace,
    type DuetWhoMsg,
    type StrikeRule,
  } from './logic';
  import { shrinkPhotoForSync } from './photoSync';

  let { duet }: { duet: Duet } = $props();

  const isHost = $derived(duet.role === 'host');
  const friendName = $derived(duet.friend || 'Friend');

  type Stage = 'setup' | 'syncing' | 'pick' | 'play' | 'over';
  let stage = $state<Stage>('setup');
  let selectedDeck = $state<string>('builtin');
  let strikes = $state<StrikeRule>(1);
  let deckName = $state('Built-in Faces');

  let faces = $state<BoardFace[]>([]);
  let syncDoneCount = $state(0);
  let syncTotal = $state(0);
  let syncError = $state('');

  // Match state (local to this phone)
  let pickedId = $state('');
  let mySecretId = $state('');
  let myReady = $state(false);
  let friendReady = $state(false);
  let flipped = $state<string[]>([]);
  let undoStack = $state<string[][]>([]);
  let friendLeft = $state(0);
  let accusing = $state(false);
  let accuseId = $state('');
  let waitingVerdict = $state(false);
  let pendingGuessId = $state('');
  let myMisses = $state(0);
  let friendMisses = $state(0);
  let statusBanner = $state('');
  let winner = $state<'me' | 'friend' | null>(null);
  let endReason = $state('');
  let friendSecretId = $state('');
  let wantRematch = $state(false);
  let friendRematch = $state(false);

  // Incoming album tiles buffer on guest
  let incomingPhotos: (BoardFace | undefined)[] = [];
  let unmounted = false;

  onMount(() => {
    void albums.load();
  });

  onDestroy(() => {
    unmounted = true;
  });

  const eligibleAlbums = $derived(albums.list.filter(isEligibleAlbum));
  const activeAlbum = $derived<PhotoAlbum | null>(
    selectedDeck !== 'builtin' ? eligibleAlbums.find((a) => a.id === selectedDeck) ?? null : null,
  );
  const faceById = $derived(new Map(faces.map((f) => [f.id, f])));
  const standing = $derived(remainingFaces(faces, flipped).length);
  const mySecretFace = $derived(mySecretId ? faceById.get(mySecretId) ?? null : null);
  const friendSecretFace = $derived(friendSecretId ? faceById.get(friendSecretId) ?? null : null);

  // Keep awake + step Fizzwick aside during active board play
  const onBoard = $derived(stage === 'pick' || stage === 'play');
  $effect(() => {
    if (!onBoard) return;
    const stopWake = holdAwake();
    const stopFizz = stepAside();
    return () => {
      stopWake();
      stopFizz();
    };
  });

  // Re-send in-flight handshake or guess messages if the peer link briefly flickers and recovers.
  let wasLive = false;
  $effect(() => {
    const live = duet.live;
    if (live && !wasLive) {
      if (stage === 'pick' && myReady) sendMsg({ t: 'ready' });
      else if (stage === 'play' && waitingVerdict && pendingGuessId) sendMsg({ t: 'guess', id: pendingGuessId });
      else if (stage === 'over' && mySecretId && !friendSecretId) sendMsg({ t: 'reveal', secretId: mySecretId });
    }
    wasLive = live;
  });

  function sendMsg(msg: DuetWhoMsg) {
    duet.send(msg);
  }

  function resetRoundState(newFaces: BoardFace[], newDeckName: string) {
    faces = newFaces;
    deckName = newDeckName;
    pickedId = '';
    mySecretId = '';
    myReady = false;
    friendReady = false;
    flipped = [];
    undoStack = [];
    friendLeft = newFaces.length;
    accusing = false;
    accuseId = '';
    waitingVerdict = false;
    pendingGuessId = '';
    myMisses = 0;
    friendMisses = 0;
    statusBanner = '';
    winner = null;
    endReason = '';
    friendSecretId = '';
    wantRematch = false;
    friendRematch = false;
    stage = 'pick';
  }

  function finishRound(whoWon: 'me' | 'friend', reason: string, revealedFriendSecret?: string) {
    if (stage === 'over') return;
    stage = 'over';
    winner = whoWon;
    endReason = reason;
    accusing = false;
    accuseId = '';
    waitingVerdict = false;
    pendingGuessId = '';
    if (revealedFriendSecret) friendSecretId = revealedFriendSecret;
    if (mySecretId) sendMsg({ t: 'reveal', secretId: mySecretId });

    if (whoWon === 'me') { sfx.win(); haptic.correct(); }
    else { sfx.pass(); haptic.end(); }

    const me = duet.me || 'You';
    const other = duet.friend || 'Friend';
    record({
      game: 'who',
      packs: [deckName],
      title: whoWon === 'me' ? `${me} beat ${other}` : `${other} beat ${me}`,
      scores: whoWon === 'me'
        ? [{ name: me, score: 1 }, { name: other, score: 0 }]
        : [{ name: other, score: 1 }, { name: me, score: 0 }],
      details: [reason],
    });
  }

  // Handle incoming messages from the linked phone
  function handleIncoming(raw: unknown) {
    const msg = parseDuetMsg(raw, Math.max(syncTotal, 24));
    if (!msg) return;

    switch (msg.t) {
      case 'setup': {
        if (isHost) return;
        strikes = msg.strikes;
        syncError = '';
        if (msg.deck === 'builtin') {
          resetRoundState(builtinFaces(msg.seed), 'Built-in Faces');
          sfx.go();
        } else {
          deckName = msg.albumName;
          syncTotal = msg.total;
          syncDoneCount = 0;
          incomingPhotos = new Array(msg.total);
          stage = 'syncing';
        }
        break;
      }
      case 'photo': {
        if (isHost || stage !== 'syncing') return;
        if (msg.i < incomingPhotos.length && !incomingPhotos[msg.i]) {
          incomingPhotos[msg.i] = { id: msg.id, name: msg.name, photoUrl: msg.dataUrl };
          syncDoneCount = incomingPhotos.filter(Boolean).length;
        }
        break;
      }
      case 'sync-done': {
        if (isHost || stage !== 'syncing') return;
        const readyFaces = incomingPhotos.filter((f): f is BoardFace => !!f);
        if (readyFaces.length >= MIN_ALBUM_PHOTOS) {
          resetRoundState(readyFaces, deckName);
          sfx.go();
        } else {
          syncError = 'Not all photos arrived. Ask the host to try dealing again.';
          stage = 'setup';
        }
        break;
      }
      case 'ready': {
        friendReady = true;
        if (myReady && stage === 'pick') {
          stage = 'play';
          sfx.go();
          haptic.correct();
        }
        break;
      }
      case 'left': {
        friendLeft = msg.n;
        break;
      }
      case 'guess': {
        if (stage !== 'play' || !mySecretId) return;
        // Deterministic tie-breaker for simultaneous guesses: host's in-flight guess resolves first.
        if (waitingVerdict) {
          if (isHost) return;
          waitingVerdict = false;
          pendingGuessId = '';
        }
        const guessedName = faceById.get(msg.id)?.name ?? 'someone';
        const { msg: verdict, nextMisses } = buildVerdict(mySecretId, msg.id, friendMisses, strikes);
        friendMisses = nextMisses;
        sendMsg(verdict);
        if (verdict.over) {
          finishRound(
            verdict.hit ? 'friend' : 'me',
            verdict.hit ? `${friendName} guessed ${guessedName}!` : `${friendName} guessed ${guessedName} and missed!`,
          );
        } else {
          statusBanner = `${friendName} guessed ${guessedName} — wrong! (${strikes - nextMisses} strike left for ${friendName})`;
          sfx.correct();
          haptic.light();
        }
        break;
      }
      case 'verdict': {
        if (stage !== 'play' || !waitingVerdict) return;
        waitingVerdict = false;
        pendingGuessId = '';
        const guessedName = faceById.get(msg.guessId)?.name ?? 'someone';
        if (msg.over) {
          finishRound(
            msg.hit ? 'me' : 'friend',
            msg.hit ? `You guessed ${guessedName}!` : `You guessed ${guessedName} — wrong!`,
            msg.secretId,
          );
        } else {
          myMisses += 1;
          if (!flipped.includes(msg.guessId)) {
            undoStack = pushUndo(undoStack, flipped);
            flipped = [...flipped, msg.guessId];
            sendMsg({ t: 'left', n: remainingFaces(faces, flipped).length });
          }
          statusBanner = `${guessedName} wasn’t it! (${strikes - myMisses} strike left)`;
          sfx.pass();
          haptic.pass();
        }
        break;
      }
      case 'reveal': {
        if (stage === 'over') friendSecretId = msg.secretId;
        break;
      }
      case 'rematch': {
        friendRematch = true;
        if (wantRematch && isHost) {
          stage = 'setup';
          wantRematch = false;
          friendRematch = false;
        }
        break;
      }
    }
  }

  $effect(() => {
    const link = duet;
    link.hear = handleIncoming;
    return () => {
      if (link.hear === handleIncoming) link.hear = null;
    };
  });

  async function hostDeal() {
    if (!isHost || !duet.live) return;
    unlockAudio();
    syncError = '';
    if (!activeAlbum) {
      const seed = Math.floor(Math.random() * 0x7fffffff) + 1;
      const list = builtinFaces(seed);
      sendMsg({ t: 'setup', deck: 'builtin', seed, strikes });
      resetRoundState(list, 'Built-in Faces');
      sfx.go();
      haptic.light();
      return;
    }

    // Prepare & stream compact square photo thumbnails directly to the one friend
    stage = 'syncing';
    const ids = selectAlbumFaceIds(activeAlbum);
    const byId = new Map(activeAlbum.items.map((it) => [it.id, it]));
    const prepared: BoardFace[] = [];
    syncTotal = ids.length;
    syncDoneCount = 0;

    for (const itemId of ids) {
      const item = byId.get(itemId);
      const raw = await albums.getPhoto(activeAlbum.id, itemId);
      if (unmounted) return;
      if (!item || !raw) continue;
      const compact = await shrinkPhotoForSync(raw);
      if (unmounted) return;
      if (!compact) continue;
      prepared.push({ id: item.id, name: item.answer, photoUrl: compact });
      syncDoneCount = prepared.length;
    }

    if (!duet.live) {
      syncError = 'Connection dropped while preparing photos. Tap Deal Board once reconnected.';
      stage = 'setup';
      return;
    }

    if (prepared.length < MIN_ALBUM_PHOTOS) {
      syncError = 'Could not prepare enough photos from that album. Pick Built-in Faces or another album.';
      stage = 'setup';
      return;
    }

    sendMsg({ t: 'setup', deck: 'album', total: prepared.length, albumName: activeAlbum.name, strikes });
    for (let i = 0; i < prepared.length; i++) {
      if (unmounted) return;
      if (!duet.live) {
        syncError = 'Connection dropped while sending photos. Tap Deal Board once reconnected.';
        stage = 'setup';
        return;
      }
      const f = prepared[i];
      if (!f.photoUrl) continue;
      sendMsg({ t: 'photo', i, id: f.id, name: f.name, dataUrl: f.photoUrl });
      // Tiny yield keeps the peer buffer smooth for 12–24 thumbnails
      if (i % 3 === 2) await new Promise((r) => setTimeout(r, 25));
    }
    if (unmounted || !duet.live) {
      if (!unmounted) {
        syncError = 'Connection dropped while finishing sync. Tap Deal Board once reconnected.';
        stage = 'setup';
      }
      return;
    }
    sendMsg({ t: 'sync-done' });
    resetRoundState(prepared, activeAlbum.name);
    sfx.go();
    haptic.light();
  }

  function tapFace(id: string) {
    unlockAudio();
    if (stage === 'pick' && !myReady) {
      pickedId = id;
      sfx.tick();
      haptic.light();
      return;
    }
    if (stage !== 'play' || waitingVerdict) return;
    if (accusing) {
      accuseId = id;
      sfx.tick();
      haptic.light();
      return;
    }
    undoStack = pushUndo(undoStack, flipped);
    flipped = toggleFlip(flipped, id);
    sendMsg({ t: 'left', n: remainingFaces(faces, flipped).length });
    sfx.tap();
    haptic.light();
  }

  function undoFlip() {
    if (stage !== 'play' || accusing || waitingVerdict) return;
    unlockAudio();
    const { prev, stack } = popUndo(undoStack);
    if (!prev) return;
    flipped = prev;
    undoStack = stack;
    sendMsg({ t: 'left', n: remainingFaces(faces, flipped).length });
    sfx.tick();
    haptic.light();
  }

  function pickRandomSecret() {
    if (!faces.length || myReady) return;
    unlockAudio();
    pickedId = pick(faces).id;
    sfx.tick();
    haptic.light();
  }

  function lockSecret() {
    if (!pickedId || myReady || !duet.live) return;
    unlockAudio();
    mySecretId = pickedId;
    myReady = true;
    sendMsg({ t: 'ready' });
    if (friendReady) {
      stage = 'play';
      sfx.go();
      haptic.correct();
    } else {
      sfx.tap();
      haptic.light();
    }
  }

  function submitGuess() {
    if (!accuseId || waitingVerdict || !duet.live) return;
    unlockAudio();
    waitingVerdict = true;
    pendingGuessId = accuseId;
    accusing = false;
    sendMsg({ t: 'guess', id: accuseId });
    accuseId = '';
    sfx.tick();
    haptic.light();
  }

  function retryGuess() {
    if (!waitingVerdict || !pendingGuessId || !duet.live) return;
    unlockAudio();
    sendMsg({ t: 'guess', id: pendingGuessId });
    sfx.tick();
  }

  function cancelWaitingGuess() {
    waitingVerdict = false;
    pendingGuessId = '';
    sfx.tap();
  }

  function requestRematch() {
    unlockAudio();
    wantRematch = true;
    sendMsg({ t: 'rematch' });
    if (isHost) {
      stage = 'setup';
      wantRematch = false;
      friendRematch = false;
    }
    sfx.tap();
  }
</script>

<Screen title="{gameName('who')} · {friendName}" onback={() => back('/who')}>
  {#snippet trailing()}<Rules />{/snippet}

  {#if !duet.live}
    <div class="banner warn" role="status">Reconnecting to {friendName}…</div>
  {/if}

  {#if stage === 'setup'}
    {#if isHost}
      <section class="card section">
        <h3 class="label">Connected with {friendName}</h3>
        <p class="hint">Pick the faces deck and guess rule, then deal to both phones.</p>

        <div class="deck-list" role="radiogroup" aria-label="Faces deck">
          <button
            type="button"
            class="deck-pill"
            class:active={selectedDeck === 'builtin' || !activeAlbum}
            role="radio"
            aria-checked={selectedDeck === 'builtin' || !activeAlbum}
            data-tip="Deal the 24 illustrated built-in faces to both phones"
            onclick={() => { selectedDeck = 'builtin'; sfx.tick(); haptic.light(); }}
          >
            <span>🥸 24 Built-in Faces</span>
            <span class="badge">Instant</span>
          </button>
          {#each eligibleAlbums as album (album.id)}
            <button
              type="button"
              class="deck-pill"
              class:active={selectedDeck === album.id}
              role="radio"
              aria-checked={selectedDeck === album.id}
              data-tip="Use this My Photos album on both phones"
              onclick={() => { selectedDeck = album.id; sfx.tick(); haptic.light(); }}
            >
              <span>📷 {album.name}</span>
              <span class="badge">{Math.min(24, album.items.length)} photos</span>
            </button>
          {/each}
        </div>

        {#if activeAlbum}
          <p class="privacy-note">
            🔒 Compact thumbnails of <b>{activeAlbum.name}</b> will be sent directly to {friendName}’s phone only — never uploaded to any server.
          </p>
        {/if}

        <div class="field">
          <span class="field-label">Final guess rule</span>
          <Segmented
            label="Final guess rule"
            bind:value={strikes}
            options={[
              { value: 1, label: '1 shot', tip: 'One wrong final guess loses' },
              { value: 2, label: '2 strikes', tip: 'One spare guess before losing' },
            ]}
          />
        </div>

        {#if syncError}<p class="err" role="alert">{syncError}</p>{/if}
      </section>
    {:else}
      <div class="card center">
        <div class="big-emoji" aria-hidden="true">🥸</div>
        <h2>Connected with {friendName}!</h2>
        <p class="muted">Waiting for {friendName} to pick the deck and deal the board…</p>
        {#if syncError}<p class="err" role="alert">{syncError}</p>{/if}
      </div>
    {/if}

  {:else if stage === 'syncing'}
    <div class="card center" role="status" aria-live="polite">
      <div class="big-emoji" aria-hidden="true">📷</div>
      <h2>{isHost ? 'Sending photos…' : 'Receiving photos…'}</h2>
      <p class="muted">{syncDoneCount} / {syncTotal} thumbnails ready</p>
    </div>

  {:else if stage === 'over'}
    <div class="card center">
      <div class="big-emoji" aria-hidden="true">{winner === 'me' ? '🏆' : '🥸'}</div>
      <h2>{winner === 'me' ? 'You win!' : `${friendName} wins!`}</h2>
      <p class="muted">{endReason}</p>
      <div class="reveal-pair">
        {#if mySecretFace}
          <div class="reveal-card">
            <span class="reveal-who">Your secret</span>
            <div class="reveal-art">
              {#if mySecretFace.char}<Portrait char={mySecretFace.char} />{:else if mySecretFace.photoUrl}<img src={mySecretFace.photoUrl} alt={mySecretFace.name} />{/if}
            </div>
            <strong>{mySecretFace.name}</strong>
          </div>
        {/if}
        {#if friendSecretFace}
          <div class="reveal-card">
            <span class="reveal-who">{friendName}’s secret</span>
            <div class="reveal-art">
              {#if friendSecretFace.char}<Portrait char={friendSecretFace.char} />{:else if friendSecretFace.photoUrl}<img src={friendSecretFace.photoUrl} alt={friendSecretFace.name} />{/if}
            </div>
            <strong>{friendSecretFace.name}</strong>
          </div>
        {/if}
      </div>
    </div>

  {:else}
    <!-- PICK OR PLAY -->
    <div class="hud pinned-bg">
      {#if stage === 'pick'}
        <div class="pick-banner">
          <div class="pick-text">
            <strong>{myReady ? `Waiting for ${friendName}…` : 'Pick your secret face'}</strong>
            <span class="muted">
              {myReady
                ? `${mySecretFace?.name ?? ''} is locked in safely on your phone.`
                : `Tap a face below — ${friendName} never sees your pick.`}
            </span>
          </div>
          {#if !myReady}
            <Button size="sm" variant="secondary" onclick={pickRandomSecret} tip="Pick a random secret face">🎲 Random</Button>
          {/if}
        </div>
      {:else}
        <div class="play-hud">
          {#if mySecretFace}
            <div class="secret-chip">
              <span class="mini-pic">
                {#if mySecretFace.char}<Portrait char={mySecretFace.char} />{:else if mySecretFace.photoUrl}<img src={mySecretFace.photoUrl} alt="" />{/if}
              </span>
              <span class="secret-meta"><small>Your secret</small><b>{mySecretFace.name}</b></span>
            </div>
          {/if}
          <div class="counters">
            <span class="count-pill">You: <b>{standing}</b></span>
            <span class="count-pill friend">{friendName}: <b>{friendLeft}</b> left</span>
          </div>
          <button
            type="button"
            class="undo-btn"
            disabled={!undoStack.length || accusing || waitingVerdict}
            onclick={undoFlip}
            aria-label="Undo last flip"
            data-tip="Undo your last flip"
          >
            ↶ Undo
          </button>
        </div>
        {#if accusing}
          <div class="banner warn" role="status">
            <span>🎯 Tap who you think {friendName} picked!</span>
            <button type="button" class="mini-link" onclick={() => { accusing = false; accuseId = ''; }} data-tip="Cancel guessing">Cancel</button>
          </div>
        {:else if waitingVerdict}
          <div class="banner" role="status">
            <span>Checking your guess with {friendName}…</span>
            <span class="banner-acts">
              {#if duet.live}
                <button type="button" class="mini-link" onclick={retryGuess} data-tip="Resend your guess">Resend</button>
              {/if}
              <button type="button" class="mini-link" onclick={cancelWaitingGuess} data-tip="Cancel waiting for verdict">Cancel</button>
            </span>
          </div>
        {:else if statusBanner}
          <div class="banner" role="status">{statusBanner}</div>
        {/if}
      {/if}
    </div>

    <div class="grid" role="group" aria-label="Faces board">
      {#each faces as face (face.id)}
        <FaceCard
          {face}
          flipped={stage === 'play' && flipped.includes(face.id)}
          selected={(stage === 'pick' && pickedId === face.id) || (accusing && accuseId === face.id)}
          mode={stage === 'pick' ? 'pick' : accusing ? 'guess' : 'flip'}
          disabled={(stage === 'pick' && myReady) || waitingVerdict}
          onclick={() => tapFace(face.id)}
        />
      {/each}
    </div>
  {/if}

  {#snippet actions()}
    {#if stage === 'setup' && isHost}
      <Button size="lg" disabled={!duet.live} onclick={hostDeal} tip="Deal the chosen board to both phones">
        Deal Board
      </Button>
    {:else if stage === 'pick' && !myReady}
      {@const chosen = pickedId ? faceById.get(pickedId) : null}
      <Button size="lg" disabled={!chosen || !duet.live} onclick={lockSecret} tip="Lock in your secret face">
        {chosen ? `Lock in ${chosen.name}` : 'Tap a face above'}
      </Button>
    {:else if stage === 'play'}
      {#if accusing}
        {@const target = accuseId ? faceById.get(accuseId) : null}
        <div class="act-row">
          <Button variant="secondary" onclick={() => { accusing = false; accuseId = ''; }} tip="Cancel guessing">Cancel</Button>
          <Button disabled={!target || waitingVerdict || !duet.live} onclick={submitGuess} tip="Send your final guess">
            {target ? `Guess ${target.name}!` : 'Tap a face'}
          </Button>
        </div>
      {:else}
        <Button
          disabled={waitingVerdict || !duet.live}
          onclick={() => { unlockAudio(); accusing = true; accuseId = ''; }}
          tip="Accuse who you think your friend picked"
        >
          Make Final Guess
        </Button>
      {/if}
    {:else if stage === 'over'}
      {#if isHost}
        <Button size="lg" onclick={requestRematch} tip="Pick a deck and play another round">Play Again</Button>
      {:else}
        <Button size="lg" disabled={wantRematch || !duet.live} onclick={requestRematch} tip="Let the host know you want another round">
          {wantRematch ? `Waiting for ${friendName}…` : 'Play Again'}
        </Button>
      {/if}
    {/if}
  {/snippet}
</Screen>

<style>
  .card {
    background: var(--surface);
    border: 1.5px solid var(--line);
    border-radius: var(--r-lg);
    padding: var(--s-4);
  }
  .section { display: flex; flex-direction: column; gap: var(--s-3); }
  .center {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: var(--s-3);
    padding: var(--s-6) var(--s-4);
    margin: auto 0;
  }
  .big-emoji { font-size: 3.2rem; line-height: 1; }
  .center h2 { margin: 0; font-family: var(--font-display); font-size: 1.5rem; }
  .label { margin: 0; font-family: var(--font-display); font-size: 1rem; font-weight: 800; }
  .hint, .muted { margin: 0; color: var(--text-dim); font-size: 0.92rem; line-height: 1.38; }
  .err { margin: 0; color: var(--bad-ink); font-weight: 700; }
  .privacy-note {
    margin: 0;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--accent) 12%, var(--bg-sunk));
    border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line));
    font-size: 0.86rem;
    line-height: 1.35;
  }

  .deck-list { display: flex; flex-direction: column; gap: var(--s-2); }
  .deck-pill {
    width: 100%;
    min-height: var(--tap-sm);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    border: 1.5px solid var(--line-strong);
    background: var(--bg-sunk);
    color: var(--text);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    font-family: var(--font-display);
    font-weight: 700;
    text-align: left;
  }
  .deck-pill.active {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
  }
  .badge {
    font-size: 0.8rem;
    padding: 3px 9px;
    border-radius: var(--r-pill);
    background: var(--overlay-strong);
    color: var(--text-dim);
  }
  .field { display: flex; flex-direction: column; gap: var(--s-1); }
  .field-label { font-weight: 700; font-size: 0.9rem; color: var(--text-dim); }

  .hud {
    position: sticky;
    top: var(--screen-head);
    z-index: 15;
    margin: calc(-1 * var(--s-3)) calc(-1 * var(--gutter-r)) 0 calc(-1 * var(--gutter-l));
    padding: var(--s-2) var(--gutter-r) var(--s-2) var(--gutter-l);
    display: flex;
    flex-direction: column;
    gap: var(--s-2);
    border-bottom: 1px solid var(--line);
  }
  .pick-banner { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); }
  .pick-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .pick-text strong { font-family: var(--font-display); font-size: 1rem; }

  .play-hud { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
  .secret-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--s-2);
    min-height: 44px;
    padding: 3px 10px 3px 4px;
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
  }
  .mini-pic { width: 36px; height: 36px; border-radius: 50%; overflow: hidden; flex: none; background: var(--bg-sunk); }
  .mini-pic img { width: 100%; height: 100%; object-fit: cover; }
  .secret-meta { display: flex; flex-direction: column; line-height: 1.1; }
  .secret-meta small { font-size: max(min(var(--text-floor), calc(0.74rem / var(--text-scale))), 0.74rem); color: var(--text-dim); font-weight: 600; }
  .secret-meta b { font-family: var(--font-display); font-size: 0.88rem; }

  .counters { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
  .count-pill {
    padding: 4px 10px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1px solid var(--line);
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--text-dim);
  }
  .count-pill b { color: var(--text); font-family: var(--font-display); }
  .count-pill.friend { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }

  .undo-btn {
    min-height: 44px;
    min-width: 44px;
    padding: 0 12px;
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.86rem;
    flex: none;
  }
  .undo-btn:disabled { opacity: 0.35; }

  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: var(--surface);
    border: 1.5px solid var(--line);
    font-size: 0.88rem;
    font-weight: 600;
  }
  .banner.warn {
    border-color: var(--c-gold);
    background: color-mix(in srgb, var(--c-gold) 16%, var(--surface));
  }
  .banner-acts { display: inline-flex; align-items: center; gap: var(--s-1); flex: none; }
  .mini-link { border: 0; background: none; color: var(--accent); font-weight: 800; min-height: 44px; padding: 0 8px; }

  .grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--s-2);
  }
  @media (min-width: 580px) {
    .grid { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  }

  .act-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-2); }
  .reveal-pair { width: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-3); }
  .reveal-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
  }
  .reveal-who { font-size: 0.8rem; color: var(--text-dim); font-weight: 700; }
  .reveal-art { width: min(116px, 100%); aspect-ratio: 1 / 1; border-radius: var(--r-sm); overflow: hidden; }
  .reveal-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .reveal-card strong { font-family: var(--font-display); font-size: 1.1rem; }
</style>
