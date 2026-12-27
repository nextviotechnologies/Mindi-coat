const SUITS     = ["♠","♥","♦","♣"];
const RANKS     = ["2","3","4","5","6","7","8","9","10","J","Q","K","A"];
const RANK_VAL  = Object.fromEntries(RANKS.map((r,i) => [r, i+2]));

// ── DECK ──────────────────────────────────────────────────────
function buildDecks(numDecks) {
  const cards = [];
  for (let d = 0; d < numDecks; d++)
    for (const suit of SUITS)
      for (const rank of RANKS)
        cards.push({ suit, rank, id: `${rank}${suit}-${d}` });
  return cards;
}

function prepareDeck(n, numDecks) {
  let deck = buildDecks(numDecks);
  const removed = [];
  for (const rank of RANKS) {
    if (deck.length % n === 0) break;
    for (const card of deck.filter(c => c.rank === rank)) {
      if (deck.length % n === 0) break;
      deck = deck.filter(c => c.id !== card.id);
      removed.push(card);
    }
  }
  return { deck, removed };
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length-1; i > 0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [a[i],a[j]] = [a[j],a[i]];
  }
  return a;
}

// ── SEQUENCE: A1→B1→A2→B2→... ────────────────────────────────
function buildSequence(teamA, teamB) {
  const seq = [];
  const len = Math.max(teamA.length, teamB.length);
  for (let i = 0; i < len; i++) {
    if (i < teamA.length) seq.push(teamA[i]);
    if (i < teamB.length) seq.push(teamB[i]);
  }
  return seq;
}

// ── CARD PRIORITY ─────────────────────────────────────────────
function cardPower(card, ledSuit, hukumSuit) {
  if (hukumSuit && card.suit === hukumSuit) return 1000 + RANK_VAL[card.rank];
  if (card.suit === ledSuit) return RANK_VAL[card.rank];
  return 0;
}

function trickWinner(trick, ledSuit, hukumSuit) {
  let best = trick[0];
  for (const t of trick.slice(1))
    if (cardPower(t.card, ledSuit, hukumSuit) > cardPower(best.card, ledSuit, hukumSuit))
      best = t;
  return best.playerId;
}

// ── LEGAL CARDS ───────────────────────────────────────────────
// Rules:
// 1. Must follow led suit if possible
// 2. If player doesn't have the led suit, they can play ANY card of their choice
//    (and if Trump isn't revealed yet, the suit of the card they play becomes TRUMP!)
function getLegalCards(hand, currentTrick) {
  if (!hand || hand.length === 0) return [];
  if (!currentTrick || currentTrick.length === 0) return hand;

  const ledSuit = currentTrick[0].card.suit;

  // Rule 1: Must follow led suit if player has it
  const hasSuit = hand.some(c => c.suit === ledSuit);
  if (hasSuit) return hand.filter(c => c.suit === ledSuit);

  // Rule 2: Can't follow led suit — play any card freely (sets Trump if not yet set)
  return hand;
}

// ── INIT GAME ─────────────────────────────────────────────────
function initGame(teamA, teamB, numDecks) {
  const allPlayers = [...teamA, ...teamB];
  const n          = allPlayers.length;
  // Enforce minimum of floor(n/4) decks
  const minDecks   = Math.max(1, Math.floor(n / 4));
  const deckCount  = Math.max(minDecks, numDecks || minDecks);
  const { deck, removed } = prepareDeck(n, deckCount);
  const shuffled   = shuffle(deck);
  const perPlayer  = shuffled.length / n;
  const sequence   = buildSequence(teamA, teamB);

  const hands = {};
  sequence.forEach((pid, i) => {
    hands[pid] = shuffled.slice(i * perPlayer, (i+1) * perPlayer);
  });

  const hukumHolderIdx = Math.floor(Math.random() * n);
  const hukumHolderId  = sequence[hukumHolderIdx];
  const holderHand     = hands[hukumHolderId];
  const hukumCard      = holderHand[Math.floor(Math.random() * holderHand.length)];

  return {
    phase: "playing",
    n, teamA, teamB, allPlayers, sequence, hands,
    hukumHolderId, hukumCard,
    hukumSuit: null, hukumRevealed: false, hukumJustRevealed: false,
    currentLeaderId:    hukumHolderId,
    currentTurnInTrick: 0,
    currentTrick: [],
    tens:      { A: 0, B: 0 },
    tricks:    { A: 0, B: 0 },
    wonCards:  { A: [], B: [] },
    removedCards: removed,
    numDecks: deckCount,
    lastEvent: null,
    winner:    null,
  };
}

// ── CURRENT TURN ──────────────────────────────────────────────
function getCurrentTurn(game) {
  const leaderPos = game.sequence.indexOf(game.currentLeaderId);
  return game.sequence[(leaderPos + game.currentTurnInTrick) % game.n];
}

// ── PROCESS A CARD PLAY ───────────────────────────────────────
function processPlay(game, playerId, card, playerName) {
  if (getCurrentTurn(game) !== playerId)
    return { error: "Not your turn" };

  const hand = game.hands[playerId];
  if (!hand || !hand.find(c => c.id === card.id))
    return { error: "Card not in hand" };

  const legal = getLegalCards(hand, game.currentTrick, game.hukumRevealed, game.hukumCard);
  if (!legal.find(c => c.id === card.id))
    return { error: "Illegal card — must follow suit or play hukum" };

  // Remove card from hand
  game.hands[playerId] = hand.filter(c => c.id !== card.id);

  // If Trump hasn't been set yet and player played a different suit (because they lacked ledSuit),
  // this card's suit becomes the TRUMP for the rest of the game!
  let hukumTriggered = null;
  if (!game.hukumRevealed && game.currentTrick.length > 0) {
    const ledSuit = game.currentTrick[0].card.suit;
    if (card.suit !== ledSuit) {
      game.hukumRevealed = true;
      game.hukumSuit = card.suit;
      game.hukumCard = card;
      game.hukumHolderId = playerId;
      hukumTriggered = {
        type: "hukum_player_chosen",
        nextPlayerId: playerId,
        playerName,
        hukumCard: card,
        hukumSuit: card.suit,
      };
    }
  }

  game.hukumJustRevealed = false;
  game.currentTrick.push({ playerId, playerName, card });

  game.lastEvent = {
    type: "card_played",
    playerId, playerName, card,
    hukumJustRevealed: Boolean(hukumTriggered),
    hukumSuit: game.hukumSuit,
    hukumCard: hukumTriggered ? card : null,
  };

  // ── Trick complete? ──────────────────────────────────────────
  if (game.currentTrick.length === game.n) {
    const ledSuit  = game.currentTrick[0].card.suit;
    const winnerId = trickWinner(game.currentTrick, ledSuit, game.hukumSuit);
    const winTeam  = game.teamA.includes(winnerId) ? "A" : "B";
    game.tricks[winTeam]++;
    const tensCount = game.currentTrick.filter(t => t.card.rank === "10").length;
    game.tens[winTeam] += tensCount;
    game.wonCards[winTeam].push(...game.currentTrick.map(t => t.card));

    game.lastEvent = {
      type: "trick_complete",
      playerId, playerName, card,
      hukumSuit:      game.hukumSuit,
      trick:          [...game.currentTrick],
      winnerId, winTeam, tensCollected: tensCount,
      winnerName: game.currentTrick.find(t => t.playerId === winnerId)?.playerName || "",
    };

    game.currentTrick       = [];
    game.currentTurnInTrick = 0;
    game.currentLeaderId    = winnerId;

    // Game over?
    const remaining = game.allPlayers.reduce((s, pid) => s + game.hands[pid].length, 0);
    if (remaining === 0) {
      game.phase  = "game_over";
      game.winner = game.tens.A > game.tens.B ? "A"
                  : game.tens.B > game.tens.A ? "B"
                  : game.tricks.A >= game.tricks.B ? "A" : "B";
      game.lastEvent.type   = "game_over";
      game.lastEvent.winner = game.winner;
      game.lastEvent.tens   = { ...game.tens };
      game.lastEvent.tricks = { ...game.tricks };
    }
  } else {
    game.currentTurnInTrick++;
  }

  return { success: true, hukumTriggered };
}

// ── SANITIZE FOR CLIENT ───────────────────────────────────────
function sanitizeForPlayer(game, playerId) {
  const isHukumHolder = game.hukumHolderId === playerId;
  const myHand = game.hands[playerId] || [];

  return {
    phase:          game.phase,
    n:              game.n,
    teamA:          game.teamA,
    teamB:          game.teamB,
    sequence:       game.sequence,
    currentTurn:    getCurrentTurn(game),
    currentLeaderId:game.currentLeaderId,
    myHand,
    hukumRevealed:      game.hukumRevealed,
    hukumJustRevealed:  game.hukumJustRevealed,
    hukumSuit:          game.hukumSuit,
    isHukumHolder,
    currentTrick:   game.currentTrick,
    tens:           game.tens,
    tricks:         game.tricks,
    wonCards:       game.wonCards,
    handSizes:      Object.fromEntries(game.allPlayers.map(pid => [pid, game.hands[pid]?.length ?? 0])),
    removedCards:   game.removedCards,
    lastEvent:      game.lastEvent,
    winner:         game.winner,
  };
}

function sanitizeForSpectator(game) {
  return {
    phase:          game.phase,
    n:              game.n,
    teamA:          game.teamA,
    teamB:          game.teamB,
    currentTurn:    getCurrentTurn(game),
    hukumRevealed:  game.hukumRevealed,
    hukumSuit:      game.hukumSuit,
    currentTrick:   game.currentTrick,
    tens:           game.tens,
    tricks:         game.tricks,
    wonCards:       game.wonCards,
    handSizes:      Object.fromEntries(game.allPlayers.map(pid => [pid, game.hands[pid]?.length ?? 0])),
    lastEvent:      game.lastEvent,
    winner:         game.winner,
  };
}


// ── CHECK IF NEXT PLAYER TRIGGERS HUKUM ──────────────────────
// Called after each card play. If it's mid-trick and the next
// player has no led suit cards and hukum not yet revealed,
// we reveal hukum NOW before they play so they see it first.
function checkHukumTrigger() {
  // Trump is now chosen live when a player cuts with another suit
  return null;
}

module.exports = {
  initGame, processPlay, getCurrentTurn,
  getLegalCards, checkHukumTrigger,
  sanitizeForPlayer, sanitizeForSpectator,
};
