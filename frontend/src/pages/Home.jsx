import { useState, useEffect } from "react";
import socket from "../socket";

function getOrCreatePlayerId() {
  let id = sessionStorage.getItem("mindi_player_id");
  if (!id) {
    id = (typeof crypto !== "undefined" && crypto.randomUUID)
      ? crypto.randomUUID()
      : `p_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem("mindi_player_id", id);
  }
  return id;
}

export default function Home({ onJoined }) {
  const [tab, setTab]           = useState("create");
  const [name, setName]         = useState(() => sessionStorage.getItem("mindi_name") || "");
  const [roomCode, setRoomCode] = useState("");
  const [error, setError]       = useState("");
  const [showRules, setShowRules] = useState(false);
  const [loading, setLoading]   = useState(false);

  // Auto-fill room code + switch to join tab if opened via invite link
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get("join");
    if (joinCode) {
      setRoomCode(joinCode.toUpperCase());
      setTab("join");
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const connect = () => new Promise((resolve) => {
    if (socket.connected) return resolve();
    socket.once("connect", resolve);
    socket.connect();
  });

  const withSocketAction = (successEvent, onSuccess, onErr) => {
    const cleanup = () => {
      socket.off(successEvent, handleSuccess);
      socket.off("error", handleError);
    };
    const handleSuccess = (data) => { cleanup(); onSuccess(data); };
    const handleError   = (msg)  => { cleanup(); onErr(msg); };
    socket.on(successEvent, handleSuccess);
    socket.on("error", handleError);
    return cleanup;
  };

  // ── CREATE: instantly create room with defaults ──
  const handleCreate = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) return setError("Enter your name");
    setError(""); setLoading(true);
    const playerId = getOrCreatePlayerId();

    await connect();
    withSocketAction("room_created",
      (data) => {
        setLoading(false);
        onJoined({ ...data, name: trimmedName, isLeader: true, role: "player" });
      },
      (msg) => { setLoading(false); setError(msg); }
    );
    // No playerLimit sent — server defaults to 4, leader changes it in lobby
    socket.emit("create_room", { playerId, name: trimmedName });
  };

  const handleJoin = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) return setError("Enter your name");
    if (!roomCode.trim()) return setError("Enter room code");
    setError(""); setLoading(true);
    const playerId = getOrCreatePlayerId();

    await connect();
    withSocketAction("room_joined",
      (data) => {
        setLoading(false);
        onJoined({ ...data, name: trimmedName, isLeader: false, role: "player" });
      },
      (msg) => { setLoading(false); setError(msg); }
    );
    socket.emit("join_room", { playerId, roomCode: roomCode.trim().toUpperCase(), name: trimmedName });
  };

  const handleSpectate = async () => {
    if (!roomCode.trim()) return setError("Enter room code");
    const trimmedName = name.trim() || "Spectator";
    setError(""); setLoading(true);

    await connect();
    withSocketAction("spectator_joined",
      (data) => {
        setLoading(false);
        onJoined({ ...data, name: trimmedName, isLeader: false, role: "spectator" });
      },
      (msg) => { setLoading(false); setError(msg); }
    );
    socket.emit("join_spectator", { roomCode: roomCode.trim().toUpperCase(), name: trimmedName });
  };

  return (
    <div className="home-page">
      <div className="home-card">
        <div className="home-logo">
          <span className="home-logo-icon">🃏</span>
          <span className="home-logo-title">MINDI</span>
          <span className="home-logo-sub">Card Game</span>
        </div>
        <div className="home-tabs">
          {["create","join","spectate"].map(t => (
            <button key={t} className={`home-tab${tab===t?" active":""}`}
              onClick={() => { setTab(t); setError(""); }}>
              {t==="create"?"Host a Game":t==="join"?"Join Room":"Spectate"}
            </button>
          ))}
        </div>

        <div className="home-field">
          <label className="home-label">Your Name</label>
          <input className="home-input" placeholder="Enter your name" value={name}
            onChange={e=>setName(e.target.value)}
            onKeyDown={e=>{ if (e.key==="Enter") { if (tab==="create") handleCreate(); else if (tab==="join") handleJoin(); else handleSpectate(); } }}
            maxLength={20} />
        </div>

        {tab==="create" && <>
          <div className="home-create-info">
            <span className="home-create-icon">🎲</span>
            <div>
              <div className="home-create-title">Create a Private Room</div>
              <div className="home-create-sub">Configure players & decks once you're in the lobby</div>
            </div>
          </div>
          <button className="home-btn" onClick={handleCreate} disabled={loading}>
            {loading ? "Creating..." : "Host a Game →"}
          </button>
        </>}

        {tab==="join" && <>
          <div className="home-field">
            <label className="home-label">Room Code</label>
            <input className="home-input" placeholder="e.g. XK94F" value={roomCode}
              onChange={e=>setRoomCode(e.target.value.toUpperCase())}
              onKeyDown={e=>e.key==="Enter"&&handleJoin()} maxLength={5} />
          </div>
          <button className="home-btn" onClick={handleJoin} disabled={loading}>
            {loading ? "Connecting..." : "Join Room →"}
          </button>
        </>}

        {tab==="spectate" && <>
          <div className="home-field">
            <label className="home-label">Room Code</label>
            <input className="home-input" placeholder="e.g. XK94F" value={roomCode}
              onChange={e=>setRoomCode(e.target.value.toUpperCase())} maxLength={5} />
          </div>
          <button className="home-btn" onClick={handleSpectate} disabled={loading}>
            {loading ? "Connecting..." : "Watch Game →"}
          </button>
        </>}

        {error && <div className="home-error">{error}</div>}
        <div className="home-howto">
          <button className="home-howto-btn" onClick={()=>setShowRules(true)}>How to Play?</button>
        </div>
      </div>

      {showRules && (
        <div className="modal-overlay" onClick={()=>setShowRules(false)}>
          <div className="modal-card" onClick={e=>e.stopPropagation()}>
            <div className="modal-title">How to Play Mindi</div>
            <div className="modal-rule"><span className="modal-rule-head">Teams — </span>Players split into 2 equal teams. Cards are dealt equally to all.</div>
            <div className="modal-rule"><span className="modal-rule-head">HUKUM — </span>One player secretly holds the HUKUM card. Its suit becomes trump — nobody knows it yet!</div>
            <div className="modal-rule"><span className="modal-rule-head">Playing — </span>The HUKUM holder leads first. Everyone must follow the led suit if they can.</div>
            <div className="modal-rule"><span className="modal-rule-head">Trump Reveal — </span>Can't follow suit and HUKUM isn't revealed? It reveals now — you must play a card of that suit.</div>
            <div className="modal-rule"><span className="modal-rule-head">HUKUM Priority — </span>Even 2 of HUKUM beats Ace of any other suit. Once revealed, if you can't follow suit, play freely.</div>
            <div className="modal-rule"><span className="modal-rule-head">Winning — </span>Team with more 10s wins. Tie goes to the team with more tricks.</div>
            <button className="modal-close-btn" onClick={()=>setShowRules(false)}>Got it!</button>
          </div>
        </div>
      )}
    </div>
  );
}
