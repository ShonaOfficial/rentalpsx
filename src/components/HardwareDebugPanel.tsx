import React, { useEffect, useRef } from 'react';
import type { MipsSnapshot } from '../emulator/mipsR3000';
import type { DiscMetadata } from '../emulator/types';
import { Cpu, HardDrive, Terminal } from 'lucide-react';

interface HardwareDebugPanelProps {
  mipsSnapshot: MipsSnapshot | null;
  vramBuffer: Uint16Array | null;
  mountedDisc: DiscMetadata | null;
}

const REG_NAMES = [
  'zero', 'at', 'v0', 'v1', 'a0', 'a1', 'a2', 'a3',
  't0', 't1', 't2', 't3', 't4', 't5', 't6', 't7',
  's0', 's1', 's2', 's3', 's4', 's5', 's6', 's7',
  't8', 't9', 'k0', 'k1', 'gp', 'sp', 'fp', 'ra',
];

function hex32(n: number): string {
  return '0x' + (n >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

export const HardwareDebugPanel: React.FC<HardwareDebugPanelProps> = ({
  mipsSnapshot,
  vramBuffer,
  mountedDisc,
}) => {
  const vramCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = vramCanvasRef.current;
    if (!canvas || !vramBuffer) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(512, 256);
    const out = img.data;
    for (let y = 0; y < 256; y++) {
      const sy = y * 2;
      for (let x = 0; x < 512; x++) {
        const sx = x * 2;
        const px = vramBuffer[sy * 1024 + sx];
        const idx = (y * 512 + x) * 4;
        out[idx] = ((px & 0x1f) * 255) >> 5;
        out[idx + 1] = (((px >> 5) & 0x1f) * 255) >> 5;
        out[idx + 2] = (((px >> 10) & 0x1f) * 255) >> 5;
        out[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [vramBuffer, mipsSnapshot?.cycles]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* MIPS R3000A CPU Registers */}
        <section className="lg:col-span-6 bg-[#161922] border border-white/10 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 pb-4 mb-4 border-b border-white/10">
            <div className="flex items-center gap-2.5">
              <Cpu className="w-4 h-4 text-[#4C6EF5]" />
              <h2 className="text-base font-semibold text-white">MIPS R3000A Registers</h2>
            </div>
            <span className="text-xs font-mono text-slate-400">
              {mipsSnapshot ? `${mipsSnapshot.cycles.toLocaleString()} cycles` : '33.8688 MHz Core'}
            </span>
          </div>

          {mipsSnapshot ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                <div className="bg-[#1C202B] border border-white/10 rounded-lg px-3 py-2">
                  <div className="text-slate-400">PC</div>
                  <div className="text-white mt-0.5">{hex32(mipsSnapshot.pc)}</div>
                </div>
                <div className="bg-[#1C202B] border border-white/10 rounded-lg px-3 py-2">
                  <div className="text-slate-400">HI</div>
                  <div className="text-white mt-0.5">{hex32(mipsSnapshot.hi)}</div>
                </div>
                <div className="bg-[#1C202B] border border-white/10 rounded-lg px-3 py-2">
                  <div className="text-slate-400">LO</div>
                  <div className="text-white mt-0.5">{hex32(mipsSnapshot.lo)}</div>
                </div>
                <div className="bg-[#1C202B] border border-white/10 rounded-lg px-3 py-2">
                  <div className="text-slate-400">SR</div>
                  <div className="text-white mt-0.5">{hex32(mipsSnapshot.sr)}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-1.5 text-xs font-mono bg-[#12151C] border border-white/10 rounded-lg p-4">
                {REG_NAMES.map((name, i) => (
                  <div key={name} className="flex items-center justify-between py-0.5">
                    <span className="text-slate-400">${name}</span>
                    <span className="text-slate-200">{hex32(mipsSnapshot.regs[i] || 0)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400 py-10 text-center">
              Muat file homebrew PS-X EXE atau ISO/BIN melalui tab Console untuk melihat register CPU MIPS R3000A secara langsung.
            </div>
          )}
        </section>

        {/* Disc / EXE Header & VRAM Viewer */}
        <section className="lg:col-span-6 bg-[#161922] border border-white/10 rounded-xl p-6 flex flex-col gap-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/10">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-4 h-4 text-[#4C6EF5]" />
              <h2 className="text-base font-semibold text-white">1024×512 RGB555 VRAM & Disc Info</h2>
            </div>
            <span className="text-xs font-mono text-slate-400">
              {mountedDisc ? mountedDisc.serial : 'No External Disc'}
            </span>
          </div>

          <div className="bg-[#0B0D12] border border-white/10 rounded-lg overflow-hidden">
            <canvas
              ref={vramCanvasRef}
              width={512}
              height={256}
              className="w-full aspect-[2/1] pixelated block"
            />
          </div>

          {mountedDisc ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono">
              <div className="bg-[#1C202B] border border-white/10 rounded-lg p-3">
                <div className="text-slate-400">Format</div>
                <div className="text-white mt-0.5 truncate">{mountedDisc.format}</div>
              </div>
              <div className="bg-[#1C202B] border border-white/10 rounded-lg p-3">
                <div className="text-slate-400">Boot Path</div>
                <div className="text-white mt-0.5 truncate">{mountedDisc.bootPath}</div>
              </div>
              <div className="bg-[#1C202B] border border-white/10 rounded-lg p-3">
                <div className="text-slate-400">Region</div>
                <div className="text-white mt-0.5 truncate">{mountedDisc.region}</div>
              </div>
              <div className="bg-[#1C202B] border border-white/10 rounded-lg p-3">
                <div className="text-slate-400">PC0</div>
                <div className="text-white mt-0.5">{hex32(mountedDisc.pc0)}</div>
              </div>
              <div className="bg-[#1C202B] border border-white/10 rounded-lg p-3">
                <div className="text-slate-400">RAM Base</div>
                <div className="text-white mt-0.5">{hex32(mountedDisc.ramBase)}</div>
              </div>
              <div className="bg-[#1C202B] border border-white/10 rounded-lg p-3">
                <div className="text-slate-400">File Size</div>
                <div className="text-white mt-0.5">{(mountedDisc.fileSize / 1024).toFixed(1)} KB</div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Menjalankan game bawaan pada renderer software 320×240. Unggah file `.exe`, `.iso`, atau `.bin` untuk menginspeksi `SYSTEM.CNF` dan framebuffer VRAM MIPS secara langsung.
            </p>
          )}
        </section>
      </div>

      {/* BIOS TTY Log */}
      <section className="bg-[#161922] border border-white/10 rounded-xl p-6">
        <div className="flex items-center gap-2.5 pb-3 mb-4 border-b border-white/10">
          <Terminal className="w-4 h-4 text-[#4C6EF5]" />
          <h3 className="text-sm font-semibold text-white">BIOS Kernel TTY Output</h3>
        </div>
        <div className="bg-[#0B0D12] border border-white/10 rounded-lg p-4 h-40 overflow-y-auto font-mono text-xs text-slate-300 space-y-1">
          {mipsSnapshot && mipsSnapshot.ttyLogs.length > 0 ? (
            mipsSnapshot.ttyLogs.map((line, i) => <div key={i}>{line}</div>)
          ) : (
            <div className="text-slate-500">Menunggu output BIOS A0h/B0h TTY dari executable PS-X...</div>
          )}
        </div>
      </section>
    </div>
  );
};
