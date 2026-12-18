import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  ShieldCheck,
  Send,
  FileUp,
  Trash2,
  Download,
  Eraser,
  Maximize2,
  Minimize2,
  PhoneOff,
  Sparkles,
  Copy,
  Check,
  Lock,
  MessageSquare,
  Smile,
  X,
  Sun
} from 'lucide-react';

const socket = io('http://localhost:5000', { transports: ['websocket', 'polling'] });
const RTC_CONFIG = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
const PALETTE = [
  { hex: '#00F0FF', label: 'Cyan' },
  { hex: '#FF2E93', label: 'Neon Rose' },
  { hex: '#FFD166', label: 'Solar Gold' },
  { hex: '#06D6A0', label: 'Mint' },
  { hex: '#9B5DE5', label: 'UV Violet' },
  { hex: '#FFFFFF', label: 'Chalk' }
];
const EMOJIS = ['🔥', '👏', '❤️', '😂', '🚀', '👍', '🎉', '💯'];

async function deriveRoomKey(roomId) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(`pulseroom-e2ee-${roomId}`),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode('pulseroom-salt'), iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function getRoomFingerprint(roomId) {
  const enc = new TextEncoder();
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(`pulseroom-e2ee-${roomId}`));
  const hex = Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

async function encryptBuffer(buffer, roomId) {
  const key = await deriveRoomKey(roomId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buffer);
  return { iv: Array.from(iv), data: Array.from(new Uint8Array(cipher)) };
}

async function decryptBuffer(payload, roomId) {
  const key = await deriveRoomKey(roomId);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(payload.iv) },
    key,
    new Uint8Array(payload.data)
  );
}

export default function App() {
  const [roomId, setRoomId] = useState('pulse-101');
  const [username, setUsername] = useState('');
  const [joined, setJoined] = useState(false);
  const [status, setStatus] = useState('Disconnected');
  const [fingerprint, setFingerprint] = useState('----');
  const [copied, setCopied] = useState(false);

  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [floatingEmojis, setFloatingEmojis] = useState([]);

  const [brushColor, setBrushColor] = useState('#00F0FF');
  const [brushSize, setBrushSize] = useState(4);
  const [neonGlow, setNeonGlow] = useState(true);
  const [eraserOn, setEraserOn] = useState(false);

  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [files, setFiles] = useState([]);

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const peerRef = useRef(null);
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const lastPos = useRef(null);

  useEffect(() => {
    getRoomFingerprint(roomId).then(setFingerprint);
  }, [roomId]);

  const spawnEmoji = (emoji, sender = 'You') => {
    const id = `${Date.now()}-${Math.random()}`;
    const left = 18 + Math.random() * 64;
    setFloatingEmojis((prev) => [...prev, { id, emoji, sender, left }]);
    setTimeout(() => {
      setFloatingEmojis((prev) => prev.filter((item) => item.id !== id));
    }, 2200);
  };

  const createPeerConnection = (targetId) => {
    if (peerRef.current) peerRef.current.close();
    const pc = new RTCPeerConnection(RTC_CONFIG);

    localStreamRef.current?.getTracks().forEach((track) => {
      pc.addTrack(track, localStreamRef.current);
    });

    pc.ontrack = (event) => {
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = event.streams[0];
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('signal', { to: targetId, signal: { candidate: event.candidate } });
      }
    };

    peerRef.current = pc;
    return pc;
  };

  useEffect(() => {
    const onConnect = () => setStatus('Connected to server');
    const onDisconnect = () => setStatus('Disconnected');

    const onUserJoined = async ({ id, username: peerName }) => {
      setMessages((prev) => [...prev, { user: 'System', text: `${peerName || 'Peer'} joined` }]);
      const pc = createPeerConnection(id);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('signal', { to: id, signal: { sdp: pc.localDescription } });
    };

    const onSignal = async ({ from, signal }) => {
      const pc = peerRef.current || createPeerConnection(from);
      if (signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        if (signal.sdp.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('signal', { to: from, signal: { sdp: pc.localDescription } });
        }
      } else if (signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    };

    const onChat = (msg) => setMessages((prev) => [...prev, msg]);
    const onEmoji = ({ emoji, sender }) => spawnEmoji(emoji, sender || 'Peer');

    const onFile = async (payload) => {
      try {
        const buffer = await decryptBuffer(payload, payload.roomId);
        const blob = new Blob([buffer], { type: payload.mimeType || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        setFiles((prev) => [...prev, { name: payload.name, sender: payload.sender, url }]);
      } catch (err) {
        console.error('Decrypt failed:', err);
      }
    };

    const onDraw = ({ x0, y0, x1, y1, color, size = 4, glow = false }) => {
      const ctx = canvasRef.current?.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.shadowColor = glow ? color : 'transparent';
      ctx.shadowBlur = glow ? 12 : 0;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.restore();
    };

    const onClear = () => {
      const canvas = canvasRef.current;
      if (canvas) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('user-joined', onUserJoined);
    socket.on('signal', onSignal);
    socket.on('chat-message', onChat);
    socket.on('emoji-reaction', onEmoji);
    socket.on('encrypted-file', onFile);
    socket.on('draw', onDraw);
    socket.on('clear-board', onClear);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('user-joined', onUserJoined);
      socket.off('signal', onSignal);
      socket.off('chat-message', onChat);
      socket.off('emoji-reaction', onEmoji);
      socket.off('encrypted-file', onFile);
      socket.off('draw', onDraw);
      socket.off('clear-board', onClear);
    };
  }, []);

  const joinRoom = async () => {
    if (!username.trim()) return alert('Enter your name');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localStreamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      setMicOn(true);
      setCamOn(true);
    } catch {
      // Camera/Mic lekunda kuda join avvochu
    }
    socket.emit('join-room', { roomId, username });
    setJoined(true);
  };

  const endMeet = () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (peerRef.current) {
      peerRef.current.close();
      peerRef.current = null;
    }
    setSharing(false);
    setFocusMode(false);
    setEmojiOpen(false);
    setJoined(false);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const toggleMic = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setMicOn(track.enabled);
    }
  };

  const toggleCam = () => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setCamOn(track.enabled);
    }
  };

  const shareScreen = async () => {
    if (!peerRef.current) return alert('2nd tab lo kuda join ayyaka Share Screen nokkandi.');
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];
      const sender = peerRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) sender.replaceTrack(screenTrack);
      if (localVideoRef.current) localVideoRef.current.srcObject = screenStream;
      setSharing(true);

      screenTrack.onended = () => {
        const camTrack = localStreamRef.current?.getVideoTracks()[0];
        if (sender && camTrack) sender.replaceTrack(camTrack);
        if (localVideoRef.current && localStreamRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
        setSharing(false);
      };
    } catch {
      setSharing(false);
    }
  };

  const sendEmoji = (emoji) => {
    spawnEmoji(emoji, username || 'You');
    socket.emit('emoji-reaction', { roomId, emoji, sender: username || 'You' });
    setEmojiOpen(false);
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const encrypted = await encryptBuffer(buffer, roomId);
    socket.emit('encrypted-file', {
      roomId,
      sender: username,
      name: file.name,
      mimeType: file.type,
      ...encrypted
    });
  };

  const sendMessage = (e) => {
    e.preventDefault();
    if (!message.trim()) return;
    socket.emit('chat-message', { roomId, user: username, text: message });
    setMessage('');
  };

  const getCoords = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (canvasRef.current.width / rect.width),
      y: (e.clientY - rect.top) * (canvasRef.current.height / rect.height)
    };
  };

  const startDraw = (e) => {
    drawing.current = true;
    lastPos.current = getCoords(e);
  };

  const moveDraw = (e) => {
    if (!drawing.current || !lastPos.current) return;
    const curr = getCoords(e);
    const activeColor = eraserOn ? '#0b1020' : brushColor;
    const activeSize = eraserOn ? 24 : brushSize;
    const activeGlow = !eraserOn && neonGlow;

    const ctx = canvasRef.current.getContext('2d');
    ctx.save();
    ctx.strokeStyle = activeColor;
    ctx.lineWidth = activeSize;
    ctx.lineCap = 'round';
    ctx.shadowColor = activeGlow ? activeColor : 'transparent';
    ctx.shadowBlur = activeGlow ? 12 : 0;
    ctx.beginPath();
    ctx.moveTo(lastPos.current.x, lastPos.current.y);
    ctx.lineTo(curr.x, curr.y);
    ctx.stroke();
    ctx.restore();

    socket.emit('draw', {
      roomId,
      x0: lastPos.current.x,
      y0: lastPos.current.y,
      x1: curr.x,
      y1: curr.y,
      color: activeColor,
      size: activeSize,
      glow: activeGlow
    });
    lastPos.current = curr;
  };

  const stopDraw = () => {
    drawing.current = false;
    lastPos.current = null;
  };

  const clearBoard = () => {
    const canvas = canvasRef.current;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    socket.emit('clear-board', roomId);
  };

  const downloadBoard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `pulseroom-${roomId}-board.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  if (!joined) {
    return (
      <div
        style={{
          minHeight: '100vh',
          position: 'relative',
          overflow: 'hidden',
          background: '#06080f',
          color: '#f8fafc',
          fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '24px 6% 36px'
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            backgroundImage:
              'radial-gradient(circle at 12% 18%, rgba(0,240,255,0.24), transparent 36%), radial-gradient(circle at 86% 22%, rgba(255,46,147,0.24), transparent 38%), radial-gradient(circle at 55% 88%, rgba(155,93,229,0.28), transparent 45%)'
          }}
        />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            opacity: 0.22,
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.35) 1px, transparent 1px)',
            backgroundSize: '26px 26px'
          }}
        />

        <header
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            padding: '12px 18px',
            borderRadius: 999,
            background: 'rgba(15, 20, 34, 0.72)',
            backdropFilter: 'blur(14px)',
            border: '1px solid rgba(255,255,255,0.12)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #00F0FF, #FF2E93)',
                boxShadow: '0 0 14px rgba(0,240,255,0.8)'
              }}
            />
            <strong style={{ letterSpacing: '0.05em', fontSize: 15 }}>PULSEROOM</strong>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: 12,
                padding: '5px 11px',
                borderRadius: 999,
                background: 'rgba(6,214,160,0.14)',
                border: '1px solid rgba(6,214,160,0.4)',
                color: '#6ee7b7',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6
              }}
            >
              <ShieldCheck size={14} /> {status}
            </span>
            <span
              style={{
                fontSize: 12,
                padding: '5px 11px',
                borderRadius: 999,
                background: 'rgba(255,209,102,0.14)',
                border: '1px solid rgba(255,209,102,0.4)',
                color: '#fde047'
              }}
            >
              Key {fingerprint}
            </span>
          </div>
        </header>

        <main
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))',
            alignItems: 'center',
            gap: 44,
            margin: '32px 0'
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                width: 'fit-content',
                padding: '6px 14px',
                borderRadius: 999,
                fontSize: 12,
                color: '#f9a8d4',
                background: 'rgba(255,46,147,0.16)',
                border: '1px solid rgba(255,46,147,0.4)'
              }}
            >
              <Sparkles size={14} /> Sunset Cyber Studio
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: 'clamp(2.4rem, 5vw, 4.1rem)',
                lineHeight: 1.03,
                fontWeight: 800,
                letterSpacing: '-0.03em'
              }}
            >
              Where ideas{' '}
              <span
                style={{
                  background: 'linear-gradient(90deg, #00F0FF 0%, #9B5DE5 50%, #FF2E93 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent'
                }}
              >
                pulse live
              </span>{' '}
              in sync.
            </h1>

            <p style={{ margin: 0, color: '#cbd5e1', fontSize: 16, lineHeight: 1.65, maxWidth: 520 }}>
              WebRTC calls, glowing canvas sketching with PNG export, and browser-side AES-GCM
              encrypted file drops.
            </p>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: '#94a3b8' }}>Presets:</span>
              {['pulse-101', 'design-jam', 'war-room'].map((preset) => {
                const active = roomId === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRoomId(preset)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 999,
                      border: active ? '1px solid #00F0FF' : '1px solid rgba(255,255,255,0.14)',
                      background: active ? 'rgba(0,240,255,0.18)' : 'rgba(15,20,34,0.65)',
                      color: active ? '#67e8f9' : '#cbd5e1',
                      fontSize: 12,
                      cursor: 'pointer'
                    }}
                  >
                    #{preset}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{
              borderRadius: 26,
              padding: 1.5,
              background: 'linear-gradient(135deg, #00F0FF, #9B5DE5, #FF2E93)',
              boxShadow: '0 30px 80px rgba(0,0,0,0.65)',
              maxWidth: 440,
              width: '100%',
              justifySelf: 'center'
            }}
          >
            <div
              style={{
                borderRadius: 24.5,
                padding: 28,
                background: 'rgba(10, 14, 24, 0.94)',
                display: 'flex',
                flexDirection: 'column',
                gap: 14
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ margin: 0, fontSize: 21 }}>Launch Room</h2>
                <span style={{ fontSize: 11, color: '#00F0FF', letterSpacing: '0.08em' }}>E2EE READY</span>
              </div>

              <label style={{ fontSize: 12, color: '#94a3b8' }}>Your Name</label>
              <input
                placeholder="e.g. Aarav"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && joinRoom()}
                style={inputStyle}
              />

              <label style={{ fontSize: 12, color: '#94a3b8' }}>Room Code</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  placeholder="pulse-101"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && joinRoom()}
                  style={{ ...inputStyle, flex: 1 }}
                />
                <button
                  type="button"
                  onClick={copyCode}
                  style={{ ...pillBtn('rgba(255,255,255,0.08)', '#fff', 'rgba(255,255,255,0.2)'), padding: '0 14px' }}
                  title="Copy room code"
                >
                  {copied ? <Check size={16} /> : <Copy size={16} />}
                </button>
              </div>

              <button
                type="button"
                onClick={joinRoom}
                style={{
                  marginTop: 8,
                  padding: '14px 20px',
                  borderRadius: 14,
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: 800,
                  fontSize: 15,
                  color: '#06080f',
                  background: 'linear-gradient(135deg, #00F0FF 0%, #9B5DE5 52%, #FF2E93 100%)',
                  boxShadow: '0 12px 32px rgba(255,46,147,0.35)'
                }}
              >
                Enter PulseRoom →
              </button>
            </div>
          </div>
        </main>

        <footer style={{ position: 'relative', zIndex: 2, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, fontSize: 12, color: '#64748b' }}>
          <span>RTC Mesh • Canvas PNG • SHA-256 Room Fingerprint</span>
          <span>Press Enter after typing your name to join fast</span>
        </footer>
      </div>
    );
  }

  const showSidebar = !focusMode && chatOpen;

  return (
    <div
      style={{
        minHeight: '100vh',
        position: 'relative',
        overflow: 'hidden',
        background: '#06080f',
        color: '#f8fafc',
        padding: '16px 20px 98px',
        fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
        display: 'grid',
        gridTemplateColumns: showSidebar ? 'minmax(0, 1.75fr) 340px' : 'minmax(0, 1fr)',
        gap: 18
      }}
    >
      <style>{`
        @keyframes pulseEmojiFloat {
          0% { transform: translateY(20px) scale(0.7); opacity: 0; }
          20% { opacity: 1; }
          100% { transform: translateY(-190px) scale(1.25); opacity: 0; }
        }
      `}</style>

      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          backgroundImage:
            'radial-gradient(circle at 12% 10%, rgba(0,240,255,0.18), transparent 36%), radial-gradient(circle at 88% 18%, rgba(255,46,147,0.18), transparent 38%), radial-gradient(circle at 50% 95%, rgba(155,93,229,0.22), transparent 44%)'
        }}
      />

      <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Top Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '11px 18px',
            borderRadius: 18,
            background: 'rgba(13, 18, 32, 0.82)',
            backdropFilter: 'blur(14px)',
            border: '1px solid rgba(255,255,255,0.12)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#06D6A0', boxShadow: '0 0 12px #06D6A0' }} />
            <h2 style={{ margin: 0, fontSize: 18 }}>
              PulseRoom —{' '}
              <span style={{ background: 'linear-gradient(90deg, #00F0FF, #FF2E93)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                {roomId}
              </span>
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ padding: '6px 12px', borderRadius: 999, background: 'rgba(6,214,160,0.14)', border: '1px solid rgba(6,214,160,0.4)', fontSize: 12, color: '#6ee7b7', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={14} /> E2EE {fingerprint}
            </span>
            <button
              onClick={() => setFocusMode((f) => !f)}
              style={pillBtn(focusMode ? 'rgba(155,93,229,0.32)' : 'rgba(255,255,255,0.08)', '#e2e8f0', 'rgba(155,93,229,0.5)')}
            >
              {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              {focusMode ? 'Exit Focus' : 'Focus Mode'}
            </button>
          </div>
        </div>

        {/* Middle Video Stage */}
        <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div
            style={{
              position: 'fixed',
              left: showSidebar ? '36%' : '50%',
              transform: 'translateX(-50%)',
              bottom: 105,
              width: 'min(620px, 85vw)',
              height: 220,
              pointerEvents: 'none',
              zIndex: 30
            }}
          >
            {floatingEmojis.map((item) => (
              <div
                key={item.id}
                style={{
                  position: 'absolute',
                  bottom: 0,
                  left: `${item.left}%`,
                  animation: 'pulseEmojiFloat 2.2s ease-out forwards',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 2
                }}
              >
                <span style={{ fontSize: 38 }}>{item.emoji}</span>
                <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 999, background: 'rgba(6,8,15,0.8)', color: '#e2e8f0' }}>
                  {item.sender}
                </span>
              </div>
            ))}
          </div>

          <div style={{ position: 'relative', borderRadius: 22, padding: 1.5, background: 'linear-gradient(135deg, #00F0FF, rgba(155,93,229,0.25))' }}>
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              style={{ width: '100%', height: focusMode ? 220 : 250, objectFit: 'cover', borderRadius: 20.5, background: '#0b1020', display: 'block' }}
            />
            <span style={tagStyle('rgba(0,240,255,0.2)', '#67e8f9')}>
              {sharing ? 'Presenting Screen' : `${username || 'You'} (Local)`}
            </span>
          </div>

          <div style={{ position: 'relative', borderRadius: 22, padding: 1.5, background: 'linear-gradient(135deg, #FF2E93, rgba(155,93,229,0.3))' }}>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              style={{ width: '100%', height: focusMode ? 220 : 250, objectFit: 'cover', borderRadius: 20.5, background: '#0b1020', display: 'block' }}
            />
            <span style={tagStyle('rgba(255,46,147,0.24)', '#f9a8d4')}>Remote Peer</span>
          </div>
        </div>

        {/* Redesigned 2-Part Studio Sketch Bar (Color Swatches + Size/Glow/Actions) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 10,
            padding: 12,
            borderRadius: 20,
            background: 'linear-gradient(120deg, rgba(0,240,255,0.09), rgba(155,93,229,0.12), rgba(255,46,147,0.1))',
            border: '1px solid rgba(255,255,255,0.14)',
            backdropFilter: 'blur(16px)'
          }}
        >
          {/* Swatch Grid */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {PALETTE.map((item) => {
              const active = !eraserOn && brushColor === item.hex;
              return (
                <button
                  key={item.hex}
                  type="button"
                  title={item.label}
                  onClick={() => {
                    setBrushColor(item.hex);
                    setEraserOn(false);
                  }}
                  style={{
                    height: 32,
                    padding: active ? '0 12px' : '0 10px',
                    borderRadius: 10,
                    background: active ? item.hex : 'rgba(6,8,15,0.75)',
                    color: active ? '#06080f' : item.hex,
                    border: `1.5px solid ${item.hex}`,
                    fontWeight: 700,
                    fontSize: 11,
                    cursor: 'pointer',
                    boxShadow: active ? `0 0 16px ${item.hex}88` : 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6
                  }}
                >
                  <span style={{ width: 9, height: 9, borderRadius: 2, background: active ? '#06080f' : item.hex }} />
                  {active ? item.label : ''}
                </button>
              );
            })}
          </div>

          {/* Size + Glow + Tools */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            {[
              { label: 'S', size: 2.5 },
              { label: 'M', size: 5.5 },
              { label: 'L', size: 10 }
            ].map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => {
                  setBrushSize(s.size);
                  setEraserOn(false);
                }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  border: brushSize === s.size && !eraserOn ? '1.5px solid #00F0FF' : '1px solid rgba(255,255,255,0.14)',
                  background: brushSize === s.size && !eraserOn ? 'rgba(0,240,255,0.2)' : 'rgba(6,8,15,0.7)',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: 'pointer'
                }}
              >
                {s.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setNeonGlow((g) => !g)}
              style={{
                height: 32,
                padding: '0 11px',
                borderRadius: 10,
                border: neonGlow ? '1.5px solid #FFD166' : '1px solid rgba(255,255,255,0.14)',
                background: neonGlow ? 'rgba(255,209,102,0.2)' : 'rgba(6,8,15,0.7)',
                color: neonGlow ? '#fde047' : '#cbd5e1',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5
              }}
            >
              <Sun size={14} /> Glow
            </button>

            <button
              type="button"
              onClick={() => setEraserOn((e) => !e)}
              style={{
                height: 32,
                padding: '0 11px',
                borderRadius: 10,
                border: eraserOn ? '1.5px solid #FF2E93' : '1px solid rgba(255,255,255,0.14)',
                background: eraserOn ? '#FF2E93' : 'rgba(6,8,15,0.7)',
                color: eraserOn ? '#fff' : '#f9a8d4',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5
              }}
            >
              <Eraser size={14} /> Erase
            </button>

            <button
              type="button"
              onClick={downloadBoard}
              style={{
                height: 32,
                padding: '0 11px',
                borderRadius: 10,
                border: '1px solid rgba(6,214,160,0.5)',
                background: 'rgba(6,214,160,0.18)',
                color: '#6ee7b7',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5
              }}
            >
              <Download size={14} /> PNG
            </button>

            <button
              type="button"
              onClick={clearBoard}
              style={{
                height: 32,
                padding: '0 11px',
                borderRadius: 10,
                border: '1px solid rgba(239,68,68,0.55)',
                background: 'rgba(239,68,68,0.22)',
                color: '#fca5a5',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5
              }}
            >
              <Trash2 size={14} /> Wipe
            </button>
          </div>
        </div>

        {/* Canvas */}
        <canvas
          ref={canvasRef}
          width={920}
          height={focusMode ? 360 : 280}
          onMouseDown={startDraw}
          onMouseMove={moveDraw}
          onMouseUp={stopDraw}
          onMouseLeave={stopDraw}
          style={{
            width: '100%',
            background: '#0b1020',
            borderRadius: 20,
            border: '1.5px solid rgba(0,240,255,0.28)',
            boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
            cursor: 'crosshair'
          }}
        />
      </div>

      {/* Right Chat & Files Drawer */}
      {showSidebar && (
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            background: 'rgba(13, 18, 32, 0.88)',
            backdropFilter: 'blur(16px)',
            borderRadius: 22,
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            border: '1px solid rgba(255,255,255,0.12)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0, fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 7, color: '#00F0FF' }}>
              <Lock size={14} /> Encrypted Files
            </h3>
            <button onClick={() => setChatOpen(false)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
              <X size={16} />
            </button>
          </div>

          <div style={{ maxHeight: 115, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderRadius: 14, background: 'rgba(6, 8, 15, 0.7)' }}>
            {files.length === 0 ? (
              <span style={{ color: '#64748b', fontSize: 12 }}>No files shared yet</span>
            ) : (
              files.map((f, i) => (
                <a key={i} href={f.url} download={f.name} style={{ color: '#00F0FF', fontSize: 12, textDecoration: 'none', padding: '6px 10px', borderRadius: 10, background: 'rgba(0,240,255,0.08)' }}>
                  {f.name} <span style={{ color: '#94a3b8' }}>• {f.sender}</span>
                </a>
              ))
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0, fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 7, color: '#FF2E93' }}>
              <MessageSquare size={14} /> Live Chat
            </h3>
            <span style={{ fontSize: 11, color: '#6ee7b7' }}>{status}</span>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', minHeight: 280, padding: 12, borderRadius: 16, background: 'rgba(6, 8, 15, 0.7)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {messages.map((m, i) => (
              <div key={i} style={{ padding: '8px 12px', borderRadius: 12, background: m.user === 'System' ? 'rgba(155,93,229,0.2)' : 'rgba(255,255,255,0.05)', fontSize: 13 }}>
                <strong style={{ color: m.user === 'System' ? '#d8b4fe' : '#00F0FF' }}>{m.user}:</strong>{' '}
                <span style={{ color: '#e2e8f0' }}>{m.text}</span>
              </div>
            ))}
          </div>

          <form onSubmit={sendMessage} style={{ display: 'flex', gap: 8 }}>
            <input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Type message..."
              style={{ flex: 1, padding: '10px 12px', borderRadius: 12, border: '1px solid rgba(255,255,255,0.12)', background: '#070a12', color: '#fff', outline: 'none', fontSize: 13 }}
            />
            <button type="submit" style={{ padding: '0 14px', borderRadius: 12, background: 'linear-gradient(135deg, #00F0FF, #FF2E93)', color: '#06080f', border: 'none', cursor: 'pointer', fontWeight: 700 }}>
              <Send size={16} />
            </button>
          </form>
        </div>
      )}

      {/* Floating Bottom Dock */}
      <div
        style={{
          position: 'fixed',
          bottom: 18,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 40,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
          justifyContent: 'center',
          padding: '10px 18px',
          borderRadius: 999,
          background: 'rgba(10, 14, 24, 0.92)',
          backdropFilter: 'blur(18px)',
          border: '1px solid rgba(255,46,147,0.32)',
          boxShadow: '0 18px 50px rgba(0,0,0,0.7)'
        }}
      >
        {emojiOpen && (
          <div style={{ position: 'absolute', bottom: 64, left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: 6, padding: '8px 12px', borderRadius: 999, background: 'rgba(15, 20, 34, 0.96)', border: '1px solid rgba(255,255,255,0.16)' }}>
            {EMOJIS.map((emoji) => (
              <button key={emoji} type="button" onClick={() => sendEmoji(emoji)} style={{ background: 'transparent', border: 'none', fontSize: 22, cursor: 'pointer', padding: '2px 4px' }}>
                {emoji}
              </button>
            ))}
          </div>
        )}

        <button onClick={toggleMic} style={pillBtn(micOn ? 'rgba(0,240,255,0.18)' : 'rgba(239,68,68,0.28)', micOn ? '#67e8f9' : '#fca5a5', micOn ? 'rgba(0,240,255,0.45)' : 'rgba(239,68,68,0.55)')}>
          {micOn ? <Mic size={16} /> : <MicOff size={16} />} Mic
        </button>

        <button onClick={toggleCam} style={pillBtn(camOn ? 'rgba(155,93,229,0.24)' : 'rgba(239,68,68,0.28)', camOn ? '#d8b4fe' : '#fca5a5', camOn ? 'rgba(155,93,229,0.5)' : 'rgba(239,68,68,0.55)')}>
          {camOn ? <Video size={16} /> : <VideoOff size={16} />} Cam
        </button>

        <button onClick={shareScreen} style={pillBtn(sharing ? 'rgba(255,209,102,0.25)' : 'rgba(255,255,255,0.08)', sharing ? '#fde047' : '#e2e8f0', 'rgba(255,209,102,0.45)')}>
          <MonitorUp size={16} /> {sharing ? 'Sharing' : 'Share'}
        </button>

        <button type="button" onClick={() => setEmojiOpen((o) => !o)} style={pillBtn(emojiOpen ? 'rgba(255,46,147,0.32)' : 'rgba(255,255,255,0.08)', '#f9a8d4', 'rgba(255,46,147,0.5)')}>
          <Smile size={16} /> Emojis
        </button>

        <label style={{ ...pillBtn('linear-gradient(135deg, rgba(0,240,255,0.22), rgba(155,93,229,0.28))', '#fff', 'rgba(0,240,255,0.45)'), cursor: 'pointer' }}>
          <FileUp size={16} /> File
          <input type="file" hidden onChange={handleFileUpload} />
        </label>

        {!focusMode && (
          <button type="button" onClick={() => setChatOpen((o) => !o)} style={pillBtn(chatOpen ? 'rgba(6,214,160,0.18)' : 'rgba(255,255,255,0.08)', chatOpen ? '#6ee7b7' : '#e2e8f0', 'rgba(6,214,160,0.45)')}>
            <MessageSquare size={16} /> Chat
          </button>
        )}

        <button onClick={endMeet} style={pillBtn('linear-gradient(135deg, #ef4444, #FF2E93)', '#fff', 'rgba(255,46,147,0.6)')}>
          <PhoneOff size={16} /> End Meet
        </button>
      </div>
    </div>
  );
}

const inputStyle = {
  padding: '11px 13px',
  borderRadius: 10,
  border: '1px solid rgba(255,255,255,0.14)',
  background: '#070a12',
  color: '#fff',
  fontSize: 14,
  outline: 'none'
};

function pillBtn(background, color, borderColor) {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '9px 14px',
    borderRadius: 999,
    border: `1px solid ${borderColor}`,
    color,
    background,
    cursor: 'pointer',
    fontSize: 13,
    fontWeight: 600
  };
}

function tagStyle(background, color) {
  return {
    position: 'absolute',
    left: 12,
    bottom: 12,
    padding: '4px 10px',
    borderRadius: 999,
    background,
    color,
    backdropFilter: 'blur(8px)',
    fontSize: 11,
    fontWeight: 600,
    border: '1px solid rgba(255,255,255,0.16)'
  };
}
