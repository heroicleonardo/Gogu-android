(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants'), require('./gameEngine'));
  } else {
    root.GoguBot = factory(root.GoguConstants, root.GoguEngine);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (C, Engine) {
  function pickBestColor(hand) {
    const counts = { crimson: 0, cobalt: 0, emerald: 0, amber: 0 };
    for (const c of hand) {
      if (counts[c.color] !== undefined) {
        counts[c.color] += c.kind === 'action' ? 1.3 : 1;
      }
    }
    let best = C.COLORS[0];
    let max = -1;
    for (const color of C.COLORS) {
      if (counts[color] > max) {
        max = counts[color];
        best = color;
      }
    }
    return best;
  }

  function scoreCardChoice(state, botIndex, card, hand) {
    let score = 0;
    const nextIdx = Engine.nextSeat(botIndex, state.direction, 1, state.players.length, state.players);
    const nextCount = state.players[nextIdx].hand.length;

    // Avoid playing a Wild as last card if Shape Finish Only is active
    if (state.rules && state.rules.noWildFinish && hand.length === 1 && card.color === 'wild') {
      return -50;
    }

    if (card.kind === 'shape') {
      const sameColorCount = hand.filter((c) => c.color === card.color).length;
      const meta = C.SYMBOL_MAP[card.symbol];
      score += 30 + sameColorCount * 4 + (meta ? meta.points : 0);
      if (card.symbol === 'star' && state.rules && state.rules.starSwapHands && hand.length >= 5) {
        score += 18;
      }
    } else if (card.kind === 'action') {
      score += 36;
      if (nextCount <= 2 && (card.symbol === 'draw2' || card.symbol === 'skip')) {
        score += 40;
      }
      if (card.symbol === 'reverse' && nextCount <= 2) {
        score += 22;
      }
    } else if (card.kind === 'wild') {
      score += card.symbol === 'wild4' ? (nextCount <= 2 ? 55 : 10) : 14;
      if (hand.length <= 2) score += 25;
    }

    return score;
  }

  function pickSwapTarget(state, botIndex) {
    let bestSeat = null;
    let minCards = Infinity;
    for (const p of state.players) {
      if (p.seat === botIndex || p.eliminated) continue;
      if (p.hand.length < minCards) {
        minCards = p.hand.length;
        bestSeat = p.seat;
      }
    }
    return bestSeat;
  }

  function chooseBotMove(state, botIndex, rng) {
    const random = rng || Math.random;
    if (state.phase !== 'playing') return { type: 'none' };

    // Opportunistically catch someone who forgot to call GOGU!
    const catchable = Engine.getCatchablePlayers(state, botIndex);
    if (catchable.length > 0 && random() < 0.72) {
      return { type: 'catch', targetIndex: catchable[0] };
    }

    if (state.currentPlayer !== botIndex) {
      return { type: 'wait' };
    }

    const player = state.players[botIndex];
    const playable = Engine.getPlayableCards(state, botIndex);

    if (playable.length === 0) {
      if (state.drawnPlayableCardId) {
        return { type: 'pass' };
      }
      return { type: 'draw' };
    }

    let bestCard = playable[0];
    let bestScore = -Infinity;
    for (const card of playable) {
      const s = scoreCardChoice(state, botIndex, card, player.hand);
      if (s > bestScore) {
        bestScore = s;
        bestCard = card;
      }
    }

    const remainingAfter = player.hand.filter((c) => c.id !== bestCard.id);
    const chosenColor = bestCard.color === 'wild' ? pickBestColor(remainingAfter) : null;
    const swapTarget = (bestCard.symbol === 'star' && state.rules && state.rules.starSwapHands)
      ? pickSwapTarget(state, botIndex)
      : null;
    const shouldCallGogu = player.hand.length === 2 && !player.calledGogu && random() < 0.88;

    return {
      type: 'play',
      cardId: bestCard.id,
      chosenColor,
      swapTarget,
      callGogu: shouldCallGogu,
    };
  }

  return {
    pickBestColor,
    chooseBotMove,
  };
});
