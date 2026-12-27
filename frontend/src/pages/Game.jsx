import { useState, useEffect, useRef } from "react";
import socket from "../socket";
import Card from "../components/Card";
import Avatar from "../components/Avatar";
import useVoiceChat from "../hooks/useVoiceChat";

function RemoteAudio({ stream, muted }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && stream) {
      ref.current.srcObject = stream;
    }
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline muted={muted} style={{ display: "none" }} />;
}

// ── GAME LOGIC (UNTOUCHED) ────────────────────────────────────
function getLegalCards(hand, currentTrick, hukumRevealed, hukumSuit, hukumJustRevealed=false) {
  if (!currentTrick || currentTrick.length === 0) return hand;
  const ledSuit = currentTrick[0].card.suit;
  const hasSuit = hand.some(c => c.suit === ledSuit);
  if (hasSuit) return hand.filter(c => c.suit === ledSuit);
  if ((hukumJustRevealed || !hukumRevealed) && hukumSuit) {
    const hasHukum = hand.some(c => c.suit === hukumSuit);
    if (hasHukum) return hand.filter(c => c.suit === hukumSuit);
  }
  return hand;
}

const SUIT_COLOR = { "♥":"#e05c5c","♦":"#e05c5c","♠":"#1a1a2e","♣":"#1a1a2e" };
const RED_SUITS  = ["♥","♦"];
const SUIT_ORDER = { "♠":0, "♥":1, "♦":2, "♣":3 };
const RANK_ORDER = ["2","3","4","5","6","7","8","9","10","J","Q","K","A"];

function sortHand(hand, mode, hukumSuit) {
  if (mode === "deal" || !hand?.length) return hand;
  const rankVal = (r) => RANK_ORDER.indexOf(r);
  if (mode === "rank")  return [...hand].sort((a,b) => rankVal(a.rank) - rankVal(b.rank));
  if (mode === "suit")  return [...hand].sort((a,b) => {
    const sd = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    return sd !== 0 ? sd : rankVal(a.rank) - rankVal(b.rank);
  });
  if (mode === "trump") return [...hand].sort((a,b) => {
    const aT = hukumSuit && a.suit === hukumSuit ? -1000 : 0;
    const bT = hukumSuit && b.suit === hukumSuit ? -1000 : 0;
    const tDiff = aT - bT;
    if (tDiff !== 0) return tDiff;
    const sd = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    return sd !== 0 ? sd : rankVal(a.rank) - rankVal(b.rank);
  });
  return hand;
}

// ── WON PILE ──────────────────────────────────────────────────
function WonPile({ cards, teamLabel, teamColor, variant, n, prefix }) {
  const cardsPerTrick = n || 4;
  const allCards = cards || [];
  const tricks = [];
  for (let i = 0; i < allCards.length; i += cardsPerTrick)
    tricks.push(allCards.slice(i, i + cardsPerTrick));
  const totalTens = allCards.filter(c => c.rank === "10").length;
  const emptyCount = Math.max(0, 5 - tricks.length);

  return (
    <div className={`wonpile wonpile-${variant}`}>
      <div className="wonpile-header" style={{ color: teamColor }}>
        <span>{teamLabel}</span>
        <span className="wonpile-score">{prefix}: {totalTens}🔟 · {tricks.length}T</span>
      </div>
      <div className="wonpile-tricks-row">
        {tricks.map((trick, ti) => {
          const tens = trick.filter(c => c.rank === "10");
          return (
            <div key={ti} className="wonpile-trick-slot">
              <div className="wonpile-trick-back" />
              {tens.length > 0 && (
                <div className="wonpile-trick-tens">
                  {tens.map((card, ki) => (
                    <div key={ki} className="wonpile-trick-ten"
                      style={{ marginLeft: ki===0?0:-10, zIndex: ki+1,
                        color: RED_SUITS.includes(card.suit) ? "#c0392b" : "#111" }}>
                      <span className="wtt-ten-num">10</span>
                      <span className="wtt-suit">{card.suit}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {Array.from({ length: emptyCount }).map((_, ei) => (
          <div key={`e-${ei}`} className="wonpile-trick-slot empty-slot" />
        ))}
      </div>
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

function PlayerSeat({ name, angle, isMe, isCurrentTurn, turnSecondsLeft, cardCount, isHukumHolder, hukumRevealed, tableRx, tableRy, seatOffX, seatOffY, isSpectator, isBot }) {
  const RAD  = Math.PI / 180;
  const rx = tableRx + seatOffX;
  const ry = tableRy + seatOffY;
  // +90° puts angle 0 ("You") at the BOTTOM of the oval table, partner at TOP, opponents LEFT & RIGHT
  const x = Math.cos((angle + 90) * RAD) * rx;
  const y = Math.sin((angle + 90) * RAD) * ry;

  return (
    <div className={`pseat${isMe?" pseat-me":""}${isCurrentTurn?" pseat-active":""}`}
      style={{ transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))` }}>
      <div className="pseat-avatar">
        <Avatar name={name} />
        {isMe && <span className="pseat-vip">YOU</span>}
        {isCurrentTurn && turnSecondsLeft !== null && (
          <span className="pseat-timer">{turnSecondsLeft}s</span>
        )}
      </div>
      <div className="pseat-name">
        {isCurrentTurn && <span className="pseat-dot" />}
        <span className="pseat-label">{isMe ? `${name} (You)` : name}</span>
        {isHukumHolder && !hukumRevealed && <span className="pseat-hukum">🂠</span>}
      </div>
      {!isMe && !isSpectator && (
        <div className="pseat-cards">
          {Array.from({ length: Math.min(cardCount||0, 6) }).map((_, i) => (
            <div key={i} className="pseat-cardback" style={{ marginLeft: i===0?0:-7, zIndex: i }} />
          ))}
          {(cardCount||0) > 6 && <span className="pseat-cardcount">+{cardCount-6}</span>}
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
        {messages.map((m,i) => (
          <div key={i} className="chat-msg">
            <span className="chat-msg-name">{m.senderName}: </span>{m.message}
          </div>
        ))}
      </div>
      <div className="chat-input-row">
        <input className="chat-input-field" placeholder="Message..." value={chatMsg}
          onChange={e => setChatMsg(e.target.value)}
          onKeyDown={e => e.key==="Enter" && onSend()} />
        <button className="chat-send-btn" onClick={onSend}>↑</button>
      </div>
    </>
  );
}

// ── MAIN GAME ─────────────────────────────────────────────────
export default function Game({ session, playerNames, initialBotIds = [], onGameOver, onGoHome }) {
  const [gs, setGs]                         = useState(null);
  const [sortMode, setSortMode]             = useState("deal");
  const [selected, setSelected]             = useState(null);
  const [event, setEvent]                   = useState(null);
  const [paused, setPaused]                 = useState(null);
  const [chatMsg, setChatMsg]               = useState("");
  const [chatMessages, setChatMessages]     = useState([]);
  const [hukumReveal, setHukumReveal]       = useState(null);
  const [hukumCountdown, setHukumCountdown] = useState(5);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [chatOpen, setChatOpen]             = useState(false);
  const [unread, setUnread]                 = useState(false);
  const [bots, setBots]                     = useState(() =>
    Object.fromEntries((initialBotIds || []).map(id => [id, true]))
  );
  const [vw, setVw]                         = useState(() => typeof window !== "undefined" ? window.innerWidth : 1024);
  const [vh, setVh]                         = useState(() => typeof window !== "undefined" ? window.innerHeight : 768);
  const [isCoarse, setIsCoarse]             = useState(() => typeof window !== "undefined" ? Boolean(window.matchMedia?.("(pointer: coarse)")?.matches) : false);
  const [rotateToast, setRotateToast]       = useState(null);
  const [dragCard, setDragCard]             = useState(null); // { id, startX, startY, deltaY }
  const [turnSecondsLeft, setTurnSecondsLeft] = useState(null);
  const chatRef      = useRef();
  const countdownRef = useRef();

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
    socket.on("game_state",          s  => { setGs(s); setPaused(null); });
    socket.on("game_event",          ev => { setEvent(ev); setTimeout(() => setEvent(null), 2800); });
    socket.on("hukum_triggered",     ev => showHukumOverlay(ev.hukumCard, ev.nextPlayerName||ev.playerName, ev.hukumSuit));
    socket.on("lobby_state",         data => {
      const b = {};
      (data.players || []).forEach(p => { if (p.isBot) b[p.id] = true; });
      setBots(b);
    });
    socket.on("game_paused",         d  => setPaused(d.message));
    socket.on("player_disconnected", d  => setPaused(`Waiting for ${d.playerName} to reconnect...`));
    socket.on("player_reconnected",  d  => {
      setPaused(null);
      setEvent({ type:"info", msg:`${d.playerName} reconnected!` });
      setTimeout(() => setEvent(null), 2000);
    });
    socket.on("game_over", onGameOver);
    socket.on("chat_message", msg => {
      setChatMessages(prev => [...prev.slice(-99), msg]);
      setChatOpen(prev => { if (!prev) setUnread(true); return prev; });
    });
    // Request latest game state immediately so screen never hangs on "Loading game..."
    socket.emit("request_game_state", { roomCode: session.roomCode });
    return () => {
      ["game_state","game_event","hukum_triggered","game_paused",
       "player_disconnected","player_reconnected","game_over","chat_message","lobby_state"]
        .forEach(e => socket.off(e));
      clearInterval(countdownRef.current);
    };
  }, []);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [chatMessages]);

  const playSpecificCard = (card) => {
    if (!card) return;
    socket.emit("play_card", { roomCode: session.roomCode, card });
    setSelected(null);
  };

  const playCard = () => {
    if (!selected) return;
    playSpecificCard(selected);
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
    if (ev.type === "info")           return ev.msg;
    if (ev.type === "card_played")    return `${ev.playerName} played ${ev.card?.rank}${ev.card?.suit}`;
    if (ev.type === "trick_complete") return `${ev.winnerName} wins!${ev.tensCollected ? ` +${ev.tensCollected}🔟 Team ${ev.winTeam}` : ""}`;
    return null;
  };

  if (!gs) return <div className="loading-screen">Loading game...</div>;

  const isSpectator     = session.role === "spectator";
  const isMyTurn        = !isSpectator && gs.currentTurn === session.playerId;
  const myHand          = gs.myHand || [];
  const sortedHand      = sortHand(myHand, sortMode, gs.hukumSuit);
  const legal           = isMyTurn ? getLegalCards(myHand, gs.currentTrick, gs.hukumRevealed, gs.hukumSuit, gs.hukumJustRevealed) : [];
  const currentTurnName = playerNames?.[gs.currentTurn] || "...";
  const sequence        = gs.sequence || [];
  const n               = gs.n || 4;
  const wonCards        = gs.wonCards || { A:[], B:[] };

  const myIdx            = isSpectator ? 0 : Math.max(0, sequence.indexOf(session.playerId));
  const isLandscape      = vh <= 520 && vw > vh;
  const isSmall          = vw <= 400;
  const isMobile         = vw <= 680;
  const isMobileDevice   = isCoarse || Math.min(vw, vh) <= 680;
  const mustRotateToPlay = isMobileDevice && vh > vw;
  // Oval poker table dimensions (wide stadium shape, centered)
  const TABLE_W          = isLandscape ? Math.min(vw * 0.56, 380) : isMobile ? Math.min(vw - 90, 320) : Math.min(vw - 260, 620);
  const TABLE_H          = isLandscape ? Math.min(vh * 0.34, 130) : isMobile ? 165 : Math.min(vh * 0.36, 260);
  const TABLE_RX         = TABLE_W / 2;
  const TABLE_RY         = TABLE_H / 2;
  const SEAT_OFF_X       = isLandscape ? 42 : isMobile ? 38 : 68;
  const SEAT_OFF_Y       = isLandscape ? 22 : isMobile ? 30 : 42;
  const angleFor         = seqIdx => ((seqIdx - myIdx + n) % n) * (360 / n);

  // Hand UI (shared between desktop right panel and mobile bottom panel)
  const SORT_MODES = [
    { id:"deal",  label:"As Dealt" },
    { id:"rank",  label:"By Number" },
    { id:"suit",  label:"By Suit" },
    { id:"trump", label:"Trumps First" },
  ];

  const handUI = !isSpectator && (
    <>
      <div className="hand-header-row">
        <div className="hand-title">
          {isMyTurn ? "Your Turn — Pick a Card" : "Your Hand"}
          <span className="hand-count">{myHand.length} cards</span>
        </div>
        <div className="sort-bar">
          {SORT_MODES.map(m => (
            <button key={m.id}
              className={`sort-btn${sortMode===m.id?" active":""}`}
              onClick={() => setSortMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div className="hand-cards-row">
        {sortedHand.map((card, idx) => {
          const isCardDisabled = !isMyTurn || !legal.find(c => c.id === card.id);
          const isDragging = dragCard?.id === card.id;
          const dy = isDragging ? dragCard.deltaY : 0;
          const readyToPlay = isDragging && dy <= -42;
          const mid = (sortedHand.length - 1) / 2;
          const fanAngle = sortedHand.length > 1 ? (idx - mid) * Math.min(1.6, 14 / sortedHand.length) : 0;
          const fanLift = Math.abs(idx - mid) * 1.2;

          return (
            <div key={card.id}
              className={`hand-card-slide-wrap${readyToPlay ? " slide-ready" : ""}`}
              style={{
                transform: dy < 0
                  ? `translateY(${dy}px) scale(${readyToPlay ? 1.06 : 1.02})`
                  : `translateY(${fanLift}px) rotate(${fanAngle}deg)`,
                transition: isDragging ? "none" : "transform 0.18s ease",
              }}
              onPointerDown={e => {
                if (isCardDisabled) return;
                setDragCard({ id: card.id, startX: e.clientX, startY: e.clientY, deltaY: 0 });
              }}
              onPointerMove={e => {
                if (!dragCard || dragCard.id !== card.id) return;
                const dx = e.clientX - dragCard.startX;
                const nextDy = e.clientY - dragCard.startY;
                if (nextDy < -6 && Math.abs(nextDy) > Math.abs(dx)) {
                  setDragCard(prev => prev && prev.id === card.id
                    ? { ...prev, deltaY: Math.max(-75, nextDy) }
                    : prev);
                }
              }}
              onPointerUp={() => {
                if (!dragCard || dragCard.id !== card.id) return;
                if (dragCard.deltaY <= -42 && !isCardDisabled) {
                  playSpecificCard(card);
                }
                setDragCard(null);
              }}
              onPointerCancel={() => setDragCard(null)}>
              <Card card={card} size="md"
                selected={selected?.id === card.id}
                disabled={isCardDisabled}
                isTrump={Boolean(gs.hukumRevealed && gs.hukumSuit && card.suit === gs.hukumSuit)}
                onClick={() => setSelected(selected?.id === card.id ? null : card)} />
            </div>
          );
        })}
      </div>
      <div className="hand-action-row">
        {isMyTurn && selected ? (
          <button className="play-btn" onClick={playCard}>
            Play {selected.rank}{selected.suit}
          </button>
        ) : isMyTurn ? (
          <div className="wait-turn" style={{ color: "var(--accent)" }}>
            Tap or slide a card up to play {turnSecondsLeft !== null ? `(${turnSecondsLeft}s)` : ""}
          </div>
        ) : (
          <div className="wait-turn-pill">
            <span>Waiting for <strong>{currentTurnName}</strong>{turnSecondsLeft !== null ? ` · ${turnSecondsLeft}s` : ""}</span>
            <span className="wait-progress-track">
              <span className="wait-progress-fill" />
            </span>
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className="game-page">

      {/* ── HUKUM REVEAL OVERLAY ── */}
      {hukumReveal && (
        <div className="hukum-overlay">
          <div className="hukum-overlay-inner">
            <div className="hukum-overlay-label">💥 HUKUM REVEALED!</div>
            <div className="hukum-overlay-by">{hukumReveal.playerName} revealed the trump</div>
            <div className="hukum-overlay-cardwrap">
              <div className="hukum-big-card" style={{ color: SUIT_COLOR[hukumReveal.card?.suit] }}>
                <span className="hukum-big-rank">{hukumReveal.card?.rank}</span>
                <span className="hukum-big-suit">{hukumReveal.card?.suit}</span>
                <span className="hukum-big-rank">{hukumReveal.card?.rank}</span>
              </div>
            </div>
            <div className="hukum-overlay-suit" style={{ color: SUIT_COLOR[hukumReveal.suit] }}>
              {hukumReveal.suit} is now HUKUM (Trump)
            </div>
            <div className="hukum-overlay-countdown">Closing in {hukumCountdown}s...</div>
          </div>
        </div>
      )}

      {/* ── END GAME CONFIRM ── */}
      {showEndConfirm && (
        <div className="modal-overlay" onClick={() => setShowEndConfirm(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-title" style={{ fontSize:"20px" }}>End Game?</div>
            <p style={{ color:"var(--muted)", fontSize:"14px", marginBottom:"20px" }}>
              This will end the game immediately for all players.
            </p>
            <div style={{ display:"flex", gap:"10px" }}>
              <button className="modal-close-btn" style={{ flex:1 }} onClick={() => setShowEndConfirm(false)}>Cancel</button>
              <button className="modal-close-btn" style={{ flex:1, background:"rgba(224,92,92,0.15)", borderColor:"rgba(224,92,92,0.3)", color:"var(--red)" }}
                onClick={() => { socket.emit("end_game",{roomCode:session.roomCode}); setShowEndConfirm(false); }}>End Game</button>
            </div>
          </div>
        </div>
      )}

      {/* ── REMOTE VOICE AUDIO STREAMS ── */}
      {Object.entries(remoteStreams).map(([sid, stream]) => (
        <RemoteAudio key={sid} stream={stream} muted={speakerMuted} />
      ))}

      {/* ── TOP BAR ── */}
      <div className="game-topbar">
        <div className="topbar-left">
          {/* Leader: End Game only. Non-leader: Leave Game only. */}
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
        </div>

        <div className="topbar-brand">
          <span className="topbar-crown">👑</span>
          <span className="game-topbar-title">MINDI</span>
          <span className="game-topbar-sub">COAT</span>
        </div>

        <div className="topbar-actions">
          <span className="game-room-code">{session.roomCode}</span>
          <button
            className="topbar-icon-btn rotate-btn"
            onClick={handleToggleRotate}
            title="Rotate Screen (Portrait / Landscape)"
            aria-label="Rotate Screen">
            ↻
          </button>
        </div>
      </div>

      {rotateToast && <div className="rotate-toast">📱 {rotateToast}</div>}

      {paused && <div className="pause-banner">⏸ {paused}</div>}

      {/* ── GAME BODY ── */}
      <div className="game-body">

        {/* LEFT/CENTER: won piles (top) + round table (middle) + your hand (bottom — your side) */}
        <div className="game-center-col">

          {/* Won piles — clean bar above the table */}
          <div className="wonpiles-row">
            <WonPile cards={wonCards.A} teamLabel="TEAM A" teamColor="var(--blue)" variant="a" prefix="A" n={n} />
            <WonPile cards={wonCards.B} teamLabel="TEAM B" teamColor="var(--accent)" variant="b" prefix="B" n={n} />
          </div>

          {/* Event / Win announcement outside the table */}
          {event && <div className="game-event-pill">{formatEvent(event)}</div>}

          {/* Oval Poker Table Scene */}
          <div className="table-scene oval-scene" style={{ width: TABLE_W + SEAT_OFF_X * 2, height: TABLE_H + SEAT_OFF_Y * 2 }}>
            {/* Felt oval */}
            <div className="felt-circle felt-oval"
              style={{ width: TABLE_W, height: TABLE_H,
                position:"absolute", top:"50%", left:"50%",
                transform:"translate(-50%,-50%)", borderRadius:"999px" }}>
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
              {/* Hukum badge on the felt — only shown after reveal */}
              {gs.hukumRevealed && gs.hukumSuit && (
                <div className="felt-hukum-badge">
                  <span className="felt-hukum-label">HUKUM</span>
                  <span className="felt-hukum-suit" style={{ color: RED_SUITS.includes(gs.hukumSuit) ? "#c0392b" : "#111" }}>
                    {gs.hukumSuit}
                  </span>
                </div>
              )}
              <div className="trick-center">
                {(gs.currentTrick||[]).length === 0
                  ? (
                    <div className={`center-turn-medallion${isMyTurn ? " my-turn" : ""}`}>
                      <span className="medallion-crown">👑</span>
                      <span className="medallion-text">
                        {paused ? "Paused" : isMyTurn ? "Your turn!" : currentTurnName}
                      </span>
                      {!paused && turnSecondsLeft !== null && (
                        <span className="medallion-timer">{turnSecondsLeft}s</span>
                      )}
                    </div>
                  )
                  : <div className="trick-cards-radial">
                      {(gs.currentTrick||[]).map((t, i) => {
                        const seqIdx = sequence.indexOf(t.playerId);
                        const angle  = seqIdx >= 0 ? angleFor(seqIdx) : i * (360 / Math.max(n, 1));
                        const RAD    = Math.PI / 180;
                        const cardRx = TABLE_RX * 0.44;
                        const cardRy = TABLE_RY * 0.42;
                        const cx     = Math.cos((angle + 90) * RAD) * cardRx;
                        const cy     = Math.sin((angle + 90) * RAD) * cardRy;
                        return (
                          <div key={t.playerId || i} className="trick-card-slot"
                            style={{
                              transform: `translate(calc(-50% + ${cx}px), calc(-50% + ${cy}px)) rotate(${angle}deg)`,
                              zIndex: i + 2,
                            }}>
                            <Card card={t.card} size="sm" disabled
                              isTrump={Boolean(gs.hukumRevealed && gs.hukumSuit && t.card?.suit === gs.hukumSuit)} />
                          </div>
                        );
                      })}
                    </div>
                }
              </div>
            </div>

            {/* Players around the oval table */}
            {sequence.map((pid, seqIdx) => (
              <PlayerSeat key={pid}
                name={playerNames?.[pid]||"?"} angle={angleFor(seqIdx)}
                isMe={pid===session.playerId} isCurrentTurn={gs.currentTurn===pid}
                turnSecondsLeft={gs.currentTurn===pid ? turnSecondsLeft : null}
                cardCount={pid===session.playerId ? myHand.length : (gs.handSizes?.[pid]??0)}
                isHukumHolder={pid===session.playerId && gs.isHukumHolder}
                hukumRevealed={gs.hukumRevealed}
                tableRx={TABLE_RX} tableRy={TABLE_RY}
                seatOffX={SEAT_OFF_X} seatOffY={SEAT_OFF_Y}
                isSpectator={isSpectator}
                isBot={bots[pid]} />
            ))}
          </div>

          {/* Your hand directly below the table on desktop (your own side!) */}
          {isSpectator
            ? <div className="desktop-hand-panel spectator-note">👁 Watching as {session.name}</div>
            : <div className="desktop-hand-panel">{handUI}</div>
          }

        </div>

        {/* RIGHT: chat panel only (desktop only, hidden on mobile) */}
        <div className="game-right-col">
          <div className="desktop-chat-panel">
            <div className="chat-panel-title">Chat</div>
            <ChatPanel messages={chatMessages} chatMsg={chatMsg}
              setChatMsg={setChatMsg} onSend={sendChat} chatRef={chatRef} />
          </div>
        </div>

      </div>

      {/* ── MOBILE BOTTOM: hand panel (hidden on desktop) ── */}
      {!isSpectator && (
        <div className="mobile-hand-bar">
          {handUI}
        </div>
      )}

      {/* ── MOBILE VOICE MIC FAB (bottom-left, matching screenshot) ── */}
      <div className="voice-fab-group">
        <button
          className={`voice-mic-fab${voiceActive ? (micMuted ? " muted" : " active") : ""}`}
          onClick={toggleMic}
          title={!voiceActive ? "Join Voice Chat" : micMuted ? "Unmute Mic" : "Mute Mic"}
          aria-label="Voice Chat Mic">
          <span>{!voiceActive ? "🎙️" : micMuted ? "🔇" : "🎙️"}</span>
          <span className="voice-mic-label">
            {!voiceActive ? "Voice" : micMuted ? "Muted" : `Live${voicePeers.length ? ` (${voicePeers.length + 1})` : ""}`}
          </span>
        </button>
        {voiceActive && (
          <button className="voice-leave-fab" onClick={leaveVoice} title="Leave Voice Chat" aria-label="Leave Voice Chat">
            ✕
          </button>
        )}
      </div>
      {voiceError && <div className="rotate-toast">🎙️ {voiceError}</div>}

      {/* ── MOBILE CHAT BUTTON (floating, hidden on desktop) ── */}
      <button className={`mobile-chat-fab${unread?" fab-unread":""}`}
        onClick={openChat} aria-label="Chat">
        💬{unread && <span className="fab-dot" />}
      </button>

      {/* ── MOBILE PORTRAIT ROTATION GATE (only after game starts) ── */}
      {mustRotateToPlay && (
        <div className="rotate-required-overlay">
          <div className="rotate-required-card">
            <div className="rotate-required-icon">📱 ↻</div>
            <div className="rotate-required-title">Rotate Your Phone</div>
            <p className="rotate-required-sub">
              Game has started! Please rotate your mobile device to <strong>Landscape</strong> mode to play.
            </p>
            <button className="rotate-required-btn" onClick={handleToggleRotate}>
              ↻ Rotate to Landscape
            </button>
          </div>
        </div>
      )}

      {/* ── MOBILE CHAT DRAWER ── */}
      {chatOpen && (
        <div className="mobile-chat-backdrop" onClick={() => setChatOpen(false)}>
          <div className="mobile-chat-drawer" onClick={e => e.stopPropagation()}>
            <div className="mobile-chat-header">
              <span>Chat</span>
              <button className="mobile-chat-close" onClick={() => setChatOpen(false)}>✕</button>
            </div>
            <ChatPanel messages={chatMessages} chatMsg={chatMsg}
              setChatMsg={setChatMsg} onSend={sendChat} chatRef={chatRef} />
          </div>
        </div>
      )}

    </div>
  );
}
