import { useState, useEffect, useRef, useCallback } from "react";
import socket from "../socket";

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

export default function useVoiceChat({ roomCode, playerId, playerName }) {
  const [voiceActive, setVoiceActive]     = useState(false);
  const [micMuted, setMicMuted]           = useState(false);
  const [speakerMuted, setSpeakerMuted]   = useState(false);
  const [voicePeers, setVoicePeers]       = useState([]); // [{ socketId, playerId, name, muted }]
  const [remoteStreams, setRemoteStreams]  = useState({}); // { [socketId]: MediaStream }
  const [voiceError, setVoiceError]       = useState(null);

  const localStreamRef = useRef(null);
  const peersRef       = useRef({}); // { [socketId]: RTCPeerConnection }
  const activeRef      = useRef(false);

  const closePeer = useCallback((socketId) => {
    const pc = peersRef.current[socketId];
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.close();
      delete peersRef.current[socketId];
    }
    setRemoteStreams(prev => {
      if (!prev[socketId]) return prev;
      const next = { ...prev };
      delete next[socketId];
      return next;
    });
  }, []);

  const createPeer = useCallback((remoteSocketId, isInitiator) => {
    if (peersRef.current[remoteSocketId]) return peersRef.current[remoteSocketId];

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    peersRef.current[remoteSocketId] = pc;

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        pc.addTrack(track, localStreamRef.current);
      });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit("voice_ice_candidate", { to: remoteSocketId, candidate: e.candidate });
      }
    };

    pc.ontrack = (e) => {
      const [stream] = e.streams;
      if (stream) {
        setRemoteStreams(prev => ({ ...prev, [remoteSocketId]: stream }));
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        closePeer(remoteSocketId);
      }
    };

    if (isInitiator) {
      pc.createOffer()
        .then(offer => pc.setLocalDescription(offer))
        .then(() => {
          socket.emit("voice_offer", { to: remoteSocketId, offer: pc.localDescription });
        })
        .catch(() => {});
    }

    return pc;
  }, [closePeer]);

  const leaveVoice = useCallback(() => {
    activeRef.current = false;
    setVoiceActive(false);
    setMicMuted(false);
    socket.emit("voice_leave", { roomCode });

    Object.keys(peersRef.current).forEach(closePeer);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(t => t.stop());
      localStreamRef.current = null;
    }
    setVoicePeers([]);
  }, [roomCode, closePeer]);

  const joinVoice = useCallback(async () => {
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Voice chat requires HTTPS or a supported browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      localStreamRef.current = stream;
      activeRef.current = true;
      setVoiceActive(true);
      setMicMuted(false);
      socket.emit("voice_join", { roomCode, playerId, name: playerName, muted: false });
    } catch {
      setVoiceError("Mic permission denied. Allow microphone to talk.");
    }
  }, [roomCode, playerId, playerName]);

  const toggleMic = useCallback(() => {
    if (!activeRef.current) {
      joinVoice();
      return;
    }
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !micMuted;
    stream.getAudioTracks().forEach(t => { t.enabled = !nextMuted; });
    setMicMuted(nextMuted);
    socket.emit("voice_mute_state", { roomCode, muted: nextMuted });
  }, [joinVoice, micMuted, roomCode]);

  const toggleSpeaker = useCallback(() => {
    setSpeakerMuted(prev => !prev);
  }, []);

  useEffect(() => {
    const onPeers = ({ peers }) => {
      setVoicePeers(peers || []);
      if (!activeRef.current) return;
      (peers || []).forEach(p => {
        createPeer(p.socketId, true);
      });
    };

    const onPeerJoined = (peer) => {
      setVoicePeers(prev => [...prev.filter(p => p.socketId !== peer.socketId), peer]);
    };

    const onPeerLeft = ({ socketId }) => {
      setVoicePeers(prev => prev.filter(p => p.socketId !== socketId));
      closePeer(socketId);
    };

    const onPeerMute = ({ socketId, muted }) => {
      setVoicePeers(prev => prev.map(p => p.socketId === socketId ? { ...p, muted } : p));
    };

    const onOffer = async ({ from, offer }) => {
      if (!activeRef.current) return;
      try {
        const pc = createPeer(from, false);
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("voice_answer", { to: from, answer: pc.localDescription });
      } catch {
        // ignore negotiation error
      }
    };

    const onAnswer = async ({ from, answer }) => {
      const pc = peersRef.current[from];
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
      } catch {
        // ignore
      }
    };

    const onIce = async ({ from, candidate }) => {
      const pc = peersRef.current[from];
      if (!pc || !candidate) return;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore
      }
    };

    socket.on("voice_peers", onPeers);
    socket.on("voice_peer_joined", onPeerJoined);
    socket.on("voice_peer_left", onPeerLeft);
    socket.on("voice_peer_mute", onPeerMute);
    socket.on("voice_offer", onOffer);
    socket.on("voice_answer", onAnswer);
    socket.on("voice_ice_candidate", onIce);

    return () => {
      socket.off("voice_peers", onPeers);
      socket.off("voice_peer_joined", onPeerJoined);
      socket.off("voice_peer_left", onPeerLeft);
      socket.off("voice_peer_mute", onPeerMute);
      socket.off("voice_offer", onOffer);
      socket.off("voice_answer", onAnswer);
      socket.off("voice_ice_candidate", onIce);
    };
  }, [createPeer, closePeer]);

  useEffect(() => {
    return () => {
      if (activeRef.current) leaveVoice();
    };
  }, [leaveVoice]);

  return {
    voiceActive,
    micMuted,
    speakerMuted,
    voicePeers,
    remoteStreams,
    voiceError,
    joinVoice,
    leaveVoice,
    toggleMic,
    toggleSpeaker,
  };
}

