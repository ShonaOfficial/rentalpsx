import React, { useCallback, useEffect, useState } from 'react';
import { BUILTIN_GAMES } from '../emulator/psxGamesEngine';
import type {
  GameDefinition,
  MultiplayerRoomState,
  SharedRoomSave,
  SyncedSavePacket,
} from '../emulator/types';
import type { LeaderboardRecord } from '../services/cloudSyncService';
import {
  ArrowLeftRight,
  Copy,
  Download,
  LogOut,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Trophy,
  Users,
} from 'lucide-react';

interface PublicRoomSummary {
  code: string;
  name: string;
  gameId: string;
  customGameTitle?: string;
  customGameSerial?: string;
  playerCount: number;
  portsOccupied: Array<{ port: 1 | 2; displayName: string }>;
  createdAt: number;
}

interface MultiplayerHubProps {
  wsConnected: boolean;
  rttMs: number | null;
  room: MultiplayerRoomState | null;
  myPort: 1 | 2 | 0;
  isHost: boolean;
  roomError: string | null;
  playerDisplayName: string;
  isSignedIn: boolean;
  sharedSaves: SharedRoomSave[];
  leaderboard: LeaderboardRecord[];
  incomingSyncPacket: SyncedSavePacket | null;
  activeImportedGame: { title: string; serial: string } | null;
  onCreateRoom: (
    name: string,
    gameId: string,
    isPublic: boolean,
    customGameTitle?: string,
    customGameSerial?: string,
  ) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onSelectRoomGame: (
    gameId: GameDefinition['id'],
    customGameTitle?: string,
    customGameSerial?: string,
  ) => void;
  onSwapPort: (clientId: string, port: 1 | 2 | 0) => void;
  onPushSaveToRoom: () => void;
  onApplySyncedSave: (packet: SyncedSavePacket) => void;
  onApplySharedCloudSave: (save: SharedRoomSave) => void;
  onSendChat: (text: string) => void;
  onGoToConsole: () => void;
}

export const MultiplayerHub: React.FC<MultiplayerHubProps> = ({
  wsConnected,
  rttMs,
  room,
  myPort,
  isHost,
  roomError,
  playerDisplayName,
  isSignedIn,
  sharedSaves,
  leaderboard,
  incomingSyncPacket,
  activeImportedGame,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onSelectRoomGame,
  onSwapPort,
  onPushSaveToRoom,
  onApplySyncedSave,
  onApplySharedCloudSave,
  onSendChat,
  onGoToConsole,
}) => {
  const [newRoomName, setNewRoomName] = useState(`${playerDisplayName} Arena`);
  const [selectedGameId, setSelectedGameId] = useState<GameDefinition['id']>(
    activeImportedGame ? 'custom-psx' : 'ridge-apex',
  );
  const [joinCode, setJoinCode] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (activeImportedGame) {
      setSelectedGameId('custom-psx');
    } else if (selectedGameId === 'custom-psx') {
      setSelectedGameId('ridge-apex');
    }
  }, [activeImportedGame, selectedGameId]);

  const fetchPublicRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch('/api/rooms');
      if (res.ok) {
        const data = (await res.json()) as { rooms?: PublicRoomSummary[] };
        setPublicRooms(Array.isArray(data.rooms) ? data.rooms : []);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    void fetchPublicRooms();
  }, [fetchPublicRooms, room?.code]);

  const handleCopyCode = () => {
    if (!room) return;
    void navigator.clipboard?.writeText(room.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Active Room or Create/Join Controls */}
      {room ? (
        <section className="bg-[#161922] border border-white/10 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-lg font-display font-semibold text-white">{room.name}</h2>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-md transition-colors"
                >
                  <span>{room.code}</span>
                  <Copy className="w-3 h-3 text-slate-400" />
                </button>
                {copiedCode && <span className="text-xs text-emerald-400">Disalin</span>}
              </div>
              <div className="text-xs text-slate-400 mt-1 font-mono">
                Port Anda: {myPort === 0 ? 'Spectator' : `Controller Port ${myPort}`} · {rttMs ?? '--'} ms RTT
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onPushSaveToRoom}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Kirim Save Data ke Pemain</span>
              </button>
              <button
                type="button"
                onClick={onGoToConsole}
                className="px-4 py-2 text-xs font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Buka Layar Console
              </button>
              <button
                type="button"
                onClick={onLeaveRoom}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C202B] hover:bg-red-600 border border-white/10 text-slate-200 hover:text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Players & Controller Ports */}
            <div className="lg:col-span-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">Pemain & Port Controller</h3>
                {isHost && (
                  <select
                    value={room.gameId}
                    onChange={(e) => {
                      const nextId = e.target.value as GameDefinition['id'];
                      if (nextId === 'custom-psx' && activeImportedGame) {
                        onSelectRoomGame(nextId, activeImportedGame.title, activeImportedGame.serial);
                      } else {
                        onSelectRoomGame(nextId);
                      }
                    }}
                    className="bg-[#12151C] border border-white/10 text-xs text-white rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#4C6EF5] max-w-[260px]"
                  >
                    {activeImportedGame && (
                      <option value="custom-psx">
                        {activeImportedGame.title} ({activeImportedGame.serial})
                      </option>
                    )}
                    {!activeImportedGame && room.gameId === 'custom-psx' && (
                      <option value="custom-psx">
                        {room.customGameTitle || 'Imported PS1 Disc'} ({room.customGameSerial || 'DISC'})
                      </option>
                    )}
                    {BUILTIN_GAMES.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title} ({g.serial})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {room.gameId === 'custom-psx' && (
                <div className="bg-[#12151C] border border-[#4C6EF5]/30 rounded-lg px-3.5 py-2.5 text-xs text-slate-300 leading-relaxed">
                  Mode <span className="text-white font-medium">Live 2P Stream</span> aktif untuk{' '}
                  <span className="text-white font-mono">
                    {room.customGameTitle || activeImportedGame?.title || 'disc PS1 impor'}
                  </span>
                  : layar Host disiarkan otomatis ke Player 2, dan kontroler Player 2 langsung terhubung ke <span className="text-white font-mono">Port 2</span> emulator Host.
                </div>
              )}

              <div className="space-y-2.5">
                {room.players.map((p) => (
                  <div
                    key={p.clientId}
                    className="bg-[#12151C] border border-white/10 rounded-lg px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{p.displayName}</div>
                      <div className="text-xs font-mono text-slate-400">
                        {p.port === 1
                          ? 'Controller Port 1 (Host)'
                          : p.port === 2
                          ? 'Controller Port 2 (Player 2)'
                          : 'Spectator'}
                      </div>
                    </div>

                    {isHost && p.port !== 1 && (
                      <button
                        type="button"
                        onClick={() => onSwapPort(p.clientId, p.port === 2 ? 0 : 2)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>{p.port === 2 ? 'Jadikan Spectator' : 'Assign Port 2'}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Synced Save Receiver Banner */}
              {(incomingSyncPacket || room.syncedSave) && (
                <div className="bg-[#12151C] border border-emerald-500/40 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-emerald-400">
                      Paket Sinkronisasi Save Tersedia
                    </div>
                    <div className="text-xs text-slate-300 mt-0.5">
                      Dari {(incomingSyncPacket || room.syncedSave)!.senderName} ·{' '}
                      {(incomingSyncPacket || room.syncedSave)!.gameTitle}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplySyncedSave((incomingSyncPacket || room.syncedSave)!)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Terapkan Save</span>
                  </button>
                </div>
              )}
            </div>

            {/* Room Live Chat */}
            <div className="lg:col-span-6 flex flex-col bg-[#12151C] border border-white/10 rounded-lg p-4 h-72">
              <h3 className="text-xs font-semibold text-slate-300 pb-2 mb-2 border-b border-white/10">
                Obrolan Room Real-Time
              </h3>
              <div className="flex-1 overflow-y-auto space-y-2 text-xs pr-1">
                {room.chat.length === 0 ? (
                  <p className="text-slate-500">Belum ada pesan. Sapa rekan main Anda atau bagikan save state.</p>
                ) : (
                  room.chat.map((c) => (
                    <div key={c.id} className="leading-relaxed">
                      <span className="font-mono text-[#4C6EF5] mr-1.5">
                        [{c.port === 0 ? 'SPEC' : `P${c.port}`}]
                      </span>
                      <span className="font-semibold text-white mr-1.5">{c.senderName}:</span>
                      <span className="text-slate-300">{c.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!chatInput.trim()) return;
                  onSendChat(chatInput);
                  setChatInput('');
                }}
                className="mt-3 flex gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Tulis pesan ke room..."
                  maxLength={200}
                  className="flex-1 bg-[#161922] border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#4C6EF5]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] text-white rounded-lg transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create Room */}
          <section className="lg:col-span-5 bg-[#161922] border border-white/10 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Users className="w-4 h-4 text-[#4C6EF5]" />
                <h2 className="text-base font-semibold text-white">Buat Room Multiplayer</h2>
              </div>
              <span className="text-xs font-mono text-slate-400">
                {wsConnected ? 'WS Ready' : 'Offline'}
              </span>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Nama Room</label>
                <input
                  type="text"
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  maxLength={48}
                  className="w-full bg-[#12151C] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-[#4C6EF5]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Game Awal</label>
                <select
                  value={selectedGameId}
                  onChange={(e) => setSelectedGameId(e.target.value as GameDefinition['id'])}
                  className="w-full bg-[#12151C] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-[#4C6EF5]"
                >
                  {activeImportedGame && (
                    <option value="custom-psx">
                      {activeImportedGame.title} ({activeImportedGame.serial}) · Live 2P
                    </option>
                  )}
                  {BUILTIN_GAMES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title} · {g.genre}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={!wsConnected}
                onClick={() => {
                  if (selectedGameId === 'custom-psx' && activeImportedGame) {
                    onCreateRoom(
                      newRoomName,
                      'custom-psx',
                      true,
                      activeImportedGame.title,
                      activeImportedGame.serial,
                    );
                  } else {
                    onCreateRoom(newRoomName, selectedGameId, true);
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] disabled:opacity-50 text-white rounded-lg transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Room & Jadi Port 1</span>
              </button>
            </div>

            <div className="pt-4 border-t border-white/10 space-y-2.5">
              <label className="block text-xs text-slate-400">Gabung dengan Kode Room</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Contoh: PSX-7A2K"
                  maxLength={16}
                  className="flex-1 bg-[#12151C] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#4C6EF5]"
                />
                <button
                  type="button"
                  disabled={!wsConnected || !joinCode.trim()}
                  onClick={() => onJoinRoom(joinCode.trim())}
                  className="px-4 py-2 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Gabung
                </button>
              </div>
              {roomError && <p className="text-xs text-red-400">{roomError}</p>}
            </div>
          </section>

          {/* Live Public Rooms Directory */}
          <section className="lg:col-span-7 bg-[#161922] border border-white/10 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div>
                <h2 className="text-base font-semibold text-white">Room Aktif Publik</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Pilih room untuk langsung masuk sebagai Player 2 (Port 2) atau bagikan kode ke teman.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchPublicRooms()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
            </div>

            {publicRooms.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Belum ada room aktif saat ini. Buat room baru di panel sebelah kiri atau buka tab kedua untuk menguji multiplayer secara langsung.
              </div>
            ) : (
              <div className="divide-y divide-white/10">
                {publicRooms.map((r) => (
                  <div key={r.code} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{r.name}</div>
                      <div className="text-xs font-mono text-slate-400 mt-0.5 truncate">
                        {r.code} · {r.gameId === 'custom-psx' ? r.customGameTitle || 'Imported PS1 Disc' : r.gameId} · {r.playerCount} pemain
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJoinRoom(r.code)}
                      className="px-3.5 py-1.5 text-xs font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Masuk Room
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Cloud Synchronized Saves & Cross-Player Leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-[#161922] border border-white/10 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <div>
              <h2 className="text-base font-semibold text-white">Sinkronisasi Cloud Save Antar Pemain</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Save state dan blok Memory Card yang dibagikan pemain melalui Firestore.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400">{sharedSaves.length} paket</span>
          </div>

          {!isSignedIn ? (
            <p className="text-xs text-slate-400 py-6">
              Masuk dengan akun Google untuk melihat dan mengunduh save data yang disinkronkan antar pemain.
            </p>
          ) : sharedSaves.length === 0 ? (
            <p className="text-xs text-slate-400 py-6">
              Belum ada save bersama. Saat berada di dalam room, klik "Kirim Save Data ke Pemain" atau bagikan blok dari tab Memory Card.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {sharedSaves.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">
                      {s.gameTitle} <span className="text-xs font-mono text-slate-400">({s.serial})</span>
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5 font-mono">
                      Oleh {s.ownerName} · Room {s.roomCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplySharedCloudSave(s)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1C202B] hover:bg-[#3B5BDB] border border-white/10 text-slate-200 hover:text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Muat Save</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-[#161922] border border-white/10 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-white/10">
            <Trophy className="w-4 h-4 text-amber-400" />
            <h2 className="text-base font-semibold text-white">Papan Rekor Cloud</h2>
          </div>

          {!isSignedIn ? (
            <p className="text-xs text-slate-400 py-6">
              Masuk dengan Google untuk menyinkronkan rekor waktu putaran dan kemenangan Anda.
            </p>
          ) : leaderboard.length === 0 ? (
            <p className="text-xs text-slate-400 py-6">
              Belum ada rekor tersinkronisasi. Klik "Kirim Skor Cloud" setelah menyelesaikan pertandingan.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {leaderboard.map((entry) => (
                <div key={entry.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-white truncate">{entry.playerName}</div>
                    <div className="text-slate-400 font-mono truncate">
                      {entry.gameId} · {entry.metricLabel}
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-amber-400 shrink-0">
                    {entry.formattedValue}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
