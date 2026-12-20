import React, { useEffect, useRef, useState } from 'react';
import { getAiPhaseLabel, type AiPhase } from '../emulator/autoPlayAi';
import { BUILTIN_GAMES } from '../emulator/psxGamesEngine';
import type { DiscMetadata, GameDefinition, MultiplayerRoomState } from '../emulator/types';
import {
  Bot,
  Disc3,
  Download,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Save,
  Share2,
  ShieldAlert,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface ConsoleViewportProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  activeGame: GameDefinition;
  mountedDisc: DiscMetadata | null;
  isPaused: boolean;
  crtScanlines: boolean;
  widescreen: boolean;
  muted: boolean;
  showVirtualPad: boolean;
  fps: number;
  room: MultiplayerRoomState | null;
  myPort: 1 | 2 | 0;
  wsConnected: boolean;
  rttMs: number | null;
  isSignedIn: boolean;
  statusBanner: string | null;
  activeCheatCount: number;
  gameSharkActive: boolean;
  aiAutoPlay: boolean;
  aiPhase: AiPhase;
  renderController?: (fullscreenMode: boolean) => React.ReactNode;
  onTogglePause: () => void;
  onResetConsole: () => void;
  onToggleCrt: () => void;
  onToggleWidescreen: () => void;
  onToggleMute: () => void;
  onToggleVirtualPad: () => void;
  onToggleAiAutoPlay: () => void;
  onOpenGameShark: () => void;
  onSelectBuiltinGame: (gameId: GameDefinition['id']) => void;
  onUploadDiscFile: (file: File) => void;
  onQuickSaveCloud: () => void;
  onQuickLoadCloud: () => void;
  onSyncSaveToRoom: () => void;
  onSubmitLeaderboard: () => void;
  onOpenMultiplayer: () => void;
}

export const ConsoleViewport: React.FC<ConsoleViewportProps> = ({
  canvasRef,
  activeGame,
  mountedDisc,
  isPaused,
  crtScanlines,
  widescreen,
  muted,
  showVirtualPad,
  fps,
  room,
  myPort,
  wsConnected,
  rttMs,
  isSignedIn,
  statusBanner,
  activeCheatCount,
  gameSharkActive,
  aiAutoPlay,
  aiPhase,
  renderController,
  onTogglePause,
  onResetConsole,
  onToggleCrt,
  onToggleWidescreen,
  onToggleMute,
  onToggleVirtualPad,
  onToggleAiAutoPlay,
  onOpenGameShark,
  onSelectBuiltinGame,
  onUploadDiscFile,
  onQuickSaveCloud,
  onQuickLoadCloud,
  onSyncSaveToRoom,
  onSubmitLeaderboard,
  onOpenMultiplayer,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fullscreenContainerRef = useRef<HTMLDivElement | null>(null);
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({});
  const [dragOver, setDragOver] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);

  const isFullscreenActive = isNativeFullscreen || isPseudoFullscreen;

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsNativeFullscreen(document.fullscreenElement === fullscreenContainerRef.current);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isPseudoFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPseudoFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isPseudoFullscreen]);

  const handleFullscreen = async () => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // ignore exit error
      }
      setIsPseudoFullscreen(false);
      return;
    }
    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      return;
    }
    const el = fullscreenContainerRef.current;
    if (!el) return;
    if (typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // Fallback to viewport fullscreen when browser / iOS Safari blocks Fullscreen API
      }
    }
    setIsPseudoFullscreen(true);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left / Center: PlayStation CRT Monitor + Hardware Controls */}
        <div className="xl:col-span-8 space-y-4">
          <div className="bg-[#161922] border border-white/10 rounded-xl p-4 sm:p-5">
            {/* Console Header Info */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-3 mb-4 border-b border-white/10">
              <div>
                <h1 className="text-lg font-display font-semibold text-white">
                  {mountedDisc ? mountedDisc.fileName : activeGame.title}
                </h1>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5 font-mono">
                  <span>{mountedDisc ? mountedDisc.serial : activeGame.serial}</span>
                  <span aria-hidden="true">·</span>
                  <span>{mountedDisc ? mountedDisc.region : activeGame.region}</span>
                  <span aria-hidden="true">·</span>
                  <span>{fps} FPS</span>
                  <span aria-hidden="true">·</span>
                  <span>320×240</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onTogglePause}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  <span>{isPaused ? 'Lanjut' : 'Jeda'}</span>
                </button>
                <button
                  type="button"
                  onClick={onResetConsole}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            {/* CRT / Display Bezel & Fullscreen Stage */}
            <div
              ref={fullscreenContainerRef}
              className={
                isFullscreenActive
                  ? 'fixed inset-0 z-50 w-screen h-screen bg-black flex flex-col overflow-hidden select-none'
                  : `relative mx-auto bg-black rounded-lg overflow-hidden border border-white/10 ${
                      widescreen ? 'aspect-video max-w-full' : 'aspect-[4/3] max-w-[740px]'
                    }`
              }
            >
              {isFullscreenActive && (
                <div className="h-11 px-2.5 sm:px-4 flex items-center justify-between gap-2 bg-[#0E1015]/90 backdrop-blur-sm border-b border-white/10 shrink-0 z-20 overflow-x-auto">
                  <div className="hidden sm:flex min-w-0 items-center gap-2 text-xs text-slate-300">
                    <span className="font-semibold text-white truncate max-w-[160px] md:max-w-xs">
                      {mountedDisc ? mountedDisc.fileName : activeGame.title}
                    </span>
                    <span className="text-slate-500" aria-hidden="true">·</span>
                    <span className="font-mono text-slate-400">
                      {widescreen ? '16:9' : '4:3'} · {fps} FPS
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                    <button
                      type="button"
                      onClick={onTogglePause}
                      aria-label={isPaused ? 'Lanjut' : 'Jeda'}
                      className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                      <span className="hidden md:inline">{isPaused ? 'Lanjut' : 'Jeda'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onToggleWidescreen}
                      className="px-2 sm:px-2.5 py-1.5 text-xs font-mono font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      {widescreen ? '16:9' : '4:3'}
                    </button>
                    <button
                      type="button"
                      onClick={onToggleCrt}
                      className={`px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        crtScanlines
                          ? 'bg-[#252A38] border-[#4C6EF5]/60 text-white'
                          : 'bg-[#1C202B] border-white/10 text-slate-400'
                      }`}
                    >
                      CRT
                    </button>
                    <button
                      type="button"
                      onClick={onToggleVirtualPad}
                      className={`px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        showVirtualPad
                          ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                          : 'bg-[#1C202B] border-white/10 text-slate-300'
                      }`}
                    >
                      <span className="sm:hidden">Pad</span>
                      <span className="hidden sm:inline">Gamepad</span>
                    </button>
                    <button
                      type="button"
                      onClick={onToggleAiAutoPlay}
                      className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                        aiAutoPlay
                          ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400 text-white'
                          : 'bg-[#1C202B] hover:bg-[#252A38] border-white/10 text-slate-200'
                      }`}
                    >
                      {aiAutoPlay ? <Square className="w-3 h-3 fill-current" /> : <Bot className="w-3.5 h-3.5" />}
                      <span>{aiAutoPlay ? 'Stop AI' : 'AI'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleFullscreen()}
                      aria-label="Keluar Fullscreen"
                      className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Keluar</span>
                    </button>
                  </div>
                </div>
              )}

              <div
                className={
                  isFullscreenActive
                    ? 'flex-1 min-h-0 w-full flex items-center justify-center bg-black psx-fs-stage'
                    : 'w-full h-full relative'
                }
              >
                <div
                  className={
                    isFullscreenActive
                      ? `relative bg-black overflow-hidden ${
                          widescreen ? 'psx-fs-screen-16x9' : 'psx-fs-screen-4x3'
                        }`
                      : 'w-full h-full relative'
                  }
                >
                  <canvas
                    ref={canvasRef}
                    width={320}
                    height={240}
                    className="w-full h-full pixelated block"
                  />
                  {crtScanlines && (
                    <div className="pointer-events-none absolute inset-0 psx-crt-scanlines psx-crt-vignette" />
                  )}
                </div>
              </div>

              {isFullscreenActive && renderController?.(true)}
            </div>

            {/* Emulator Action Toolbar */}
            <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onQuickSaveCloud}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Cloud Save</span>
                </button>
                <button
                  type="button"
                  onClick={onQuickLoadCloud}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Muat Save</span>
                </button>
                {room ? (
                  <button
                    type="button"
                    onClick={onSyncSaveToRoom}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Sinkronkan ke Room</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenMultiplayer}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Main Online</span>
                  </button>
                )}
                {isSignedIn && !mountedDisc && (
                  <button
                    type="button"
                    onClick={onSubmitLeaderboard}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Kirim Skor Cloud</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleAiAutoPlay}
                  aria-pressed={aiAutoPlay}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    aiAutoPlay
                      ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400 text-white'
                      : 'bg-[#1C202B] hover:bg-[#252A38] border-white/10 text-slate-200'
                  }`}
                >
                  {aiAutoPlay ? <Square className="w-3 h-3 fill-current" /> : <Bot className="w-3.5 h-3.5" />}
                  <span>{aiAutoPlay ? 'Matikan AI' : 'AI Main'}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenGameShark}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    gameSharkActive && activeCheatCount > 0
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                      : 'bg-[#1C202B] border-white/10 text-slate-200 hover:bg-[#252A38]'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>
                    GameShark{activeCheatCount > 0 ? ` (${activeCheatCount})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onToggleCrt}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    crtScanlines
                      ? 'bg-[#252A38] border-[#4C6EF5]/60 text-white'
                      : 'bg-[#1C202B] border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  CRT
                </button>
                <button
                  type="button"
                  onClick={onToggleWidescreen}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    widescreen
                      ? 'bg-[#252A38] border-[#4C6EF5]/60 text-white'
                      : 'bg-[#1C202B] border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {widescreen ? '16:9' : '4:3'}
                </button>
                <button
                  type="button"
                  onClick={onToggleVirtualPad}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    showVirtualPad
                      ? 'bg-[#252A38] border-[#4C6EF5]/60 text-white'
                      : 'bg-[#1C202B] border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Gamepad
                </button>
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                  className="p-2 bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleFullscreen()}
                  aria-label="Fullscreen"
                  className="p-2 bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {statusBanner && (
              <div className="mt-3 px-3.5 py-2.5 text-xs text-slate-200 bg-[#1C202B] border border-[#4C6EF5]/40 rounded-lg">
                {statusBanner}
              </div>
            )}
          </div>

          {/* Live Multiplayer Telemetry Strip (Only real WebSocket status) */}
          <div className="bg-[#161922] border border-white/10 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3">
              <span
                className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
                aria-hidden="true"
              />
              <span className="font-medium text-slate-200">
                {wsConnected ? 'Netplay Server Terhubung' : 'Menghubungkan Server...'}
              </span>
              {rttMs !== null && (
                <>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="font-mono text-slate-300">{rttMs} ms RTT</span>
                </>
              )}
            </div>

            {aiAutoPlay ? (
              <div className="flex flex-wrap items-center gap-3 font-mono text-emerald-300">
                <span>{getAiPhaseLabel(aiPhase)}</span>
                {room && (
                  <>
                    <span className="text-slate-500" aria-hidden="true">·</span>
                    <span className="text-slate-300">Room {room.code}</span>
                  </>
                )}
              </div>
            ) : room ? (
              <div className="flex flex-wrap items-center gap-3 font-mono text-slate-300">
                <span>Room {room.code}</span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span>Anda: {myPort === 0 ? 'Spectator' : `Port ${myPort}`}</span>
                <span className="text-slate-500" aria-hidden="true">·</span>
                <span>{room.players.length} Pemain Aktif</span>
              </div>
            ) : (
              <span className="text-slate-400">
                Mode Solo / Lokal · Buka tab Multiplayer untuk bermain 2P online
              </span>
            )}
          </div>

          {!isFullscreenActive && renderController?.(false)}
        </div>

        {/* Right: Disc Tray, ROM/ISO/EXE Loader & Built-in Library */}
        <aside className="xl:col-span-4 space-y-4">
          {/* Disc / ROM Loader */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files[0];
              if (file) onUploadDiscFile(file);
            }}
            className={`bg-[#161922] border rounded-xl p-5 transition-colors ${
              dragOver ? 'border-[#4C6EF5] bg-[#1C202B]' : 'border-white/10'
            }`}
          >
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="flex items-center gap-2">
                <Disc3 className="w-4 h-4 text-[#4C6EF5]" />
                <h2 className="text-sm font-semibold text-white">Muat ROM / ISO / PS-X EXE</h2>
              </div>
              <Monitor className="w-4 h-4 text-slate-500" />
            </div>
            <p className="text-xs text-slate-400 leading-relaxed mb-4">
              Seret atau pilih file PlayStation 1 (`.exe` homebrew, `.iso`, atau `.bin`) untuk mengekstrak `SYSTEM.CNF` dan mengeksekusinya pada CPU MIPS R3000A.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".exe,.iso,.bin,.img"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadDiscFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-white rounded-lg transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Pilih File Disc / EXE</span>
            </button>
          </div>

          {/* Built-in Playable PS1 Disc Library */}
          <div className="bg-[#161922] border border-white/10 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Koleksi Disc Siap Main</h2>
              <span className="text-xs text-slate-400">1-2P Online</span>
            </div>

            <div className="space-y-3">
              {BUILTIN_GAMES.map((game) => {
                const selected = !mountedDisc && activeGame.id === game.id;
                return (
                  <button
                    key={game.id}
                    type="button"
                    onClick={() => onSelectBuiltinGame(game.id)}
                    className={`w-full text-left flex items-start gap-3.5 p-3 rounded-xl border transition-colors ${
                      selected
                        ? 'bg-[#1C202B] border-[#4C6EF5]'
                        : 'bg-[#12151C] border-white/10 hover:bg-[#1C202B]'
                    }`}
                  >
                    <div className="w-16 h-16 rounded-lg overflow-hidden bg-[#0E1015] border border-white/10 shrink-0 flex items-center justify-center">
                      {!imgFailed[game.id] ? (
                        <img
                          src={game.coverImage}
                          alt={`${game.title} PS1 cover`}
                          referrerPolicy="no-referrer"
                          onError={() => setImgFailed((prev) => ({ ...prev, [game.id]: true }))}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Disc3 className="w-7 h-7 text-[#4C6EF5]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-white truncate">{game.title}</div>
                      <div className="text-xs text-slate-400 mt-0.5 truncate font-mono">
                        {game.serial} · {game.genre}
                      </div>
                      <p className="text-xs text-slate-400 mt-1.5 line-clamp-2 leading-relaxed">
                        {game.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-white/10 text-xs text-slate-400 leading-relaxed">
              {activeGame.controlsHint}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
