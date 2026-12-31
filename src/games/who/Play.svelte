<script lang="ts">
  // Who's That? — Start screen + Solo vs Bot & 2P Pass-and-Play on one phone.
  import { onMount } from 'svelte';
  import { gameAbout, gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import Popup from '../../components/Popup.svelte';
  import RulesCard from '../../components/RulesCard.svelte';
  import Screen from '../../components/Screen.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import { stepAside } from '../../lib/fizz/fizz.svelte';
  import { haptic } from '../../lib/haptics';
  import { record } from '../../lib/history';
  import { albums, type PhotoAlbum } from '../../lib/pictures/albums.svelte';
  import { pick } from '../../lib/random';
  import { back, go } from '../../lib/router.svelte';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import FaceCard from './FaceCard.svelte';
  import Portrait from './Portrait.svelte';
  import Rules from './Rules.svelte';
  import {
    answerAsBot,
    applyAutoFlip,
    botGuess,
    buildAlbumFaces,
    builtinFaces,
    checkHonestAnswer,
    confirmPassSecret,
    createBotGame,
    createPassGame,
    endPassTurn,
    evaluateGuess,
    guessInPass,
    isEligibleAlbum,
    MIN_ALBUM_PHOTOS,
    pickBotQuestion,
    popUndo,
    pushUndo,
    remainingCandidates,
    remainingFaces,
    selectAlbumFaceIds,
    shouldBotGuess,
    toggleFlip,
    type BoardFace,
    type BotDifficulty,
    type BotGameState,
    type LocalGameState,
    type LocalMode,
    type StrikeRule,
  } from './logic';
  import { QUESTION_BY_ID, QUESTION_GROUPS, QUESTIONS, ROSTER_BY_ID, type QuestionGroup } from './roster';
  import { loadPrefs, loadSavedGame, saveLocalGame, savePrefs } from './store';

  const initialPrefs = loadPrefs();
  let mode = $state<LocalMode>(initialPrefs.mode);
  let difficulty = $state<BotDifficulty>(initialPrefs.difficulty);
  let strikes = $state<StrikeRule>(initialPrefs.strikes);
  let selectedDeck = $state<string>(initialPrefs.deck);
  let p1Name = $state<string>(initialPrefs.names[0]);
  let p2Name = $state<string>(initialPrefs.names[1]);

  let saved = $state<LocalGameState | null>(loadSavedGame());
  let game = $state<LocalGameState | null>(null);
  let faces = $state<BoardFace[]>([]);
  let loadingDeck = $state(false);
  let deckError = $state('');

  // Transient UI state during active play
  let pickedId = $state('');
  let accusing = $state(false);
  let accuseId = $state('');
  let askOpen = $state(false);
  let askGroup = $state<QuestionGroup>('accessories');
  let nudge = $state('');
  let passPeek = $state(false);
  let botFlash = $state('');
  let showLog = $state(false);

  onMount(() => {
    void albums.load();
  });

  const eligibleAlbums = $derived(albums.list.filter(isEligibleAlbum));
  const activeAlbum = $derived<PhotoAlbum | null>(
    mode === 'pass' && selectedDeck !== 'builtin'
      ? eligibleAlbums.find((a) => a.id === selectedDeck) ?? null
      : null,
  );

  // Persist setup preferences whenever changed
  $effect(() => {
    savePrefs({
      mode,
      difficulty,
      strikes,
      deck: selectedDeck,
      names: [p1Name.trim() || 'Player 1', p2Name.trim() || 'Player 2'],
    });
  });

  // Persist active local game so reloads keep progress (never writes photo bytes)
  $effect(() => {
    if (game) {
      saveLocalGame(game);
      if (game.phase === 'over') saved = null;
    }
  });

  // Keep screen awake & move Fizzwick aside while actively interacting with the board
  const onBoard = $derived(!!game && (game.phase === 'pick' || game.phase === 'play'));
  $effect(() => {
    if (!onBoard) return;
    const stopWake = holdAwake();
    const stopFizz = stepAside();
    return () => {
      stopWake();
      stopFizz();
    };
  });

  const rulesSummary = $derived(
    mode === 'bot'
      ? `${difficulty === 'hard' ? 'Hard' : 'Easy'} bot · ${strikes === 1 ? '1-shot guess' : '2 strikes'}`
      : `${p1Name.trim() || 'Player 1'} vs ${p2Name.trim() || 'Player 2'} · ${strikes === 1 ? '1-shot guess' : '2 strikes'}`,
  );

  // Helpers for current board
  const faceById = $derived(new Map(faces.map((f) => [f.id, f])));
  const currentFlipped = $derived<readonly string[]>(
    !game ? [] : game.mode === 'bot' ? game.flipped : game.flipped[game.active],
  );
  const currentUndoCount = $derived(
    !game ? 0 : game.mode === 'bot' ? game.undoStack.length : game.undoStacks[game.active].length,
  );
  const standingCount = $derived(remainingFaces(faces, currentFlipped).length);

  const botCandidates = $derived(game?.mode === 'bot' ? remainingCandidates(game.botAsked, game.botExcluded) : []);
  const pendingQuestion = $derived(
    game?.mode === 'bot' && game.pendingAnswer ? QUESTION_BY_ID.get(game.pendingAnswer.questionId) ?? null : null,
  );
  const pendingFlipCount = $derived.by(() => {
    if (!game || game.mode !== 'bot' || !game.pendingAnswer || !pendingQuestion) return 0;
    return applyAutoFlip(faces, game.flipped, pendingQuestion, game.pendingAnswer.answer).newlyFlipped.length;
  });
  const botQuestion = $derived(
    game?.mode === 'bot' && game.botPromptId ? QUESTION_BY_ID.get(game.botPromptId) ?? null : null,
  );
  const askedByPlayerMap = $derived(
    new Map(game?.mode === 'bot' ? game.playerAsked.map((a) => [a.questionId, a.answer]) : []),
  );

  const mySecretFace = $derived<BoardFace | null>(
    !game
      ? null
      : game.mode === 'bot'
        ? faceById.get(game.playerSecretId) ?? null
        : faceById.get(game.secrets[game.active]) ?? null,
  );

  async function resolvePhotosForPass(albumId: string, faceIds: readonly string[]): Promise<BoardFace[] | null> {
    await albums.load();
    const album = albums.list.find((a) => a.id === albumId);
    if (!album) return null;
    const map = new Map<string, string>();
    await Promise.all(
      faceIds.map(async (id) => {
        const url = await albums.getPhoto(albumId, id);
        if (url) map.set(id, url);
      }),
    );
    const built = buildAlbumFaces(album, faceIds, map);
    return built.length >= MIN_ALBUM_PHOTOS ? built : null;
  }

  function resetTransient() {
    pickedId = '';
    accusing = false;
    accuseId = '';
    askOpen = false;
    nudge = '';
    passPeek = false;
    botFlash = '';
    showLog = false;
  }

  async function startFresh() {
    unlockAudio();
    deckError = '';
    resetTransient();
    if (mode === 'bot') {
      const next = createBotGame(difficulty, strikes);
      faces = builtinFaces(next.seed);
      game = next;
      saved = null;
      sfx.go();
      haptic.light();
      return;
    }

    // 2P Pass-and-Play
    if (activeAlbum) {
      loadingDeck = true;
      const ids = selectAlbumFaceIds(activeAlbum);
      const resolved = await resolvePhotosForPass(activeAlbum.id, ids);
      loadingDeck = false;
      if (!resolved) {
        deckError = 'Could not load enough photos from that album. Pick another album or Built-in Faces.';
        return;
      }
      faces = resolved;
      game = createPassGame({
        names: [p1Name, p2Name],
        strikes,
        deck: activeAlbum.id,
        deckName: activeAlbum.name,
        faceIds: resolved.map((f) => f.id),
      });
    } else {
      const next = createPassGame({
        names: [p1Name, p2Name],
        strikes,
        deck: 'builtin',
        deckName: 'Built-in Faces',
      });
      faces = builtinFaces(next.seed);
      game = next;
    }
    saved = null;
    sfx.go();
    haptic.light();
  }

  async function resumeSaved() {
    if (!saved) return;
    unlockAudio();
    deckError = '';
    resetTransient();
    if (saved.mode === 'bot') {
      faces = builtinFaces(saved.seed);
      game = saved;
      sfx.tap();
      return;
    }
    let resolved: BoardFace[] | null;
    if (saved.deck === 'builtin') {
      resolved = builtinFaces(saved.seed);
    } else {
      loadingDeck = true;
      resolved = await resolvePhotosForPass(saved.deck, saved.faceIds);
      loadingDeck = false;
    }
    const idSet = resolved ? new Set(resolved.map((f) => f.id)) : null;
    if (!resolved || !idSet || saved.secrets.some((s) => s && !idSet.has(s))) {
      deckError = 'That saved photo album changed or is no longer available.';
      saved = null;
      saveLocalGame(null);
      return;
    }
    faces = resolved;
    // Always pass through the privacy handoff screen on Pass-and-Play resume once secrets/turns exist.
    const needsCover = saved.phase !== 'handoff' && (saved.phase === 'play' || !!saved.secrets[0]);
    game = needsCover ? { ...saved, phase: 'handoff', afterHandoff: saved.phase as 'pick' | 'play' } : saved;
    sfx.tap();
  }

  function discardSaved() {
    saved = null;
    saveLocalGame(null);
    sfx.tap();
  }

  function leaveToSetup() {
    if (game && game.phase !== 'over') saved = game;
    game = null;
    resetTransient();
  }

  function recordResult(finalGame: LocalGameState) {
    if (finalGame.phase !== 'over' || finalGame.winner === null) return;
    if (finalGame.mode === 'bot') {
      const won = finalGame.winner === 'player';
      const botLabel = finalGame.difficulty === 'hard' ? 'Hard Bot' : 'Easy Bot';
      record({
        game: 'who',
        packs: ['Built-in Faces'],
        title: won ? `Beat ${botLabel} in ${finalGame.turns} turns` : `${botLabel} won in ${finalGame.turns} turns`,
        scores: [
          { name: 'You', score: won ? 1 : 0 },
          { name: botLabel, score: won ? 0 : 1 },
        ],
        details: [finalGame.endReason],
      });
    } else {
      const w = finalGame.winner;
      const l = w === 0 ? 1 : 0;
      record({
        game: 'who',
        packs: [finalGame.deckName],
        title: `${finalGame.names[w]} beat ${finalGame.names[l]}`,
        scores: [
          { name: finalGame.names[w], score: 1 },
          { name: finalGame.names[l], score: 0 },
        ],
        details: [finalGame.endReason],
      });
    }
  }

  // --- Secret picking ---

  function pickRandomSecret() {
    if (!faces.length) return;
    unlockAudio();
    pickedId = pick(faces).id;
    sfx.tick();
    haptic.light();
  }

  function confirmSecret() {
    if (!game || !pickedId) return;
    unlockAudio();
    if (game.mode === 'bot') {
      game = { ...game, playerSecretId: pickedId, phase: 'play', turn: 'player' };
      pickedId = '';
      sfx.go();
      haptic.correct();
    } else {
      game = confirmPassSecret(game, pickedId);
      pickedId = '';
      passPeek = false;
      sfx.go();
      haptic.correct();
    }
  }

  // --- Flipping & Undo ---

  function tapFace(id: string) {
    if (!game) return;
    unlockAudio();
    if (game.phase === 'pick') {
      pickedId = id;
      sfx.tick();
      haptic.light();
      return;
    }
    if (game.phase !== 'play') return;

    if (accusing) {
      accuseId = id;
      sfx.tick();
      haptic.light();
      return;
    }

    if (game.mode === 'bot') {
      const nextUndo = pushUndo(game.undoStack, game.flipped);
      const nextFlipped = toggleFlip(game.flipped, id);
      game = { ...game, flipped: nextFlipped, undoStack: nextUndo };
      sfx.tap();
      haptic.light();
    } else {
      const i = game.active;
      const flipped: [readonly string[], readonly string[]] = [game.flipped[0], game.flipped[1]];
      const undoStacks: [readonly (readonly string[])[], readonly (readonly string[])[]] = [game.undoStacks[0], game.undoStacks[1]];
      undoStacks[i] = pushUndo(undoStacks[i], flipped[i]);
      flipped[i] = toggleFlip(flipped[i], id);
      game = { ...game, flipped, undoStacks };
      sfx.tap();
      haptic.light();
    }
  }

  function undoFlip() {
    if (!game || game.phase !== 'play') return;
    unlockAudio();
    if (game.mode === 'bot') {
      const { prev, stack } = popUndo(game.undoStack);
      if (!prev) return;
      game = { ...game, flipped: prev, undoStack: stack };
    } else {
      const i = game.active;
      const { prev, stack } = popUndo(game.undoStacks[i]);
      if (!prev) return;
      const flipped: [readonly string[], readonly string[]] = [game.flipped[0], game.flipped[1]];
      const undoStacks: [readonly (readonly string[])[], readonly (readonly string[])[]] = [game.undoStacks[0], game.undoStacks[1]];
      flipped[i] = prev;
      undoStacks[i] = stack;
      game = { ...game, flipped, undoStacks };
    }
    sfx.tick();
    haptic.light();
  }

  // --- Bot mode flow ---

  function askBotQuestion(questionId: string) {
    if (!game || game.mode !== 'bot' || game.phase !== 'play' || game.turn !== 'player' || game.pendingAnswer) return;
    const q = QUESTION_BY_ID.get(questionId);
    const ans = answerAsBot(game.botSecretId, questionId);
    if (!q || ans === null) return;
    unlockAudio();
    askOpen = false;
    botFlash = '';
    const already = game.playerAsked.some((a) => a.questionId === questionId);
    const playerAsked = already ? game.playerAsked : [...game.playerAsked, { questionId, answer: ans }];
    game = {
      ...game,
      playerAsked,
      pendingAnswer: { questionId, answer: ans, flippedYet: false },
      log: [...game.log, { actor: 'player', kind: 'ask', text: q.label, answer: ans }],
    };
    if (ans) { sfx.correct(); haptic.light(); }
    else { sfx.tap(); haptic.light(); }
  }

  function autoFlipPending() {
    if (!game || game.mode !== 'bot' || !game.pendingAnswer || !pendingQuestion) return;
    unlockAudio();
    const { nextFlipped, newlyFlipped } = applyAutoFlip(faces, game.flipped, pendingQuestion, game.pendingAnswer.answer);
    if (!newlyFlipped.length) return;
    game = {
      ...game,
      flipped: nextFlipped,
      undoStack: pushUndo(game.undoStack, game.flipped),
      pendingAnswer: { ...game.pendingAnswer, flippedYet: true },
    };
    sfx.reveal();
    haptic.light();
  }

  function startBotTurn(state: BotGameState) {
    const candidates = remainingCandidates(state.botAsked, state.botExcluded);
    if (shouldBotGuess(candidates, state.difficulty)) {
      const guess = botGuess(candidates);
      const hit = evaluateGuess(state.playerSecretId, guess.id);
      const entry = { actor: 'bot' as const, kind: 'guess' as const, text: `Bot guessed ${guess.name}`, hit };
      if (hit) {
        const final: BotGameState = {
          ...state,
          phase: 'over',
          turn: 'bot',
          pendingAnswer: null,
          botPromptId: null,
          winner: 'bot',
          turns: state.turns + 1,
          endReason: `Bot guessed ${guess.name}!`,
          log: [...state.log, entry],
        };
        game = final;
        sfx.pass();
        haptic.end();
        recordResult(final);
        return;
      }
      const nextBotMisses = state.botMisses + 1;
      if (nextBotMisses >= state.strikes) {
        const final: BotGameState = {
          ...state,
          phase: 'over',
          turn: 'player',
          pendingAnswer: null,
          botPromptId: null,
          botMisses: nextBotMisses,
          winner: 'player',
          turns: state.turns + 1,
          endReason: `Bot guessed ${guess.name} and missed!`,
          log: [...state.log, entry],
        };
        game = final;
        sfx.win();
        haptic.correct();
        recordResult(final);
        return;
      }
      // 2-strikes: bot missed once, exclude that character from bot's candidate pool
      botFlash = `Bot guessed ${guess.name} — wrong! (${state.strikes - nextBotMisses} strike left for Bot)`;
      game = {
        ...state,
        turn: 'player',
        pendingAnswer: null,
        botPromptId: null,
        botMisses: nextBotMisses,
        botExcluded: [...(state.botExcluded ?? []), guess.id],
        turns: state.turns + 1,
        log: [...state.log, entry],
      };
      sfx.correct();
      haptic.light();
      return;
    }

    const askedSet = new Set(state.botAsked.map((a) => a.questionId));
    const q = pickBotQuestion(candidates, askedSet, state.difficulty);
    if (!q) {
      // Defensive fallback: guess immediately
      const guess = botGuess(candidates);
      const hit = evaluateGuess(state.playerSecretId, guess.id);
      const final: BotGameState = {
        ...state,
        phase: 'over',
        winner: hit ? 'bot' : 'player',
        pendingAnswer: null,
        botPromptId: null,
        turns: state.turns + 1,
        endReason: hit ? `Bot guessed ${guess.name}!` : `Bot guessed ${guess.name} and missed!`,
        log: [...state.log, { actor: 'bot', kind: 'guess', text: `Bot guessed ${guess.name}`, hit }],
      };
      game = final;
      if (hit) { sfx.pass(); haptic.end(); } else { sfx.win(); haptic.correct(); }
      recordResult(final);
      return;
    }

    nudge = '';
    game = {
      ...state,
      turn: 'bot',
      pendingAnswer: null,
      botPromptId: q.id,
      turns: state.turns + 1,
    };
    sfx.tick();
  }

  function finishPlayerTurn() {
    if (!game || game.mode !== 'bot' || game.phase !== 'play' || game.turn !== 'player') return;
    unlockAudio();
    accusing = false;
    accuseId = '';
    startBotTurn(game);
  }

  function replyToBot(claimed: boolean) {
    if (!game || game.mode !== 'bot' || !game.botPromptId || !botQuestion) return;
    unlockAudio();
    const secret = ROSTER_BY_ID.get(game.playerSecretId);
    if (secret && !checkHonestAnswer(secret, botQuestion, claimed)) {
      const truth = botQuestion.matches(secret) ? 'Yes' : 'No';
      nudge = `Look closely at ${secret.name} — the honest answer is "${truth}"! Tap ${truth} to keep it fair.`;
      sfx.pass();
      haptic.pass();
      return;
    }
    nudge = '';
    const nextBotAsked = [...game.botAsked, { questionId: botQuestion.id, answer: claimed }];
    const nextLeft = remainingCandidates(nextBotAsked, game.botExcluded).length;
    botFlash = `Bot asked "${botQuestion.label}" → ${claimed ? 'Yes' : 'No'} (Bot has ${nextLeft} left)`;
    game = {
      ...game,
      botAsked: nextBotAsked,
      botPromptId: null,
      turn: 'player',
      log: [...game.log, { actor: 'bot', kind: 'ask', text: botQuestion.label, answer: claimed }],
    };
    sfx.tap();
    haptic.light();
  }

  // --- Final Guess (both Bot & Pass modes) ---

  function submitGuess() {
    if (!game || game.phase !== 'play' || !accuseId) return;
    unlockAudio();
    const target = faceById.get(accuseId);
    if (!target) return;

    if (game.mode === 'bot') {
      const hit = evaluateGuess(game.botSecretId, accuseId);
      const entry = { actor: 'player' as const, kind: 'guess' as const, text: `You guessed ${target.name}`, hit };
      accusing = false;
      accuseId = '';
      if (hit) {
        const final: BotGameState = {
          ...game,
          phase: 'over',
          winner: 'player',
          pendingAnswer: null,
          turns: game.turns + 1,
          endReason: `You guessed ${target.name}!`,
          log: [...game.log, entry],
        };
        game = final;
        sfx.win();
        haptic.correct();
        recordResult(final);
        return;
      }
      const nextMisses = game.playerMisses + 1;
      if (nextMisses >= game.strikes) {
        const final: BotGameState = {
          ...game,
          playerMisses: nextMisses,
          phase: 'over',
          winner: 'bot',
          pendingAnswer: null,
          turns: game.turns + 1,
          endReason: `You guessed ${target.name} — wrong!`,
          log: [...game.log, entry],
        };
        game = final;
        sfx.pass();
        haptic.end();
        recordResult(final);
        return;
      }
      // 2-strikes: flip that wrong face down & pass turn to bot
      const nextFlipped = game.flipped.includes(target.id) ? [...game.flipped] : [...game.flipped, target.id];
      const nextUndo = game.flipped.includes(target.id) ? game.undoStack : pushUndo(game.undoStack, game.flipped);
      botFlash = `${target.name} wasn’t it! (${game.strikes - nextMisses} strike left)`;
      const updated: BotGameState = {
        ...game,
        playerMisses: nextMisses,
        flipped: nextFlipped,
        undoStack: nextUndo,
        pendingAnswer: null,
        log: [...game.log, entry],
      };
      sfx.pass();
      haptic.pass();
      startBotTurn(updated);
      return;
    }

    // Pass-and-Play
    const { state: next, hit } = guessInPass(game, accuseId, target.name);
    accusing = false;
    accuseId = '';
    passPeek = false;
    game = next;
    if (next.phase === 'over') {
      if (hit) { sfx.win(); haptic.correct(); } else { sfx.pass(); haptic.end(); }
      recordResult(next);
    } else {
      botFlash = `${target.name} wasn’t it — 1 strike left!`;
      sfx.pass();
      haptic.pass();
    }
  }

  function readyAfterHandoff() {
    if (!game || game.mode !== 'pass' || game.phase !== 'handoff') return;
    unlockAudio();
    passPeek = false;
    pickedId = '';
    accusing = false;
    accuseId = '';
    game = { ...game, phase: game.afterHandoff };
    sfx.tap();
    haptic.light();
  }

  function passToNextPlayer() {
    if (!game || game.mode !== 'pass' || game.phase !== 'play') return;
    unlockAudio();
    accusing = false;
    accuseId = '';
    passPeek = false;
    botFlash = '';
    game = endPassTurn(game);
    sfx.tap();
    haptic.light();
  }
</script>

{#if !game}
  <!-- START / SETUP SCREEN -->
  <Screen title={gameName('who')} about={gameAbout('who')} onback={() => back('/')}>
    {#snippet trailing()}<Rules />{/snippet}

    {#if saved}
      <div class="card resume">
        <div class="resume-copy">
          <strong>Game in progress</strong>
          <p class="muted">
            {saved.mode === 'bot'
              ? `Solo vs ${saved.difficulty === 'hard' ? 'Hard' : 'Easy'} Bot · ${24 - saved.flipped.length} left`
              : `${saved.names[0]} vs ${saved.names[1]} · ${saved.deckName}`}
          </p>
        </div>
        <div class="resume-btns">
          <Button size="sm" onclick={resumeSaved} tip="Continue your saved game">Resume</Button>
          <Button size="sm" variant="ghost" onclick={discardSaved} tip="Delete the saved game">Discard</Button>
        </div>
      </div>
    {/if}

    <section class="card section">
      <h3 class="label">Play on this phone</h3>
      <Segmented
        label="Local mode"
        bind:value={mode}
        options={[
          { value: 'bot', label: 'Solo vs Bot', tip: 'Play against an Easy or Hard bot' },
          { value: 'pass', label: '2P One Phone', tip: 'Pass one phone back and forth with a cover screen' },
        ]}
      />
      <p class="hint">
        {#if mode === 'bot'}
          Ask yes-or-no questions from the list and outsmart the Bot.
        {:else}
          Ask yes-or-no questions out loud and pass the phone between turns.
        {/if}
      </p>
    </section>

    <section class="card section">
      <h3 class="label">Two phones</h3>
      <p class="hint">Each player sees their own board and how many faces their friend has left.</p>
      <div class="two-row">
        <Button variant="secondary" onclick={() => go('/who/open')} tip="Open a two-phone room and show a QR code">
          Open room
        </Button>
        <Button variant="secondary" onclick={() => go('/who/join')} tip="Join a friend’s two-phone room with a code">
          Join room
        </Button>
      </div>
      {#if !eligibleAlbums.length}
        <p class="hint">
          Want to use your own photos in 2P? Add {MIN_ALBUM_PHOTOS}+ photos in
          <button type="button" class="link-btn" onclick={() => go('/reveal')} data-tip="Open Picture Reveal to create a My Photos album">My Photos</button>.
        </p>
      {/if}
    </section>

    <section class="card section">
      <h3 class="label">Faces deck</h3>
      {#if mode === 'bot'}
        <div class="deck-pill active">
          <span>🥸 24 Built-in Faces</span>
          <span class="badge">Bot ready</span>
        </div>
        <p class="hint">Solo vs Bot uses the 24 built-in faces so the Bot can answer and deduce traits. Switch to 2P One Phone or Two Phones to use My Photos albums.</p>
      {:else}
        <div class="deck-list" role="radiogroup" aria-label="Faces deck">
          <button
            type="button"
            class="deck-pill"
            class:active={selectedDeck === 'builtin' || !activeAlbum}
            role="radio"
            aria-checked={selectedDeck === 'builtin' || !activeAlbum}
            data-tip="Play with the 24 illustrated built-in faces"
            onclick={() => { selectedDeck = 'builtin'; sfx.tick(); haptic.light(); }}
          >
            <span>🥸 24 Built-in Faces</span>
            <span class="badge">24 faces</span>
          </button>
          {#each eligibleAlbums as album (album.id)}
            <button
              type="button"
              class="deck-pill"
              class:active={selectedDeck === album.id}
              role="radio"
              aria-checked={selectedDeck === album.id}
              data-tip="Play with photos from this local album"
              onclick={() => { selectedDeck = album.id; sfx.tick(); haptic.light(); }}
            >
              <span>📷 {album.name}</span>
              <span class="badge">{Math.min(24, album.items.length)} photos</span>
            </button>
          {/each}
        </div>
        {#if !eligibleAlbums.length}
          <p class="hint">
            Want to play with friends’ photos? Create a My Photos album with at least {MIN_ALBUM_PHOTOS} photos in
            <button type="button" class="link-btn" onclick={() => go('/reveal')} data-tip="Open Picture Reveal to create or edit My Photos albums">Picture Reveal</button>.
          </p>
        {/if}
      {/if}
      {#if deckError}<p class="err" role="alert">{deckError}</p>{/if}
    </section>

    {#snippet actions()}
      <RulesCard compact summary={rulesSummary}>
        {#if mode === 'bot'}
          <div class="field">
            <span class="field-label">Bot skill</span>
            <Segmented
              label="Bot difficulty"
              bind:value={difficulty}
              options={[
                { value: 'easy', label: 'Easy', tip: 'Asks looser questions and guesses early' },
                { value: 'hard', label: 'Hard', tip: 'Splits the remaining faces close to 50/50' },
              ]}
            />
          </div>
        {:else}
          <div class="names-grid">
            <label class="field">
              <span class="field-label">Player 1</span>
              <input type="text" maxlength="20" bind:value={p1Name} placeholder="Player 1" />
            </label>
            <label class="field">
              <span class="field-label">Player 2</span>
              <input type="text" maxlength="20" bind:value={p2Name} placeholder="Player 2" />
            </label>
          </div>
        {/if}
        <div class="field">
          <span class="field-label">Final guess rule</span>
          <Segmented
            label="Final guess rule"
            bind:value={strikes}
            options={[
              { value: 1, label: '1 shot', tip: 'One wrong final guess loses the game' },
              { value: 2, label: '2 strikes', tip: 'You get one spare guess before losing' },
            ]}
          />
        </div>
      </RulesCard>
      <Button size="lg" disabled={loadingDeck} onclick={startFresh} tip="Deal the board and pick your secret face">
        {loadingDeck ? 'Loading photos…' : 'Start Game'}
      </Button>
    {/snippet}
  </Screen>

{:else if game.mode === 'pass' && game.phase === 'handoff'}
  <!-- PRIVACY HANDOFF SCREEN (2P PASS-AND-PLAY) -->
  <Screen title={gameName('who')} onback={leaveToSetup} backLabel="Back to setup">
    {#snippet trailing()}<Rules />{/snippet}
    <div class="handoff card">
      <div class="handoff-icon" aria-hidden="true">🙈</div>
      <h2>Pass to {game.names[game.active]}</h2>
      <p class="muted">
        {#if game.afterHandoff === 'pick'}
          Don’t peek! {game.names[game.active]} is about to pick a secret face.
        {:else}
          Don’t peek! Hand the phone over so {game.names[game.active]} can check their board.
        {/if}
      </p>
      {#if botFlash}<p class="status-pill">{botFlash}</p>{/if}
      <Button size="lg" onclick={readyAfterHandoff} tip="Reveal your board now that you have the phone">
        I’m {game.names[game.active]} — Ready
      </Button>
    </div>
  </Screen>

{:else if game.phase === 'over'}
  <!-- GAME OVER / REVEAL SCREEN -->
  {@const p1Face = game.mode === 'bot' ? faceById.get(game.playerSecretId) : faceById.get(game.secrets[0])}
  {@const p2Face = game.mode === 'bot' ? faceById.get(game.botSecretId) : faceById.get(game.secrets[1])}
  {@const winHeadline =
    game.mode === 'bot'
      ? game.winner === 'player' ? 'You got it!' : 'Bot got you!'
      : `${game.names[game.winner ?? 0]} wins!`}
  <Screen title={gameName('who')} onback={leaveToSetup} backLabel="Back to setup">
    {#snippet trailing()}<Rules />{/snippet}
    <div class="over card">
      <div class="trophy" aria-hidden="true">{game.mode === 'bot' && game.winner === 'bot' ? '🤖' : '🏆'}</div>
      <h2>{winHeadline}</h2>
      <p class="muted">{game.endReason} · {game.turns} {game.turns === 1 ? 'turn' : 'turns'}</p>

      <div class="reveal-pair">
        {#if p1Face}
          <div class="reveal-card">
            <span class="reveal-who">{game.mode === 'bot' ? 'Your secret' : `${game.names[0]}’s secret`}</span>
            <div class="reveal-art">
              {#if p1Face.char}<Portrait char={p1Face.char} />{:else if p1Face.photoUrl}<img src={p1Face.photoUrl} alt={p1Face.name} />{/if}
            </div>
            <strong>{p1Face.name}</strong>
          </div>
        {/if}
        {#if p2Face}
          <div class="reveal-card">
            <span class="reveal-who">{game.mode === 'bot' ? 'Bot’s secret' : `${game.names[1]}’s secret`}</span>
            <div class="reveal-art">
              {#if p2Face.char}<Portrait char={p2Face.char} />{:else if p2Face.photoUrl}<img src={p2Face.photoUrl} alt={p2Face.name} />{/if}
            </div>
            <strong>{p2Face.name}</strong>
          </div>
        {/if}
      </div>

      {#if game.log.length}
        <button type="button" class="log-toggle" onclick={() => (showLog = !showLog)} data-tip="Show or hide the questions and guesses from this round">
          {showLog ? 'Hide' : 'Show'} round log ({game.log.length})
        </button>
        {#if showLog}
          <ul class="log-list">
            {#each game.log as item, idx (idx)}
              <li>
                <span class="who-tag">{item.actor === 'player' ? 'You' : item.actor === 'bot' ? 'Bot' : item.actor === 'p1' ? game.mode === 'pass' ? game.names[0] : 'P1' : game.mode === 'pass' ? game.names[1] : 'P2'}</span>
                <span>{item.text}</span>
                {#if item.kind === 'ask'}
                  <b class:yes={item.answer} class:no={!item.answer}>{item.answer ? 'Yes' : 'No'}</b>
                {:else}
                  <b class:yes={item.hit} class:no={!item.hit}>{item.hit ? 'Hit!' : 'Miss'}</b>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </div>

    {#snippet actions()}
      <Button size="lg" onclick={startFresh} tip="Deal a fresh board with the same settings">Play Again</Button>
      <Button variant="secondary" onclick={leaveToSetup} tip="Change mode, bot skill or photo deck">Change Mode</Button>
    {/snippet}
  </Screen>

{:else}
  <!-- ACTIVE BOARD: PICK SECRET OR PLAY -->
  <Screen
    title={game.mode === 'bot' ? `${gameName('who')} · Bot` : `${game.names[game.active]}’s Board`}
    onback={leaveToSetup}
    backLabel="Back to setup"
  >
    {#snippet trailing()}<Rules />{/snippet}

    <!-- Sticky compact HUD -->
    <div class="hud pinned-bg">
      {#if game.phase === 'pick'}
        <div class="pick-banner">
          <div class="pick-text">
            <strong>
              {game.mode === 'bot' ? 'Pick your secret face' : `${game.names[game.active]}: pick your secret`}
            </strong>
            <span class="muted">Tap any face below — the other side tries to guess it.</span>
          </div>
          <Button size="sm" variant="secondary" onclick={pickRandomSecret} tip="Let fate pick a random secret face">
            🎲 Random
          </Button>
        </div>
      {:else}
        <div class="play-hud">
          <!-- Secret mini-preview (masked by default in Pass mode) -->
          {#if mySecretFace}
            {#if game.mode === 'pass'}
              <button
                type="button"
                class="secret-chip"
                onclick={() => { passPeek = !passPeek; sfx.tick(); haptic.light(); }}
                aria-pressed={passPeek}
                data-tip="Tap to peek at or hide your secret face"
              >
                {#if passPeek}
                  <span class="mini-pic">
                    {#if mySecretFace.char}<Portrait char={mySecretFace.char} />{:else if mySecretFace.photoUrl}<img src={mySecretFace.photoUrl} alt="" />{/if}
                  </span>
                  <span class="secret-meta"><small>Secret</small><b>{mySecretFace.name}</b></span>
                {:else}
                  <span class="mini-pic hidden-pic" aria-hidden="true">🥸</span>
                  <span class="secret-meta"><small>Secret</small><b>Tap to peek</b></span>
                {/if}
              </button>
            {:else}
              <div class="secret-chip static">
                <span class="mini-pic">
                  {#if mySecretFace.char}<Portrait char={mySecretFace.char} />{:else if mySecretFace.photoUrl}<img src={mySecretFace.photoUrl} alt="" />{/if}
                </span>
                <span class="secret-meta"><small>Your secret</small><b>{mySecretFace.name}</b></span>
              </div>
            {/if}
          {/if}

          <div class="counters">
            <span class="count-pill"><b>{standingCount}</b> / {faces.length} left</span>
            {#if game.mode === 'bot'}
              <span class="count-pill bot">🤖 Bot: <b>{botCandidates.length}</b></span>
            {/if}
          </div>

          <button
            type="button"
            class="undo-btn"
            disabled={!currentUndoCount || accusing}
            onclick={undoFlip}
            aria-label="Undo last flip"
            data-tip="Undo your last tile flip or auto-flip"
          >
            ↶ Undo
          </button>
        </div>

        <!-- Turn / Status Banner -->
        {#if accusing}
          <div class="turn-bar warn" role="status">
            <span>🎯 Tap who you think {game.mode === 'bot' ? 'the Bot' : game.names[game.active === 0 ? 1 : 0]} picked!</span>
            <button type="button" class="mini-link" onclick={() => { accusing = false; accuseId = ''; }} data-tip="Cancel guessing and go back to flipping">Cancel</button>
          </div>
        {:else if game.mode === 'bot' && game.turn === 'bot' && botQuestion}
          <div class="bot-ask" role="status">
            <div class="bot-ask-q">
              <span class="bot-tag">🤖 Bot asks</span>
              <strong>{botQuestion.label}</strong>
            </div>
            {#if nudge}<p class="nudge" role="alert">{nudge}</p>{/if}
            <div class="yn-row">
              <Button size="sm" onclick={() => replyToBot(true)} tip="Answer Yes about your secret face">Yes</Button>
              <Button size="sm" variant="secondary" onclick={() => replyToBot(false)} tip="Answer No about your secret face">No</Button>
            </div>
          </div>
        {:else if game.mode === 'bot' && game.pendingAnswer && pendingQuestion}
          <div class="answer-bar" role="status">
            <div class="answer-top">
              <span>{pendingQuestion.label}</span>
              <span class="ans-badge" class:yes={game.pendingAnswer.answer} class:no={!game.pendingAnswer.answer}>
                {game.pendingAnswer.answer ? 'YES!' : 'NO'}
              </span>
            </div>
            <div class="answer-actions">
              {#if pendingFlipCount > 0}
                <Button size="sm" onclick={autoFlipPending} tip="Automatically flip down every face that doesn’t match the Bot’s answer">
                  Flip {pendingFlipCount} that don’t match
                </Button>
              {:else}
                <span class="muted small">Board matches that answer!</span>
              {/if}
              <Button size="sm" variant="secondary" onclick={finishPlayerTurn} tip="Finish flipping and let the Bot take its turn">
                End turn →
              </Button>
            </div>
          </div>
        {:else if botFlash}
          <div class="turn-bar" role="status">{botFlash}</div>
        {/if}
      {/if}
    </div>

    <!-- Face Grid: 4 columns on phones, 6 columns on wide/unfolded screens -->
    <div class="grid" role="group" aria-label="Faces board">
      {#each faces as face (face.id)}
        {@const isFlipped = game.phase === 'play' && currentFlipped.includes(face.id)}
        {@const isSelected = (game.phase === 'pick' && pickedId === face.id) || (accusing && accuseId === face.id)}
        <FaceCard
          {face}
          flipped={isFlipped}
          selected={isSelected}
          mode={game.phase === 'pick' ? 'pick' : accusing ? 'guess' : 'flip'}
          disabled={game.mode === 'bot' && game.phase === 'play' && game.turn === 'bot'}
          onclick={() => tapFace(face.id)}
        />
      {/each}
    </div>

    {#snippet actions()}
      {@const g = game}
      {#if g}
        {#if g.phase === 'pick'}
          {@const pickedFace = pickedId ? faceById.get(pickedId) : null}
          <Button size="lg" disabled={!pickedFace} onclick={confirmSecret} tip="Lock in this secret face">
            {pickedFace ? `Lock in ${pickedFace.name}` : 'Tap a face above'}
          </Button>
        {:else if accusing}
          {@const target = accuseId ? faceById.get(accuseId) : null}
          <div class="act-row">
            <Button variant="secondary" onclick={() => { accusing = false; accuseId = ''; }} tip="Cancel guessing">Cancel</Button>
            <Button disabled={!target} onclick={submitGuess} tip="Make your final guess">
              {target ? `Guess ${target.name}!` : 'Tap a face'}
            </Button>
          </div>
        {:else if g.mode === 'bot'}
          {#if g.turn === 'player' && !g.pendingAnswer}
            <div class="act-row">
              <Button onclick={() => { unlockAudio(); askOpen = true; }} tip="Choose a yes-or-no question to ask the Bot">
                Ask question
              </Button>
              <Button variant="secondary" onclick={() => { unlockAudio(); accusing = true; accuseId = ''; }} tip="Accuse who you think the Bot picked">
                Make guess
              </Button>
            </div>
          {:else if g.turn === 'player' && g.pendingAnswer}
            <div class="act-row">
              <Button onclick={finishPlayerTurn} tip="Pass the turn to the Bot">End turn →</Button>
              <Button variant="secondary" onclick={() => { unlockAudio(); accusing = true; accuseId = ''; }} tip="Skip ending turn and guess right now">
                Make guess
              </Button>
            </div>
          {/if}
        {:else}
          <div class="act-row">
            <Button onclick={passToNextPlayer} tip="Hide your board and pass the phone to the other player">
              Pass to {g.names[g.active === 0 ? 1 : 0]}
            </Button>
            <Button variant="secondary" onclick={() => { unlockAudio(); accusing = true; accuseId = ''; }} tip="Guess the other player’s secret face">
              Make guess
            </Button>
          </div>
        {/if}
      {/if}
    {/snippet}
  </Screen>
{/if}

{#if askOpen && game?.mode === 'bot'}
  <Popup title="Ask the Bot" wide onclose={() => (askOpen = false)}>
    <div class="q-tabs" role="tablist" aria-label="Question category">
      {#each QUESTION_GROUPS as g (g.id)}
        <button
          type="button"
          role="tab"
          aria-selected={askGroup === g.id}
          class="q-tab"
          class:on={askGroup === g.id}
          data-tip="Show {g.label.toLowerCase()} questions"
          onclick={() => { askGroup = g.id; sfx.tick(); haptic.light(); }}
        >
          {g.label}
        </button>
      {/each}
    </div>
    <div class="q-list">
      {#each QUESTIONS.filter((q) => q.group === askGroup) as q (q.id)}
        {@const prior = askedByPlayerMap.get(q.id)}
        <button
          type="button"
          class="q-btn"
          class:asked={prior !== undefined}
          data-tip={prior !== undefined ? 'Already asked earlier in this game' : 'Ask the Bot this yes-or-no question'}
          onclick={() => askBotQuestion(q.id)}
        >
          <span>{q.label}</span>
          {#if prior !== undefined}
            <span class="ans-badge" class:yes={prior} class:no={!prior}>{prior ? 'Yes' : 'No'}</span>
          {/if}
        </button>
      {/each}
    </div>
  </Popup>
{/if}

<style>
  .card {
    background: var(--surface);
    border: 1.5px solid var(--line);
    border-radius: var(--r-lg);
    padding: var(--s-4);
  }
  .section {
    display: flex;
    flex-direction: column;
    gap: var(--s-3);
  }
  .label {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    color: var(--text);
  }
  .hint, .muted {
    margin: 0;
    color: var(--text-dim);
    font-size: 0.92rem;
    line-height: 1.38;
  }
  .small { font-size: 0.85rem; }
  .err { margin: 0; color: var(--bad-ink); font-weight: 700; font-size: 0.92rem; }

  .resume {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-3);
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
  }
  .resume-copy { min-width: 0; }
  .resume-btns { display: flex; gap: var(--s-2); flex: none; }

  .two-row, .act-row, .yn-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s-2);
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
    flex: none;
  }
  .link-btn {
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    font-weight: 700;
    text-decoration: underline;
    font-size: inherit;
  }

  .field { display: flex; flex-direction: column; gap: var(--s-1); }
  .field-label { font-weight: 700; font-size: 0.9rem; color: var(--text-dim); }
  .names-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-2); }
  .names-grid input {
    min-height: var(--tap-min);
    padding: 0 var(--s-3);
    border-radius: var(--r-sm);
    border: 1.5px solid var(--line-strong);
    background: var(--bg-sunk);
    color: var(--text);
    font: 600 0.95rem var(--font-body);
  }

  /* Active Board HUD */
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
  .pick-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-3);
  }
  .pick-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .pick-text strong { font-family: var(--font-display); font-size: 1rem; }

  .play-hud {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
  }
  .secret-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--s-2);
    min-height: 44px;
    padding: 3px 10px 3px 4px;
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    text-align: left;
  }
  .secret-chip.static { pointer-events: none; }
  .mini-pic {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    overflow: hidden;
    flex: none;
    background: var(--bg-sunk);
    display: grid;
    place-items: center;
  }
  .mini-pic img { width: 100%; height: 100%; object-fit: cover; }
  .hidden-pic { font-size: 1.2rem; }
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
  .count-pill.bot { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }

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

  .turn-bar {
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
  .turn-bar.warn {
    border-color: var(--c-gold);
    background: color-mix(in srgb, var(--c-gold) 16%, var(--surface));
  }
  .mini-link {
    border: 0;
    background: none;
    color: var(--accent);
    font-weight: 800;
    min-height: 36px;
    padding: 0 6px;
  }

  .bot-ask, .answer-bar {
    display: flex;
    flex-direction: column;
    gap: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--accent) 14%, var(--surface));
    border: 1.5px solid var(--accent);
  }
  .bot-ask-q { display: flex; align-items: baseline; gap: var(--s-2); flex-wrap: wrap; }
  .bot-tag {
    font-size: 0.8rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--accent);
  }
  .bot-ask-q strong { font-family: var(--font-display); font-size: 1.05rem; }
  .nudge { margin: 0; font-size: 0.86rem; font-weight: 700; color: var(--bad-ink); }

  .answer-top { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); font-weight: 700; }
  .answer-actions { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .ans-badge {
    padding: 3px 10px;
    border-radius: var(--r-pill);
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 0.82rem;
  }
  .ans-badge.yes { background: var(--c-good); color: #120d24; }
  .ans-badge.no { background: var(--c-bad); color: #ffffff; }

  /* Board Grid */
  .grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--s-2);
  }
  @media (min-width: 580px) {
    .grid {
      grid-template-columns: repeat(6, minmax(0, 1fr));
    }
  }

  /* Handoff & Game Over */
  .handoff, .over {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: var(--s-3);
    padding: var(--s-6) var(--s-4);
    margin: auto 0;
  }
  .handoff-icon, .trophy { font-size: 3.4rem; line-height: 1; }
  .handoff h2, .over h2 { margin: 0; font-family: var(--font-display); font-size: 1.6rem; }
  .status-pill {
    margin: 0;
    padding: 6px 14px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1px solid var(--line-strong);
    font-weight: 700;
    font-size: 0.9rem;
  }

  .reveal-pair {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s-3);
  }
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
  .reveal-art {
    width: min(116px, 100%);
    aspect-ratio: 1 / 1;
    border-radius: var(--r-sm);
    overflow: hidden;
  }
  .reveal-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .reveal-card strong { font-family: var(--font-display); font-size: 1.1rem; }

  .log-toggle {
    min-height: 44px;
    padding: 0 var(--s-4);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line-strong);
    background: var(--bg-sunk);
    color: var(--text-dim);
    font-weight: 700;
  }
  .log-list {
    width: 100%;
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    text-align: left;
  }
  .log-list li {
    display: flex;
    align-items: center;
    gap: var(--s-2);
    padding: 6px 10px;
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    font-size: 0.86rem;
  }
  .log-list li span:nth-child(2) { flex: 1; }
  .who-tag { font-weight: 800; color: var(--text-dim); font-size: 0.8rem; }
  .log-list b.yes { color: var(--c-good); }
  .log-list b.no { color: var(--c-bad); }

  /* Ask Question Popup */
  .q-tabs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
    padding: 4px;
    margin-bottom: var(--s-3);
    background: var(--bg-sunk);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line);
  }
  .q-tab {
    min-height: 44px;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--text-dim);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.86rem;
  }
  .q-tab.on { background: var(--accent); color: var(--on-accent); }
  .q-list { display: flex; flex-direction: column; gap: var(--s-2); }
  .q-btn {
    width: 100%;
    min-height: var(--tap-sm);
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    border: 1.5px solid var(--line-strong);
    background: var(--surface);
    color: var(--text);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.98rem;
    text-align: left;
  }
  .q-btn.asked { opacity: 0.65; }
</style>
