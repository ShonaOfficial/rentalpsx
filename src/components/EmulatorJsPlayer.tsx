import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { InstalledBios } from '../emulator/biosStorage';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export interface EjsCaptureResult {
  dataUrl: string | null;
  meanLuma: number;
  error?: string;
}

export type EjsCaptureFn = (
  quality?: number,
  width?: number,
  height?: number,
) => Promise<EjsCaptureResult>;

interface EmulatorJsPlayerProps {
  gameFile: File;
  bios: InstalledBios | null;
  inputMask: number;
  p2InputMask?: number;
  aspectClass: string;
  captureBridgeRef?: React.MutableRefObject<EjsCaptureFn | null>;
  onGameStarted?: () => void;
}

export const EmulatorJsPlayer: React.FC<EmulatorJsPlayerProps> = ({
  gameFile,
  bios,
  inputMask,
  p2InputMask = 0,
  aspectClass,
  captureBridgeRef,
  onGameStarted,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onGameStartedRef = useRef(onGameStarted);
  const pendingCapturesRef = useRef<Map<number, (res: EjsCaptureResult) => void>>(new Map());
  const reqSeqRef = useRef(1);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gameUrl, setGameUrl] = useState<string | null>(null);
  const [biosUrl, setBiosUrl] = useState<string | null>(null);

  useEffect(() => {
    onGameStartedRef.current = onGameStarted;
  }, [onGameStarted]);

  useEffect(() => {
    const url = URL.createObjectURL(gameFile);
    setGameUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [gameFile]);

  useEffect(() => {
    if (!bios) {
      setBiosUrl(null);
      return;
    }
    const copy = new Uint8Array(bios.bytes.byteLength);
    copy.set(bios.bytes);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    setBiosUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [bios]);

  // Expose on-demand single-frame JPEG capture for both Gemini Vision AI and Host->Guest 2P streaming
  useEffect(() => {
    if (!captureBridgeRef) return;
    captureBridgeRef.current = (quality = 0.6, width = 320, height = 240) =>
      new Promise<EjsCaptureResult>((resolve) => {
        const win = iframeRef.current?.contentWindow;
        if (!win) {
          resolve({ dataUrl: null, meanLuma: 0, error: 'iframe_not_ready' });
          return;
        }
        const reqId = reqSeqRef.current++;
        const timeout = window.setTimeout(() => {
          pendingCapturesRef.current.delete(reqId);
          resolve({ dataUrl: null, meanLuma: 0, error: 'capture_timeout' });
        }, 1400);
        pendingCapturesRef.current.set(reqId, (res) => {
          window.clearTimeout(timeout);
          resolve(res);
        });
        win.postMessage({ type: 'psx_ejs_capture_req', reqId, quality, width, height }, '*');
      });
    return () => {
      if (captureBridgeRef) captureBridgeRef.current = null;
      pendingCapturesRef.current.clear();
    };
  }, [captureBridgeRef, gameUrl, biosUrl, reloadNonce]);

  useEffect(() => {
    setLoadError(null);
    const onMessage = (e: MessageEvent) => {
      if (!e.data || typeof e.data !== 'object') return;
      if (e.data.type === 'psx_ejs_error') {
        setLoadError(
          typeof e.data.message === 'string'
            ? e.data.message
            : 'Gagal memuat core WebAssembly PCSX-ReARMed.',
        );
      } else if (e.data.type === 'psx_ejs_started') {
        onGameStartedRef.current?.();
      } else if (e.data.type === 'psx_ejs_capture_res' && typeof e.data.reqId === 'number') {
        const cb = pendingCapturesRef.current.get(e.data.reqId);
        if (cb) {
          pendingCapturesRef.current.delete(e.data.reqId);
          cb({
            dataUrl: typeof e.data.dataUrl === 'string' ? e.data.dataUrl : null,
            meanLuma: typeof e.data.meanLuma === 'number' ? e.data.meanLuma : 0,
            error: typeof e.data.error === 'string' ? e.data.error : undefined,
          });
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [gameUrl, biosUrl, reloadNonce]);

  // Bridge Port 1 (local DualShock / keyboard / AI) and Port 2 (online netplay guest) into PCSX-ReARMed
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage({ type: 'psx_ejs_input', port: 0, mask: inputMask }, '*');
  }, [inputMask, gameUrl, biosUrl, reloadNonce]);

  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage({ type: 'psx_ejs_input', port: 1, mask: p2InputMask }, '*');
  }, [p2InputMask, gameUrl, biosUrl, reloadNonce]);

  const srcDoc = useMemo(() => {
    if (!gameUrl) return '';
    const safeGameUrl = JSON.stringify(gameUrl);
    const safeGameName = JSON.stringify(gameFile.name);
    const safeBiosUrl = biosUrl ? JSON.stringify(biosUrl) : 'null';
    const biosMode = biosUrl ? 'auto' : 'hle';

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #000;
      overflow: hidden;
      font-family: system-ui, sans-serif;
    }
    #game {
      width: 100%;
      height: 100%;
    }
    /* Pure CSS suppression of EmulatorJS's overlapping mobile touch overlay — zero DOM mutation overhead */
    #ejs_virtualGamepad_parent,
    .ejs_virtualGamepad_parent,
    .ejs_virtualGamepad_left,
    .ejs_virtualGamepad_right,
    .ejs_virtualGamepad_bottom,
    .ejs_virtualGamepad_top,
    .ejs_virtualGamepad_button,
    .ejs_touch_overlay {
      display: none !important;
      pointer-events: none !important;
      visibility: hidden !important;
    }
  </style>
</head>
<body>
  <div id="game"></div>
  <script>
    window.EJS_player = '#game';
    window.EJS_core = 'psx';
    window.EJS_gameUrl = ${safeGameUrl};
    window.EJS_gameName = ${safeGameName};
    window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
    window.EJS_startOnLoaded = true;
    window.EJS_color = '#3B5BDB';
    window.EJS_backgroundBlur = true;
    window.EJS_AdUrl = '';
    window.EJS_disableCue = false;
    window.EJS_defaultOptions = {
      'pcsx_rearmed_bios': '${biosMode}',
      'pcsx_rearmed_pad1type': 'dualshock',
      'pcsx_rearmed_pad2type': 'dualshock',
      'pcsx_rearmed_dithering': 'enabled'
    };
    const _bios = ${safeBiosUrl};
    if (_bios) {
      window.EJS_biosUrl = _bios;
    }

    let hasNotifiedStarted = false;
    const lastMaskByPort = [0, 0];
    const prevMaskByPort = [0, 0];

    // RetroPad button IDs matching PCSX-ReARMed in EmulatorJS
    const BUTTON_MAP = [
      { bit: 1 << 0, id: 2 },   // SELECT
      { bit: 1 << 3, id: 3 },   // START
      { bit: 1 << 4, id: 4 },   // UP
      { bit: 1 << 5, id: 7 },   // RIGHT
      { bit: 1 << 6, id: 5 },   // DOWN
      { bit: 1 << 7, id: 6 },   // LEFT
      { bit: 1 << 8, id: 12 },  // L2
      { bit: 1 << 9, id: 13 },  // R2
      { bit: 1 << 10, id: 10 }, // L1
      { bit: 1 << 11, id: 11 }, // R1
      { bit: 1 << 12, id: 9 },  // TRIANGLE
      { bit: 1 << 13, id: 8 },  // CIRCLE
      { bit: 1 << 14, id: 0 },  // CROSS
      { bit: 1 << 15, id: 1 }   // SQUARE
    ];

    const getSimFn = () => {
      const emu = window.EJS_emulator;
      const gm = emu && emu.gameManager;
      if (!gm) return null;
      if (typeof gm.simulateInput === 'function') {
        return (player, id, val) => gm.simulateInput(player, id, val);
      }
      if (gm.functions && typeof gm.functions.simulateInput === 'function') {
        return (player, id, val) => gm.functions.simulateInput(player, id, val);
      }
      return null;
    };

    const applyInputMask = (port, nextMask, forceAll) => {
      const simFn = getSimFn();
      if (!simFn) return;
      const p = port === 1 ? 1 : 0;
      const changed = forceAll ? 0xffff : (nextMask ^ prevMaskByPort[p]);
      if (!changed) return;
      for (let i = 0; i < BUTTON_MAP.length; i++) {
        const b = BUTTON_MAP[i];
        if (!forceAll && (changed & b.bit) === 0) continue;
        const pressed = (nextMask & b.bit) !== 0;
        try {
          simFn(p, b.id, pressed ? 1 : 0);
        } catch {}
      }
      prevMaskByPort[p] = nextMask;
    };

    const emitStartedOnce = () => {
      if (hasNotifiedStarted) return;
      hasNotifiedStarted = true;
      window.parent.postMessage({ type: 'psx_ejs_started' }, '*');
      if (lastMaskByPort[0] !== 0) applyInputMask(0, lastMaskByPort[0], true);
      if (lastMaskByPort[1] !== 0) applyInputMask(1, lastMaskByPort[1], true);
    };

    window.EJS_onGameStart = emitStartedOnce;

    // Read-only startup poll (stops immediately once game reports ready)
    const startPoll = setInterval(() => {
      const emu = window.EJS_emulator;
      if (emu && (emu.started || getSimFn())) {
        const canvas = document.querySelector('#game canvas');
        if (canvas && canvas.width > 0 && canvas.height > 0) {
          emitStartedOnce();
          clearInterval(startPoll);
        }
      }
    }, 500);

    // Reusable offscreen canvas for on-demand single-frame capture (used by Gemini Vision AI & 2P Stream)
    const capCanvas = document.createElement('canvas');
    capCanvas.width = 320;
    capCanvas.height = 240;
    const capCtx = capCanvas.getContext('2d', { willReadFrequently: true });

    const captureFrame = (reqId, quality, width, height) => {
      requestAnimationFrame(() => {
        const gameCanvas = document.querySelector('#game canvas');
        if (!gameCanvas || gameCanvas.width === 0 || gameCanvas.height === 0 || !capCtx) {
          window.parent.postMessage({ type: 'psx_ejs_capture_res', reqId, dataUrl: null, meanLuma: 0, error: 'no_canvas' }, '*');
          return;
        }
        try {
          const w = typeof width === 'number' ? Math.max(160, Math.min(640, Math.round(width))) : 320;
          const h = typeof height === 'number' ? Math.max(120, Math.min(480, Math.round(height))) : 240;
          if (capCanvas.width !== w || capCanvas.height !== h) {
            capCanvas.width = w;
            capCanvas.height = h;
          }
          capCtx.drawImage(gameCanvas, 0, 0, w, h);
          // Sample mean brightness on sparse grid so we can detect unreadable black WebGL buffers
          const px = capCtx.getImageData(0, 0, w, h).data;
          let sum = 0;
          let count = 0;
          const step = Math.max(64, Math.floor(px.length / 400) * 4);
          for (let i = 0; i < px.length; i += step) {
            sum += (px[i] * 3 + px[i + 1] * 6 + px[i + 2]) / 10;
            count++;
          }
          const meanLuma = count > 0 ? sum / count : 0;
          const q = typeof quality === 'number' ? Math.max(0.3, Math.min(0.88, quality)) : 0.6;
          const dataUrl = capCanvas.toDataURL('image/jpeg', q);
          window.parent.postMessage({ type: 'psx_ejs_capture_res', reqId, dataUrl, meanLuma }, '*');
        } catch {
          window.parent.postMessage({ type: 'psx_ejs_capture_res', reqId, dataUrl: null, meanLuma: 0, error: 'canvas_unreadable' }, '*');
        }
      });
    };

    window.addEventListener('message', (event) => {
      if (!event.data || typeof event.data !== 'object') return;
      if (event.data.type === 'psx_ejs_input') {
        const p = event.data.port === 1 ? 1 : 0;
        const nextMask = event.data.mask | 0;
        lastMaskByPort[p] = nextMask;
        if (hasNotifiedStarted) {
          applyInputMask(p, nextMask, false);
        }
      } else if (event.data.type === 'psx_ejs_capture_req' && typeof event.data.reqId === 'number') {
        captureFrame(event.data.reqId, event.data.quality, event.data.width, event.data.height);
      }
    });
  </script>
  <script
    src="https://cdn.emulatorjs.org/stable/data/loader.js"
    onerror="window.parent.postMessage({ type: 'psx_ejs_error', message: 'Tidak dapat mengunduh core PCSX-ReARMed dari CDN (periksa koneksi internet atau pemblokir iklan).' }, '*');"
  ></script>
</body>
</html>`;
  }, [gameUrl, biosUrl, gameFile.name, reloadNonce]);

  if (loadError) {
    return (
      <div className={`w-full bg-[#090B10] border border-white/10 rounded-lg p-6 flex flex-col items-center justify-center text-center gap-3 ${aspectClass}`}>
        <AlertTriangle className="w-7 h-7 text-amber-400" />
        <p className="text-sm font-medium text-white">Core WebAssembly PS1 gagal dimuat</p>
        <p className="text-xs text-slate-400 max-w-md leading-relaxed">{loadError}</p>
        <button
          type="button"
          onClick={() => {
            setLoadError(null);
            setReloadNonce((n) => n + 1);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] text-white rounded-lg transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Muat Ulang Emulator</span>
        </button>
      </div>
    );
  }

  if (!srcDoc) {
    return (
      <div className={`w-full bg-black flex items-center justify-center text-xs text-slate-400 ${aspectClass}`}>
        Menyiapkan disc image...
      </div>
    );
  }

  return (
    <iframe
      ref={iframeRef}
      key={`${gameFile.name}_${gameFile.size}_${bios?.id || 'hle'}_${reloadNonce}`}
      title={`PS1 WebAssembly Emulator - ${gameFile.name}`}
      srcDoc={srcDoc}
      sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-downloads"
      allow="autoplay; fullscreen; gamepad; clipboard-read; clipboard-write"
      className="w-full h-full border-0 block bg-black"
    />
  );
};
