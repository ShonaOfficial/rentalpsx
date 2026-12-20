import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { TopBar, type AppTab } from './components/TopBar';
import { ConsoleViewport } from './components/ConsoleViewport';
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
} from './emulator/autoPlayAi';
import {
  applyGameSharkToMips,
  deriveActiveEffects,
  loadStoredGameShark,
  saveStoredGameShark,
  type GameSharkCheat,
} from './emulator/gameShark';
import { parsePlayStationFile } from './emulator/discAndExeParser';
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
  const [isPaused, setIsPaused] = useState(false);
  const [crtScanlines, setCrtScanlines] = useState(true);
  const [widescreen, setWidescreen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showVirtualPad, setShowVirtualPad] = useState(true);
  const [padPinnedBottom, setPadPinnedBottom] = useState(false);
  const [showGameSharkDrawer, setShowGameSharkDrawer] = useState(false);
  const [aiAutoPlay, setAiAutoPlay] = useState(false);
  const [aiPhase, setAiPhase] = useState<AiPhase>('off');
  const [gsState, setGsState] = useState<{ masterEnabled: boolean; cheats: GameSharkCheat[] }>(() =>
    loadStoredGameShark(),
  );
  const [fps, setFps] = useState(60);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Controller states
  const [uiLocalMask, setUiLocalMask] = useState(0);
  const [uiRemoteMask, setUiRemoteMask] = useState(0);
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

  useEffect(() => {
    aiEnabledRef.current = aiAutoPlay;
    if (!aiAutoPlay) {
      aiLastPhaseRef.current = 'off';
      setAiPhase('off');
    } else {
      resetAutoPlayAiContext(aiCtxRef.current);
    }
  }, [aiAutoPlay]);

  useEffect(() => {
    gsMasterRef.current = gsState.masterEnabled;
    gsCheatsRef.current = gsState.cheats;
    saveStoredGameShark(gsState.masterEnabled, gsState.cheats);
  }, [gsState]);

  const showToast = useCallback((msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((cur) => (cur === msg ? null : cur));
    }, 4500);
  }, []);

  // Netplay Hook
  const handleRemoteInput = useCallback((port: 1 | 2, input: ControllerState) => {
    if (port === 1) remoteP1Ref.current = input;
    else remoteP2Ref.current = input;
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
      gId !== activeGameId
    ) {
      setMountedDisc(null);
      setActiveGameId(gId);
      engineRef.current = createInitialEngineState(gId);
      psxSound.playBootChime();
    }
  }, [netplay.room?.gameId, activeGameId]);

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

        if (aiEnabledRef.current) {
          const aiResult = computeAutoPlayInput(
            engineRef.current,
            activeGameId,
            Boolean(mountedDisc?.isExecutable),
            aiCtxRef.current,
            engineRef.current.frame,
          );
          localInput = aiResult.input;
          localMask = aiResult.input.mask;
          if (aiLastPhaseRef.current !== aiResult.phase) {
            aiLastPhaseRef.current = aiResult.phase;
            setAiPhase(aiResult.phase);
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

        // Send local input to netplay room if changed or active
        if (netplay.room && netplay.myPort !== 0) {
          if (localMask !== lastSentInputMaskRef.current || localMask !== 0) {
            netplay.sendInputFrame(localInput, engineRef.current.frame);
            lastSentInputMaskRef.current = localMask;
          }
        }

        const p1: ControllerState =
          netplay.room && netplay.myPort === 2 ? remoteP1Ref.current : netplay.myPort === 0 && netplay.room ? remoteP1Ref.current : localInput;
        const p2: ControllerState =
          netplay.room && netplay.myPort === 2 ? localInput : remoteP2Ref.current;

        if (mountedDisc?.isExecutable && activeGameId === 'custom-psx') {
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
  }, [activeGameId, mountedDisc, activeTab, netplay.room, netplay.myPort, netplay.isHost, netplay.hasTwoPlayers, netplay.sendInputFrame, netplay.sendStateSnapshot]);

  const activeGame =
    BUILTIN_GAMES.find((g) => g.id === activeGameId) || BUILTIN_GAMES[0];

  const handleSelectBuiltinGame = (gameId: GameDefinition['id']) => {
    setMountedDisc(null);
    setActiveGameId(gameId);
    engineRef.current = createInitialEngineState(gameId);
    setIsPaused(false);
    psxSound.playBootChime();
    if (netplay.room && netplay.isHost) {
      netplay.selectRoomGame(gameId);
    }
    showToast(`Disc dimuat: ${BUILTIN_GAMES.find((g) => g.id === gameId)?.title}`);
  };

  const handleUploadDiscFile = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const meta = parsePlayStationFile(bytes, file.name);
    setMountedDisc(meta);
    if (meta.isExecutable && meta.exeBytes) {
      mipsRef.current.loadPsxExe(meta.exeBytes);
      setActiveGameId('custom-psx');
      setMipsSnapshot(mipsRef.current.getSnapshot());
      psxSound.playBootChime();
      showToast(`PS-X EXE dimuat: ${meta.fileName} (PC: 0x${meta.pc0.toString(16)})`);
    } else {
      setMipsSnapshot(mipsRef.current.getSnapshot());
      showToast(`${meta.fileName} diinspeksi (${meta.format} · ${meta.serial}). Lihat tab Hardware Debug.`);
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
                    resetAutoPlayAiContext(aiCtxRef.current);
                    showToast('AI Auto-Play aktif: menekan START, memilih New Game, lalu bermain otomatis.');
                  } else {
                    showToast('AI dimatikan. Kontrol manual aktif.');
                  }
                  return next;
                });
              }}
              onOpenGameShark={() => setShowGameSharkDrawer(true)}
              onSelectBuiltinGame={handleSelectBuiltinGame}
              onUploadDiscFile={handleUploadDiscFile}
              onQuickSaveCloud={() => void handleQuickSaveCloud()}
              onQuickLoadCloud={handleQuickLoadCloud}
              onSyncSaveToRoom={() => void handleSyncSaveToRoom()}
              onSubmitLeaderboard={() => void handleSubmitLeaderboard()}
              onOpenMultiplayer={() => setActiveTab('multiplayer')}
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
            onCreateRoom={(name, gameId, isPublic) => {
              netplay.createRoom(name, gameId, playerDisplayName, user?.uid || 'guest', isPublic);
            }}
            onJoinRoom={(code) => {
              netplay.joinRoom(code, playerDisplayName, user?.uid || 'guest');
            }}
            onLeaveRoom={netplay.leaveRoom}
            onSelectRoomGame={(gameId) => netplay.selectRoomGame(gameId)}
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
