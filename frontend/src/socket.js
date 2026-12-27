import { io } from "socket.io-client";

export const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ||
  (import.meta.env.DEV
    ? "http://localhost:3001"
    : "https://mindi-coat-1.onrender.com");

const socket = io(SERVER_URL, {
  autoConnect: false,
  // Try WebSocket directly first for faster connection, fall back to polling
  transports: ["websocket", "polling"],
  // Fast reconnect with capped backoff (0.5s → 3s)
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
  // Connection timeout before giving up on a single attempt
  timeout: 20000,
  // Keep-alive: match server ping settings
  pingTimeout: 20000,
  pingInterval: 25000,
});

export default socket;
