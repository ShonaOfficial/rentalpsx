import React, { useEffect, useRef, useState } from 'react';
import {
  createBlankMemoryCard,
  deleteBlockFromMemoryCard,
  parseMemoryCard,
  uint8ToBase64,
} from '../emulator/memoryCard';
import type { CloudSaveState, MemoryCardBlockSummary } from '../emulator/types';
import {
  Cloud,
  Download,
  HardDrive,
  Play,
  Plus,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';

interface MemoryCardManagerProps {
  isSignedIn: boolean;
  activeSlot: 1 | 2;
  mcrBytes: Uint8Array;
  saveStates: CloudSaveState[];
  isSyncing: boolean;
  hasRoom: boolean;
  onSelectSlot: (slot: 1 | 2) => void;
  onSaveCurrentToBlock: (blockIndex: number) => void;
  onLoadBlockToEmulator: (blockIndex: number) => void;
  onDeleteBlock: (blockIndex: number) => void;
  onShareBlockToRoom: (blockIndex: number) => void;
  onImportMcrFile: (bytes: Uint8Array) => void;
  onSyncMcrToCloud: () => void;
  onLoadSaveState: (save: CloudSaveState) => void;
  onDeleteSaveState: (saveId: string) => void;
  onSignIn: () => void;
}

const PsxBlockIcon: React.FC<{ block: MemoryCardBlockSummary }> = ({ block }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, 16, 16);
    if (block.status === 'free') {
      ctx.fillStyle = '#12151C';
      ctx.fillRect(0, 0, 16, 16);
      return;
    }

    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const palIdx = block.iconPixels[y * 16 + x] ?? 0;
        ctx.fillStyle = block.iconColors[palIdx] || '#1e293b';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }, [block]);

  return (
    <canvas
      ref={ref}
      width={16}
      height={16}
      className="w-10 h-10 rounded border border-white/10 bg-[#0E1015] pixelated shrink-0"
    />
  );
};

export const MemoryCardManager: React.FC<MemoryCardManagerProps> = ({
  isSignedIn,
  activeSlot,
  mcrBytes,
  saveStates,
  isSyncing,
  hasRoom,
  onSelectSlot,
  onSaveCurrentToBlock,
  onLoadBlockToEmulator,
  onDeleteBlock,
  onShareBlockToRoom,
  onImportMcrFile,
  onSyncMcrToCloud,
  onLoadSaveState,
  onDeleteSaveState,
  onSignIn,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const blocks = parseMemoryCard(mcrBytes);
  const usedCount = blocks.filter((b) => b.status === 'used').length;

  const handleDownloadMcr = () => {
    const copy = new Uint8Array(mcrBytes);
    const blob = new Blob([copy], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `psx_cloud_slot${activeSlot}.mcr`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage(`Memory Card Slot ${activeSlot} (.mcr 128 KB) diunduh.`);
  };

  const handleUploadMcr = async (file: File) => {
    const buf = new Uint8Array(await file.arrayBuffer());
    if (buf.length < 131072) {
      setMessage('File .mcr harus berukuran 128 KB (131.072 bytes).');
      return;
    }
    onImportMcrFile(buf.subarray(0, 131072));
    setMessage(`File ${file.name} berhasil dimuat ke Slot ${activeSlot}.`);
  };

  const handleFormatSlot = () => {
    onImportMcrFile(createBlankMemoryCard());
    setMessage(`Memory Card Slot ${activeSlot} diformat ulang (15 blok kosong).`);
  };

  return (
    <div className="space-y-6">
      {!isSignedIn && (
        <div className="bg-[#161922] border border-white/10 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Sinkronisasi Cloud Memory Card</h2>
            <p className="text-xs text-slate-400 mt-1">
              Masuk dengan akun Google untuk menyimpan Memory Card 15-blok (.mcr) dan Save State ke Firestore secara permanen.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="px-4 py-2 text-xs font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Masuk untuk Cloud Sync
          </button>
        </div>
      )}

      {/* Memory Card 15-Block Manager */}
      <section className="bg-[#161922] border border-white/10 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-4 h-4 text-[#4C6EF5]" />
              <h2 className="text-base font-semibold text-white">
                PS1 Virtual Memory Card (128 KB · 15 Blok)
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1 font-mono">
              Slot {activeSlot} · {usedCount}/15 Blok Terpakai · {(15 - usedCount) * 8} KB Kosong
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#12151C] border border-white/10 rounded-lg">
              <button
                type="button"
                onClick={() => onSelectSlot(1)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeSlot === 1 ? 'bg-[#3B5BDB] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Slot 1
              </button>
              <button
                type="button"
                onClick={() => onSelectSlot(2)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeSlot === 2 ? 'bg-[#3B5BDB] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Slot 2
              </button>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".mcr,.mcd,.gme"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadMcr(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import .mcr</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMcr}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .mcr</span>
            </button>
            <button
              type="button"
              onClick={handleFormatSlot}
              className="px-3 py-2 text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Format Slot
            </button>
            {isSignedIn && (
              <button
                type="button"
                disabled={isSyncing}
                onClick={onSyncMcrToCloud}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>{isSyncing ? 'Menyimpan...' : 'Sync ke Cloud'}</span>
              </button>
            )}
          </div>
        </div>

        {message && (
          <div className="px-3.5 py-2 text-xs text-slate-200 bg-[#1C202B] border border-white/10 rounded-lg">
            {message}
          </div>
        )}

        {/* 15 Blocks Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {blocks.map((block) => (
            <div
              key={block.blockIndex}
              className="bg-[#12151C] border border-white/10 rounded-lg p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <PsxBlockIcon block={block} />
                <div className="min-w-0">
                  <div className="text-xs font-mono text-slate-400">
                    Blok {String(block.blockIndex).padStart(2, '0')} · {block.status === 'used' ? `${block.sizeKb} KB` : 'Kosong'}
                  </div>
                  <div className="text-sm font-medium text-white truncate">
                    {block.title}
                  </div>
                  {block.status === 'used' && (
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {block.serial}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {block.status === 'free' ? (
                  <button
                    type="button"
                    onClick={() => onSaveCurrentToBlock(block.blockIndex)}
                    title="Simpan game aktif ke blok ini"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#1C202B] hover:bg-[#3B5BDB] border border-white/10 text-slate-200 hover:text-white rounded-md transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Simpan</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onLoadBlockToEmulator(block.blockIndex)}
                      title="Muat blok ini ke emulator"
                      className="p-2 bg-[#1C202B] hover:bg-[#3B5BDB] border border-white/10 text-slate-200 hover:text-white rounded-md transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                    {hasRoom && (
                      <button
                        type="button"
                        onClick={() => onShareBlockToRoom(block.blockIndex)}
                        title="Kirim blok ke pemain di Room Multiplayer"
                        className="p-2 bg-[#1C202B] hover:bg-emerald-600 border border-white/10 text-slate-200 hover:text-white rounded-md transition-colors"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const updated = deleteBlockFromMemoryCard(mcrBytes, block.blockIndex);
                        onImportMcrFile(updated);
                        onDeleteBlock(block.blockIndex);
                      }}
                      title="Hapus blok"
                      className="p-2 bg-[#1C202B] hover:bg-red-600 border border-white/10 text-slate-300 hover:text-white rounded-md transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="text-[11px] font-mono text-slate-500">
          Format standar Sony PlayStation MCR ({uint8ToBase64(mcrBytes).length.toLocaleString()} chars Base64 cloud payload).
        </div>
      </section>

      {/* Cloud Save States (Slots 1-8) */}
      <section className="bg-[#161922] border border-white/10 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div>
            <h2 className="text-base font-semibold text-white">Cloud Save States (Snapshot Instan)</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Snapshot keadaan memori game tersinkronisasi lintas perangkat melalui Firestore.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">{saveStates.length} tersimpan</span>
        </div>

        {saveStates.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400">
            Belum ada Cloud Save State. Tekan tombol <span className="text-white font-medium">Cloud Save</span> di tab Console untuk membuat snapshot pertama.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {saveStates.map((save) => (
              <div
                key={save.id}
                className="bg-[#12151C] border border-white/10 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="aspect-[4/3] bg-black border-b border-white/10 flex items-center justify-center overflow-hidden">
                  {save.thumbnailDataUrl ? (
                    <img
                      src={save.thumbnailDataUrl}
                      alt={`${save.gameTitle} save preview`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover pixelated"
                    />
                  ) : (
                    <HardDrive className="w-8 h-8 text-slate-600" />
                  )}
                </div>
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-slate-400">
                      Slot {save.slot} · {save.serial}
                    </div>
                    <div className="text-sm font-semibold text-white truncate mt-0.5">
                      {save.gameTitle}
                    </div>
                    <div className="text-xs text-slate-400 font-mono mt-1">
                      Playtime {Math.floor(save.playTimeSeconds)}s
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onLoadSaveState(save)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] text-white rounded-lg transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Muat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSaveState(save.id)}
                      aria-label="Delete save state"
                      className="p-2 bg-[#1C202B] hover:bg-red-600 border border-white/10 text-slate-300 hover:text-white rounded-lg transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
