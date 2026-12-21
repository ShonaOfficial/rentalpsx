import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { TopBar, type AppTab } from './components/TopBar';
import { ConsoleViewport } from './components/ConsoleViewport';
import type { EjsCaptureFn } from './components/EmulatorJsPlayer';
import { DualShockController } from './components/DualShockController';
import { MultiplayerHub } from './components/MultiplayerHub';
import { MemoryCardManager } from './components/MemoryCardManager';
import { HardwareDebugPanel } from './components/HardwareDebugPanel';
import { GameSharkPanel } from './components/GameSharkPanel';
import {
  computeAutoPlayInput,
  createAutoPlayAiContext,
  resetAutoPlayAiContext,
  type AiPhase,
  type EjsVisionState,
} from './emulator/autoPlayAi';
import {
  applyGameSharkToMips,
  deriveActiveEffects,
  loadStoredGameShark,
  saveStoredGameShark,
  type GameSharkCheat,
} from './emulator/gameShark';
import {
  clearStoredBios,
  inspectBiosFile,
  loadStoredBios,
  saveStoredBios,
  type InstalledBios,
} from './emulator/biosStorage';
import {
  inspectPlayStationFile,
  isCommercialDiscExtension,
} from './emulator/discAndExeParser';
import {
  base64ToUint8,
  createBlankMemoryCard,
  extractSingleBlockBase64,
  importSingleBlockBase64,
  parseMemoryCard,
  readPayloadFromBlock,
  writeBlockToMemoryCard,
} from './emulator/memoryCard';
import { MipsR3000Core, type MipsSnapshot } from './emulator/mipsR3000';
import {
  BUILTIN_GAMES,
  createInitialEngineState,
  renderEmulatorFrame,
  stepEmulatorFrame,
  type EmulatorEngineState,
} from './emulator/psxGamesEngine';
import { psxSound } from './emulator/psxSound';
import {
  createEmptyController,
  PS1Button,
  type CloudMemoryCard,
  type CloudSaveState,
  type ControllerState,
  type DiscMetadata,
  type GameDefinition,
  type SharedRoomSave,
  type SyncedSavePacket,
} from './emulator/types';
import { useNetplay } from './hooks/useNetplay';
import {
  deleteCloudSaveState,
  ensureDefaultMemoryCards,
  ensureUserProfile,
  publishSharedSave,
  saveMemoryCardToCloud,
  saveQuickStateToCloud,
  submitLeaderboardRecord,
  subscribeLeaderboard,
  subscribePublicSharedSaves,
  subscribeUserMemoryCards,
  subscribeUserSaveStates,
  type LeaderboardRecord,
} from './services/cloudSyncService';

const KEY_TO_PS1: Record<string, PS1Button> = {
  ArrowUp: PS1Button.UP,
  ArrowDown: PS1Button.DOWN,
  ArrowLeft: PS1Button.LEFT,
  ArrowRight: PS1Button.RIGHT,
  KeyZ: PS1Button.CROSS,
  KeyX: PS1Button.CIRCLE,
  KeyA: PS1Button.SQUARE,
  KeyS: PS1Button.TRIANGLE,
  KeyQ: PS1Button.L1,
  KeyE: PS1Button.R1,
  Digit1: PS1Button.L2,
  Digit3: PS1Button.R2,
  Enter: PS1Button.START,
  ShiftLeft: PS1Button.SELECT,
  ShiftRight: PS1Button.SELECT,
};

const NAME_TO_PS1: Record<string, PS1Button> = {
  UP: PS1Button.UP,
  DOWN: PS1Button.DOWN,
  LEFT: PS1Button.LEFT,
  RIGHT: PS1Button.RIGHT,
  CROSS: PS1Button.CROSS,
  CIRCLE: PS1Button.CIRCLE,
  SQUARE: PS1Button.SQUARE,
  TRIANGLE: PS1Button.TRIANGLE,
  L1: PS1Button.L1,
  R1: PS1Button.R1,
  L2: PS1Button.L2,
  R2: PS1Button.R2,
  START: PS1Button.START,
  SELECT: PS1Button.SELECT,
};

function serializeEngineState(engine: EmulatorEngineState): Record<string, unknown> {
  if (engine.gameId === 'ridge-apex') {
    return { gameId: engine.gameId, frame: engine.frame, ridge: { ...engine.ridge } };
  }
  if (engine.gameId === 'cyber-strikers') {
    return {
      gameId: engine.gameId,
      frame: engine.frame,
      cyber: { ...engine.cyber, bullets: engine.cyber.bullets.slice(0, 12) },
    };
  }
  return {
    gameId: engine.gameId,
    frame: engine.frame,
    valkyrie: {
      ...engine.valkyrie,
      balls: engine.valkyrie.balls.slice(0, 4),
      bricks: engine.valkyrie.bricks.slice(0, 60),
    },
  };
}

function applySerializedState(engine: EmulatorEngineState, stateData: Record<string, unknown>) {
  const gId = typeof stateData.gameId === 'string' ? (stateData.gameId as GameDefinition['id']) : engine.gameId;
  if (gId === 'ridge-apex' || gId === 'cyber-strikers' || gId === 'valkyrie-grid') {
    engine.gameId = gId;
  }
  engine.bootPhaseFrames = 0;
  engine.menuPhase = 'playing';
  if (typeof stateData.frame === 'number') engine.frame = stateData.frame;

  if (engine.gameId === 'ridge-apex' && typeof stateData.ridge === 'object' && stateData.ridge !== null) {
    Object.assign(engine.ridge, stateData.ridge);
  } else if (engine.gameId === 'cyber-strikers' && typeof stateData.cyber === 'object' && stateData.cyber !== null) {
    Object.assign(engine.cyber, stateData.cyber);
  } else if (engine.gameId === 'valkyrie-grid' && typeof stateData.valkyrie === 'object' && stateData.valkyrie !== null) {
    Object.assign(engine.valkyrie, stateData.valkyrie);
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('console');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Emulator display & audio state
  const [activeGameId, setActiveGameId] = useState<GameDefinition['id']>('ridge-apex');
  const [mountedDisc, setMountedDisc] = useState<DiscMetadata | null>(null);
  const [mountedDiscFile, setMountedDiscFile] = useState<File | null>(null);
  const [installedBios, setInstalledBios] = useState<InstalledBios | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [crtScanlines, setCrtScanlines] = useState(true);
  const [widescreen, setWidescreen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showVirtualPad, setShowVirtualPad] = useState(true);
  const [padPinnedBottom, setPadPinnedBottom] = useState(false);
  const [showGameSharkDrawer, setShowGameSharkDrawer] = useState(false);
  const [aiAutoPlay, setAiAutoPlay] = useState(false);
  const [aiPhase, setAiPhase] = useState<AiPhase>('off');
  const [aiStatusNote, setAiStatusNote] = useState<string | null>(null);
  const [aiErrorNote, setAiErrorNote] = useState<string | null>(null);
  const [ejsStarted, setEjsStarted] = useState(false);
  const [gsState, setGsState] = useState<{ masterEnabled: boolean; cheats: GameSharkCheat[] }>(() =>
    loadStoredGameShark(),
  );
  const [fps, setFps] = useState(60);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Controller states
  const [uiLocalMask, setUiLocalMask] = useState(0);
  const [uiRemoteMask, setUiRemoteMask] = useState(0);
  const [uiP2Mask, setUiP2Mask] = useState(0);
  const [physicalGamepadName, setPhysicalGamepadName] = useState<string | null>(null);

  // Memory Cards & Cloud Data
  const [activeMcrSlot, setActiveMcrSlot] = useState<1 | 2>(1);
  const [mcrSlots, setMcrSlots] = useState<{ 1: Uint8Array; 2: Uint8Array }>(() => ({
    1: createBlankMemoryCard(),
    2: createBlankMemoryCard(),
  }));
  const [saveStates, setSaveStates] = useState<CloudSaveState[]>([]);
  const [sharedSaves, setSharedSaves] = useState<SharedRoomSave[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRecord[]>([]);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [incomingSyncPacket, setIncomingSyncPacket] = useState<SyncedSavePacket | null>(null);

  // MIPS R3000A Core Snapshot for Hardware Debug tab
  const [mipsSnapshot, setMipsSnapshot] = useState<MipsSnapshot | null>(null);

  // Mutable refs for 60Hz emulation loop
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<EmulatorEngineState>(createInitialEngineState('ridge-apex'));
  const mipsRef = useRef<MipsR3000Core>(new MipsR3000Core());
  const keyMaskRef = useRef(0);
  const touchMaskRef = useRef(0);
  const remoteP1Ref = useRef<ControllerState>(createEmptyController());
  const remoteP2Ref = useRef<ControllerState>(createEmptyController());
  const prevStartPressedRef = useRef(false);
  const lastSentInputMaskRef = useRef(-1);
  const gsMasterRef = useRef(gsState.masterEnabled);
  const gsCheatsRef = useRef(gsState.cheats);
  const aiEnabledRef = useRef(false);
  const aiCtxRef = useRef(createAutoPlayAiContext());
  const aiLastPhaseRef = useRef<AiPhase>('off');
  const aiVisionMaskRef = useRef(0);
  const aiLastNoteRef = useRef('');
  const ejsCaptureRef = useRef<EjsCaptureFn | null>(null);
  const ejsVisionRef = useRef<EjsVisionState>({
    started: false,
    meanLuma: 0,
    motion: 0,
    visionReliable: false,
  });

  useEffect(() => {
    aiEnabledRef.current = aiAutoPlay;
    if (!aiAutoPlay) {
      aiLastPhaseRef.current = 'off';
      aiVisionMaskRef.current = 0;
      setAiPhase('off');
      setAiStatusNote(null);
    } else {
      setAiErrorNote(null);
      resetAutoPlayAiContext(aiCtxRef.current);
      aiLastNoteRef.current = '';
    }
  }, [aiAutoPlay, mountedDiscFile]);

  useEffect(() => {
    gsMasterRef.current = gsState.masterEnabled;
    gsCheatsRef.current = gsState.cheats;
    saveStoredGameShark(gsState.masterEnabled, gsState.cheats);
  }, [gsState]);

  useEffect(() => {
    let active = true;
    void loadStoredBios().then((bios) => {
      if (active && bios) {
        setInstalledBios(bios);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((cur) => (cur === msg ? null : cur));
    }, 4500);
  }, []);

  // Netplay Hook
  const handleRemoteInput = useCallback((port: 1 | 2, input: ControllerState) => {
    if (port === 1) {
      remoteP1Ref.current = input;
    } else {
      remoteP2Ref.current = input;
      setUiP2Mask((prev) => (prev === input.mask ? prev : input.mask));
    }
    setUiRemoteMask(input.mask);
  }, []);

  const handleRemoteSnapshot = useCallback((gameId: string, _frame: number, stateData: Record<string, unknown>) => {
    if (engineRef.current.gameId !== gameId) return;
    applySerializedState(engineRef.current, stateData);
  }, []);

  const handleRemoteSaveReceived = useCallback(
    (packet: SyncedSavePacket) => {
      setIncomingSyncPacket(packet);
      showToast(`Save data diterima dari ${packet.senderName} (${packet.gameTitle}).`);
    },
    [showToast],
  );

  const netplay = useNetplay({
    onRemoteInput: handleRemoteInput,
    onRemoteSnapshot: handleRemoteSnapshot,
    onRemoteSaveReceived: handleRemoteSaveReceived,
  });

  // Sync game selection when room gameId changes
  useEffect(() => {
    if (!netplay.room) return;
    const gId = netplay.room.gameId as GameDefinition['id'];
    if (
      (gId === 'ridge-apex' || gId === 'cyber-strikers' || gId === 'valkyrie-grid') &&
      gId !== activeGameId &&
      !mountedDiscFile
    ) {
      setMountedDisc(null);
      setMountedDiscFile(null);
      setEjsStarted(false);
      setActiveGameId(gId);
      engineRef.current = createInitialEngineState(gId);
      psxSound.playBootChime();
    }
  }, [netplay.room?.gameId, activeGameId, mountedDiscFile]);

  // Firebase Auth & Firestore Subscriptions
  useEffect(() => {
    let unsubCards: (() => void) | null = null;
    let unsubSaves: (() => void) | null = null;
    let unsubShared: (() => void) | null = null;
    let unsubBoard: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      unsubCards?.();
      unsubSaves?.();
      unsubShared?.();
      unsubBoard?.();

      if (!nextUser) {
        setSaveStates([]);
        setSharedSaves([]);
        setLeaderboard([]);
        return;
      }

      try {
        await ensureUserProfile(nextUser);
        await ensureDefaultMemoryCards(nextUser.uid);

        unsubCards = subscribeUserMemoryCards(nextUser.uid, (cards: CloudMemoryCard[]) => {
          setMcrSlots((prev) => {
            const next = { ...prev };
            for (const c of cards) {
              if (c.mcrBase64) {
                try {
                  const decoded = base64ToUint8(c.mcrBase64);
                  if (decoded.length === 131072) next[c.slotNumber] = decoded;
                } catch {
                  // ignore malformed card
                }
              }
            }
            return next;
          });
        });

        unsubSaves = subscribeUserSaveStates(nextUser.uid, setSaveStates);
        unsubShared = subscribePublicSharedSaves(setSharedSaves);
        unsubBoard = subscribeLeaderboard(setLeaderboard);
      } catch (err) {
        console.error('Firestore initialization error:', err);
      }
    });

    return () => {
      unsubAuth();
      unsubCards?.();
      unsubSaves?.();
      unsubShared?.();
      unsubBoard?.();
    };
  }, []);

  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      showToast(`Login dibatalkan atau gagal: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showToast('Keluar dari akun Google.');
  };

  // Keyboard Listeners
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const btn = KEY_TO_PS1[e.code];
      if (btn !== undefined) {
        e.preventDefault();
        keyMaskRef.current |= btn;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const btn = KEY_TO_PS1[e.code];
      if (btn !== undefined) {
        keyMaskRef.current &= ~btn;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Main 60Hz Emulator Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let fpsFrames = 0;
    let fpsTimer = lastTime;
    const STEP_MS = 1000 / 60;
    const vramImageData = new ImageData(320, 240);

    const loop = (now: number) => {
      const delta = Math.min(100, now - lastTime);
      lastTime = now;
      accumulator += delta;

      // Poll physical USB / Bluetooth Gamepad API
      let padMask = 0;
      let padLx = 0;
      let padLy = 0;
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const activePad = pads?.[0];
      if (activePad) {
        setPhysicalGamepadName((prev) => (prev === activePad.id ? prev : activePad.id));
        if (activePad.buttons[0]?.pressed) padMask |= PS1Button.CROSS;
        if (activePad.buttons[1]?.pressed) padMask |= PS1Button.CIRCLE;
        if (activePad.buttons[2]?.pressed) padMask |= PS1Button.SQUARE;
        if (activePad.buttons[3]?.pressed) padMask |= PS1Button.TRIANGLE;
        if (activePad.buttons[4]?.pressed) padMask |= PS1Button.L1;
        if (activePad.buttons[5]?.pressed) padMask |= PS1Button.R1;
        if (activePad.buttons[6]?.pressed) padMask |= PS1Button.L2;
        if (activePad.buttons[7]?.pressed) padMask |= PS1Button.R2;
        if (activePad.buttons[8]?.pressed) padMask |= PS1Button.SELECT;
        if (activePad.buttons[9]?.pressed) padMask |= PS1Button.START;
        if (activePad.buttons[12]?.pressed) padMask |= PS1Button.UP;
        if (activePad.buttons[13]?.pressed) padMask |= PS1Button.DOWN;
        if (activePad.buttons[14]?.pressed) padMask |= PS1Button.LEFT;
        if (activePad.buttons[15]?.pressed) padMask |= PS1Button.RIGHT;
        if (Math.abs(activePad.axes[0] || 0) > 0.15) padLx = activePad.axes[0];
        if (Math.abs(activePad.axes[1] || 0) > 0.15) padLy = activePad.axes[1];
      }

      const manualMask = keyMaskRef.current | touchMaskRef.current | padMask;
      let localInput: ControllerState = {
        mask: manualMask,
        lx: padLx,
        ly: padLy,
        rx: 0,
        ry: 0,
      };
      let localMask = manualMask;

      while (accumulator >= STEP_MS) {
        accumulator -= STEP_MS;

        const isCommercialDiscActive = Boolean(
          mountedDiscFile && mountedDisc && !mountedDisc.isExecutable && activeGameId === 'custom-psx',
        );

        if (aiEnabledRef.current) {
          if (isCommercialDiscActive) {
            // Driven by live screen-aware Gemini Vision AI loop (/api/ai/step)
            localMask = aiVisionMaskRef.current;
            localInput = { mask: localMask, lx: 0, ly: 0, rx: 0, ry: 0 };
          } else {
            const aiResult = computeAutoPlayInput(
              engineRef.current,
              activeGameId,
              Boolean(mountedDisc?.isExecutable),
              false,
              ejsVisionRef.current,
              aiCtxRef.current,
              engineRef.current.frame,
            );
            localInput = aiResult.input;
            localMask = aiResult.input.mask;
            if (aiLastPhaseRef.current !== aiResult.phase) {
              aiLastPhaseRef.current = aiResult.phase;
              setAiPhase(aiResult.phase);
            }
          }
        } else {
          localMask = manualMask;
          localInput = {
            mask: manualMask,
            lx: padLx,
            ly: padLy,
            rx: 0,
            ry: 0,
          };
        }

        // Toggle pause on START rising edge only during active gameplay (never on Title/Menu/Game Over)
        const startNow = Boolean(localMask & PS1Button.START);
        if (
          startNow &&
          !prevStartPressedRef.current &&
          engineRef.current.bootPhaseFrames === 0 &&
          engineRef.current.menuPhase === 'playing' &&
          activeGameId !== 'custom-psx'
        ) {
          const g = engineRef.current;
          const isEnd =
            (g.gameId === 'ridge-apex' && g.ridge.finishedWinner !== 0) ||
            (g.gameId === 'valkyrie-grid' && g.valkyrie.gameOver);
          if (!isEnd) {
            g.paused = !g.paused;
            setIsPaused(g.paused);
          }
        }
        prevStartPressedRef.current = startNow;

        // Send local input to netplay room whenever button state changes
        if (netplay.room && netplay.myPort !== 0) {
          if (localMask !== lastSentInputMaskRef.current) {
            netplay.sendInputFrame(localInput, engineRef.current.frame);
            lastSentInputMaskRef.current = localMask;
          }
        }

        const p1: ControllerState =
          netplay.room && netplay.myPort === 2 ? remoteP1Ref.current : netplay.myPort === 0 && netplay.room ? remoteP1Ref.current : localInput;
        const p2: ControllerState =
          netplay.room && netplay.myPort === 2 ? localInput : remoteP2Ref.current;

        if (isCommercialDiscActive) {
          // Commercial PS1 disc executes inside PCSX-ReARMed WASM iframe (inputs bridged via postMessage)
        } else if (mountedDisc?.isExecutable && activeGameId === 'custom-psx') {
          mipsRef.current.setControllerMasks(p1.mask, p2.mask);
          mipsRef.current.stepFrame(18000);
          if (gsMasterRef.current) {
            applyGameSharkToMips(mipsRef.current, gsCheatsRef.current);
          }
        } else {
          stepEmulatorFrame(
            engineRef.current,
            p1,
            p2,
            netplay.hasTwoPlayers,
            deriveActiveEffects(gsMasterRef.current, gsCheatsRef.current),
          );
        }

        // Host periodically broadcasts authoritative state snapshot every 45 frames (~0.75s)
        if (
          netplay.room &&
          netplay.isHost &&
          netplay.hasTwoPlayers &&
          engineRef.current.frame % 45 === 0 &&
          activeGameId !== 'custom-psx'
        ) {
          netplay.sendStateSnapshot(
            engineRef.current.gameId,
            engineRef.current.frame,
            serializeEngineState(engineRef.current),
          );
        }
      }

      setUiLocalMask((prev) => (prev === localMask ? prev : localMask));

      // Render current frame to 320x240 Canvas
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (mountedDisc?.isExecutable && activeGameId === 'custom-psx') {
            mipsRef.current.renderDisplayToImageData(vramImageData);
            ctx.putImageData(vramImageData, 0, 0);
          } else {
            renderEmulatorFrame(ctx, engineRef.current, netplay.hasTwoPlayers);
          }
        }
      }

      fpsFrames++;
      if (now - fpsTimer >= 1000) {
        setFps(fpsFrames);
        fpsFrames = 0;
        fpsTimer = now;
        if (activeTab === 'debug' || mountedDisc?.isExecutable) {
          setMipsSnapshot(mipsRef.current.getSnapshot());
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [activeGameId, mountedDisc, mountedDiscFile, activeTab, netplay.room, netplay.myPort, netplay.isHost, netplay.hasTwoPlayers, netplay.sendInputFrame, netplay.sendStateSnapshot]);

  // Live Gemini Vision AI loop for imported commercial PS1 discs (.bin/.iso/.chd)
  const isCommercialDiscMounted = Boolean(
    mountedDiscFile && mountedDisc && !mountedDisc.isExecutable && activeGameId === 'custom-psx',
  );

  useEffect(() => {
    if (!aiAutoPlay || !isCommercialDiscMounted) return;
    let cancelled = false;
    let blankStreak = 0;

    const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

    const runLoop = async () => {
      setAiStatusNote('AI Vision: Menunggu game siap...');
      while (!cancelled) {
        if (!ejsStarted || !ejsCaptureRef.current) {
          await sleep(450);
          continue;
        }

        const cap = await ejsCaptureRef.current(0.78, 480, 360);
        if (cancelled) break;

        if (!cap.dataUrl || cap.error) {
          blankStreak++;
          if (blankStreak >= 6) {
            const msg =
              'Browser tidak mengizinkan pembacaan layar WebGL emulator untuk AI Vision.';
            setAiErrorNote(msg);
            showToast(msg);
            setAiAutoPlay(false);
            break;
          }
          await sleep(500);
          continue;
        }

        if (cap.meanLuma < 3) {
          blankStreak++;
          aiVisionMaskRef.current = 0;
          setAiStatusNote('AI Vision: Layar transisi / loading...');
          if (blankStreak >= 10) {
            const msg =
              'Layar emulator terbaca hitam terus (WebGL tidak mengizinkan tangkapan frame).';
            setAiErrorNote(msg);
            showToast(msg);
            setAiAutoPlay(false);
            break;
          }
          await sleep(600);
          continue;
        }
        blankStreak = 0;

        setAiStatusNote(
          aiLastNoteRef.current
            ? `AI Vision: ${aiLastNoteRef.current}`
            : 'AI Vision: Mendeteksi musuh & ancaman...',
        );

        let decision: {
          screenType: string;
          enemyDetected: boolean;
          enemyDirection: string;
          incomingHazard: boolean;
          enemySummary: string;
          move: string[];
          shouldShoot: boolean;
          shouldBomb: boolean;
          shouldJump: boolean;
          extraButtons: string[];
          durationMs: number;
          note: string;
        };

        try {
          const res = await fetch('/api/ai/step', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageDataUrl: cap.dataUrl,
              gameTitle: mountedDisc?.fileName || 'Imported PS1 Disc',
              serial: mountedDisc?.serial || '',
              lastNote: aiLastNoteRef.current,
            }),
          });
          const data = (await res.json()) as typeof decision & { error?: string };
          if (!res.ok) {
            throw new Error(data.error || `AI Vision gagal (${res.status}).`);
          }
          decision = data;
        } catch (err) {
          if (cancelled) break;
          const msg = err instanceof Error ? err.message : 'Gagal menghubungi AI Vision.';
          setAiErrorNote(msg);
          showToast(msg);
          setAiAutoPlay(false);
          break;
        }

        if (cancelled) break;

        let dirMask = 0;
        for (const name of decision.move || []) {
          const bit = NAME_TO_PS1[name];
          if (
            bit === PS1Button.UP ||
            bit === PS1Button.DOWN ||
            bit === PS1Button.LEFT ||
            bit === PS1Button.RIGHT
          ) {
            dirMask |= bit;
          }
        }

        let extraMask = 0;
        for (const name of decision.extraButtons || []) {
          const bit = NAME_TO_PS1[name];
          if (!bit) continue;
          // Never allow accidental START pause during active gameplay
          if (decision.screenType === 'gameplay' && bit === PS1Button.START) continue;
          extraMask |= bit;
        }

        const threatTag = decision.enemyDetected
          ? `[Musuh: ${decision.enemyDirection || 'terdeteksi'}]`
          : decision.screenType === 'gameplay'
          ? '[Aman]'
          : `[${decision.screenType}]`;

        aiLastNoteRef.current = decision.enemySummary
          ? `${decision.note} (${decision.enemySummary})`
          : decision.note;
        setAiStatusNote(`AI Vision ${threatTag}: ${decision.note}`);

        const totalMs = Math.max(240, Math.min(900, decision.durationMs || 500));

        if (decision.screenType === 'boot') {
          aiVisionMaskRef.current = 0;
          await sleep(totalMs);
        } else if (decision.screenType !== 'gameplay') {
          // Title, menu, cutscene, gameover, paused -> crisp single tap on extraButtons
          aiVisionMaskRef.current = dirMask | extraMask;
          await sleep(Math.min(180, totalMs));
          if (cancelled) break;
          aiVisionMaskRef.current = 0;
          await sleep(Math.max(140, totalMs - 180));
        } else {
          // Active gameplay: run independent rapid-fire Square (shoot), clean Circle (bomb), and Cross (jump) timings
          const startAt = Date.now();
          const endAt = startAt + totalMs;
          while (!cancelled && Date.now() < endAt) {
            const elapsed = Date.now() - startAt;
            let frameMask = dirMask | extraMask;

            // Rapid-fire Square (mandatory for continuous shooting in Metal Slug X)
            if (decision.shouldShoot && elapsed % 120 < 65) {
              frameMask |= PS1Button.SQUARE;
            }

            // Clean Circle bomb/grenade throws (1st immediately, 2nd mid-window for heavy threats)
            if (decision.shouldBomb) {
              const firstBomb = elapsed >= 0 && elapsed < 115;
              const secondBomb = totalMs >= 520 && elapsed >= 300 && elapsed < 415;
              if (firstBomb || secondBomb) {
                frameMask |= PS1Button.CIRCLE;
              }
            }

            // Full jump arc on Cross (avoid rapid fluttering)
            if (decision.shouldJump && elapsed < 230) {
              frameMask |= PS1Button.CROSS;
            }

            aiVisionMaskRef.current = frameMask;
            await sleep(40);
          }
          // Keep aiming direction briefly while next frame is analyzed, release triggers cleanly
          aiVisionMaskRef.current = dirMask;
        }
      }

      aiVisionMaskRef.current = 0;
    };

    void runLoop();
    return () => {
      cancelled = true;
      aiVisionMaskRef.current = 0;
    };
  }, [aiAutoPlay, isCommercialDiscMounted, ejsStarted, mountedDisc, showToast]);

  // Host -> Guest live 2P frame stream for imported .bin/.iso/.chd games inside multiplayer rooms
  useEffect(() => {
    const shouldStream = Boolean(
      isCommercialDiscMounted &&
        ejsStarted &&
        netplay.room &&
        netplay.isHost &&
        netplay.room.gameId === 'custom-psx' &&
        netplay.room.players.length > 1,
    );
    if (!shouldStream) return;

    let cancelled = false;
    let busy = false;
    const timer = window.setInterval(() => {
      if (cancelled || busy || !ejsCaptureRef.current) return;
      busy = true;
      void ejsCaptureRef
        .current(0.42)
        .then((res) => {
          if (!cancelled && res.dataUrl) {
            netplay.sendStreamFrame(
              res.dataUrl,
              mountedDisc?.fileName || 'Imported PS1 Disc',
              mountedDisc?.serial || '',
            );
          }
        })
        .finally(() => {
          busy = false;
        });
    }, 145);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    isCommercialDiscMounted,
    ejsStarted,
    netplay.room,
    netplay.isHost,
    netplay.sendStreamFrame,
    mountedDisc,
  ]);

  const activeGame =
    BUILTIN_GAMES.find((g) => g.id === activeGameId) || BUILTIN_GAMES[0];

  const handleSelectBuiltinGame = (gameId: GameDefinition['id']) => {
    setMountedDisc(null);
    setMountedDiscFile(null);
    setEjsStarted(false);
    setAiErrorNote(null);
    setActiveGameId(gameId);
    engineRef.current = createInitialEngineState(gameId);
    setIsPaused(false);
    psxSound.playBootChime();
    if (netplay.room && netplay.isHost) {
      netplay.selectRoomGame(gameId);
    }
    showToast(`Disc dimuat: ${BUILTIN_GAMES.find((g) => g.id === gameId)?.title}`);
  };

  const handleEjectDisc = () => {
    setMountedDisc(null);
    setMountedDiscFile(null);
    setEjsStarted(false);
    setAiErrorNote(null);
    ejsVisionRef.current = { started: false, meanLuma: 0, motion: 0, visionReliable: false };
    resetAutoPlayAiContext(aiCtxRef.current);
    setActiveGameId('ridge-apex');
    engineRef.current = createInitialEngineState('ridge-apex');
    setIsPaused(false);
    psxSound.playBootChime();
    showToast('Disc dikeluarkan. Kembali ke koleksi disc bawaan.');
  };

  const handleInstallBiosFile = async (file: File) => {
    try {
      const bios = await inspectBiosFile(file);
      await saveStoredBios(bios);
      setInstalledBios(bios);
      psxSound.playSaveChime();
      showToast(
        `BIOS ${bios.model} (${bios.fileName} · ${Math.round(bios.fileSize / 1024)} KB) berhasil dipasang & disimpan permanen.`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memasang file BIOS.');
    }
  };

  const handleRemoveBios = async () => {
    await clearStoredBios();
    setInstalledBios(null);
    showToast('BIOS retail dihapus. Kembali ke mode HLE BIOS bawaan.');
  };

  const handleUploadDiscFile = async (file: File) => {
    try {
      const meta = await inspectPlayStationFile(file);
      setMountedDisc(meta);

      // Pure small homebrew PS-X EXE runs directly in our native MIPS R3000A interpreter
      if (meta.isExecutable && meta.exeBytes) {
        setMountedDiscFile(null);
        mipsRef.current.loadPsxExe(meta.exeBytes);
        setActiveGameId('custom-psx');
        setMipsSnapshot(mipsRef.current.getSnapshot());
        psxSound.playBootChime();
        showToast(`PS-X EXE homebrew dimuat: ${meta.fileName} (PC: 0x${meta.pc0.toString(16)})`);
        return;
      }

      // Commercial disc images (.bin, .iso, .chd, .pbp, .img, .cue, .zip) run on real WebAssembly PCSX-ReARMed
      if (isCommercialDiscExtension(file.name) && meta.format !== 'UNKNOWN') {
        ejsVisionRef.current = { started: false, meanLuma: 0, motion: 0, visionReliable: false };
        resetAutoPlayAiContext(aiCtxRef.current);
        setEjsStarted(false);
        setAiErrorNote(null);
        setMountedDiscFile(file);
        setAiAutoPlay(false);
        setIsPaused(false);
        setActiveGameId('custom-psx');
        if (netplay.room && netplay.isHost) {
          netplay.selectRoomGame('custom-psx', meta.fileName, meta.serial);
        }
        showToast(
          installedBios
            ? `Memuat ${meta.fileName} (${meta.serial}) dengan BIOS ${installedBios.model}...`
            : `Memuat ${meta.fileName} (${meta.serial}) dengan HLE BIOS bawaan. Pasang BIOS retail (.bin) jika game gagal boot.`,
        );
        return;
      }

      setMountedDiscFile(null);
      setMipsSnapshot(mipsRef.current.getSnapshot());
      showToast(meta.notes);
    } catch (err) {
      showToast(`Gagal membaca file disc: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  const handleQuickSaveCloud = async () => {
    const stateData = serializeEngineState(engineRef.current);
    const thumb = canvasRef.current?.toDataURL('image/jpeg', 0.55);
    const playSec = Math.round(engineRef.current.frame / 60);
    const gameTitle = mountedDisc ? mountedDisc.fileName : activeGame.title;
    const serial = mountedDisc ? mountedDisc.serial : activeGame.serial;

    // Also write to Memory Card Block 1 (or matching slot)
    const preset =
      activeGame.id === 'ridge-apex'
        ? 'car'
        : activeGame.id === 'cyber-strikers'
        ? 'mech'
        : activeGame.id === 'valkyrie-grid'
        ? 'prism'
        : 'disc';
    const targetBlock =
      activeGame.id === 'ridge-apex' ? 1 : activeGame.id === 'cyber-strikers' ? 2 : 3;

    const updatedMcr = writeBlockToMemoryCard(
      mcrSlots[activeMcrSlot],
      targetBlock,
      serial,
      gameTitle,
      stateData,
      preset,
    );
    setMcrSlots((prev) => ({ ...prev, [activeMcrSlot]: updatedMcr }));
    psxSound.playSaveChime();

    if (!user) {
      showToast(`Disimpan ke Memory Card lokal (Blok ${targetBlock}). Masuk Google untuk Cloud Save permanen.`);
      return;
    }

    setIsSyncingCloud(true);
    try {
      await saveQuickStateToCloud(
        user.uid,
        activeGame.id,
        gameTitle,
        serial,
        1,
        stateData,
        thumb,
        playSec,
      );
      await saveMemoryCardToCloud(
        user.uid,
        activeMcrSlot,
        `Memory Card Slot ${activeMcrSlot}`,
        updatedMcr,
      );
      showToast(`Cloud Save & Memory Card Slot ${activeMcrSlot} tersinkronisasi ke Firestore.`);
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleQuickLoadCloud = () => {
    const match = saveStates.find((s) => s.gameId === activeGame.id) || saveStates[0];
    if (match) {
      applySerializedState(engineRef.current, match.stateData);
      setIsPaused(false);
      psxSound.playSaveChime();
      showToast(`Cloud Save "${match.gameTitle}" (Slot ${match.slot}) dimuat.`);
      return;
    }
    // Fallback to local Memory Card block
    const blocks = parseMemoryCard(mcrSlots[activeMcrSlot]);
    const used = blocks.find((b) => b.status === 'used');
    if (used) {
      const payload = readPayloadFromBlock(mcrSlots[activeMcrSlot], used.blockIndex);
      if (payload) {
        applySerializedState(engineRef.current, payload);
        psxSound.playSaveChime();
        showToast(`Save dari Memory Card Blok ${used.blockIndex} dimuat.`);
        return;
      }
    }
    showToast('Belum ada save state untuk dimuat.');
  };

  const handleSyncSaveToRoom = async () => {
    if (!netplay.room) return;
    const stateData = serializeEngineState(engineRef.current);
    const targetBlock =
      activeGame.id === 'ridge-apex' ? 1 : activeGame.id === 'cyber-strikers' ? 2 : 3;
    const updatedMcr = writeBlockToMemoryCard(
      mcrSlots[activeMcrSlot],
      targetBlock,
      activeGame.serial,
      activeGame.title,
      stateData,
      'disc',
    );
    const blockBase64 = extractSingleBlockBase64(updatedMcr, targetBlock);

    netplay.pushSaveToRoom(
      activeGame.id,
      activeGame.title,
      activeGame.serial,
      stateData,
      blockBase64,
    );
    psxSound.playSaveChime();

    if (user) {
      await publishSharedSave(
        user.uid,
        user.displayName || user.email?.split('@')[0] || 'Player',
        netplay.room.code,
        activeGame.id,
        activeGame.title,
        activeGame.serial,
        stateData,
        blockBase64,
      );
    }
    showToast(`Save data dikirim & disinkronkan ke seluruh pemain di Room ${netplay.room.code}.`);
  };

  const handleApplySyncedSave = (packet: SyncedSavePacket) => {
    const gId = packet.gameId as GameDefinition['id'];
    if (gId === 'ridge-apex' || gId === 'cyber-strikers' || gId === 'valkyrie-grid') {
      setMountedDisc(null);
      setMountedDiscFile(null);
      setActiveGameId(gId);
      engineRef.current = createInitialEngineState(gId);
    }
    applySerializedState(engineRef.current, packet.stateData);
    if (packet.mcrBlockBase64) {
      const nextMcr = importSingleBlockBase64(mcrSlots[activeMcrSlot], 1, packet.mcrBlockBase64);
      setMcrSlots((prev) => ({ ...prev, [activeMcrSlot]: nextMcr }));
    }
    psxSound.playSaveChime();
    setActiveTab('console');
    showToast(`Save dari ${packet.senderName} diterapkan ke emulator.`);
  };

  const handleApplySharedCloudSave = (save: SharedRoomSave) => {
    const gId = save.gameId as GameDefinition['id'];
    if (gId === 'ridge-apex' || gId === 'cyber-strikers' || gId === 'valkyrie-grid') {
      setMountedDisc(null);
      setMountedDiscFile(null);
      setActiveGameId(gId);
      engineRef.current = createInitialEngineState(gId);
    }
    applySerializedState(engineRef.current, save.stateData);
    if (save.mcrBlockBase64) {
      const nextMcr = importSingleBlockBase64(mcrSlots[activeMcrSlot], 1, save.mcrBlockBase64);
      setMcrSlots((prev) => ({ ...prev, [activeMcrSlot]: nextMcr }));
    }
    psxSound.playSaveChime();
    setActiveTab('console');
    showToast(`Cloud Save dari ${save.ownerName} dimuat ke Console.`);
  };

  const handleSubmitLeaderboard = async () => {
    if (!user) return;
    const eng = engineRef.current;
    let metric = 'Score';
    let val = 0;
    let formatted = '0';

    if (eng.gameId === 'ridge-apex') {
      metric = 'Best Lap';
      const frames = eng.ridge.p1BestLapFrames || eng.ridge.p1LapFrames || 1200;
      val = Number((frames / 60).toFixed(2));
      formatted = `${val.toFixed(2)}s`;
    } else if (eng.gameId === 'cyber-strikers') {
      metric = 'Round Wins';
      val = eng.cyber.p1Wins;
      formatted = `${val} KO`;
    } else {
      metric = 'High Score';
      val = eng.valkyrie.p1Score + eng.valkyrie.p2Score;
      formatted = `${val.toLocaleString()} PTS`;
    }

    await submitLeaderboardRecord(
      user.uid,
      user.displayName || user.email?.split('@')[0] || 'Player',
      eng.gameId,
      metric,
      val,
      formatted,
    );
    psxSound.playSaveChime();
    showToast(`Rekor "${formatted}" disinkronkan ke Papan Rekor Cloud.`);
  };

  const handleToggleGsMaster = () => {
    setGsState((prev) => {
      const nextMaster = !prev.masterEnabled;
      showToast(nextMaster ? 'GameShark diaktifkan.' : 'GameShark dimatikan (Standby).');
      return { ...prev, masterEnabled: nextMaster };
    });
  };

  const handleToggleGsCheat = (id: string) => {
    setGsState((prev) => ({
      ...prev,
      cheats: prev.cheats.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)),
    }));
    psxSound.playTone(620, 0.05, 'triangle', 0.08);
  };

  const handleAddCustomGsCheat = (cheatInput: Omit<GameSharkCheat, 'id' | 'isBuiltin'>) => {
    const newCheat: GameSharkCheat = {
      ...cheatInput,
      id: `gs_custom_${Date.now().toString(36)}`,
      isBuiltin: false,
    };
    setGsState((prev) => ({
      masterEnabled: true,
      cheats: [newCheat, ...prev.cheats],
    }));
    psxSound.playSaveChime();
    showToast(`Kode GameShark "${newCheat.title}" disimpan & diaktifkan.`);
  };

  const handleDeleteGsCheat = (id: string) => {
    setGsState((prev) => ({
      ...prev,
      cheats: prev.cheats.filter((c) => c.id !== id),
    }));
  };

  const activeCheatsForCurrentGame = gsState.cheats.filter(
    (c) => c.enabled && (c.gameId === activeGameId || c.gameId === 'all'),
  ).length;

  const activeGameTitle = mountedDisc ? mountedDisc.fileName : activeGame.title;

  const playerDisplayName =
    user?.displayName || user?.email?.split('@')[0] || `Player-${netplay.clientId?.slice(-4) || 'PSX'}`;

  return (
    <div className="min-h-screen bg-[#0E1015] text-slate-100 flex flex-col">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        authReady={authReady}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      <main
        className={`flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6 ${
          activeTab === 'console' && showVirtualPad && padPinnedBottom ? 'pb-64' : ''
        }`}
      >
        {activeTab === 'console' && (
          <>
            <ConsoleViewport
              canvasRef={canvasRef}
              activeGame={activeGame}
              mountedDisc={mountedDisc}
              mountedDiscFile={mountedDiscFile}
              installedBios={installedBios}
              inputMask={uiLocalMask}
              p2InputMask={uiP2Mask}
              captureBridgeRef={ejsCaptureRef}
              remoteStreamFrame={netplay.remoteStream}
              isHostStreamViewer={Boolean(
                netplay.room &&
                  !netplay.isHost &&
                  netplay.room.gameId === 'custom-psx' &&
                  !isCommercialDiscMounted,
              )}
              aiStatusNote={aiStatusNote}
              aiErrorNote={aiErrorNote}
              isPaused={isPaused}
              crtScanlines={crtScanlines}
              widescreen={widescreen}
              muted={muted}
              showVirtualPad={showVirtualPad}
              fps={fps}
              room={netplay.room}
              myPort={netplay.myPort}
              wsConnected={netplay.connected}
              rttMs={netplay.rttMs}
              isSignedIn={Boolean(user)}
              statusBanner={statusBanner}
              activeCheatCount={activeCheatsForCurrentGame}
              gameSharkActive={gsState.masterEnabled}
              aiAutoPlay={aiAutoPlay}
              aiPhase={aiPhase}
              onTogglePause={() => {
                engineRef.current.paused = !engineRef.current.paused;
                setIsPaused(engineRef.current.paused);
              }}
              onResetConsole={() => {
                resetAutoPlayAiContext(aiCtxRef.current);
                if (mountedDisc?.isExecutable && mountedDisc.exeBytes) {
                  mipsRef.current.loadPsxExe(mountedDisc.exeBytes);
                } else {
                  engineRef.current = createInitialEngineState(activeGame.id);
                }
                setIsPaused(false);
                psxSound.playBootChime();
              }}
              onToggleCrt={() => setCrtScanlines((v) => !v)}
              onToggleWidescreen={() => setWidescreen((v) => !v)}
              onToggleMute={() => {
                const next = !muted;
                setMuted(next);
                psxSound.setMuted(next);
              }}
              onToggleVirtualPad={() => setShowVirtualPad((v) => !v)}
              onToggleAiAutoPlay={() => {
                setAiAutoPlay((prev) => {
                  const next = !prev;
                  if (next) {
                    setAiErrorNote(null);
                    resetAutoPlayAiContext(aiCtxRef.current);
                    if (mountedDiscFile) {
                      showToast(
                        'AI Vision aktif: membaca layar game secara langsung agar setiap aksi tombol sinkron.',
                      );
                    } else {
                      showToast('AI Auto-Play aktif: menekan START, memilih New Game, lalu bermain otomatis.');
                    }
                  } else {
                    showToast('AI dimatikan. Kontrol manual aktif.');
                  }
                  return next;
                });
              }}
              onOpenGameShark={() => setShowGameSharkDrawer(true)}
              onSelectBuiltinGame={handleSelectBuiltinGame}
              onUploadDiscFile={handleUploadDiscFile}
              onInstallBiosFile={(file) => void handleInstallBiosFile(file)}
              onRemoveBios={() => void handleRemoveBios()}
              onEjectDisc={handleEjectDisc}
              onQuickSaveCloud={() => void handleQuickSaveCloud()}
              onQuickLoadCloud={handleQuickLoadCloud}
              onSyncSaveToRoom={() => void handleSyncSaveToRoom()}
              onSubmitLeaderboard={() => void handleSubmitLeaderboard()}
              onOpenMultiplayer={() => setActiveTab('multiplayer')}
              onEjsGameStarted={() => {
                ejsVisionRef.current.started = true;
                setEjsStarted(true);
              }}
              renderController={(fullscreenMode) =>
                showVirtualPad ? (
                  <DualShockController
                    activeMask={uiLocalMask}
                    remoteMask={uiRemoteMask}
                    assignedPort={netplay.room ? netplay.myPort : 1}
                    physicalGamepadName={physicalGamepadName}
                    pinnedBottom={padPinnedBottom}
                    fullscreenMode={fullscreenMode}
                    onTogglePinnedBottom={() => setPadPinnedBottom((v) => !v)}
                    onButtonHold={(btn, pressed) => {
                      if (pressed) touchMaskRef.current |= btn;
                      else touchMaskRef.current &= ~btn;
                    }}
                  />
                ) : null
              }
            />

            {showGameSharkDrawer && (
              <div
                className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setShowGameSharkDrawer(false);
                }}
              >
                <div className="w-full max-w-3xl max-h-[88vh] overflow-y-auto bg-[#0E1015] border border-white/15 rounded-t-2xl sm:rounded-2xl p-4 sm:p-5 shadow-2xl">
                  <GameSharkPanel
                    activeGameId={activeGameId}
                    activeGameTitle={activeGameTitle}
                    masterEnabled={gsState.masterEnabled}
                    cheats={gsState.cheats}
                    isTwoPlayerOnline={Boolean(netplay.room && netplay.hasTwoPlayers)}
                    compact
                    onToggleMaster={handleToggleGsMaster}
                    onToggleCheat={handleToggleGsCheat}
                    onAddCustomCheat={handleAddCustomGsCheat}
                    onDeleteCheat={handleDeleteGsCheat}
                    onClose={() => setShowGameSharkDrawer(false)}
                  />
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'multiplayer' && (
          <MultiplayerHub
            wsConnected={netplay.connected}
            rttMs={netplay.rttMs}
            room={netplay.room}
            myPort={netplay.myPort}
            isHost={netplay.isHost}
            roomError={netplay.roomError}
            playerDisplayName={playerDisplayName}
            isSignedIn={Boolean(user)}
            sharedSaves={sharedSaves}
            leaderboard={leaderboard}
            incomingSyncPacket={incomingSyncPacket}
            activeImportedGame={
              isCommercialDiscMounted && mountedDisc
                ? { title: mountedDisc.fileName, serial: mountedDisc.serial }
                : null
            }
            onCreateRoom={(name, gameId, isPublic, customGameTitle, customGameSerial) => {
              netplay.createRoom(
                name,
                gameId,
                playerDisplayName,
                user?.uid || 'guest',
                isPublic,
                customGameTitle,
                customGameSerial,
              );
            }}
            onJoinRoom={(code) => {
              netplay.joinRoom(code, playerDisplayName, user?.uid || 'guest');
            }}
            onLeaveRoom={netplay.leaveRoom}
            onSelectRoomGame={(gameId, customGameTitle, customGameSerial) =>
              netplay.selectRoomGame(gameId, customGameTitle, customGameSerial)
            }
            onSwapPort={(cid, port) => netplay.swapPlayerPort(cid, port)}
            onPushSaveToRoom={() => void handleSyncSaveToRoom()}
            onApplySyncedSave={handleApplySyncedSave}
            onApplySharedCloudSave={handleApplySharedCloudSave}
            onSendChat={netplay.sendChat}
            onGoToConsole={() => setActiveTab('console')}
          />
        )}

        {activeTab === 'memcard' && (
          <MemoryCardManager
            isSignedIn={Boolean(user)}
            activeSlot={activeMcrSlot}
            mcrBytes={mcrSlots[activeMcrSlot]}
            saveStates={saveStates}
            isSyncing={isSyncingCloud}
            hasRoom={Boolean(netplay.room)}
            onSelectSlot={setActiveMcrSlot}
            onSaveCurrentToBlock={(blockIdx) => {
              const stateData = serializeEngineState(engineRef.current);
              const preset =
                activeGame.id === 'ridge-apex'
                  ? 'car'
                  : activeGame.id === 'cyber-strikers'
                  ? 'mech'
                  : 'prism';
              const updated = writeBlockToMemoryCard(
                mcrSlots[activeMcrSlot],
                blockIdx,
                activeGame.serial,
                activeGame.title,
                stateData,
                preset,
              );
              setMcrSlots((prev) => ({ ...prev, [activeMcrSlot]: updated }));
              psxSound.playSaveChime();
            }}
            onLoadBlockToEmulator={(blockIdx) => {
              const payload = readPayloadFromBlock(mcrSlots[activeMcrSlot], blockIdx);
              if (payload) {
                if (typeof payload.gameId === 'string') {
                  const gId = payload.gameId as GameDefinition['id'];
                  if (gId === 'ridge-apex' || gId === 'cyber-strikers' || gId === 'valkyrie-grid') {
                    setMountedDisc(null);
                    setMountedDiscFile(null);
                    setActiveGameId(gId);
                    engineRef.current = createInitialEngineState(gId);
                  }
                }
                applySerializedState(engineRef.current, payload);
                psxSound.playSaveChime();
                setActiveTab('console');
                showToast(`Blok ${blockIdx} dimuat dari Memory Card Slot ${activeMcrSlot}.`);
              }
            }}
            onDeleteBlock={() => {
              psxSound.playTone(220, 0.08, 'square', 0.08);
            }}
            onShareBlockToRoom={(blockIdx) => {
              if (!netplay.room) return;
              const blockB64 = extractSingleBlockBase64(mcrSlots[activeMcrSlot], blockIdx);
              const payload = readPayloadFromBlock(mcrSlots[activeMcrSlot], blockIdx) || {};
              const blocks = parseMemoryCard(mcrSlots[activeMcrSlot]);
              const meta = blocks.find((b) => b.blockIndex === blockIdx);
              netplay.pushSaveToRoom(
                typeof payload.gameId === 'string' ? payload.gameId : activeGame.id,
                meta?.title || activeGame.title,
                meta?.serial || activeGame.serial,
                payload,
                blockB64,
              );
              psxSound.playSaveChime();
              showToast(`Blok ${blockIdx} dikirim ke Room ${netplay.room.code}.`);
            }}
            onImportMcrFile={(bytes) => {
              setMcrSlots((prev) => ({ ...prev, [activeMcrSlot]: bytes }));
            }}
            onSyncMcrToCloud={async () => {
              if (!user) return;
              setIsSyncingCloud(true);
              try {
                await saveMemoryCardToCloud(
                  user.uid,
                  activeMcrSlot,
                  `Memory Card Slot ${activeMcrSlot}`,
                  mcrSlots[activeMcrSlot],
                );
                psxSound.playSaveChime();
                showToast(`Memory Card Slot ${activeMcrSlot} berhasil disinkronkan ke Cloud.`);
              } finally {
                setIsSyncingCloud(false);
              }
            }}
            onLoadSaveState={(save) => {
              const gId = save.gameId as GameDefinition['id'];
              if (gId === 'ridge-apex' || gId === 'cyber-strikers' || gId === 'valkyrie-grid') {
                setMountedDisc(null);
                setMountedDiscFile(null);
                setActiveGameId(gId);
                engineRef.current = createInitialEngineState(gId);
              }
              applySerializedState(engineRef.current, save.stateData);
              psxSound.playSaveChime();
              setActiveTab('console');
              showToast(`Cloud Save State "${save.gameTitle}" dimuat.`);
            }}
            onDeleteSaveState={(saveId) => {
              void deleteCloudSaveState(saveId);
            }}
            onSignIn={handleSignIn}
          />
        )}

        {activeTab === 'gameshark' && (
          <GameSharkPanel
            activeGameId={activeGameId}
            activeGameTitle={activeGameTitle}
            masterEnabled={gsState.masterEnabled}
            cheats={gsState.cheats}
            isTwoPlayerOnline={Boolean(netplay.room && netplay.hasTwoPlayers)}
            onToggleMaster={handleToggleGsMaster}
            onToggleCheat={handleToggleGsCheat}
            onAddCustomCheat={handleAddCustomGsCheat}
            onDeleteCheat={handleDeleteGsCheat}
          />
        )}

        {activeTab === 'debug' && (
          <HardwareDebugPanel
            mipsSnapshot={mipsSnapshot}
            vramBuffer={mipsRef.current.vram}
            mountedDisc={mountedDisc}
          />
        )}
      </main>
    </div>
  );
}
