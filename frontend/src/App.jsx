import { useState, useEffect } from "react";
import socket, { SERVER_URL } from "./socket";
import Home from "./pages/Home";
import Lobby from "./pages/Lobby";
import Game from "./pages/Game";
import Results from "./pages/Results";
import "./index.css";

function getRoutePath(page, roomCode) {
  if (!roomCode || page === "home") return "/";
  return `/${page}/${roomCode.toUpperCase()}`;
}

function parseRoute() {
  if (typeof window === "undefined") return { page: "home", roomCode: null };
  const parts = window.location.pathname.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  if (parts.length >= 2 && ["lobby", "game", "results"].includes(parts[0])) {
    return { page: parts[0], roomCode: parts[1].toUpperCase() };
  }
  return { page: "home", roomCode: null };
}

export default function App() {
  const [page, setPage] = useState("home");
  const [session, setSession] = useState(null);
  const [gameStartData, setGameStartData] = useState(null);
  const [gameResult, setGameResult] = useState(null);

  const navigateTo = (nextPage, roomCode, replace = false) => {
    setPage(nextPage);
    if (typeof window !== "undefined") {
      const targetPath = getRoutePath(nextPage, roomCode);
      if (window.location.pathname !== targetPath) {
        if (replace) window.history.replaceState({ page: nextPage, roomCode }, "", targetPath);
        else window.history.pushState({ page: nextPage, roomCode }, "", targetPath);
      }
    }
  };

  // Pre-warm backend server immediately so Render wakes up before user clicks Play
  useEffect(() => {
    fetch(`${SERVER_URL}/health`).catch(() => {});
    if (!socket.connected) socket.connect();
  }, []);

  // Reconnect on reload or direct session route (/lobby/:code, /game/:code, /results/:code)
  useEffect(() => {
    const route = parseRoute();
    const mindiRoom = sessionStorage.getItem("mindi_room") || route.roomCode;
    const playerId = sessionStorage.getItem("mindi_player_id");
    const savedName = sessionStorage.getItem("mindi_name") || "Player";

    if (!mindiRoom || !playerId) {
      if (route.roomCode && typeof window !== "undefined") {
        window.history.replaceState({}, "", `/?join=${route.roomCode}`);
      }
      return;
    }

    const onReconnected = (data) => {
      const isLeader = sessionStorage.getItem("mindi_leader") === "true";
      const roomCode = data.roomCode || mindiRoom;
      setSession({ ...data, roomCode, name: savedName, isLeader, role: "player" });
      // Navigate to correct route based on server-reported phase
      navigateTo(data.phase === "playing" ? "game" : "lobby", roomCode, true);
    };

    const onReconnectError = (err) => {
      // Only clear stored room on definitive session errors
      if (err === "Room not found" || err === "Player not found") {
        sessionStorage.removeItem("mindi_room");
        navigateTo("home", null, true);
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

  // Sync browser Back/Forward with session state
  useEffect(() => {
    const onPopState = () => {
      if (!session) {
        setPage("home");
      } else {
        const route = parseRoute();
        if (route.page === "home") {
          handleGoHome();
        } else if (route.roomCode === session.roomCode) {
          setPage(route.page);
        }
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [session]);

  // Global socket event listeners
  useEffect(() => {
    const onReturnToLobby = () => {
      setGameResult(null);
      setGameStartData(null);
      const roomCode = sessionStorage.getItem("mindi_room");
      navigateTo("lobby", roomCode);
    };

    // Room ended by leader OR the player was kicked — go to home
    const onRoomEnded = () => {
      sessionStorage.removeItem("mindi_room");
      sessionStorage.removeItem("mindi_leader");
      socket.disconnect();
      setSession(null);
      setGameStartData(null);
      setGameResult(null);
      navigateTo("home", null, true);
    };

    const onGameStarted = (data) => {
      setGameResult(null);
      setGameStartData(data);
      const roomCode = sessionStorage.getItem("mindi_room");
      navigateTo("game", roomCode);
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
    navigateTo("lobby", data.roomCode);
  };

  const handleGameStart = (data) => {
    setGameStartData(data);
    navigateTo("game", session?.roomCode || sessionStorage.getItem("mindi_room"));
  };

  const handleGameOver = (result) => {
    setGameResult(result);
    navigateTo("results", session?.roomCode || sessionStorage.getItem("mindi_room"));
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
    navigateTo("home", null);
  };

  const handleOnlineStart = (sessionData, startData) => {
    setSession(sessionData);
    sessionStorage.setItem("mindi_room", sessionData.roomCode);
    sessionStorage.setItem("mindi_leader", String(Boolean(sessionData.isLeader)));
    if (sessionData.playerId) sessionStorage.setItem("mindi_player_id", sessionData.playerId);
    if (sessionData.name) sessionStorage.setItem("mindi_name", sessionData.name);
    setGameStartData(startData);
    navigateTo("game", sessionData.roomCode);
  };

  if (page === "home")    return <Home onJoined={handleJoined} onOnlineStart={handleOnlineStart} />;
  if (page === "lobby")   return <Lobby session={session} onGameStart={handleGameStart} onGoHome={handleGoHome} />;
  if (page === "game")    return <Game session={session} playerNames={gameStartData?.playerNames || {}} initialBotIds={gameStartData?.botIds || []} onGameOver={handleGameOver} onGoHome={handleGoHome} />;
  if (page === "results") return <Results result={gameResult} session={session} onPlayAgain={handlePlayAgain} onGoHome={handleGoHome} />;
}
