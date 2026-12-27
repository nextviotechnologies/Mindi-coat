import { useState, useEffect } from "react";
import socket, { SERVER_URL } from "./socket";
import Home from "./pages/Home";
import Lobby from "./pages/Lobby";
import Game from "./pages/Game";
import Results from "./pages/Results";
import "./index.css";

export default function App() {
  const [page, setPage] = useState("home");
  const [session, setSession] = useState(null);
  const [gameStartData, setGameStartData] = useState(null);
  const [gameResult, setGameResult] = useState(null);

  // Pre-warm backend server immediately so Render wakes up before user clicks Play
  useEffect(() => {
    fetch(`${SERVER_URL}/health`).catch(() => {});
    if (!socket.connected) socket.connect();
  }, []);

  // Reconnect on reload if there's a saved room and playerId
  useEffect(() => {
    const mindiRoom = sessionStorage.getItem("mindi_room");
    const playerId = sessionStorage.getItem("mindi_player_id");
    const savedName = sessionStorage.getItem("mindi_name") || "Player";
    if (!mindiRoom || !playerId) return;

    const onReconnected = (data) => {
      const isLeader = sessionStorage.getItem("mindi_leader") === "true";
      setSession({ ...data, name: savedName, isLeader, role: "player" });
      // Navigate to correct page based on server-reported phase
      setPage(data.phase === "playing" ? "game" : "lobby");
    };

    const onReconnectError = (err) => {
      // Only clear stored room on definitive session errors
      if (err === "Room not found" || err === "Player not found") {
        sessionStorage.removeItem("mindi_room");
      }
    };

    socket.once("reconnected", onReconnected);
    socket.once("error", onReconnectError);

    const doEmit = () => {
      socket.emit("reconnect_player", { playerId, roomCode: mindiRoom });
    };
    if (socket.connected) {
      doEmit();
    } else {
      socket.once("connect", doEmit);
      socket.connect();
    }

    return () => {
      socket.off("reconnected", onReconnected);
      socket.off("error", onReconnectError);
      socket.off("connect", doEmit);
    };
  }, []);

  // Global socket event listeners
  useEffect(() => {
    const onReturnToLobby = () => {
      setGameResult(null);
      setGameStartData(null);
      setPage("lobby");
    };

    // Room ended by leader OR the player was kicked — go to home
    const onRoomEnded = () => {
      sessionStorage.removeItem("mindi_room");
      sessionStorage.removeItem("mindi_leader");
      socket.disconnect();
      setSession(null);
      setGameStartData(null);
      setGameResult(null);
      setPage("home");
    };

    const onGameStarted = (data) => {
      setGameResult(null);
      setGameStartData(data);
      setPage("game");
    };

    socket.on("return_to_lobby", onReturnToLobby);
    socket.on("room_ended", onRoomEnded);
    socket.on("game_started", onGameStarted);

    return () => {
      socket.off("return_to_lobby", onReturnToLobby);
      socket.off("room_ended", onRoomEnded);
      socket.off("game_started", onGameStarted);
    };
  }, []);

  const handleJoined = (data) => {
    setSession(data);
    sessionStorage.setItem("mindi_room", data.roomCode);
    sessionStorage.setItem("mindi_leader", String(data.isLeader));
    if (data.playerId) sessionStorage.setItem("mindi_player_id", data.playerId);
    if (data.name) sessionStorage.setItem("mindi_name", data.name);
    setPage("lobby");
  };

  const handleGameStart = (data) => {
    setGameStartData(data);
    setPage("game");
  };

  const handleGameOver = (result) => {
    setGameResult(result);
    setPage("results");
  };

  const handlePlayAgain = () => {
    socket.emit("play_again", { roomCode: session.roomCode });
  };

  const handleGoHome = () => {
    try {
      if (screen.orientation?.unlock) screen.orientation.unlock();
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch {
      // Ignore
    }
    sessionStorage.removeItem("mindi_room");
    sessionStorage.removeItem("mindi_leader");
    socket.disconnect();
    setSession(null);
    setGameStartData(null);
    setGameResult(null);
    setPage("home");
  };

  const handleOnlineStart = (sessionData, startData) => {
    setSession(sessionData);
    sessionStorage.setItem("mindi_room", sessionData.roomCode);
    sessionStorage.setItem("mindi_leader", String(Boolean(sessionData.isLeader)));
    if (sessionData.playerId) sessionStorage.setItem("mindi_player_id", sessionData.playerId);
    if (sessionData.name) sessionStorage.setItem("mindi_name", sessionData.name);
    setGameStartData(startData);
    setPage("game");
  };

  if (page === "home")    return <Home onJoined={handleJoined} onOnlineStart={handleOnlineStart} />;
  if (page === "lobby")   return <Lobby session={session} onGameStart={handleGameStart} onGoHome={handleGoHome} />;
  if (page === "game")    return <Game session={session} playerNames={gameStartData?.playerNames || {}} initialBotIds={gameStartData?.botIds || []} onGameOver={handleGameOver} onGoHome={handleGoHome} />;
  if (page === "results") return <Results result={gameResult} session={session} onPlayAgain={handlePlayAgain} onGoHome={handleGoHome} />;
}
