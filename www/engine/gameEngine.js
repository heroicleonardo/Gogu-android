(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants'));
  } else {
    root.GoguEngine = factory(root.GoguConstants);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (C) {
  const MAX_HP = 100;
  const ROUND_WIN_DAMAGE = 25;

  function createRng(seed) {
    let s = (typeof seed === 'number' ? seed : Date.now()) >>> 0;
    if (s === 0) s = 0x6d2b79f5;
    return function next() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(array, rng) {
    const arr = array.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function normalizeRules(input) {
    const base = { ...C.DEFAULT_RULES };
    if (!input || typeof input !== 'object') return base;
    const handSize = Number(input.startingHandSize);
    base.startingHandSize = [5, 7, 10].includes(handSize) ? handSize : 7;
    const hp = Number(input.startingHp);
    base.startingHp = Number.isFinite(hp) ? Math.max(25, Math.min(500, Math.round(hp))) : MAX_HP;
    const dmg = Number(input.roundDamage);
    base.roundDamage = Number.isFinite(dmg) ? Math.max(5, Math.min(500, Math.round(dmg))) : ROUND_WIN_DAMAGE;
    for (const def of C.RULE_DEFINITIONS) {
      if (typeof input[def.key] === 'boolean') {
        base[def.key] = input[def.key];
      }
    }
    return base;
  }

  function createDeck() {
    const deck = [];
    let seq = 1;

    for (const color of C.COLORS) {
      // 2 of each of the 8 shapes per color = 64 shape cards
      for (const shape of C.SHAPES) {
        for (let copy = 0; copy < 2; copy++) {
          deck.push({
            id: `c${seq++}`,
            color,
            kind: 'shape',
            symbol: shape.id,
          });
        }
      }
      // 2 of each action per color = 24 action cards
      for (const action of C.ACTIONS) {
        for (let copy = 0; copy < 2; copy++) {
          deck.push({
            id: `c${seq++}`,
            color,
            kind: 'action',
            symbol: action.id,
          });
        }
      }
    }

    // 4 Wild Color Shift + 4 Prism +4 = 8 wild cards (96 cards total)
    for (const wild of C.WILDS) {
      for (let copy = 0; copy < 4; copy++) {
        deck.push({
          id: `c${seq++}`,
          color: 'wild',
          kind: 'wild',
          symbol: wild.id,
        });
      }
    }

    return deck;
  }

  function clampPlayerCount(count) {
    const n = Number(count);
    if (!Number.isFinite(n)) return C.MAX_PLAYERS;
    return Math.max(C.MIN_PLAYERS, Math.min(C.MAX_PLAYERS, Math.floor(n)));
  }

  function normalizePlayers(playersInput, requestedCount, defaultStartingHp) {
    const players = [];
    const input = Array.isArray(playersInput) ? playersInput : [];
    const rawCount = requestedCount !== undefined
      ? requestedCount
      : (input.length >= C.MIN_PLAYERS ? input.length : C.MAX_PLAYERS);
    const count = clampPlayerCount(rawCount);
    const maxHp = Number.isFinite(Number(defaultStartingHp))
      ? Math.max(25, Math.min(500, Math.round(Number(defaultStartingHp))))
      : MAX_HP;

    for (let i = 0; i < count; i++) {
      const p = input[i];
      if (p) {
        const hp = typeof p.hp === 'number' ? Math.max(0, Math.min(maxHp, p.hp)) : maxHp;
        players.push({
          id: p.id || `seat-${i}`,
          name: String(p.name || (i === 0 ? 'You' : C.DEFAULT_BOT_NAMES[i - 1] || `Player ${i + 1}`)).slice(0, 24),
          isBot: Boolean(p.isBot),
          seat: i,
          hand: [],
          calledGogu: false,
          hp,
          maxHp,
          roundWins: typeof p.roundWins === 'number' ? p.roundWins : 0,
          eliminated: Boolean(p.eliminated) || hp <= 0,
          score: typeof p.score === 'number' ? p.score : 0,
        });
      } else {
        players.push({
          id: `bot-${i}`,
          name: i === 0 ? 'You' : (C.DEFAULT_BOT_NAMES[i - 1] || `Bot ${i}`),
          isBot: i !== 0,
          seat: i,
          hand: [],
          calledGogu: false,
          hp: maxHp,
          maxHp,
          roundWins: 0,
          eliminated: false,
          score: 0,
        });
      }
    }
    return players;
  }

  function addLog(state, text, type) {
    state.log.push({
      id: ++state.logSeq,
      turn: state.turnNumber,
      text,
      type: type || 'info',
    });
    if (state.log.length > 50) {
      state.log.shift();
    }
  }

  function activeSeats(state) {
    return state.players.filter((p) => !p.eliminated && p.hp > 0).map((p) => p.seat);
  }

  function nextSeat(current, direction, steps, playerCount, playersOpt) {
    const stepCount = typeof steps === 'number' ? steps : 1;
    if (Array.isArray(playersOpt)) {
      const n = playersOpt.length;
      const alive = playersOpt.filter((p) => !p.eliminated);
      if (alive.length === 0) return current;
      let cursor = current;
      let moved = 0;
      let guard = 0;
      while (moved < stepCount && guard < n * (stepCount + 2)) {
        cursor = (((cursor + direction) % n) + n) % n;
        guard++;
        if (!playersOpt[cursor].eliminated) {
          moved++;
        }
      }
      return cursor;
    }
    const n = typeof playerCount === 'number' && playerCount >= C.MIN_PLAYERS ? playerCount : C.MAX_PLAYERS;
    return (((current + direction * stepCount) % n) + n) % n;
  }

  function ensureDrawPile(state, needed, rng) {
    if (state.drawPile.length >= needed) return;
    if (state.discardPile.length <= 1) return;
    const top = state.discardPile[state.discardPile.length - 1];
    const recyclable = state.discardPile.slice(0, state.discardPile.length - 1);
    const shuffled = shuffle(recyclable, rng || createRng(state.seed + state.turnNumber * 31));
    state.drawPile = state.drawPile.concat(shuffled);
    state.discardPile = [top];
    addLog(state, 'Discard pile reshuffled into draw deck.', 'system');
  }

  function resolveRoundVictory(state, winnerIdx, winningCard, events, reason) {
    const winner = state.players[winnerIdx];
    const pts = reason === 'mercy_survivor' ? Math.max(50, computeRoundScore(state)) : computeRoundScore(state);
    const damage = (state.rules && typeof state.rules.roundDamage === 'number') ? state.rules.roundDamage : ROUND_WIN_DAMAGE;
    winner.score += pts;
    winner.roundWins = (winner.roundWins || 0) + 1;

    const knockedOutSeats = [];
    const damagedSeats = [];
    for (const p of state.players) {
      if (p.seat === winnerIdx || p.eliminated || p.hp <= 0) continue;
      p.hp = Math.max(0, p.hp - damage);
      damagedSeats.push({ seat: p.seat, name: p.name, hp: p.hp });
      if (p.hp <= 0) {
        p.eliminated = true;
        p.hand = [];
        p.calledGogu = false;
        knockedOutSeats.push(p.seat);
      }
    }

    const survivors = state.players.filter((p) => !p.eliminated && p.hp > 0);
    state.roundWinnerIndex = winnerIdx;
    state.winningCard = winningCard;
    state.pendingDrawCount = 0;
    state.pendingDrawType = null;
    state.drawnPlayableCardId = null;

    const koNames = knockedOutSeats.map((s) => state.players[s].name);
    const koNote = koNames.length ? ` 💀 ${koNames.join(', ')} knocked out (0 HP — now watching)!` : '';

    if (survivors.length <= 1) {
      const champSeat = survivors.length === 1 ? survivors[0].seat : winnerIdx;
      const champ = state.players[champSeat];
      state.phase = 'finished';
      state.winnerIndex = champSeat;
      state.lastRoundSummary = {
        roundNumber: state.roundNumber,
        winnerIndex: winnerIdx,
        winnerName: winner.name,
        damage,
        damagedSeats,
        knockedOutSeats,
        survivorsCount: survivors.length,
        points: pts,
        winningCard,
        matchOver: true,
      };
      state.lastAction = { type: 'win', playerIndex: champSeat, card: winningCard, points: pts, reason: reason || 'last_standing' };
      addLog(state, `🏆 ${champ.name} is the LAST PLAYER STANDING (${champ.hp} HP) and WON GOGU (+${pts} pts)!${koNote}`, 'win');
      if (events) events.push({ type: 'win', playerIndex: champSeat, points: pts, winningCard, knockedOutSeats });
      return;
    }

    state.phase = 'round_over';
    state.lastRoundSummary = {
      roundNumber: state.roundNumber,
      winnerIndex: winnerIdx,
      winnerName: winner.name,
      damage,
      damagedSeats,
      knockedOutSeats,
      survivorsCount: survivors.length,
      points: pts,
      winningCard,
      matchOver: false,
    };
    state.lastAction = { type: 'round_win', playerIndex: winnerIdx, roundNumber: state.roundNumber, card: winningCard, points: pts, damage, knockedOutSeats };
    addLog(state, `🔥 Round ${state.roundNumber} Winner: ${winner.name} (+${pts} pts)! Opponents -${damage} HP.${koNote}`, 'win');
    if (events) events.push({ type: 'round_win', playerIndex: winnerIdx, roundNumber: state.roundNumber, points: pts, damage, knockedOutSeats, winningCard });
  }

  function startNextRound(state) {
    if (!state || state.phase !== 'round_over') {
      return { ok: false, error: 'Cannot start next round unless current round is over.' };
    }
    const survivors = activeSeats(state);
    if (survivors.length < 2) {
      return { ok: false, error: 'Match already has a final champion.' };
    }

    state.roundNumber += 1;
    const rng = createRng(state.seed + state.roundNumber * 7919 + state.turnNumber * 17);
    const deck = shuffle(createDeck(), rng);

    for (const p of state.players) {
      p.hand = [];
      p.calledGogu = false;
      if (p.hp <= 0) p.eliminated = true;
    }

    for (let r = 0; r < state.rules.startingHandSize; r++) {
      for (const seat of survivors) {
        if (deck.length > 0) state.players[seat].hand.push(deck.pop());
      }
    }

    let starterIndex = deck.findIndex((c) => c.kind === 'shape');
    if (starterIndex === -1) starterIndex = deck.length - 1;
    const [starterCard] = deck.splice(starterIndex, 1);

    state.drawPile = deck;
    state.discardPile = [starterCard];
    state.activeColor = starterCard.color;
    state.direction = 1;
    state.pendingDrawCount = 0;
    state.pendingDrawType = null;
    state.drawnPlayableCardId = null;
    state.phase = 'playing';
    state.currentPlayer = survivors.includes(state.roundWinnerIndex) ? state.roundWinnerIndex : survivors[0];
    state.turnNumber += 1;
    state.lastAction = { type: 'next_round', roundNumber: state.roundNumber, survivorsCount: survivors.length };

    const shapeLabel = C.SYMBOL_MAP[starterCard.symbol].label;
    const colorLabel = C.COLOR_META[starterCard.color].label;
    addLog(state, `⚔️ Round ${state.roundNumber} started (${survivors.length} players remaining)! Opening: ${colorLabel} ${shapeLabel}.`, 'system');
    return { ok: true, state };
  }

  function checkMercyEliminations(state, events) {
    if (!state.rules.mercyRule || state.phase !== 'playing') return;
    for (const p of state.players) {
      if (!p.eliminated && p.hand.length >= C.MERCY_LIMIT) {
        p.hp = 0;
        p.eliminated = true;
        // Return knocked-out player's cards back into the draw pile bottom
        state.drawPile = p.hand.concat(state.drawPile);
        p.hand = [];
        p.calledGogu = false;
        addLog(state, `Prism Mercy KO! ${p.name} reached ${C.MERCY_LIMIT}+ cards and dropped to 0 HP (now watching)!`, 'action');
        if (events) events.push({ type: 'eliminated', playerIndex: p.seat });
      }
    }
    const survivors = activeSeats(state);
    if (survivors.length === 1) {
      resolveRoundVictory(state, survivors[0], getTopCard(state), events, 'mercy_survivor');
    }
  }

  function drawCardsFromPile(state, playerIndex, count, rng, events) {
    const drawn = [];
    for (let i = 0; i < count; i++) {
      ensureDrawPile(state, 1, rng);
      if (state.drawPile.length === 0) break;
      const card = state.drawPile.pop();
      state.players[playerIndex].hand.push(card);
      drawn.push(card);
    }
    if (state.players[playerIndex].hand.length > 1) {
      state.players[playerIndex].calledGogu = false;
    }
    checkMercyEliminations(state, events);
    return drawn;
  }

  function createGame(options) {
    const opts = options || {};
    if (opts.playerCount !== undefined && Number(opts.playerCount) < C.MIN_PLAYERS) {
      throw new Error(`Gogu requires at least ${C.MIN_PLAYERS} players.`);
    }
    if (Array.isArray(opts.players) && opts.players.length > 0 && opts.players.length < C.MIN_PLAYERS && opts.playerCount === undefined) {
      throw new Error(`Gogu requires at least ${C.MIN_PLAYERS} players.`);
    }
    const rules = normalizeRules(opts.rules);
    const seed = typeof opts.seed === 'number' ? opts.seed : Math.floor(Math.random() * 1e9);
    const rng = createRng(seed);
    const players = normalizePlayers(opts.players, opts.playerCount, rules.startingHp);
    const deck = shuffle(createDeck(), rng);

    for (let round = 0; round < rules.startingHandSize; round++) {
      for (let i = 0; i < players.length; i++) {
        if (deck.length > 0) players[i].hand.push(deck.pop());
      }
    }

    // Pick a non-wild shape card as the starting discard card
    let starterIndex = deck.findIndex((c) => c.kind === 'shape');
    if (starterIndex === -1) starterIndex = deck.length - 1;
    const [starterCard] = deck.splice(starterIndex, 1);

    const state = {
      seed,
      rules,
      phase: 'playing', // 'playing' | 'round_over' | 'finished'
      roundNumber: 1,
      roundWinnerIndex: null,
      lastRoundSummary: null,
      players,
      drawPile: deck,
      discardPile: [starterCard],
      activeColor: starterCard.color,
      currentPlayer: 0,
      direction: 1, // 1 = clockwise, -1 = counter-clockwise
      turnNumber: 1,
      drawnPlayableCardId: null,
      pendingDrawCount: 0,      // Active stacked penalty when stackDraw2/stackWild4 is on
      pendingDrawType: null,    // 'draw2' | 'wild4' | null
      winnerIndex: null,
      winningCard: null,
      lastAction: null,
      logSeq: 0,
      log: [],
      stats: {
        cardsPlayed: 0,
        goguCalls: 0,
        catches: 0,
      },
    };

    const shapeLabel = C.SYMBOL_MAP[starterCard.symbol].label;
    const colorLabel = C.COLOR_META[starterCard.color].label;
    addLog(state, `Gogu match started (${players.length}P)! Opening card: ${colorLabel} ${shapeLabel}.`, 'system');
    return state;
  }

  function getTopCard(state) {
    return state.discardPile[state.discardPile.length - 1];
  }

  function canStackCard(state, card) {
    if (!state || state.pendingDrawCount <= 0 || !card) return false;
    if (state.pendingDrawType === 'draw2') {
      if (state.rules.stackDraw2 && card.symbol === 'draw2') return true;
      if (state.rules.stackWild4 && card.symbol === 'wild4') return true;
      return false;
    }
    if (state.pendingDrawType === 'wild4') {
      return Boolean(state.rules.stackWild4 && card.symbol === 'wild4');
    }
    return false;
  }

  function canJumpInCard(state, playerIndex, card) {
    if (!state || state.phase !== 'playing' || !state.rules || !state.rules.jumpIn) return false;
    if (state.pendingDrawCount > 0 || state.drawnPlayableCardId) return false;
    if (state.currentPlayer === playerIndex) return false;
    const p = state.players[playerIndex];
    if (!p || p.eliminated) return false;
    if (!card || card.color === 'wild') return false;
    const top = getTopCard(state);
    if (!top || top.color === 'wild') return false;
    // Exact Color AND Shape/Action match!
    return card.color === top.color && card.symbol === top.symbol;
  }

  function canPlayCard(state, card) {
    if (!state || state.phase !== 'playing' || !card) return false;
    if (state.pendingDrawCount > 0) {
      return canStackCard(state, card);
    }
    if (card.color === 'wild') return true;
    const top = getTopCard(state);
    if (card.color === state.activeColor) return true;
    if (top && card.symbol === top.symbol) return true;
    return false;
  }

  function getPlayableCards(state, playerIndex) {
    if (state.phase !== 'playing') return [];
    const player = state.players[playerIndex];
    if (!player || player.eliminated) return [];

    if (state.currentPlayer !== playerIndex) {
      if (state.rules && state.rules.jumpIn) {
        return player.hand.filter((c) => canJumpInCard(state, playerIndex, c));
      }
      return [];
    }

    if (state.drawnPlayableCardId) {
      const drawn = player.hand.find((c) => c.id === state.drawnPlayableCardId);
      return drawn && canPlayCard(state, drawn) ? [drawn] : [];
    }
    return player.hand.filter((c) => canPlayCard(state, c));
  }

  function computeRoundScore(state) {
    let total = 0;
    for (let i = 0; i < state.players.length; i++) {
      if (i === state.winnerIndex) continue;
      for (const card of state.players[i].hand) {
        const meta = C.SYMBOL_MAP[card.symbol];
        total += meta ? meta.points : 5;
      }
    }
    return total;
  }

  function rotateAllActiveHands(state) {
    const alive = activeSeats(state);
    if (alive.length < 2) return;
    // Rotate hands in the current turn direction (direction=1 means seat i's hand moves to next seat)
    const snapshot = alive.map((seat) => state.players[seat].hand.slice());
    const n = alive.length;
    for (let k = 0; k < n; k++) {
      const fromSeat = alive[k];
      const toIdx = (((k + state.direction) % n) + n) % n;
      const toSeat = alive[toIdx];
      state.players[toSeat].hand = snapshot[k];
      state.players[toSeat].calledGogu = state.players[toSeat].hand.length === 1;
      void fromSeat;
    }
  }

  function playCard(state, playerIndex, cardId, chosenColor, swapTargetIndex) {
    if (state.phase !== 'playing') {
      return { ok: false, error: 'Game is not in progress.' };
    }
    const player = state.players[playerIndex];
    if (!player || player.eliminated) {
      return { ok: false, error: 'Player is not active in this round.' };
    }

    const cardIdx = player.hand.findIndex((c) => c.id === cardId);
    if (cardIdx === -1) {
      return { ok: false, error: 'Card not found in hand.' };
    }
    const card = player.hand[cardIdx];

    let isJumpInPlay = false;
    if (state.currentPlayer !== playerIndex) {
      if (canJumpInCard(state, playerIndex, card)) {
        isJumpInPlay = true;
      } else {
        return { ok: false, error: 'It is not your turn.' };
      }
    }

    if (!isJumpInPlay && state.drawnPlayableCardId && state.drawnPlayableCardId !== cardId) {
      return { ok: false, error: 'You must play the card you just drew or pass.' };
    }

    if (!isJumpInPlay && !canPlayCard(state, card)) {
      if (state.pendingDrawCount > 0) {
        return { ok: false, error: `You must stack a valid Draw card or draw +${state.pendingDrawCount} cards!` };
      }
      return { ok: false, error: 'That card does not match the active color or shape.' };
    }

    let nextColor = card.color;
    if (card.color === 'wild') {
      if (!C.COLORS.includes(chosenColor)) {
        return { ok: false, error: 'Choose a valid color (crimson, cobalt, emerald, amber) for Wild cards.' };
      }
      nextColor = chosenColor;
    }

    // Play the card
    player.hand.splice(cardIdx, 1);
    const playedCard = { ...card, playedBy: playerIndex };
    state.discardPile.push(playedCard);
    state.activeColor = nextColor;
    state.drawnPlayableCardId = null;
    state.stats.cardsPlayed += 1;

    const events = [{ type: 'play', playerIndex, card: playedCard, chosenColor: nextColor, jumpIn: isJumpInPlay }];
    const rng = createRng(state.seed + state.turnNumber * 97 + state.stats.cardsPlayed);

    if (isJumpInPlay) {
      addLog(state, `Shape Flash! ${player.name} jumped in with an exact duplicate!`, 'action');
    }

    // Rule: Shape Finish Only (noWildFinish) — cannot win on a Wild card as your last card
    if (player.hand.length === 0 && card.color === 'wild' && state.rules.noWildFinish) {
      drawCardsFromPile(state, playerIndex, 1, rng, events);
      addLog(state, `${player.name} tried to finish on a Wild (Shape Finish Only) — drew 1 card!`, 'action');
    }

    if (player.hand.length !== 1) {
      player.calledGogu = false;
    }

    const symLabel = C.SYMBOL_MAP[card.symbol].label;
    const colLabel = C.COLOR_META[nextColor].label;

    // Check round victory -> knock 25 HP off every other living player; last player with HP wins the game!
    if (player.hand.length === 0 && !player.eliminated) {
      resolveRoundVictory(state, playerIndex, playedCard, events, 'hand_empty');
      return { ok: true, events, state };
    }

    // Apply Shape & Action Rules!
    let stepAdvance = 1;
    const aliveCount = activeSeats(state).length;

    if (card.symbol === 'reverse') {
      state.direction *= -1;
      if (aliveCount === 2) {
        stepAdvance = 2;
        addLog(state, `${player.name} played ${colLabel} Reverse (acts as Skip in 2P — goes again!).`, 'action');
      } else {
        addLog(state, `${player.name} played ${colLabel} Reverse — turn order flipped!`, 'action');
      }
      events.push({ type: 'reverse', direction: state.direction });
    } else if (card.symbol === 'skip') {
      const skipped = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
      stepAdvance = 2;
      addLog(state, `${player.name} played ${colLabel} Skip — ${state.players[skipped].name} is skipped!`, 'action');
      events.push({ type: 'skip', skippedIndex: skipped });
    } else if (card.symbol === 'draw2') {
      if (state.rules.stackDraw2 || state.rules.stackWild4) {
        state.pendingDrawCount += 2;
        state.pendingDrawType = 'draw2';
        addLog(state, `${player.name} stacked ${colLabel} Draw +2 — penalty is now +${state.pendingDrawCount}!`, 'action');
        events.push({ type: 'draw_stack', count: state.pendingDrawCount });
      } else {
        const victim = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
        const drawn = drawCardsFromPile(state, victim, 2, rng, events);
        stepAdvance = 2;
        addLog(state, `${player.name} played ${colLabel} Draw +2 — ${state.players[victim].name} draws ${drawn.length}!`, 'action');
        events.push({ type: 'draw_penalty', targetIndex: victim, count: drawn.length });
      }
    } else if (card.symbol === 'wild') {
      addLog(state, `${player.name} played Color Shift → ${colLabel}!`, 'wild');
      events.push({ type: 'wild_color', color: nextColor });
    } else if (card.symbol === 'wild4') {
      if (state.rules.stackWild4) {
        state.pendingDrawCount += 4;
        state.pendingDrawType = 'wild4';
        addLog(state, `${player.name} surged Prism +4 (${colLabel}) — penalty is now +${state.pendingDrawCount}!`, 'wild');
        events.push({ type: 'draw_stack', count: state.pendingDrawCount });
      } else {
        const victim = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
        const drawn = drawCardsFromPile(state, victim, 4, rng, events);
        stepAdvance = 2;
        addLog(state, `${player.name} played Prism +4 (${colLabel}) — ${state.players[victim].name} draws ${drawn.length}!`, 'wild');
        events.push({ type: 'draw_penalty', targetIndex: victim, count: drawn.length });
      }
    } else if (card.symbol === 'circle' && state.rules.circleRotateHands) {
      rotateAllActiveHands(state);
      addLog(state, `Circle Orbit! ${player.name} played ${colLabel} Circle — all hands rotated!`, 'action');
      events.push({ type: 'circle_orbit', direction: state.direction });
    } else if (card.symbol === 'star' && state.rules.starSwapHands) {
      const others = activeSeats(state).filter((s) => s !== playerIndex);
      let target = (typeof swapTargetIndex === 'number' && others.includes(swapTargetIndex))
        ? swapTargetIndex
        : others[0];
      if (typeof target === 'number') {
        const tmp = player.hand;
        player.hand = state.players[target].hand;
        state.players[target].hand = tmp;
        player.calledGogu = player.hand.length === 1;
        state.players[target].calledGogu = state.players[target].hand.length === 1;
        addLog(state, `Star Swap! ${player.name} swapped hands with ${state.players[target].name}!`, 'action');
        events.push({ type: 'star_swap', from: playerIndex, to: target });
      }
    } else {
      addLog(state, `${player.name} played ${colLabel} ${symLabel}.`, 'play');
    }

    if (state.phase === 'playing') {
      state.currentPlayer = nextSeat(playerIndex, state.direction, stepAdvance, state.players.length, state.players);
      state.turnNumber += 1;
      state.lastAction = { type: 'play', playerIndex, card: playedCard, activeColor: nextColor, jumpIn: isJumpInPlay };
    }

    return { ok: true, events, state };
  }

  function drawCard(state, playerIndex) {
    if (state.phase !== 'playing') {
      return { ok: false, error: 'Game is not in progress.' };
    }
    if (state.currentPlayer !== playerIndex) {
      return { ok: false, error: 'It is not your turn.' };
    }
    if (state.drawnPlayableCardId) {
      return { ok: false, error: 'You already drew this turn. Play the drawn card or pass.' };
    }

    const player = state.players[playerIndex];
    const rng = createRng(state.seed + state.turnNumber * 53 + state.drawPile.length);
    const events = [];

    // Accepting an active stacked Draw +2 / Prism +4 penalty!
    if (state.pendingDrawCount > 0) {
      const penalty = state.pendingDrawCount;
      state.pendingDrawCount = 0;
      state.pendingDrawType = null;
      const drawn = drawCardsFromPile(state, playerIndex, penalty, rng, events);
      addLog(state, `${player.name} accepted the stack and drew ${drawn.length} cards!`, 'action');
      if (state.phase === 'playing') {
        state.currentPlayer = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
        state.turnNumber += 1;
        state.lastAction = { type: 'draw_penalty_accept', playerIndex, count: drawn.length };
      }
      return { ok: true, drawnCards: drawn, drawnCard: drawn[drawn.length - 1] || null, canPlayDrawn: false, state };
    }

    // Endless Draw rule: keep drawing until a playable card is found (capped safely at 16 per turn)
    if (state.rules.drawUntilPlayable) {
      const drawnAll = [];
      let playableCard = null;
      for (let i = 0; i < 16; i++) {
        const one = drawCardsFromPile(state, playerIndex, 1, rng, events);
        if (one.length === 0 || state.phase !== 'playing' || player.eliminated) break;
        drawnAll.push(one[0]);
        if (canPlayCard(state, one[0])) {
          playableCard = one[0];
          break;
        }
      }
      if (state.phase !== 'playing') {
        return { ok: true, drawnCards: drawnAll, drawnCard: playableCard, canPlayDrawn: false, state };
      }
      if (player.eliminated) {
        state.currentPlayer = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
        state.turnNumber += 1;
        return { ok: true, drawnCards: drawnAll, drawnCard: null, canPlayDrawn: false, state };
      }
      if (playableCard) {
        state.drawnPlayableCardId = playableCard.id;
        state.lastAction = { type: 'draw_playable', playerIndex, count: drawnAll.length };
        addLog(state, `${player.name} drew ${drawnAll.length} card${drawnAll.length === 1 ? '' : 's'} until finding a match!`, 'info');
        return { ok: true, drawnCards: drawnAll, drawnCard: playableCard, canPlayDrawn: true, state };
      }
      addLog(state, `${player.name} drew ${drawnAll.length} cards and passed.`, 'info');
      state.currentPlayer = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
      state.turnNumber += 1;
      return { ok: true, drawnCards: drawnAll, drawnCard: null, canPlayDrawn: false, state };
    }

    // Standard single-card draw
    const drawn = drawCardsFromPile(state, playerIndex, 1, rng, events);
    if (state.phase !== 'playing') {
      return { ok: true, drawnCard: drawn[0] || null, canPlayDrawn: false, state };
    }
    if (player.eliminated) {
      state.currentPlayer = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
      state.turnNumber += 1;
      return { ok: true, drawnCard: null, canPlayDrawn: false, state };
    }
    if (drawn.length === 0) {
      addLog(state, `${player.name} passed (deck empty).`, 'info');
      state.currentPlayer = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
      state.turnNumber += 1;
      return { ok: true, drawnCard: null, canPlayDrawn: false, state };
    }

    const card = drawn[0];
    const playable = canPlayCard(state, card);

    if (playable) {
      state.drawnPlayableCardId = card.id;
      state.lastAction = { type: 'draw_playable', playerIndex };
      addLog(state, `${player.name} drew a playable card.`, 'info');
      return { ok: true, drawnCard: card, canPlayDrawn: true, state };
    }

    addLog(state, `${player.name} drew a card.`, 'info');
    state.lastAction = { type: 'draw', playerIndex };
    state.currentPlayer = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
    state.turnNumber += 1;
    return { ok: true, drawnCard: card, canPlayDrawn: false, state };
  }

  function passAfterDraw(state, playerIndex) {
    if (state.phase !== 'playing') {
      return { ok: false, error: 'Game is not in progress.' };
    }
    if (state.currentPlayer !== playerIndex || !state.drawnPlayableCardId) {
      return { ok: false, error: 'Nothing to pass.' };
    }
    if (state.rules.forcePlayDrawn) {
      return { ok: false, error: 'Must Play Drawn rule is active — you must play the card you drew!' };
    }
    const player = state.players[playerIndex];
    state.drawnPlayableCardId = null;
    addLog(state, `${player.name} kept the drawn card and passed.`, 'info');
    state.currentPlayer = nextSeat(playerIndex, state.direction, 1, state.players.length, state.players);
    state.turnNumber += 1;
    state.lastAction = { type: 'pass', playerIndex };
    return { ok: true, state };
  }

  function callGogu(state, playerIndex) {
    if (state.phase !== 'playing') {
      return { ok: false, error: 'Game is not in progress.' };
    }
    const player = state.players[playerIndex];
    if (!player || player.eliminated) return { ok: false, error: 'Invalid player.' };
    const eligible = player.hand.length === 1 || (player.hand.length === 2 && state.currentPlayer === playerIndex);
    if (!eligible) {
      return { ok: false, error: 'You can only call GOGU! with 1 card (or right before playing your second-to-last card).' };
    }
    if (player.calledGogu) {
      return { ok: true, alreadyCalled: true, state };
    }
    player.calledGogu = true;
    state.stats.goguCalls += 1;
    addLog(state, `${player.name} shouted GOGU!`, 'gogu');
    state.lastAction = { type: 'gogu', playerIndex };
    return { ok: true, state };
  }

  function catchGogu(state, catcherIndex, targetIndex) {
    if (state.phase !== 'playing') {
      return { ok: false, error: 'Game is not in progress.' };
    }
    if (!state.rules.enableGoguCatch) {
      return { ok: false, error: 'Strict GOGU! catch penalty is disabled in current rules.' };
    }
    if (catcherIndex === targetIndex) {
      return { ok: false, error: 'You cannot catch yourself.' };
    }
    const target = state.players[targetIndex];
    const catcher = state.players[catcherIndex];
    if (!target || !catcher || target.eliminated || catcher.eliminated) {
      return { ok: false, error: 'Invalid player.' };
    }
    if (target.hand.length !== 1 || target.calledGogu) {
      return { ok: false, error: `${target.name} is not catchable right now.` };
    }
    const rng = createRng(state.seed + state.turnNumber * 131 + targetIndex);
    const drawn = drawCardsFromPile(state, targetIndex, 2, rng);
    state.stats.catches += 1;
    addLog(state, `${catcher.name} caught ${target.name} not calling GOGU! (+${drawn.length} penalty cards)`, 'gogu');
    state.lastAction = { type: 'catch', catcherIndex, targetIndex, penalty: drawn.length };
    return { ok: true, penalty: drawn.length, state };
  }

  function autoPlayOrDraw(state, playerIndex) {
    if (!state || state.phase !== 'playing') {
      return { ok: false, error: 'Game is not in progress.' };
    }
    if (state.currentPlayer !== playerIndex) {
      return { ok: false, error: 'It is not this player\'s turn.' };
    }
    const player = state.players[playerIndex];
    if (!player || player.eliminated) {
      return { ok: false, error: 'Player is not active.' };
    }

    const playable = getPlayableCards(state, playerIndex);
    if (playable.length > 0) {
      const card = state.drawnPlayableCardId
        ? (playable.find((c) => c.id === state.drawnPlayableCardId) || playable[0])
        : playable[0];

      let chosenColor = null;
      if (card.color === 'wild') {
        const counts = { crimson: 0, cobalt: 0, emerald: 0, amber: 0 };
        for (const c of player.hand) {
          if (c.id !== card.id && counts[c.color] !== undefined) counts[c.color]++;
        }
        let best = state.activeColor || C.COLORS[0];
        let bestCount = -1;
        for (const col of C.COLORS) {
          if (counts[col] > bestCount) {
            bestCount = counts[col];
            best = col;
          }
        }
        chosenColor = best;
      }

      let swapTarget = null;
      if (card.symbol === 'star' && state.rules && state.rules.starSwapHands) {
        const others = state.players.filter((p) => p.seat !== playerIndex && !p.eliminated);
        if (others.length > 0) {
          others.sort((a, b) => a.hand.length - b.hand.length);
          swapTarget = others[0].seat;
        }
      }

      const res = playCard(state, playerIndex, card.id, chosenColor, swapTarget);
      if (res.ok) {
        const colorName = (C.COLOR_META[chosenColor || card.color] && C.COLOR_META[chosenColor || card.color].label) || card.color;
        const symName = (C.SYMBOL_MAP[card.symbol] && C.SYMBOL_MAP[card.symbol].label) || card.symbol;
        state.log.push({ type: 'timer', text: `⏱ 10s timer expired — ${player.name} auto-played ${colorName} ${symName}!` });
        return { ok: true, action: 'play', card, chosenColor, swapTarget, result: res };
      }
    }

    const drawRes = drawCard(state, playerIndex);
    if (drawRes.ok) {
      state.log.push({ type: 'timer', text: `⏱ 10s timer expired — ${player.name} auto-drew from the deck!` });
      return { ok: true, action: 'draw', result: drawRes };
    }
    return drawRes;
  }

  function getCatchablePlayers(state, viewerIndex) {
    if (state.phase !== 'playing' || !state.rules || !state.rules.enableGoguCatch) return [];
    const list = [];
    for (let i = 0; i < state.players.length; i++) {
      if (i === viewerIndex) continue;
      if (!state.players[i].eliminated && state.players[i].hand.length === 1 && !state.players[i].calledGogu) {
        list.push(i);
      }
    }
    return list;
  }

  function getPublicStateForPlayer(state, viewerIndex) {
    const topCard = getTopCard(state);
    const revealAll = state.phase === 'finished';
    return {
      phase: state.phase,
      roundNumber: state.roundNumber || 1,
      roundWinnerIndex: state.roundWinnerIndex,
      lastRoundSummary: state.lastRoundSummary || null,
      rules: { ...state.rules },
      activeColor: state.activeColor,
      currentPlayer: state.currentPlayer,
      direction: state.direction,
      turnNumber: state.turnNumber,
      drawCount: state.drawPile.length,
      discardTop: topCard,
      discardHistory: state.discardPile.slice(-4),
      drawnPlayableCardId: state.currentPlayer === viewerIndex ? state.drawnPlayableCardId : null,
      pendingDrawCount: state.pendingDrawCount || 0,
      pendingDrawType: state.pendingDrawType || null,
      winnerIndex: state.winnerIndex,
      winningCard: state.winningCard,
      lastAction: state.lastAction,
      viewerIndex,
      log: state.log.slice(-15),
      stats: { ...state.stats },
      catchable: getCatchablePlayers(state, viewerIndex),
      players: state.players.map((p, idx) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        seat: p.seat,
        hp: typeof p.hp === 'number' ? p.hp : MAX_HP,
        maxHp: p.maxHp || MAX_HP,
        roundWins: p.roundWins || 0,
        cardCount: p.hand.length,
        calledGogu: p.calledGogu,
        eliminated: Boolean(p.eliminated || p.hp <= 0),
        score: p.score,
        hand: (idx === viewerIndex || revealAll) ? p.hand.slice() : null,
      })),
    };
  }

  return {
    MAX_HP,
    ROUND_WIN_DAMAGE,
    createRng,
    clampPlayerCount,
    normalizeRules,
    createDeck,
    createGame,
    startNextRound,
    getTopCard,
    canStackCard,
    canJumpInCard,
    canPlayCard,
    getPlayableCards,
    playCard,
    drawCard,
    passAfterDraw,
    autoPlayOrDraw,
    callGogu,
    catchGogu,
    getCatchablePlayers,
    getPublicStateForPlayer,
    computeRoundScore,
    nextSeat,
  };
});
