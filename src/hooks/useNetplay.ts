import { useCallback, useEffect, useRef, useState } from 'react';
import type { ControllerState, MultiplayerRoomState, SyncedSavePacket } from '../emulator/types';

export interface RemoteStreamFrame {
  dataUrl: string;
  gameTitle: string;
  serial: string;
  ts: number;
}

interface UseNetplayOptions {
  onRemoteInput: (port: 1 | 2, input: ControllerState) => void;
  onRemoteSnapshot: (gameId: string, frame: number, stateData: Record<string, unknown>) => void;
  onRemoteSaveReceived: (packet: SyncedSavePacket) => void;
}

export function useNetplay({
  onRemoteInput,
  onRemoteSnapshot,
  onRemoteSaveReceived,
}: UseNetplayOptions) {
  const wsRef = useRef<WebSocket | null>(null);
  const callbacksRef = useRef({ onRemoteInput, onRemoteSnapshot, onRemoteSaveReceived });
  callbacksRef.current = { onRemoteInput, onRemoteSnapshot, onRemoteSaveReceived };

  const [connected, setConnected] = useState(false);
  const [clientId, setClientId] = useState<string | null>(null);
  const [room, setRoom] = useState<MultiplayerRoomState | null>(null);
  const [myPort, setMyPort] = useState<1 | 2 | 0>(1);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [remoteStream, setRemoteStream] = useState<RemoteStreamFrame | null>(null);

  useEffect(() => {
    let closedByUnmount = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        setRoomError(null);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
          }
        }, 3000);
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(msg.type || '');
        if (type === 'session:welcome') {
          setClientId(String(msg.clientId || ''));
        } else if (type === 'pong') {
          const ts = Number(msg.ts || 0);
          if (ts > 0) setRttMs(Math.max(1, Math.round(performance.now() - ts)));
        } else if (type === 'room:joined') {
          const nextRoom = msg.room as MultiplayerRoomState;
          setRoom(nextRoom);
          setMyPort((msg.yourPort as 1 | 2 | 0) ?? 1);
          setRoomError(null);
        } else if (type === 'room:state') {
          const nextRoom = msg.room as MultiplayerRoomState;
          setRoom(nextRoom);
          const me = nextRoom.players.find((p) => p.clientId === wsRef.current?.url || p.port !== undefined);
          void me;
        } else if (type === 'room:left') {
          setRoom(null);
          setMyPort(1);
          setRemoteStream(null);
        } else if (type === 'room:error') {
          setRoomError(String(msg.message || 'Gagal terhubung ke room.'));
        } else if (type === 'input:remote') {
          const port = msg.port === 2 ? 2 : 1;
          callbacksRef.current.onRemoteInput(port, {
            mask: Number(msg.mask || 0),
            lx: Number(msg.lx || 0),
            ly: Number(msg.ly || 0),
            rx: 0,
            ry: 0,
          });
        } else if (type === 'stream:frame') {
          const dataUrl = typeof msg.dataUrl === 'string' ? msg.dataUrl : '';
          if (dataUrl.startsWith('data:image/jpeg;base64,')) {
            setRemoteStream({
              dataUrl,
              gameTitle: String(msg.gameTitle || 'Imported PS1 Disc'),
              serial: String(msg.serial || ''),
              ts: Number(msg.ts || Date.now()),
            });
          }
        } else if (type === 'sync:snapshot') {
          callbacksRef.current.onRemoteSnapshot(
            String(msg.gameId || ''),
            Number(msg.frame || 0),
            (msg.stateData as Record<string, unknown>) || {},
          );
        } else if (type === 'sync:memcard_received') {
          if (msg.room) setRoom(msg.room as MultiplayerRoomState);
          if (msg.packet) callbacksRef.current.onRemoteSaveReceived(msg.packet as SyncedSavePacket);
        } else if (type === 'chat:message') {
          const chatMsg = msg.message as MultiplayerRoomState['chat'][number];
          setRoom((prev) => {
            if (!prev) return prev;
            if (prev.chat.some((m) => m.id === chatMsg.id)) return prev;
            return { ...prev, chat: [...prev.chat.slice(-49), chatMsg] };
          });
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (pingTimer !== null) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!closedByUnmount) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      closedByUnmount = true;
      if (pingTimer !== null) clearInterval(pingTimer);
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  // Keep myPort synchronized whenever room.players changes
  useEffect(() => {
    if (!room || !clientId) return;
    const seat = room.players.find((p) => p.clientId === clientId);
    if (seat) setMyPort(seat.port);
  }, [room, clientId]);

  const send = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const createRoom = useCallback(
    (
      name: string,
      gameId: string,
      displayName: string,
      uid: string,
      isPublic = true,
      customGameTitle?: string,
      customGameSerial?: string,
    ) => {
      setRoomError(null);
      setRemoteStream(null);
      send({
        type: 'room:create',
        name,
        gameId,
        displayName,
        uid,
        isPublic,
        customGameTitle,
        customGameSerial,
      });
    },
    [send],
  );

  const joinRoom = useCallback(
    (code: string, displayName: string, uid: string) => {
      setRoomError(null);
      setRemoteStream(null);
      send({ type: 'room:join', code, displayName, uid });
    },
    [send],
  );

  const leaveRoom = useCallback(() => {
    send({ type: 'room:leave' });
    setRoom(null);
    setMyPort(1);
    setRemoteStream(null);
  }, [send]);

  const selectRoomGame = useCallback(
    (gameId: string, customGameTitle?: string, customGameSerial?: string) => {
      if (gameId !== 'custom-psx') {
        setRemoteStream(null);
      }
      send({ type: 'room:select_game', gameId, customGameTitle, customGameSerial });
    },
    [send],
  );

  const sendStreamFrame = useCallback(
    (dataUrl: string, gameTitle: string, serial: string) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 262_144) return;
      ws.send(JSON.stringify({ type: 'stream:frame', dataUrl, gameTitle, serial }));
    },
    [],
  );

  const swapPlayerPort = useCallback(
    (targetClientId: string, port: 1 | 2 | 0) => {
      send({ type: 'room:swap_port', targetClientId, port });
    },
    [send],
  );

  const sendInputFrame = useCallback(
    (input: ControllerState, frame: number) => {
      send({
        type: 'input:frame',
        mask: input.mask,
        lx: input.lx,
        ly: input.ly,
        frame,
      });
    },
    [send],
  );

  const sendStateSnapshot = useCallback(
    (gameId: string, frame: number, stateData: Record<string, unknown>) => {
      send({ type: 'sync:snapshot', gameId, frame, stateData });
    },
    [send],
  );

  const pushSaveToRoom = useCallback(
    (gameId: string, gameTitle: string, serial: string, stateData: Record<string, unknown>, mcrBlockBase64?: string) => {
      send({
        type: 'sync:memcard',
        gameId,
        gameTitle,
        serial,
        stateData,
        mcrBlockBase64,
      });
    },
    [send],
  );

  const sendChat = useCallback(
    (text: string) => {
      send({ type: 'chat:send', text });
    },
    [send],
  );

  const isHost = Boolean(room && clientId && room.hostClientId === clientId);
  const hasTwoPlayers = Boolean(
    room && room.players.some((p) => p.port === 1) && room.players.some((p) => p.port === 2),
  );

  return {
    connected,
    clientId,
    room,
    myPort,
    isHost,
    hasTwoPlayers,
    rttMs,
    roomError,
    remoteStream,
    createRoom,
    joinRoom,
    leaveRoom,
    selectRoomGame,
    swapPlayerPort,
    sendInputFrame,
    sendStreamFrame,
    sendStateSnapshot,
    pushSaveToRoom,
    sendChat,
  };
}
