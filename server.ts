import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const distPath = path.resolve(__dirname, 'dist');
const runningUnderTsx =
  process.env.npm_lifecycle_event === 'dev' ||
  process.execArgv.some((arg) => arg.includes('tsx'));
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start' ||
  (!runningUnderTsx && fs.existsSync(path.join(distPath, 'index.html')));

interface PlayerSeat {
  clientId: string;
  uid: string;
  displayName: string;
  port: 1 | 2 | 0; // 1 = Controller Port 1, 2 = Controller Port 2, 0 = Spectator
  ready: boolean;
  joinedAt: number;
}

interface SyncedSavePacket {
  id: string;
  senderName: string;
  gameId: string;
  gameTitle: string;
  serial: string;
  mcrBlockBase64?: string;
  stateData: Record<string, unknown>;
  timestamp: number;
}

interface ChatMessage {
  id: string;
  senderName: string;
  port: 1 | 2 | 0;
  text: string;
  timestamp: number;
}

interface MultiplayerRoom {
  code: string;
  name: string;
  gameId: string;
  isPublic: boolean;
  hostClientId: string;
  players: Map<string, PlayerSeat>;
  syncedSave: SyncedSavePacket | null;
  chat: ChatMessage[];
  createdAt: number;
}

interface ClientSession {
  clientId: string;
  ws: WebSocket;
  roomCode: string | null;
  uid: string;
  displayName: string;
}

const rooms = new Map<string, MultiplayerRoom>();
const clients = new Map<string, ClientSession>();

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'PSX-';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function serializeRoom(room: MultiplayerRoom) {
  return {
    code: room.code,
    name: room.name,
    gameId: room.gameId,
    isPublic: room.isPublic,
    hostClientId: room.hostClientId,
    players: Array.from(room.players.values()),
    syncedSave: room.syncedSave,
    chat: room.chat,
    createdAt: room.createdAt,
  };
}

function broadcastToRoom(room: MultiplayerRoom, payload: unknown, excludeClientId?: string) {
  const raw = JSON.stringify(payload);
  for (const [cid] of room.players) {
    if (excludeClientId && cid === excludeClientId) continue;
    const session = clients.get(cid);
    if (session && session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(raw);
    }
  }
}

function sendToClient(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function assignAvailablePort(room: MultiplayerRoom): 1 | 2 | 0 {
  let hasPort1 = false;
  let hasPort2 = false;
  for (const p of room.players.values()) {
    if (p.port === 1) hasPort1 = true;
    if (p.port === 2) hasPort2 = true;
  }
  if (!hasPort1) return 1;
  if (!hasPort2) return 2;
  return 0;
}

function removeClientFromRoom(session: ClientSession) {
  if (!session.roomCode) return;
  const room = rooms.get(session.roomCode);
  session.roomCode = null;
  if (!room) return;

  room.players.delete(session.clientId);
  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }

  // Reassign host if host disconnected
  if (room.hostClientId === session.clientId) {
    const nextSeat = Array.from(room.players.values())[0];
    if (nextSeat) {
      room.hostClientId = nextSeat.clientId;
      nextSeat.port = 1;
    }
  }

  broadcastToRoom(room, {
    type: 'room:state',
    room: serializeRoom(room),
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size, connectedClients: clients.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const publicRooms = Array.from(rooms.values())
      .filter((r) => r.isPublic)
      .map((r) => ({
        code: r.code,
        name: r.name,
        gameId: r.gameId,
        playerCount: r.players.size,
        portsOccupied: Array.from(r.players.values())
          .filter((p) => p.port === 1 || p.port === 2)
          .map((p) => ({ port: p.port, displayName: p.displayName })),
        createdAt: r.createdAt,
      }))
      .sort((a, b) => b.createdAt - a.createdAt);

    res.json({ rooms: publicRooms });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws) => {
    const clientId = 'cli_' + Math.random().toString(36).slice(2, 10);
    const session: ClientSession = {
      clientId,
      ws,
      roomCode: null,
      uid: clientId,
      displayName: 'Player',
    };
    clients.set(clientId, session);

    sendToClient(ws, { type: 'session:welcome', clientId });

    ws.on('message', (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(data.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'ping') {
        sendToClient(ws, { type: 'pong', ts: msg.ts });
        return;
      }

      if (type === 'room:create') {
        removeClientFromRoom(session);
        const roomName = sanitizeText(msg.name, 48) || 'PSX Netplay Arena';
        const gameId = sanitizeText(msg.gameId, 32) || 'ridge-apex';
        const displayName = sanitizeText(msg.displayName, 40) || 'Player 1';
        const uid = sanitizeText(msg.uid, 128) || clientId;
        const isPublic = typeof msg.isPublic === 'boolean' ? msg.isPublic : true;

        session.displayName = displayName;
        session.uid = uid;

        const code = generateRoomCode();
        const room: MultiplayerRoom = {
          code,
          name: roomName,
          gameId,
          isPublic,
          hostClientId: clientId,
          players: new Map(),
          syncedSave: null,
          chat: [],
          createdAt: Date.now(),
        };

        room.players.set(clientId, {
          clientId,
          uid,
          displayName,
          port: 1,
          ready: true,
          joinedAt: Date.now(),
        });

        rooms.set(code, room);
        session.roomCode = code;

        sendToClient(ws, {
          type: 'room:joined',
          yourClientId: clientId,
          yourPort: 1,
          room: serializeRoom(room),
        });
        return;
      }

      if (type === 'room:join') {
        const rawCode = sanitizeText(msg.code, 16).toUpperCase();
        const room = rooms.get(rawCode);
        if (!room) {
          sendToClient(ws, { type: 'room:error', message: `Room ${rawCode} tidak ditemukan.` });
          return;
        }

        removeClientFromRoom(session);
        const displayName = sanitizeText(msg.displayName, 40) || 'Player 2';
        const uid = sanitizeText(msg.uid, 128) || clientId;
        session.displayName = displayName;
        session.uid = uid;

        const assignedPort = assignAvailablePort(room);
        room.players.set(clientId, {
          clientId,
          uid,
          displayName,
          port: assignedPort,
          ready: assignedPort !== 0,
          joinedAt: Date.now(),
        });
        session.roomCode = room.code;

        sendToClient(ws, {
          type: 'room:joined',
          yourClientId: clientId,
          yourPort: assignedPort,
          room: serializeRoom(room),
        });

        broadcastToRoom(
          room,
          {
            type: 'room:state',
            room: serializeRoom(room),
          },
          clientId,
        );
        return;
      }

      if (type === 'room:leave') {
        removeClientFromRoom(session);
        sendToClient(ws, { type: 'room:left' });
        return;
      }

      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room) return;
      const seat = room.players.get(clientId);
      if (!seat) return;

      if (type === 'room:select_game') {
        if (room.hostClientId !== clientId) return;
        const gameId = sanitizeText(msg.gameId, 32);
        if (!gameId) return;
        room.gameId = gameId;
        broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'room:swap_port') {
        if (room.hostClientId !== clientId) return;
        const targetClientId = sanitizeText(msg.targetClientId, 64);
        const targetSeat = room.players.get(targetClientId);
        if (!targetSeat) return;
        const requestedPort = msg.port === 1 ? 1 : msg.port === 2 ? 2 : 0;
        if (requestedPort !== 0) {
          for (const p of room.players.values()) {
            if (p.port === requestedPort) {
              p.port = targetSeat.port;
              break;
            }
          }
        }
        targetSeat.port = requestedPort;
        broadcastToRoom(room, { type: 'room:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'input:frame') {
        if (seat.port !== 1 && seat.port !== 2) return;
        const mask = typeof msg.mask === 'number' ? msg.mask | 0 : 0;
        const lx = typeof msg.lx === 'number' ? Math.max(-1, Math.min(1, msg.lx)) : 0;
        const ly = typeof msg.ly === 'number' ? Math.max(-1, Math.min(1, msg.ly)) : 0;
        const frame = typeof msg.frame === 'number' ? msg.frame | 0 : 0;

        broadcastToRoom(
          room,
          {
            type: 'input:remote',
            port: seat.port,
            mask,
            lx,
            ly,
            frame,
          },
          clientId,
        );
        return;
      }

      if (type === 'sync:snapshot') {
        if (room.hostClientId !== clientId) return;
        broadcastToRoom(
          room,
          {
            type: 'sync:snapshot',
            gameId: sanitizeText(msg.gameId, 32),
            frame: typeof msg.frame === 'number' ? msg.frame : 0,
            stateData: typeof msg.stateData === 'object' && msg.stateData !== null ? msg.stateData : {},
          },
          clientId,
        );
        return;
      }

      if (type === 'sync:memcard') {
        const gameId = sanitizeText(msg.gameId, 64);
        const gameTitle = sanitizeText(msg.gameTitle, 100);
        const serial = sanitizeText(msg.serial, 32);
        const mcrBlockBase64 = typeof msg.mcrBlockBase64 === 'string' ? msg.mcrBlockBase64.slice(0, 16000) : undefined;
        const stateData = typeof msg.stateData === 'object' && msg.stateData !== null
          ? (msg.stateData as Record<string, unknown>)
          : {};

        const packet: SyncedSavePacket = {
          id: 'sync_' + Date.now().toString(36),
          senderName: seat.displayName,
          gameId,
          gameTitle,
          serial,
          mcrBlockBase64,
          stateData,
          timestamp: Date.now(),
        };

        room.syncedSave = packet;
        broadcastToRoom(room, {
          type: 'sync:memcard_received',
          packet,
          room: serializeRoom(room),
        });
        return;
      }

      if (type === 'chat:send') {
        const text = sanitizeText(msg.text, 240);
        if (!text) return;
        const chatMsg: ChatMessage = {
          id: 'msg_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          senderName: seat.displayName,
          port: seat.port,
          text,
          timestamp: Date.now(),
        };
        room.chat.push(chatMsg);
        if (room.chat.length > 50) room.chat.shift();

        broadcastToRoom(room, {
          type: 'chat:message',
          message: chatMsg,
        });
      }
    });

    ws.on('close', () => {
      removeClientFromRoom(session);
      clients.delete(clientId);
    });
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const hasDistBuild = fs.existsSync(path.join(distPath, 'index.html'));

  if (!IS_PROD || !hasDistBuild) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PSX CloudStation server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
