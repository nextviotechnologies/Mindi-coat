import { useState, useEffect, useRef } from "react";
import socket from "../socket";
import Card from "../components/Card";
import Avatar from "../components/Avatar";
import useVoiceChat from "../hooks/useVoiceChat";
import mobileTableImg from "../assets/mobile-table.jpg";
import {
  unlockAudio,
  playShuffleSound,
  playDealTickSound,
  playCardSound,
  playTrickWinSound,
  playMindiWinFanfare,
  playMindiLoseSound,
  startBgMusic,
  stopBgMusic,
} from "../utils/soundEffects";

function RemoteAudio({ stream, muted }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && stream) {
      ref.current.srcObject = stream;
    }
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline muted={muted} style={{ display: "none" }} />;
}

// ── GAME LOGIC ────────────────────────────────────────────────
function getLegalCards(hand, currentTrick) {
  if (!currentTrick || currentTrick.length === 0) return hand;
  const ledSuit = currentTrick[0].card.suit;
  const hasSuit = hand.some(c => c.suit === ledSuit);
  if (hasSuit) return hand.filter(c => c.suit === ledSuit);
  // Player lacks led suit — can play any card of their choice (and set Trump if not yet set)
  return hand;
}

const SUIT_COLOR = { "♥": "#e05c5c", "♦": "#e05c5c", "♠": "#1a1a2e", "♣": "#1a1a2e" };
const RED_SUITS = ["♥", "♦"];
const SUIT_ORDER = { "♠": 0, "♥": 1, "♦": 2, "♣": 3 };
const RANK_ORDER = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];

function sortHand(hand, mode, hukumSuit) {
  if (mode === "deal" || !hand?.length) return hand;
  const rankVal = (r) => RANK_ORDER.indexOf(r);
  if (mode === "rank") return [...hand].sort((a, b) => rankVal(a.rank) - rankVal(b.rank));
  if (mode === "suit") return [...hand].sort((a, b) => {
    const sd = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    return sd !== 0 ? sd : rankVal(a.rank) - rankVal(b.rank);
  });
  if (mode === "trump") return [...hand].sort((a, b) => {
    const aT = hukumSuit && a.suit === hukumSuit ? -1000 : 0;
    const bT = hukumSuit && b.suit === hukumSuit ? -1000 : 0;
    const tDiff = aT - bT;
    if (tDiff !== 0) return tDiff;
    const sd = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    return sd !== 0 ? sd : rankVal(a.rank) - rankVal(b.rank);
  });
  return hand;
}

// ── WON PILE (Only won 10s cards + trick count) ───────────────
function WonPile({ cards, teamLabel, teamColor, variant, n, prefix }) {
  const cardsPerTrick = n || 4;
  const allCards = cards || [];
  const totalTricks = Math.floor(allCards.length / cardsPerTrick);
  const wonTens = allCards.filter(c => c.rank === "10");

  return (
    <div className={`wonpile wonpile-compact wonpile-${variant}`}>
      <div className="wonpile-header" style={{ color: teamColor }}>
        <span>{teamLabel}</span>
        <span className="wonpile-count-pill">{totalTricks}T</span>
      </div>
      {wonTens.length > 0 && (
        <div className="wonpile-tricks-row">
          {wonTens.map((card, ki) => (
            <div key={ki} className="wonpile-trick-ten-chip"
              style={{ color: RED_SUITS.includes(card.suit) ? "#c0392b" : "#111" }}>
              <span className="wtt-ten-num">10</span>
              <span className="wtt-suit">{card.suit}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── PLAYER SEAT ───────────────────────────────────────────────
function getInitials(name) {
  if (!name) return "?";
  const parts = String(name).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const TURN_DURATION_MS = 10000;

function PlayerSeat({ name, angle, isMe, isCurrentTurn, turnSecondsLeft, turnDeadline, cardCount, isHukumHolder, hukumRevealed, tableRx, tableRy, seatOffX, seatOffY, isSpectator, isBot }) {
  const RAD = Math.PI / 180;
  const rx = tableRx + seatOffX;
  const ry = tableRy + seatOffY;
  const x = Math.cos((angle + 90) * RAD) * rx;
  const y = Math.sin((angle + 90) * RAD) * ry;

  const showRing = Boolean(isCurrentTurn && turnDeadline && turnSecondsLeft !== null);
  const remainingMs = showRing ? Math.max(0, turnDeadline - Date.now()) : 0;
  const initialFrac = showRing ? Math.min(1, remainingMs / TURN_DURATION_MS) : 0;
  const ringR = 26;
  const ringC = 2 * Math.PI * ringR;
  const startOffset = ringC * (1 - initialFrac);
  const isUrgent = turnSecondsLeft !== null && turnSecondsLeft <= 3;

  return (
    <div className={`pseat${isMe ? " pseat-me pseat-me-corner" : ""}${isCurrentTurn ? " pseat-active" : ""}`}
      style={isMe ? undefined : { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))` }}>
      <div className={`pseat-avatar${showRing ? " has-timer-ring" : ""}`}>
        {showRing && (
          <svg key={turnDeadline} className="pseat-timer-svg" viewBox="0 0 60 60" aria-hidden="true">
            <circle className="pseat-timer-track" cx="30" cy="30" r={ringR} />
            <circle
              className={`pseat-timer-progress${isUrgent ? " urgent" : ""}`}
              cx="30" cy="30" r={ringR}
              strokeDasharray={ringC}
              style={{
                "--ring-start": `${startOffset}`,
                "--ring-end": `${ringC}`,
                animationDuration: `${remainingMs}ms`,
              }}
            />
          </svg>
        )}
        <Avatar name={name} />
        {isMe && <span className="pseat-vip">YOU</span>}
        {showRing && (
          <span className={`pseat-timer${isUrgent ? " urgent" : ""}`}>{turnSecondsLeft}s</span>
        )}
      </div>
      <div className="pseat-name">
        {isCurrentTurn && <span className="pseat-dot" />}
        <span className="pseat-label">{isMe ? `${name} (You)` : name}</span>
        {isHukumHolder && !hukumRevealed && <span className="pseat-hukum">🂠</span>}
      </div>
      {!isMe && !isSpectator && (
        <div className="pseat-cards">
          {Array.from({ length: Math.min(cardCount || 0, 6) }).map((_, i) => (
            <div key={i} className="pseat-cardback" style={{ marginLeft: i === 0 ? 0 : -7, zIndex: i }} />
          ))}
          {(cardCount || 0) > 6 && <span className="pseat-cardcount">+{cardCount - 6}</span>}
        </div>
      )}
    </div>
  );
}

// ── CHAT PANEL (reused on desktop + mobile drawer) ────────────
function ChatPanel({ messages, chatMsg, setChatMsg, onSend, chatRef }) {
  return (
    <>
      <div className="chat-messages-list" ref={chatRef}>
        {messages.map((m, i) => (
          <div key={i} className="chat-msg">
            <span className="chat-msg-name">{m.senderName}: </span>{m.message}
          </div>
        ))}
      </div>
      <div className="chat-input-row">
        <input className="chat-input-field" placeholder="Message..." value={chatMsg}
          onChange={e => setChatMsg(e.target.value)}
          onKeyDown={e => e.key === "Enter" && onSend()} />
        <button className="chat-send-btn" onClick={onSend}>↑</button>
      </div>
    </>
  );
}

// ── MAIN GAME ─────────────────────────────────────────────────
export default function Game({ session, playerNames, initialBotIds = [], onGameOver, onGoHome }) {
  const [gs, setGs] = useState(null);
  const [selected, setSelected] = useState(null);
  const [namesMap, setNamesMap] = useState(() => playerNames || {});
  const [event, setEvent] = useState(null);
  const [paused, setPaused] = useState(null);
  const [chatMsg, setChatMsg] = useState("");
  const [chatMessages, setChatMessages] = useState([]);
  const [hukumReveal, setHukumReveal] = useState(null);
  const [hukumCountdown, setHukumCountdown] = useState(5);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const [bots, setBots] = useState(() =>
    Object.fromEntries((initialBotIds || []).map(id => [id, true]))
  );
  const [vw, setVw] = useState(() => typeof window !== "undefined" ? window.innerWidth : 1024);
  const [vh, setVh] = useState(() => typeof window !== "undefined" ? window.innerHeight : 768);
  const [isCoarse, setIsCoarse] = useState(() => typeof window !== "undefined" ? Boolean(window.matchMedia?.("(pointer: coarse)")?.matches) : false);
  const isLandscape = vh <= 520 && vw > vh;
  const isSmall = vw <= 400;
  const isMobile = isCoarse || vw <= 680 || isLandscape;
  const mustRotateToPlay = isMobile && vh > vw;
  const useMobileTable = isMobile;
  const [rotateToast, setRotateToast] = useState(null);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState(null);
  const [dealStage, setDealStage] = useState(null); // "shuffle" | "deal5" | "deal4a" | "deal4b" | null
  const [tenPreview, setTenPreview] = useState(null); // { cards, winTeam, winnerName, isMyWin }
  const [reactions, setReactions] = useState([]); // [{ id, emojis }]
  const [trumpChoosing, setTrumpChoosing] = useState(null); // { playerId, playerName }
  const [kbSuit, setKbSuit] = useState(null); // "♥" | "♠" | "♣" | "♦"
  const [kbToast, setKbToast] = useState(null);
  const chatRef = useRef();
  const countdownRef = useRef();
  const gsRef = useRef(null);
  const speakerMutedRef = useRef(false);
  const shuffleShownRef = useRef(false);
  const tenPreviewTimer = useRef(null);
  const dealTimersRef = useRef([]);
  const kbTimerRef = useRef(null);
  const kbSuitRef = useRef(null);

  const {
    voiceActive,
    micMuted,
    speakerMuted,
    voicePeers,
    remoteStreams,
    voiceError,
    toggleMic,
    leaveVoice,
    toggleSpeaker,
  } = useVoiceChat({
    roomCode: session.roomCode,
    playerId: session.playerId,
    playerName: session.name,
  });

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
  }, [speakerMuted]);

  useEffect(() => {
    const onUnlock = () => unlockAudio();
    window.addEventListener("pointerdown", onUnlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onUnlock);
      stopBgMusic();
      dealTimersRef.current.forEach(clearTimeout);
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      setVw(window.innerWidth);
      setVh(window.innerHeight);
      setIsCoarse(Boolean(window.matchMedia?.("(pointer: coarse)")?.matches));
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  useEffect(() => {
    if (!gs?.turnDeadline || paused) {
      setTurnSecondsLeft(null);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((gs.turnDeadline - Date.now()) / 1000));
      setTurnSecondsLeft(rem);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [gs?.turnDeadline, paused]);

  const handleToggleRotate = async () => {
    const isCurrentlyLandscape = vw > vh;
    const target = isCurrentlyLandscape ? "portrait" : "landscape";
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      if (screen.orientation && screen.orientation.lock) {
        await screen.orientation.lock(target);
        return;
      }
    } catch {
      // Fallback for browsers (like iOS Safari) that block programmatic orientation lock
    }
    setRotateToast(`Rotate your phone to switch to ${target === "landscape" ? "Landscape" : "Portrait"}`);
    setTimeout(() => setRotateToast(null), 2800);
  };

  const showHukumOverlay = (card, playerName, suit) => {
    setHukumReveal({ card, playerName, suit });
    setHukumCountdown(5);
    let count = 5;
    clearInterval(countdownRef.current);
    countdownRef.current = setInterval(() => {
      count--;
      setHukumCountdown(count);
      if (count <= 0) { clearInterval(countdownRef.current); setHukumReveal(null); }
    }, 1000);
  };

  useEffect(() => {
    if (playerNames && Object.keys(playerNames).length) {
      setNamesMap(prev => ({ ...prev, ...playerNames }));
    }
  }, [playerNames]);

  useEffect(() => {
    socket.emit("player_orientation", {
      roomCode: session.roomCode,
      ready: !mustRotateToPlay,
    });
  }, [mustRotateToPlay, session.roomCode]);

  useEffect(() => {
    if (!gs) return;
    if (mustRotateToPlay || gs.waitingForRotation) return;
    if (
      !shuffleShownRef.current &&
      (gs.wonCards?.A?.length || 0) === 0 &&
      (gs.wonCards?.B?.length || 0) === 0 &&
      (gs.currentTrick?.length || 0) === 0
    ) {
      shuffleShownRef.current = true;
      setDealStage("shuffle");
      if (!speakerMutedRef.current) playShuffleSound();

      const playWaveTicks = (count, gapMs) => {
        for (let i = 0; i < count; i++) {
          dealTimersRef.current.push(setTimeout(() => {
            if (!speakerMutedRef.current) playDealTickSound();
          }, i * gapMs));
        }
      };

      dealTimersRef.current.push(setTimeout(() => {
        setDealStage("deal5");
        playWaveTicks(4, 180);
      }, 1200));

      dealTimersRef.current.push(setTimeout(() => {
        setDealStage("deal4a");
        playWaveTicks(4, 180);
      }, 2150));

      dealTimersRef.current.push(setTimeout(() => {
        setDealStage("deal4b");
        playWaveTicks(4, 180);
      }, 3100));

      dealTimersRef.current.push(setTimeout(() => {
        setDealStage(null);
      }, 4000));
    }
  }, [gs, mustRotateToPlay]);

  useEffect(() => {
    socket.on("game_state", s => {
      gsRef.current = s;
      setGs(s);
      setPaused(null);
      if (s?.hukumRevealed || (s?.currentTrick?.length || 0) === 0) {
        setTrumpChoosing(null);
      }
      if (s?.playerNames) {
        setNamesMap(prev => ({ ...prev, ...s.playerNames }));
      }
    });
    socket.on("all_players_rotated", () => {
      setGs(prev => prev ? { ...prev, waitingForRotation: false } : prev);
    });
    socket.on("game_event", ev => {
      setEvent(ev);
      if (ev?.playerNames) {
        setNamesMap(prev => ({ ...prev, ...ev.playerNames }));
      }
      if (ev?.type === "card_played") {
        if (!speakerMutedRef.current) playCardSound();
      } else if (ev?.type === "trick_complete") {
        const curGs = gsRef.current;
        const myTeam = curGs?.teamA?.includes(session.playerId)
          ? "A"
          : curGs?.teamB?.includes(session.playerId)
            ? "B"
            : null;
        const isMyWin = !myTeam || myTeam === ev.winTeam;

        if ((ev.tensCollected || 0) > 0) {
          const wonTens = (ev.trick || []).map(t => t.card).filter(c => c?.rank === "10");
          setTenPreview({
            cards: wonTens,
            winTeam: ev.winTeam,
            winnerName: ev.winnerName,
            isMyWin,
          });
          clearTimeout(tenPreviewTimer.current);
          tenPreviewTimer.current = setTimeout(() => setTenPreview(null), 2000);

          if (!speakerMutedRef.current) {
            if (isMyWin) playMindiWinFanfare();
            else playMindiLoseSound();
          }
        } else {
          if (!speakerMutedRef.current) playTrickWinSound();
        }
      }
      setTimeout(() => setEvent(null), 2800);
    });
    socket.on("hukum_triggered", ev => {
      setTrumpChoosing(null);
      if (ev?.playerNames) {
        setNamesMap(prev => ({ ...prev, ...ev.playerNames }));
      }
      showHukumOverlay(ev.hukumCard, ev.nextPlayerName || ev.playerName, ev.hukumSuit);
    });
    socket.on("trump_choosing", data => {
      setTrumpChoosing(data);
    });
    socket.on("lobby_state", data => {
      const b = {};
      const nMap = {};
      (data.players || []).forEach(p => {
        if (p.isBot) b[p.id] = true;
        if (p.id && p.name) nMap[p.id] = p.name;
      });
      setBots(b);
      if (Object.keys(nMap).length) setNamesMap(prev => ({ ...prev, ...nMap }));
    });
    socket.on("game_paused", d => setPaused(d.message));
    socket.on("player_disconnected", d => setPaused(`Waiting for ${d.playerName} to reconnect...`));
    socket.on("player_reconnected", d => {
      setPaused(null);
      setEvent({ type: "info", msg: `${d.playerName} reconnected!` });
      setTimeout(() => setEvent(null), 2000);
    });
    socket.on("game_over", onGameOver);
    socket.on("chat_message", msg => {
      setChatMessages(prev => [...prev.slice(-99), msg]);
      setChatOpen(prev => { if (!prev) setUnread(true); return prev; });
    });
    socket.on("table_reaction", rx => {
      setReactions(prev => [...prev, rx]);
      setTimeout(() => {
        setReactions(prev => prev.filter(item => item.id !== rx.id));
      }, 2400);
    });
    // Request latest game state & lobby state immediately so names never show "?"
    socket.emit("request_game_state", { roomCode: session.roomCode });
    socket.emit("request_lobby_state", { roomCode: session.roomCode });
    return () => {
      ["game_state", "game_event", "hukum_triggered", "trump_choosing", "all_players_rotated", "game_paused",
        "player_disconnected", "player_reconnected", "game_over", "chat_message", "lobby_state", "table_reaction"]
        .forEach(e => socket.off(e));
      clearInterval(countdownRef.current);
    };
  }, []);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [chatMessages]);

  // Desktop/Laptop Keyboard Controls: Suit (R=♥, B=♠, C=♣, D=♦) + Rank (2-9, 0/T=10, J, Q, K, A/1)
  useEffect(() => {
    if (isMobile) return;

    const SUIT_KEYS = { r: "♥", b: "♠", c: "♣", d: "♦" };
    const RANK_KEYS = {
      "2": "2", "3": "3", "4": "4", "5": "5",
      "6": "6", "7": "7", "8": "8", "9": "9",
      "0": "10", "t": "10",
      "j": "J", "q": "Q", "k": "K", "a": "A", "1": "A",
    };

    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.ctrlKey || e.metaKey || e.altKey) return;

      const curGs = gsRef.current;
      if (!curGs || curGs.currentTurn !== session.playerId || session.role === "spectator") return;

      const key = e.key.toLowerCase();
      if (SUIT_KEYS[key]) {
        const chosenSuit = SUIT_KEYS[key];
        kbSuitRef.current = chosenSuit;
        setKbSuit(chosenSuit);
        clearTimeout(kbTimerRef.current);
        kbTimerRef.current = setTimeout(() => {
          kbSuitRef.current = null;
          setKbSuit(null);
        }, 3000);
        return;
      }

      if (RANK_KEYS[key] && kbSuitRef.current) {
        const targetSuit = kbSuitRef.current;
        const targetRank = RANK_KEYS[key];
        const hand = curGs.myHand || [];
        const legalCards = getLegalCards(hand, curGs.currentTrick);
        const match = legalCards.find(c => c.suit === targetSuit && c.rank === targetRank);

        clearTimeout(kbTimerRef.current);
        kbSuitRef.current = null;
        setKbSuit(null);

        if (match) {
          socket.emit("play_card", { roomCode: session.roomCode, card: match });
          setSelected(null);
        } else {
          setKbToast(`${targetRank}${targetSuit} not available / not legal`);
          setTimeout(() => setKbToast(null), 1600);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      clearTimeout(kbTimerRef.current);
    };
  }, [isMobile, session.playerId, session.roomCode, session.role]);

  const playSpecificCard = (card) => {
    if (!card) return;
    socket.emit("play_card", { roomCode: session.roomCode, card });
    setSelected(null);
  };

  const playCard = () => {
    if (!selected) return;
    playSpecificCard(selected);
  };

  const sendReaction = () => {
    socket.emit("send_reaction", { roomCode: session.roomCode });
  };

  const openChat = () => { setChatOpen(true); setUnread(false); };

  const sendChat = () => {
    if (!chatMsg.trim()) return;
    socket.emit("chat", { roomCode: session.roomCode, message: chatMsg.trim() });
    setChatMsg("");
  };

  const handleLeaveGame = () => {
    socket.emit("leave_room", { roomCode: session.roomCode });
    if (onGoHome) onGoHome();
  };

  const formatEvent = ev => {
    if (!ev) return null;
    if (ev.type === "info") return ev.msg;
    if (ev.type === "card_played") return `${ev.playerName} played ${ev.card?.rank}${ev.card?.suit}`;
    if (ev.type === "trick_complete") return `${ev.winnerName} wins!${ev.tensCollected ? ` +${ev.tensCollected}🔟 Team ${ev.winTeam}` : ""}`;
    return null;
  };

  if (!gs) return <div className="loading-screen">Loading game...</div>;

  const isSpectator = session.role === "spectator";
  const isMyTurn = !isSpectator && !dealStage && gs.currentTurn === session.playerId;
  const myHand = gs.myHand || [];
  const sortedFullHand = sortHand(myHand, "suit", gs.hukumSuit);
  const visibleLimit = dealStage === "shuffle" ? 0
    : dealStage === "deal5" ? 5
      : dealStage === "deal4a" ? 9
        : sortedFullHand.length;
  const sortedHand = sortedFullHand.slice(0, visibleLimit);
  const legal = isMyTurn ? getLegalCards(myHand, gs.currentTrick) : [];
  const getPlayerName = pid => namesMap?.[pid] || (pid === session.playerId ? session.name : "Player");
  const currentTurnName = getPlayerName(gs.currentTurn);
  const sequence = gs.sequence || [];
  const n = gs.n || 4;
  const wonCards = gs.wonCards || { A: [], B: [] };
  const teamNameA = gs.teamNames?.A || "Team A";
  const teamNameB = gs.teamNames?.B || "Team B";
  const myTeam = gs.teamB?.includes(session.playerId) ? "B" : "A";
  const oppTeam = myTeam === "A" ? "B" : "A";

  const myIdx = isSpectator ? 0 : Math.max(0, sequence.indexOf(session.playerId));
  // Mobile uses the rotated horizontal luxury table; Laptop/Desktop keeps the classic emerald oval
  const TABLE_W = isLandscape ? Math.min(vw * 0.78, 600) : isMobile ? Math.min(vw - 36, 355) : Math.min(vw * 0.78, 860);
  const TABLE_H = isLandscape ? Math.min(vh * 0.45, 168) : isMobile ? 195 : Math.min(vh * 0.52, 365);
  const TABLE_RX = TABLE_W / 2;
  const TABLE_RY = TABLE_H / 2;
  const SEAT_OFF_X = 0;
  const SEAT_OFF_Y = !isLandscape && isMobile ? 4 : 0;
  const angleFor = seqIdx => ((seqIdx - myIdx + n) % n) * (360 / n);

  const ledSuitNow = gs.currentTrick?.[0]?.card?.suit;
  const iMustChooseTrump = isMyTurn && !gs.hukumRevealed && (gs.currentTrick?.length || 0) > 0 && ledSuitNow && !myHand.some(c => c.suit === ledSuitNow);
  const trumpNoticeText = iMustChooseTrump
    ? "⚡ This time to TRUMP! Pick any card to set TRUMP"
    : trumpChoosing && !gs.hukumRevealed
      ? `⚡ ${trumpChoosing.playerName} is choosing TRUMP card...`
      : null;

  // Hand UI (always sorted By Suit, 1st click = yellow highlight, 2nd click = play, no slide/scroll)
  const handCardSize = isLandscape ? "xs" : isMobile ? (sortedHand.length > 9 ? "xxs" : "xs") : "md";
  const handUI = !isSpectator && (
    <div className="hand-dock-inner">
      <div className="hand-cards-row">
        {sortedHand.map((card) => {
          const isCardDisabled = !isMyTurn || !legal.find(c => c.id === card.id);

          return (
            <div key={card.id}
              className={`hand-card-slide-wrap${sortedHand.length > 8 ? " dense" : ""}`}>
              <Card card={card} size={handCardSize}
                selected={selected?.id === card.id}
                disabled={isCardDisabled}
                faceDown={Boolean(dealStage)}
                isTrump={Boolean(gs.hukumRevealed && gs.hukumSuit && card.suit === gs.hukumSuit)}
                onClick={() => {
                  if (selected?.id === card.id) playSpecificCard(card);
                  else setSelected(card);
                }} />
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="game-page">

      {/* ── TRUMP REVEAL OVERLAY ── */}
      {hukumReveal && (
        <div className="hukum-overlay">
          <div className="hukum-overlay-inner">
            <div className="hukum-overlay-label">💥 TRUMP REVEALED!</div>
            <div className="hukum-overlay-by">{hukumReveal.playerName} revealed the trump</div>
            <div className="hukum-overlay-cardwrap">
              <div className="hukum-big-card" style={{ color: SUIT_COLOR[hukumReveal.card?.suit] }}>
                <span className="hukum-big-rank">{hukumReveal.card?.rank}</span>
                <span className="hukum-big-suit">{hukumReveal.card?.suit}</span>
                <span className="hukum-big-rank">{hukumReveal.card?.rank}</span>
              </div>
            </div>
            <div className="hukum-overlay-suit" style={{ color: SUIT_COLOR[hukumReveal.suit] }}>
              {hukumReveal.suit} is now TRUMP!
            </div>
            <div className="hukum-overlay-countdown">Closing in {hukumCountdown}s...</div>
          </div>
        </div>
      )}

      {/* ── END GAME CONFIRM ── */}
      {showEndConfirm && (
        <div className="modal-overlay" onClick={() => setShowEndConfirm(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-title" style={{ fontSize: "20px" }}>End Game?</div>
            <p style={{ color: "var(--muted)", fontSize: "14px", marginBottom: "20px" }}>
              This will end the game immediately for all players.
            </p>
            <div style={{ display: "flex", gap: "10px" }}>
              <button className="modal-close-btn" style={{ flex: 1 }} onClick={() => setShowEndConfirm(false)}>Cancel</button>
              <button className="modal-close-btn" style={{ flex: 1, background: "rgba(224,92,92,0.15)", borderColor: "rgba(224,92,92,0.3)", color: "var(--red)" }}
                onClick={() => { socket.emit("end_game", { roomCode: session.roomCode }); setShowEndConfirm(false); }}>End Game</button>
            </div>
          </div>
        </div>
      )}

      {/* ── REMOTE VOICE AUDIO STREAMS ── */}
      {Object.entries(remoteStreams).map(([sid, stream]) => (
        <RemoteAudio key={sid} stream={stream} muted={speakerMuted} />
      ))}

      {/* ── MINIMAL FLOATING CORNER CONTROLS (no topbar strip) ── */}
      <div className="corner-controls corner-controls-left">
        {session.isLeader
          ? <button className="end-game-btn" onClick={() => setShowEndConfirm(true)}>End Game</button>
          : <button className="end-game-btn" onClick={handleLeaveGame}>Leave Game</button>
        }
        <button
          className={`topbar-icon-btn voice-speaker-btn${speakerMuted ? " muted" : ""}`}
          onClick={toggleSpeaker}
          title={speakerMuted ? "Unmute Voice Audio" : "Mute Voice Audio"}
          aria-label={speakerMuted ? "Unmute Voice Audio" : "Mute Voice Audio"}>
          {speakerMuted ? "🔇" : "🔊"}
        </button>
        <button
          className={`topbar-icon-btn voice-topbar-btn${voiceActive ? (micMuted ? " muted" : " active") : ""}`}
          onClick={toggleMic}
          title={!voiceActive ? "Join Voice Chat" : micMuted ? "Unmute Mic" : "Mute Mic"}
          aria-label="Voice Chat Mic">
          <span>{!voiceActive ? "🎙️" : micMuted ? "🔇" : "🎙️"}</span>
        </button>
        {voiceActive && (
          <button className="topbar-icon-btn voice-leave-btn" onClick={leaveVoice} title="Leave Voice Chat" aria-label="Leave Voice Chat">
            ✕
          </button>
        )}
        <button
          className="topbar-icon-btn emoji-reaction-btn"
          onClick={sendReaction}
          title="Send Emoji Reaction"
          aria-label="Send Emoji Reaction">
          😄
        </button>
      </div>

      <div className="corner-controls corner-controls-right">
        <span className="game-room-code">{session.roomCode}</span>
        <button
          className="topbar-icon-btn rotate-btn"
          onClick={handleToggleRotate}
          title="Rotate Screen (Portrait / Landscape)"
          aria-label="Rotate Screen">
          ↻
        </button>
        <button
          className={`topbar-icon-btn chat-topbar-btn${unread ? " has-unread" : ""}`}
          onClick={openChat}
          title="Open Chat"
          aria-label="Chat">
          💬{unread && <span className="fab-dot" />}
        </button>
      </div>

      {/* ── MY TEAM (left near me) & OPPONENT TEAM (right side near opponent) ── */}
      <div className="team-chip-my-left">
        <WonPile
          cards={wonCards[myTeam]}
          teamLabel={myTeam === "A" ? teamNameA : teamNameB}
          teamColor={myTeam === "A" ? "var(--blue)" : "var(--accent)"}
          variant={myTeam.toLowerCase()}
          prefix={myTeam}
          n={n}
        />
      </div>
      <div className="team-chip-opp-right">
        <WonPile
          cards={wonCards[oppTeam]}
          teamLabel={oppTeam === "A" ? teamNameA : teamNameB}
          teamColor={oppTeam === "A" ? "var(--blue)" : "var(--accent)"}
          variant={oppTeam.toLowerCase()}
          prefix={oppTeam}
          n={n}
        />
      </div>

      {rotateToast && <div className="rotate-toast">📱 {rotateToast}</div>}
      {kbToast && <div className="rotate-toast">⌨️ {kbToast}</div>}

      {/* Desktop/Laptop Keyboard Legend */}
      {!isMobile && !isSpectator && (
        <div className={`kb-legend-pill${kbSuit ? " active" : ""}`}>
          <span className="kb-legend-title">⌨️</span>
          <span className={kbSuit === "♥" ? "kb-key active" : "kb-key"}><b>R</b> ♥</span>
          <span className={kbSuit === "♠" ? "kb-key active" : "kb-key"}><b>B</b> ♠</span>
          <span className={kbSuit === "♣" ? "kb-key active" : "kb-key"}><b>C</b> ♣</span>
          <span className={kbSuit === "♦" ? "kb-key active" : "kb-key"}><b>D</b> ♦</span>
          <span className="kb-sep">+</span>
          <span className="kb-ranks">2-9, 0=10, J, Q, K, A</span>
        </div>
      )}

      {paused && <div className="pause-banner floating-banner">⏸ {paused}</div>}

      {/* Event / Win / Trump-Choosing announcement floating (never shifts table) */}
      {trumpNoticeText ? (
        <div className="game-event-pill floating-event-pill trump-choosing-pill">{trumpNoticeText}</div>
      ) : event ? (
        <div className="game-event-pill floating-event-pill">{formatEvent(event)}</div>
      ) : null}

      {/* ── GAME BODY ── */}
      <div className="game-body">

        {/* MAIN STAGE: oval table (fixed center) + your seat (bottom-left) + your hand (bottom-center) */}
        <div className="game-center-col">

          {/* Oval Poker Table Scene */}
          <div className={`table-scene oval-scene${useMobileTable ? " mobile-horizontal-scene" : ""}`}
            style={{ width: TABLE_W + SEAT_OFF_X * 2, height: TABLE_H + SEAT_OFF_Y * 2 }}>
            {/* Felt oval (rotated horizontal luxury table on mobile; wide felt oval on laptop/desktop) */}
            <div className={`felt-circle felt-oval${useMobileTable ? " mobile-horizontal-felt" : ""}`}
              style={{
                width: TABLE_W,
                height: TABLE_H,
                position: "absolute",
                top: "50%",
                left: "50%",
                transform: "translate(-50%,-50%)",
                borderRadius: "999px",
                ...(useMobileTable ? { backgroundImage: `url(${mobileTableImg})` } : {}),
              }}>
              {!useMobileTable && (
                <>
                  {/* Inner ornate gold border */}
                  <div className="felt-inner-trim" aria-hidden="true" />
                  {/* Decorative Mandala Watermark */}
                  <div className="felt-mandala" aria-hidden="true">
                    <svg viewBox="0 0 200 200" fill="none" stroke="#f0c96b" strokeWidth="1.1">
                      <circle cx="100" cy="100" r="88" strokeDasharray="4 4" />
                      <circle cx="100" cy="100" r="68" />
                      <circle cx="100" cy="100" r="44" strokeDasharray="3 3" />
                      <circle cx="100" cy="100" r="22" />
                      {[0, 30, 60, 90, 120, 150].map(deg => (
                        <g key={deg} transform={`rotate(${deg} 100 100)`}>
                          <ellipse cx="100" cy="100" rx="18" ry="74" />
                        </g>
                      ))}
                    </svg>
                  </div>
                </>
              )}
              <div className="trick-center">
                {gs.waitingForRotation ? (
                  <div className="shuffle-anim-box">
                    <div className="shuffle-label">📱 Waiting for players to rotate screen...</div>
                  </div>
                ) : dealStage ? (
                  <div className="shuffle-anim-box">
                    <div className="shuffle-cards-stack">
                      <div className="shuffle-card sc-1" />
                      <div className="shuffle-card sc-2" />
                      <div className="shuffle-card sc-3" />
                      <div className="shuffle-card sc-4" />
                    </div>
                    {dealStage !== "shuffle" && (
                      <div className="deal-fly-layer" key={dealStage}>
                        {sequence.map((pid, seqIdx) => {
                          const ang = angleFor(seqIdx);
                          const RAD = Math.PI / 180;
                          const tx = Math.cos((ang + 90) * RAD) * (TABLE_RX * 0.78);
                          const ty = Math.sin((ang + 90) * RAD) * (TABLE_RY * 0.78);
                          return (
                            <div key={pid} className="deal-fly-card"
                              style={{
                                "--tx": `${tx}px`,
                                "--ty": `${ty}px`,
                                animationDelay: `${seqIdx * 0.12}s`,
                              }} />
                          );
                        })}
                      </div>
                    )}
                    <div className="shuffle-label">
                      {dealStage === "shuffle" && "Shuffling Deck..."}
                      {dealStage === "deal5" && "Dealing 5 Cards..."}
                      {dealStage === "deal4a" && "Dealing 4 Cards..."}
                      {dealStage === "deal4b" && "Dealing Final 4 Cards..."}
                    </div>
                  </div>
                ) : (gs.currentTrick || []).length === 0
                  ? (
                    <div className={`center-turn-medallion${isMyTurn ? " my-turn" : ""}`}>
                      <span className="medallion-crown">👑</span>
                      <span className="medallion-text">
                        {paused ? "Paused" : isMyTurn ? "Your turn!" : currentTurnName}
                      </span>
                    </div>
                  )
                  : <div className="trick-cards-radial">
                    {(gs.currentTrick || []).map((t, i) => {
                      const seqIdx = sequence.indexOf(t.playerId);
                      const angle = seqIdx >= 0 ? angleFor(seqIdx) : i * (360 / Math.max(n, 1));
                      const RAD = Math.PI / 180;
                      const cardRx = TABLE_RX * 0.44;
                      const cardRy = TABLE_RY * 0.42;
                      const cx = Math.cos((angle + 90) * RAD) * cardRx;
                      const cy = Math.sin((angle + 90) * RAD) * cardRy;
                      const fromX = Math.cos((angle + 90) * RAD) * TABLE_RX;
                      const fromY = Math.sin((angle + 90) * RAD) * TABLE_RY;
                      return (
                        <div key={t.card?.id || t.playerId || i} className="trick-card-slot"
                          style={{
                            "--from-x": `${fromX}px`,
                            "--from-y": `${fromY}px`,
                            "--to-x": `${cx}px`,
                            "--to-y": `${cy}px`,
                            "--card-rot": `${angle}deg`,
                            transform: `translate(calc(-50% + ${cx}px), calc(-50% + ${cy}px)) rotate(${angle}deg)`,
                            zIndex: i + 2,
                          }}>
                          <Card card={t.card} size="table" disabled
                            isTrump={Boolean(gs.hukumRevealed && gs.hukumSuit && t.card?.suit === gs.hukumSuit)} />
                        </div>
                      );
                    })}
                  </div>
                }
              </div>
            </div>

            {/* Opponents around the oval table */}
            {sequence.filter(pid => pid !== session.playerId).map((pid) => {
              const seqIdx = sequence.indexOf(pid);
              return (
                <PlayerSeat key={pid}
                  name={getPlayerName(pid)} angle={angleFor(seqIdx)}
                  isMe={false} isCurrentTurn={gs.currentTurn === pid}
                  turnSecondsLeft={gs.currentTurn === pid ? turnSecondsLeft : null}
                  turnDeadline={!paused && gs.currentTurn === pid ? gs.turnDeadline : null}
                  cardCount={gs.handSizes?.[pid] ?? 0}
                  isHukumHolder={false}
                  hukumRevealed={gs.hukumRevealed}
                  tableRx={TABLE_RX} tableRy={TABLE_RY}
                  seatOffX={SEAT_OFF_X} seatOffY={SEAT_OFF_Y}
                  isSpectator={isSpectator}
                  isBot={bots[pid]} />
              );
            })}
          </div>

          {/* Your seat docked in bottom-left corner (frees bottom-center for cards) */}
          {!isSpectator && (
            <PlayerSeat
              name={getPlayerName(session.playerId)} angle={0}
              isMe={true} isCurrentTurn={gs.currentTurn === session.playerId}
              turnSecondsLeft={gs.currentTurn === session.playerId ? turnSecondsLeft : null}
              turnDeadline={!paused && gs.currentTurn === session.playerId ? gs.turnDeadline : null}
              cardCount={myHand.length}
              isHukumHolder={gs.isHukumHolder}
              hukumRevealed={gs.hukumRevealed}
              tableRx={TABLE_RX} tableRy={TABLE_RY}
              seatOffX={SEAT_OFF_X} seatOffY={SEAT_OFF_Y}
              isSpectator={false}
              isBot={false} />
          )}

          {/* Your hand at bottom-center — full height, scrollable, zero bottom clip */}
          {isSpectator
            ? <div className="bottom-hand-dock spectator-note">👁 Watching as {session.name}</div>
            : <div className="bottom-hand-dock">{handUI}</div>
          }

        </div>

      </div>

      {voiceError && <div className="rotate-toast">🎙️ {voiceError}</div>}

      {/* ── MOBILE PORTRAIT ROTATION GATE (game & shuffle start only after rotating) ── */}
      {mustRotateToPlay && (
        <div className="rotate-required-overlay">
          <div className="rotate-required-card">
            <div className="rotate-required-icon">📱 ↻</div>
            <div className="rotate-required-title">Rotate Your Phone</div>
            <p className="rotate-required-sub">
              Please rotate your mobile to <strong>Landscape</strong> mode to start &amp; play!
            </p>
            <button className="rotate-required-btn" onClick={handleToggleRotate}>
              ↻ Rotate to Landscape
            </button>
          </div>
        </div>
      )}

      {/* ── 2-SECOND MINDI (10) CAPTURE PREVIEW OVERLAY ── */}
      {tenPreview && (
        <div className={`ten-preview-overlay${tenPreview.isMyWin ? " win" : " lose"}`}>
          <div className="ten-preview-cardbox">
            <div className="ten-preview-title">
              {tenPreview.isMyWin
                ? `🎉 ${tenPreview.winTeam === "A" ? teamNameA : teamNameB} Captured 10!`
                : `😔 ${tenPreview.winTeam === "A" ? teamNameA : teamNameB} Took 10!`}
            </div>
            <div className="ten-preview-cards">
              {tenPreview.cards.map((c, idx) => (
                <Card key={idx} card={c} size="md" isTrump={Boolean(gs.hukumRevealed && gs.hukumSuit && c.suit === gs.hukumSuit)} disabled />
              ))}
            </div>
            <div className="ten-preview-sub">Won by {tenPreview.winnerName}</div>
          </div>
        </div>
      )}

      {/* ── FLYING EMOJI REACTIONS OVER TABLE ── */}
      {reactions.length > 0 && (
        <div className="table-reactions-layer" aria-hidden="true">
          {reactions.map(rx =>
            rx.emojis.map((em, idx) => (
              <span
                key={`${rx.id}-${idx}`}
                className="reaction-fly-emoji"
                style={{
                  left: `${22 + (idx * 7.5)}%`,
                  animationDelay: `${idx * 0.08}s`,
                  "--drift-x": `${((idx % 2 === 0 ? 1 : -1) * (18 + idx * 5))}px`,
                }}>
                {em}
              </span>
            ))
          )}
        </div>
      )}

      {/* ── SIDE CHAT PANEL (compact on all screens) ── */}
      {chatOpen && (
        <div className="side-chat-drawer" onClick={e => e.stopPropagation()}>
          <div className="mobile-chat-header">
            <span>Chat</span>
            <button className="mobile-chat-close" onClick={() => setChatOpen(false)}>✕</button>
          </div>
          <ChatPanel messages={chatMessages} chatMsg={chatMsg}
            setChatMsg={setChatMsg} onSend={sendChat} chatRef={chatRef} />
        </div>
      )}

    </div>
  );
}
