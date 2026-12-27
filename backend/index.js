require("dotenv").config();
const express = require("express");
const { createServer } = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const crypto = require("crypto");

const {
  initGame, processPlay, getCurrentTurn, getLegalCards,
  checkHukumTrigger, sanitizeForPlayer, sanitizeForSpectator,
} = require("./gameEngine");

const app = express();
const origin = process.env.CLIENT_URL || "*";
app.use(cors({ origin }));
app.use(express.json());
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin, methods: ["GET", "POST"] },
  // Connectivity tuning: detect stale connections quickly
  pingTimeout: 20000,
  pingInterval: 25000,
  // Prevent oversized payload drops
  maxHttpBufferSize: 1e6,
});

// ── STATE ─────────────────────────────────────────────────────
const rooms = {};

// ── HEALTH ────────────────────────────────────────────────────
app.get("/health", (_, res) => res.json({ ok: true }));

// ── HELPERS ───────────────────────────────────────────────────
const RANDOM_PLAYER_NAMES = [
  // Indian / Hindi names
  "Aarav", "Priya", "Rohan", "Ananya", "Kabir", "Neha",
  "Vikram", "Diya", "Arjun", "Meera", "Siddharth", "Kavya",
  "Rahul", "Sneha", "Aditya", "Ishaan", "Pooja", "Karan",
  "Riya", "Dev", "Nisha", "Vivaan", "Shreya", "Manish",
  // English names
  "Alex", "Emma", "Ryan", "Sophia", "Liam", "Maya",
  "Noah", "Chloe", "Lucas", "Olivia", "Ethan", "Mia",
  "Jack", "Grace", "Leo", "Ella", "Sam", "Zoe",
];

function pickRandomName(usedNames) {
  const available = RANDOM_PLAYER_NAMES.filter(n => !usedNames.has(n.toLowerCase()));
  const pool = available.length > 0 ? available : RANDOM_PLAYER_NAMES;
  const name = pool[Math.floor(Math.random() * pool.length)];
  usedNames.add(name.toLowerCase());
  return name;
}

function makePlayerId(provided) {
  if (typeof provided === "string" && provided.trim()) return provided.trim();
  return crypto.randomUUID ? crypto.randomUUID() : `p_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}
function generateCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do { code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join(""); }
  while (rooms[code]);
  return code;
}

function getRoom(roomCode) { return rooms[roomCode]; }

function getRoomPlayers(roomCode) {
  const room = rooms[roomCode];
  if (!room) return [];
  return Object.values(room.players).map(p => ({
    id: p.id, name: p.name, team: p.team,
    connected: p.connected, isLeader: p.isLeader, isBot: p.isBot
  }));
}

function addChatMessage(roomCode, senderName, message, isSpectator = false) {
  const room = rooms[roomCode];
  if (!room) return null;
  const msg = { senderName, message, isSpectator, time: Date.now() };
  room.chat.push(msg);
  if (room.chat.length > 100) room.chat.shift();
  return msg;
}

function getPlayerNamesMap(room) {
  if (!room?.players) return {};
  return Object.fromEntries(Object.values(room.players).map(p => [p.id, p.name]));
}

function getTeamNames(room) {
  return {
    A: (room?.teamNames?.A || "Team A").trim() || "Team A",
    B: (room?.teamNames?.B || "Team B").trim() || "Team B",
  };
}

function beginDealAndTimers(roomCode) {
  const room = getRoom(roomCode);
  if (!room || !room.game || room.phase !== "playing" || room.dealStarted) return;
  room.dealStarted = true;
  room.waitingForRotation = false;
  if (room.rotationWaitTimer) {
    clearTimeout(room.rotationWaitTimer);
    room.rotationWaitTimer = null;
  }

  io.to(roomCode).emit("all_players_rotated");
  broadcastGameState(roomCode);

  // Give clients 4s for shuffle + 5-4-4 dealing animation before starting the first turn timer
  room.turnDeadline = null;
  setTimeout(() => {
    const fresh = getRoom(roomCode);
    if (!fresh || !fresh.game || fresh.phase !== "playing") return;
    scheduleTurnTimer(roomCode);
    broadcastGameState(roomCode);
  }, DEAL_ANIMATION_MS);
}

function areAllHumansRotated(room) {
  if (!room) return true;
  return Object.values(room.players).every(p => p.isBot || !p.connected || p.orientationReady !== false);
}

function broadcastGameState(roomCode) {
  const room = getRoom(roomCode);
  if (!room || !room.game) return;

  const turnDeadline = room.turnDeadline || null;
  const overrideTrick = room.displayTrick || null;
  const playerNames = getPlayerNamesMap(room);
  const teamNames = getTeamNames(room);
  const waitingForRotation = Boolean(room.waitingForRotation);

  Object.values(room.players).forEach(p => {
    if (p.socketId) {
      const state = sanitizeForPlayer(room.game, p.id);
      io.to(p.socketId).emit("game_state", {
        ...state,
        currentTrick: overrideTrick || state.currentTrick,
        turnDeadline,
        playerNames,
        teamNames,
        waitingForRotation,
      });
    }
  });

  Object.values(room.spectators).forEach(s => {
    const state = sanitizeForSpectator(room.game);
    io.to(s.socketId).emit("game_state", {
      ...state,
      currentTrick: overrideTrick || state.currentTrick,
      turnDeadline,
      playerNames,
      teamNames,
      waitingForRotation,
    });
  });
}

function broadcastLobby(roomCode) {
  const room = getRoom(roomCode);
  if (!room) return;
  io.to(roomCode).emit("lobby_state", {
    players: getRoomPlayers(roomCode),
    phase: room.phase,
    playerLimit: room.playerLimit,
    numDecks: room.numDecks,
    teamA: room.teamA,
    teamB: room.teamB,
    teamNames: getTeamNames(room),
    chat: room.chat,
  });
}

const TURN_TIMEOUT_MS = 10000;
const TRICK_DISPLAY_MS = 1400;
const TRICK_TEN_DISPLAY_MS = 2200;
const DEAL_ANIMATION_MS = 4000;

function clearTurnTimer(room) {
  if (!room) return;
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  room.turnDeadline = null;
}

function clearTrickDisplayTimer(room) {
  if (!room) return;
  if (room.trickDisplayTimer) {
    clearTimeout(room.trickDisplayTimer);
    room.trickDisplayTimer = null;
  }
  room.displayTrick = null;
}

function executeCardPlay(roomCode, playerId, card, playerName) {
  const room = getRoom(roomCode);
  if (!room || !room.game || room.phase !== "playing") return { error: "No active game" };

  const result = processPlay(room.game, playerId, card, playerName);
  if (!result || result.error) return result;

  clearTurnTimer(room);
  clearTrickDisplayTimer(room);

  const playerNames = Object.fromEntries(
    Object.values(room.players).map(p => [p.id, p.name])
  );

  io.to(roomCode).emit("game_event", {
    ...room.game.lastEvent,
    playerNames,
  });

  if (room.game.phase === "game_over") {
    room.phase = "game_over";
    clearTurnTimer(room);
    if (room.game.lastEvent?.type === "trick_complete" && room.game.lastEvent.trick?.length) {
      room.displayTrick = room.game.lastEvent.trick;
    }
    broadcastGameState(roomCode);
    setTimeout(() => {
      const fresh = getRoom(roomCode);
      if (fresh) clearTrickDisplayTimer(fresh);
      io.to(roomCode).emit("game_over", {
        winner: room.game.winner,
        tens: room.game.tens,
        tricks: room.game.tricks,
        wonCards: room.game.wonCards,
        teamNames: getTeamNames(room),
      });
    }, TRICK_DISPLAY_MS);
    return result;
  }

  const hukumTrigger = result.hukumTriggered || checkHukumTrigger(room.game);
  if (hukumTrigger) {
    io.to(roomCode).emit("hukum_triggered", {
      ...hukumTrigger,
      playerName: hukumTrigger.playerName || room.players[hukumTrigger.nextPlayerId]?.name || "",
      playerNames,
    });
  }

  // Keep all cards of a completed trick visible on the table briefly before clearing
  if (room.game.lastEvent?.type === "trick_complete" && room.game.lastEvent.trick?.length) {
    const hasTen = (room.game.lastEvent.tensCollected || 0) > 0;
    const delayMs = hasTen ? TRICK_TEN_DISPLAY_MS : TRICK_DISPLAY_MS;
    room.displayTrick = room.game.lastEvent.trick;
    broadcastGameState(roomCode);
    room.trickDisplayTimer = setTimeout(() => {
      const fresh = getRoom(roomCode);
      if (!fresh || !fresh.game || fresh.phase !== "playing") return;
      clearTrickDisplayTimer(fresh);
      scheduleTurnTimer(roomCode);
      broadcastGameState(roomCode);
    }, delayMs);
    return result;
  }

  scheduleTurnTimer(roomCode);
  broadcastGameState(roomCode);
  return result;
}

function scheduleTurnTimer(roomCode) {
  const room = getRoom(roomCode);
  if (!room || !room.game || room.phase !== "playing") return;

  clearTurnTimer(room);

  const currentTurn = getCurrentTurn(room.game);
  const player = room.players[currentTurn];
  if (!player) return;

  if (player.isBot) {
    playBotTurn(roomCode);
    return;
  }

  // Check if this player is about to choose TRUMP (no led suit & trump not yet set)
  const currentHand = room.game.hands[currentTurn] || [];
  const ledSuit = room.game.currentTrick?.[0]?.card?.suit;
  const isChoosingTrump =
    !room.game.hukumRevealed &&
    room.game.currentTrick?.length > 0 &&
    ledSuit &&
    !currentHand.some(c => c.suit === ledSuit);

  if (isChoosingTrump) {
    io.to(roomCode).emit("trump_choosing", {
      playerId: currentTurn,
      playerName: player.name,
    });
  }

  const timeoutMs = isChoosingTrump ? 20000 : TURN_TIMEOUT_MS;
  room.turnDeadline = Date.now() + timeoutMs;
  room.turnTimer = setTimeout(() => {
    const freshRoom = getRoom(roomCode);
    if (!freshRoom || !freshRoom.game || freshRoom.phase !== "playing") return;
    if (getCurrentTurn(freshRoom.game) !== currentTurn) return;

    const hand = freshRoom.game.hands[currentTurn] || [];
    if (hand.length === 0) return;

    const legalCards = getLegalCards(
      hand,
      freshRoom.game.currentTrick,
      freshRoom.game.hukumRevealed,
      freshRoom.game.hukumCard,
      freshRoom.game.hukumJustRevealed
    );
    const cardToPlay = legalCards.length > 0
      ? legalCards[Math.floor(Math.random() * legalCards.length)]
      : hand[0];

    executeCardPlay(roomCode, currentTurn, cardToPlay, player.name);
  }, timeoutMs);
}

function playBotTurn(roomCode) {
  const room = getRoom(roomCode);
  if (!room || !room.game || room.phase !== "playing") return;

  const currentTurn = getCurrentTurn(room.game);
  const player = room.players[currentTurn];
  if (!player || !player.isBot) return;

  // Small delay to make it feel human
  setTimeout(() => {
    const freshRoom = getRoom(roomCode);
    if (!freshRoom || !freshRoom.game || freshRoom.phase !== "playing") return;
    if (getCurrentTurn(freshRoom.game) !== currentTurn) return; // turn changed

    const hand = freshRoom.game.hands[currentTurn] || [];
    if (hand.length === 0) return;

    const legalCards = getLegalCards(hand, freshRoom.game.currentTrick, freshRoom.game.hukumRevealed, freshRoom.game.hukumCard, freshRoom.game.hukumJustRevealed);
    const cardToPlay = legalCards.length > 0 ? legalCards[Math.floor(Math.random() * legalCards.length)] : hand[0];

    executeCardPlay(roomCode, currentTurn, cardToPlay, player.name);
  }, 1000);
}

// ── RATE LIMITING ─────────────────────────────────────────────
const rateLimits = new Map();
const RATE_LIMIT_WINDOW_MS = 1000;
const MAX_EVENTS_PER_WINDOW = 30; // raised from 20 — game bursts are legitimate

io.use((socket, next) => {
  socket.use(([event, ...args], nextEvent) => {
    const now = Date.now();
    let record = rateLimits.get(socket.id);
    if (!record || now - record.startTime > RATE_LIMIT_WINDOW_MS) {
      record = { startTime: now, count: 0 };
      rateLimits.set(socket.id, record);
    }
    record.count++;
    if (record.count > MAX_EVENTS_PER_WINDOW) {
      return nextEvent(new Error("Rate limit exceeded"));
    }
    nextEvent();
  });
  next();
});

// ── SOCKET EVENTS ─────────────────────────────────────────────
io.on("connection", (socket) => {
  console.log("Connected:", socket.id);

  // ── CREATE ROOM ──────────────────────────────────────────────
  // No playerLimit required here — defaults to 4. Leader adjusts live in lobby.
  socket.on("create_room", ({ playerId, name }) => {
    console.log(`📩 Received create_room from: ${name}`);
    if (!name?.trim()) return socket.emit("error", "Enter your name");
    const uid = makePlayerId(playerId);

    const roomCode = generateCode();
    rooms[roomCode] = {
      code: roomCode,
      phase: "lobby",
      playerLimit: 4,   // default — leader can change live in lobby
      numDecks: 1,       // default — enforced min is floor(n/4) at game start
      leaderId: uid,
      players: {
        [uid]: {
          id: uid, name: name.trim(),
          socketId: socket.id,
          team: null, connected: true, isLeader: true, isBot: false,
        }
      },
      spectators: {},
      teamA: [], teamB: [],
      teamNames: { A: "Team A", B: "Team B" },
      game: null,
      chat: [],
      pausedBy: null,
    };

    socket.join(roomCode);
    socket.emit("room_created", { roomCode, playerId: uid });
    broadcastLobby(roomCode);
  });

  // ── UPDATE ROOM CONFIG (leader only, live) ────────────────────
  socket.on("update_room_config", ({ roomCode, playerLimit, numDecks }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit("error", "Room not found");
    if (room.phase !== "lobby") return socket.emit("error", "Cannot change config after game starts");

    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player?.isLeader) return socket.emit("error", "Only the host can change room settings");

    const n = parseInt(playerLimit);
    if (n && (n < 4 || n % 2 !== 0 || n > 20)) return socket.emit("error", "Player count must be even, min 4, max 20");

    const d = parseInt(numDecks);
    const effectiveN = n || room.playerLimit;
    const minDecks = Math.max(1, Math.floor(effectiveN / 4));
    if (d && d < minDecks) return socket.emit("error", `Min decks for ${effectiveN} players is ${minDecks}`);

    if (n) room.playerLimit = n;
    if (d) room.numDecks = d;

    // If player limit was lowered below current count, evict excess non-leaders
    const playerIds = Object.keys(room.players);
    while (Object.keys(room.players).length > room.playerLimit) {
      const excess = playerIds.filter(pid => !room.players[pid]?.isLeader).pop();
      if (!excess) break;
      const target = room.players[excess];
      if (target?.socketId) io.to(target.socketId).emit("room_ended", { message: "Room size was reduced. Please rejoin." });
      delete room.players[excess];
      room.teamA = room.teamA.filter(id => id !== excess);
      room.teamB = room.teamB.filter(id => id !== excess);
    }

    broadcastLobby(roomCode);
  });



  // ── JOIN ROOM ────────────────────────────────────────────────
  socket.on("join_room", ({ playerId, roomCode, name }) => {
    if (!name?.trim()) return socket.emit("error", "Enter your name");
    if (!roomCode?.trim()) return socket.emit("error", "Enter room code");
    const uid = makePlayerId(playerId);

    const code = roomCode.trim().toUpperCase();
    const room = rooms[code];
    if (!room) return socket.emit("error", "Room not found");

    if (room.players[uid]) {
      // Reconnet
      room.players[uid].socketId = socket.id;
      room.players[uid].connected = true;
      room.players[uid].name = name.trim(); // Update name just in case
      if (room.phase === "playing" && room.players[uid].isBot) {
        room.players[uid].isBot = false;
        io.to(code).emit("chat_message", addChatMessage(code, "System", `${name.trim()} returned and took control from the bot.`));
      }
    } else {
      if (room.phase !== "lobby") return socket.emit("error", "Game already started");
      if (Object.keys(room.players).length >= room.playerLimit) return socket.emit("error", "Room is full");

      room.players[uid] = {
        id: uid, name: name.trim(),
        socketId: socket.id,
        team: null, connected: true, isLeader: false, isBot: false,
      };
      const msg = addChatMessage(code, "System", `${name.trim()} joined the room.`);
      io.to(code).emit("chat_message", msg);
    }

    socket.join(code);
    socket.emit("room_joined", { roomCode: code, playerId: uid, isLeader: room.players[uid].isLeader });
    broadcastLobby(code);

    if (room.phase === "playing" && room.game) {
      socket.emit("game_state", sanitizeForPlayer(room.game, uid));
      broadcastGameState(code);
    }
  });

  // ── JOIN AS SPECTATOR ────────────────────────────────────────
  socket.on("join_spectator", ({ roomCode, name }) => {
    if (!roomCode?.trim()) return socket.emit("error", "Enter room code");

    const code = roomCode.trim().toUpperCase();
    const room = rooms[code];
    if (!room) return socket.emit("error", "Room not found");

    room.spectators[socket.id] = { name: name || "Spectator", socketId: socket.id };

    socket.join(code);
    socket.emit("spectator_joined", { roomCode: code });

    if (room.game) {
      socket.emit("game_state", sanitizeForSpectator(room.game));
    }

    broadcastLobby(code);
    const msg = addChatMessage(code, "System", `${name || "A spectator"} is watching.`);
    io.to(code).emit("chat_message", msg);
  });

  // ── RECONNECT ────────────────────────────────────────────────
  socket.on("reconnect_player", ({ playerId, roomCode }) => {
    if (!playerId || !roomCode) return socket.emit("error", "Missing player or room");
    const uid = playerId;

    const code = roomCode.trim().toUpperCase();
    const room = rooms[code];
    if (!room) return socket.emit("error", "Room not found");

    const player = room.players[uid];
    if (!player) return socket.emit("error", "Player not found");

    player.socketId = socket.id;
    player.connected = true;

    if (player.isBot) {
      player.isBot = false;
      io.to(code).emit("chat_message", addChatMessage(code, "System", `${player.name} returned and took control from the bot.`));
    }

    // Auto-resume if paused (though we use bots now, we might leave paused logic for backwards compatibility if needed, but we can clear it)
    if (room.phase === "paused" && room.pausedBy === uid) {
      room.phase = "playing";
      room.pausedBy = null;
    }

    socket.join(code);
    socket.emit("reconnected", { roomCode: code, playerId: uid, isLeader: player.isLeader, phase: room.phase });

    if (room.phase === "playing" && room.game) {
      socket.emit("game_state", sanitizeForPlayer(room.game, uid));
      broadcastGameState(code);
      io.to(code).emit("player_reconnected", { playerName: player.name });
    } else {
      broadcastLobby(code);
    }
  });

  // ── KICK PLAYER ──────────────────────────────────────────────
  socket.on("kick_player", ({ roomCode, targetId }) => {
    const room = rooms[roomCode];
    if (!room) return;
    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player?.isLeader) return socket.emit("error", "Only leader can kick");

    const target = room.players[targetId];
    if (!target) return;

    if (target.socketId) io.to(target.socketId).emit("room_ended", { message: "You were kicked by the host." });
    delete room.players[targetId];

    // Re-assign teams array
    room.teamA = room.teamA.filter(id => id !== targetId);
    room.teamB = room.teamB.filter(id => id !== targetId);

    addChatMessage(roomCode, "System", `${target.name} was kicked from the room.`);
    broadcastLobby(roomCode);
  });

  // ── LEAVE ROOM ───────────────────────────────────────────────
  socket.on("leave_room", ({ roomCode }) => {
    const room = rooms[roomCode];
    if (!room) return;
    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player) return;
    const uid = player.id;

    socket.leave(roomCode);
    if (room.voicePeers?.[socket.id]) {
      delete room.voicePeers[socket.id];
      io.to(roomCode).emit("voice_peer_left", { socketId: socket.id });
    }

    if (room.phase === "lobby") {
      delete room.players[uid];
      room.teamA = room.teamA.filter(id => id !== uid);
      room.teamB = room.teamB.filter(id => id !== uid);
      addChatMessage(roomCode, "System", `${player.name} left the room.`);
      broadcastLobby(roomCode);
    } else {
      // Mid-game leave -> Bot
      player.isBot = true;
      player.socketId = null;
      player.connected = false;
      addChatMessage(roomCode, "System", `${player.name} left. A Bot will play for them.`);
      broadcastGameState(roomCode);
      broadcastLobby(roomCode);
      playBotTurn(roomCode);
    }
  });

  // ── UPDATE TEAM NAMES (leader only) ──────────────────────────
  socket.on("update_team_names", ({ roomCode, teamNames }) => {
    const room = getRoom(roomCode);
    if (!room || room.phase !== "lobby") return;
    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player?.isLeader) return;

    room.teamNames = {
      A: String(teamNames?.A ?? room.teamNames?.A ?? "Team A").trim().slice(0, 16) || "Team A",
      B: String(teamNames?.B ?? room.teamNames?.B ?? "Team B").trim().slice(0, 16) || "Team B",
    };
    broadcastLobby(roomCode);
  });

  // ── ASSIGN TEAMS ─────────────────────────────────────────────
  socket.on("assign_teams", ({ roomCode, teamA, teamB }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit("error", "Room not found");

    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player?.isLeader) return socket.emit("error", "Only leader can assign teams");

    room.teamA = teamA;
    room.teamB = teamB;

    Object.keys(room.players).forEach(pid => {
      if (teamA.includes(pid)) room.players[pid].team = "A";
      else if (teamB.includes(pid)) room.players[pid].team = "B";
      else room.players[pid].team = null;
    });

    broadcastLobby(roomCode);
  });

  function startGameForRoom(roomCode) {
    const room = getRoom(roomCode);
    if (!room || room.phase !== "lobby") return false;

    if (room.matchmakingTimer) {
      clearTimeout(room.matchmakingTimer);
      room.matchmakingTimer = null;
    }

    const slotsPerTeam = Math.floor(room.playerLimit / 2);

    // If any existing player disconnected before start, let a bot play for them
    Object.values(room.players).forEach(p => {
      if (!p.connected) p.isBot = true;
    });

    // Keep only valid player IDs in team arrays
    room.teamA = room.teamA.filter(id => room.players[id]);
    room.teamB = room.teamB.filter(id => room.players[id]);

    // Auto-assign any unassigned existing players into the smaller team
    Object.keys(room.players).forEach(pid => {
      if (!room.teamA.includes(pid) && !room.teamB.includes(pid)) {
        if (room.teamA.length <= room.teamB.length && room.teamA.length < slotsPerTeam) {
          room.teamA.push(pid);
          room.players[pid].team = "A";
        } else {
          room.teamB.push(pid);
          room.players[pid].team = "B";
        }
      }
    });

    // Keep teams balanced even if host manually overfilled one team
    while (room.teamA.length > slotsPerTeam) {
      const moved = room.teamA.pop();
      room.teamB.push(moved);
      room.players[moved].team = "B";
    }
    while (room.teamB.length > slotsPerTeam) {
      const moved = room.teamB.pop();
      room.teamA.push(moved);
      room.players[moved].team = "A";
    }

    // Fill any missing slots with auto-playing players using random names
    const usedNames = new Set(Object.values(room.players).map(p => (p.name || "").toLowerCase()));
    let botNum = 1;
    while (room.teamA.length < slotsPerTeam || room.teamB.length < slotsPerTeam) {
      const botId = `bot_${Date.now()}_${botNum}`;
      const team = room.teamA.length <= room.teamB.length ? "A" : "B";
      room.players[botId] = {
        id: botId,
        name: pickRandomName(usedNames),
        socketId: null,
        team,
        connected: true,
        isLeader: false,
        isBot: true,
      };
      if (team === "A") room.teamA.push(botId);
      else room.teamB.push(botId);
      botNum++;
    }

    if (room.teamA.length !== room.teamB.length) return false;

    const playerNames = Object.fromEntries(
      Object.values(room.players).map(p => [p.id, p.name])
    );
    const botIds = Object.values(room.players).filter(p => p.isBot).map(p => p.id);

    room.game = initGame(room.teamA, room.teamB, room.numDecks);
    room.phase = "playing";
    room.dealStarted = false;
    room.waitingForRotation = false;
    room.turnDeadline = null;

    broadcastLobby(roomCode);

    io.to(roomCode).emit("game_started", {
      playerNames,
      botIds,
      teamNames: getTeamNames(room),
      hukumHolderName: room.players[room.game.hukumHolderId]?.name,
      removedCards: room.game.removedCards,
    });

    // Brief 900ms grace window so mobile clients report orientation; if any mobile is in portrait, wait up to 20s before starting shuffle/deal
    broadcastGameState(roomCode);
    room.rotationWaitTimer = setTimeout(() => {
      const fresh = getRoom(roomCode);
      if (!fresh || !fresh.game || fresh.phase !== "playing" || fresh.dealStarted) return;
      if (areAllHumansRotated(fresh)) {
        beginDealAndTimers(roomCode);
      } else {
        fresh.waitingForRotation = true;
        broadcastGameState(roomCode);
        fresh.rotationWaitTimer = setTimeout(() => {
          beginDealAndTimers(roomCode);
        }, 20000);
      }
    }, 900);
    return true;
  }

  // ── PLAYER ORIENTATION READY (for mobile landscape sync) ───────
  socket.on("player_orientation", ({ roomCode, ready }) => {
    const room = getRoom(roomCode);
    if (!room) return;
    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player) return;
    player.orientationReady = Boolean(ready);

    if (room.phase === "playing" && !room.dealStarted && room.waitingForRotation && areAllHumansRotated(room)) {
      beginDealAndTimers(roomCode);
    }
  });

  // ── START GAME ───────────────────────────────────────────────
  socket.on("start_game", ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit("error", "Room not found");

    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player?.isLeader) return socket.emit("error", "Only leader can start");

    const started = startGameForRoom(roomCode);
    if (!started) return socket.emit("error", "Teams must be equal size");
  });

  // ── PLAY ONLINE (Quick Random Matchmaking + Bot Fallback) ────
  socket.on("play_online", ({ playerId, name }) => {
    if (!name?.trim()) return socket.emit("error", "Name is required");
    const uid = makePlayerId(playerId);
    const cleanName = name.trim().slice(0, 20);

    // Find open public rooms, prioritizing rooms closest to full (1, 2, or 3 missing)
    const candidates = Object.values(rooms)
      .filter(r => r.isPublic && r.phase === "lobby" && Object.keys(r.players).length < r.playerLimit)
      .sort((a, b) => Object.keys(b.players).length - Object.keys(a.players).length);

    let room = candidates[0];
    let isLeader = false;

    if (room) {
      if (!room.players[uid]) {
        const team = room.teamA.length <= room.teamB.length ? "A" : "B";
        room.players[uid] = {
          id: uid, name: cleanName, socketId: socket.id,
          team, connected: true, isLeader: false, isBot: false,
        };
        if (team === "A") room.teamA.push(uid);
        else room.teamB.push(uid);
      } else {
        room.players[uid].socketId = socket.id;
        room.players[uid].connected = true;
      }
    } else {
      const roomCode = generateCode();
      isLeader = true;
      room = {
        code: roomCode,
        isPublic: true,
        playerLimit: 4,
        numDecks: 1,
        phase: "lobby",
        players: {
          [uid]: {
            id: uid, name: cleanName, socketId: socket.id,
            team: "A", connected: true, isLeader: true, isBot: false,
          },
        },
        spectators: {},
        teamA: [uid],
        teamB: [],
        game: null,
        chat: [],
        matchmakingTimer: null,
      };
      rooms[roomCode] = room;

      // Auto-fill remaining slots with bots after 8s if not enough human players joined
      room.matchmakingTimer = setTimeout(() => {
        const fresh = getRoom(roomCode);
        if (!fresh || fresh.phase !== "lobby") return;
        const connectedCount = Object.values(fresh.players).filter(p => p.connected && !p.isBot).length;
        if (connectedCount === 0) {
          delete rooms[roomCode];
          return;
        }
        startGameForRoom(roomCode);
      }, 8000);
    }

    socket.join(room.code);
    const playerCount = Object.keys(room.players).length;
    socket.emit("online_matched", {
      roomCode: room.code,
      playerId: uid,
      isLeader: Boolean(room.players[uid]?.isLeader),
      playerCount,
      playerLimit: room.playerLimit,
    });
    io.to(room.code).emit("online_match_progress", {
      roomCode: room.code,
      playerCount,
      playerLimit: room.playerLimit,
    });
    broadcastLobby(room.code);

    if (playerCount >= room.playerLimit) {
      startGameForRoom(room.code);
    }
  });

  socket.on("cancel_play_online", ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room || !room.isPublic || room.phase !== "lobby") return;
    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player) return;

    socket.leave(roomCode);
    delete room.players[player.id];
    room.teamA = room.teamA.filter(id => id !== player.id);
    room.teamB = room.teamB.filter(id => id !== player.id);

    const remaining = Object.keys(room.players).length;
    if (remaining === 0) {
      if (room.matchmakingTimer) clearTimeout(room.matchmakingTimer);
      delete rooms[roomCode];
    } else {
      io.to(roomCode).emit("online_match_progress", {
        roomCode,
        playerCount: remaining,
        playerLimit: room.playerLimit,
      });
      broadcastLobby(roomCode);
    }
  });

  // ── INSTANT STATE SYNC (prevents stuck loading screen) ───────
  socket.on("request_lobby_state", ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room) return;
    socket.emit("lobby_state", {
      players: getRoomPlayers(roomCode),
      phase: room.phase,
      playerLimit: room.playerLimit,
      numDecks: room.numDecks,
      teamA: room.teamA,
      teamB: room.teamB,
      chat: room.chat,
    });
  });

  socket.on("request_game_state", ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room || !room.game) return;
    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    const playerNames = getPlayerNamesMap(room);
    const teamNames = getTeamNames(room);
    const overrideTrick = room.displayTrick || null;
    if (player) {
      const state = sanitizeForPlayer(room.game, player.id);
      socket.emit("game_state", {
        ...state,
        currentTrick: overrideTrick || state.currentTrick,
        turnDeadline: room.turnDeadline || null,
        playerNames,
        teamNames,
      });
    } else if (room.spectators[socket.id]) {
      const state = sanitizeForSpectator(room.game);
      socket.emit("game_state", {
        ...state,
        currentTrick: overrideTrick || state.currentTrick,
        turnDeadline: room.turnDeadline || null,
        playerNames,
        teamNames,
      });
    }
  });

  // ── PLAY CARD ────────────────────────────────────────────────
  socket.on("play_card", ({ roomCode, card }) => {
    const room = getRoom(roomCode);
    if (!room?.game) return socket.emit("error", "No active game");
    if (room.phase === "paused") return socket.emit("error", "Game is paused");
    if (room.displayTrick) return;

    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player) return socket.emit("error", "Player not found");

    const currentTurn = getCurrentTurn(room.game);
    if (currentTurn !== player.id) return socket.emit("error", "Not your turn");
    if (player.isBot) return socket.emit("error", "You are marked as a bot, please wait or rejoin.");

    const result = executeCardPlay(roomCode, player.id, card, player.name);
    if (result?.error) return socket.emit("error", result.error);
  });

  // ── END GAME (leader force ends) ─────────────────────────────
  socket.on("end_game", ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room) return socket.emit("error", "Room not found");

    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player?.isLeader) return socket.emit("error", "Only leader can end game");

    room.phase = "game_over";
    clearTurnTimer(room);
    io.to(roomCode).emit("game_over", {
      winner: null,
      tens: room.game?.tens || { A: 0, B: 0 },
      tricks: room.game?.tricks || { A: 0, B: 0 },
      wonCards: room.game?.wonCards || { A: [], B: [] },
      teamNames: getTeamNames(room),
      forcedEnd: true,
      endedBy: player.name,
    });
  });

  // ── PLAY AGAIN (keep exact same teams; any left player stays as bot with same name) ──
  socket.on("play_again", ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room) return;

    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player) return socket.emit("error", "Player not found");

    clearTurnTimer(room);
    clearTrickDisplayTimer(room);

    // Ensure any disconnected/left player plays as a bot keeping their exact same name
    Object.values(room.players).forEach(p => {
      if (!p.connected || !p.socketId) {
        p.isBot = true;
      }
    });

    room.game = null;
    room.phase = "lobby";

    const started = startGameForRoom(roomCode);
    if (!started) {
      io.to(roomCode).emit("return_to_lobby");
      broadcastLobby(roomCode);
    }
  });

  // ── TABLE EMOJI REACTION (7-8 flying emojis) ─────────────────
  const REACTION_POOL = ["😂", "🔥", "👏", "🎉", "🃏", "❤️", "😎", "🤩", "🥳", "💥"];
  socket.on("send_reaction", ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room) return;
    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    const senderName = player?.name || room.spectators[socket.id]?.name || "Player";
    const count = 8;
    const emojis = Array.from({ length: count }, () =>
      REACTION_POOL[Math.floor(Math.random() * REACTION_POOL.length)]
    );
    io.to(roomCode).emit("table_reaction", {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      senderId: player?.id || null,
      senderName,
      emojis,
    });
  });

  // ── END ROOM (leader dissolves the room entirely) ────────────
  socket.on("end_room", ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room) return;
    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (!player?.isLeader) return socket.emit("error", "Only leader can end room");
    io.to(roomCode).emit("room_ended", { message: "The leader has ended the room." });
    delete rooms[roomCode];
  });

  // ── CHAT ─────────────────────────────────────────────────────
  socket.on("chat", ({ roomCode, message }) => {
    if (!message?.trim()) return;
    const room = getRoom(roomCode);
    if (!room) return;

    let senderName = "Spectator";
    const player = Object.values(room.players).find(p => p.socketId === socket.id);
    if (player) senderName = player.name;
    else if (room.spectators[socket.id]) senderName = room.spectators[socket.id].name;

    const msg = addChatMessage(roomCode, senderName, message.trim().slice(0, 200));
    io.to(roomCode).emit("chat_message", msg);
  });

  // ── VOICE CHAT (WebRTC Signaling) ────────────────────────────
  socket.on("voice_join", ({ roomCode, playerId, name, muted }) => {
    const room = getRoom(roomCode);
    if (!room) return;
    if (!room.voicePeers) room.voicePeers = {};

    const existingPeers = Object.values(room.voicePeers).filter(p => p.socketId !== socket.id);
    socket.emit("voice_peers", { peers: existingPeers });

    const peerInfo = { socketId: socket.id, playerId, name: name || "Player", muted: !!muted };
    room.voicePeers[socket.id] = peerInfo;
    socket.to(roomCode).emit("voice_peer_joined", peerInfo);
  });

  socket.on("voice_leave", ({ roomCode }) => {
    const room = getRoom(roomCode);
    if (!room?.voicePeers?.[socket.id]) return;
    delete room.voicePeers[socket.id];
    socket.to(roomCode).emit("voice_peer_left", { socketId: socket.id });
  });

  socket.on("voice_offer", ({ to, offer }) => {
    if (!to || !offer) return;
    io.to(to).emit("voice_offer", { from: socket.id, offer });
  });

  socket.on("voice_answer", ({ to, answer }) => {
    if (!to || !answer) return;
    io.to(to).emit("voice_answer", { from: socket.id, answer });
  });

  socket.on("voice_ice_candidate", ({ to, candidate }) => {
    if (!to || !candidate) return;
    io.to(to).emit("voice_ice_candidate", { from: socket.id, candidate });
  });

  socket.on("voice_mute_state", ({ roomCode, muted }) => {
    const room = getRoom(roomCode);
    if (!room?.voicePeers?.[socket.id]) return;
    room.voicePeers[socket.id].muted = !!muted;
    socket.to(roomCode).emit("voice_peer_mute", {
      socketId: socket.id,
      playerId: room.voicePeers[socket.id].playerId,
      muted: !!muted,
    });
  });

  // ── DISCONNECT ───────────────────────────────────────────────
  socket.on("disconnect", () => {
    console.log("Disconnected:", socket.id);
    rateLimits.delete(socket.id);
    for (const room of Object.values(rooms)) {
      if (room.voicePeers?.[socket.id]) {
        delete room.voicePeers[socket.id];
        io.to(room.code).emit("voice_peer_left", { socketId: socket.id });
      }
      // Check spectators first — do NOT return early so player check runs too
      if (room.spectators[socket.id]) {
        delete room.spectators[socket.id];
        broadcastLobby(room.code);
        continue; // move to next room, don't skip player check in this room
      }
      for (const player of Object.values(room.players)) {
        if (player.socketId === socket.id) {
          player.connected = false;
          player.socketId = null;

          if (room.phase === "playing") {
            player.isBot = true;
            addChatMessage(room.code, "System", `${player.name} disconnected. A Bot is filling in.`);
            broadcastGameState(room.code);
            playBotTurn(room.code);
          } else {
            io.to(room.code).emit("player_disconnected", { playerName: player.name });
          }
          broadcastLobby(room.code);
          break; // found the player in this room, stop inner loop
        }
      }
    }
  });
});

const PORT = process.env.PORT || 3001;
httpServer.listen(PORT, () => console.log(`✅ Mindi server running on port ${PORT}`));
