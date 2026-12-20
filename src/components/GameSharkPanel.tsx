import React, { useMemo, useState } from 'react';
import {
  parseGameSharkLine,
  type GameSharkCheat,
} from '../emulator/gameShark';
import { BUILTIN_GAMES } from '../emulator/psxGamesEngine';
import type { GameDefinition } from '../emulator/types';
import { Plus, Power, ShieldAlert, Trash2 } from 'lucide-react';

interface GameSharkPanelProps {
  activeGameId: GameDefinition['id'];
  activeGameTitle: string;
  masterEnabled: boolean;
  cheats: GameSharkCheat[];
  isTwoPlayerOnline: boolean;
  compact?: boolean;
  onToggleMaster: () => void;
  onToggleCheat: (id: string) => void;
  onAddCustomCheat: (cheat: Omit<GameSharkCheat, 'id' | 'isBuiltin'>) => void;
  onDeleteCheat: (id: string) => void;
  onClose?: () => void;
}

export const GameSharkPanel: React.FC<GameSharkPanelProps> = ({
  activeGameId,
  activeGameTitle,
  masterEnabled,
  cheats,
  isTwoPlayerOnline,
  compact = false,
  onToggleMaster,
  onToggleCheat,
  onAddCustomCheat,
  onDeleteCheat,
  onClose,
}) => {
  const [filterMode, setFilterMode] = useState<'current' | 'all'>('current');
  const [titleInput, setTitleInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [codeInput, setCodeInput] = useState('8001A410 0190');
  const [targetGame, setTargetGame] = useState<GameDefinition['id'] | 'all'>(
    activeGameId === 'custom-psx' ? 'custom-psx' : activeGameId,
  );

  const parsedLines = useMemo(() => {
    return codeInput
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map(parseGameSharkLine);
  }, [codeInput]);

  const allLinesValid = parsedLines.length > 0 && parsedLines.every((l) => l.valid);

  const visibleCheats = useMemo(() => {
    if (filterMode === 'all') return cheats;
    return cheats.filter((c) => c.gameId === activeGameId || c.gameId === 'all');
  }, [cheats, filterMode, activeGameId]);

  const activeCount = cheats.filter((c) => c.enabled).length;

  const handleSubmitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim() || !allLinesValid) return;
    onAddCustomCheat({
      gameId: targetGame,
      title: titleInput.trim().slice(0, 64),
      description: descInput.trim().slice(0, 120) || 'Kode GameShark kustom RAM patch.',
      codes: parsedLines.map((l) => l.raw),
      enabled: true,
    });
    setTitleInput('');
    setDescInput('');
  };

  return (
    <div className="space-y-5">
      {/* Header & Master Switch */}
      <section className="bg-[#161922] border border-white/10 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <h2 className="text-base font-display font-semibold text-white">
                GameShark PS1 Code Engine
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1 font-mono">
              {activeGameTitle} · {activeCount} kode aktif · {masterEnabled ? 'Aktif' : 'Standby'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleMaster}
              className={`inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                masterEnabled
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                  : 'bg-[#1C202B] border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{masterEnabled ? 'GameShark ON' : 'GameShark OFF'}</span>
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 min-h-[40px] text-xs font-medium bg-[#1C202B] hover:bg-[#252A38] border border-white/10 text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Tutup
              </button>
            )}
          </div>
        </div>

        {isTwoPlayerOnline && (
          <div className="px-3.5 py-2.5 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg">
            Mode multiplayer online aktif: kode GameShark hanya memodifikasi mesin lokal Anda (Host menentukan snapshot arena).
          </div>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#12151C] border border-white/10 rounded-lg">
            <button
              type="button"
              onClick={() => setFilterMode('current')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filterMode === 'current'
                  ? 'bg-[#3B5BDB] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Game Aktif
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filterMode === 'all'
                  ? 'bg-[#3B5BDB] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Semua Game ({cheats.length})
            </button>
          </div>
          <span className="text-xs font-mono text-slate-400">
            Mendukung 80 · 30 · D0 · D1 · 10 · 20 · 50
          </span>
        </div>

        {/* Cheats List */}
        {visibleCheats.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            Belum ada kode bawaan untuk file disc ini. Tambahkan kode hex kustom di bawah untuk memodifikasi RAM 0x80000000 secara langsung.
          </div>
        ) : (
          <div className={`grid gap-3 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 md:grid-cols-2'}`}>
            {visibleCheats.map((cheat) => (
              <div
                key={cheat.id}
                className={`p-3.5 rounded-xl border transition-colors flex items-start justify-between gap-3 ${
                  cheat.enabled && masterEnabled
                    ? 'bg-[#1C202B] border-amber-400/50'
                    : 'bg-[#12151C] border-white/10'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-sm font-medium text-white truncate">{cheat.title}</div>
                  <p className="text-xs text-slate-400 leading-relaxed">{cheat.description}</p>
                  <div className="text-[11px] font-mono text-slate-400 pt-1 break-all">
                    {cheat.codes.join(' · ')}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleCheat(cheat.id)}
                    aria-pressed={cheat.enabled}
                    className={`min-h-[40px] min-w-[60px] px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border transition-colors ${
                      cheat.enabled
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-[#161922] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {cheat.enabled ? 'ON' : 'OFF'}
                  </button>
                  {!cheat.isBuiltin && (
                    <button
                      type="button"
                      onClick={() => onDeleteCheat(cheat.id)}
                      aria-label="Hapus kode GameShark"
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-[#161922] hover:bg-red-600 border border-white/10 text-slate-400 hover:text-white rounded-lg transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Custom GameShark Hex Code Editor */}
      <section className="bg-[#161922] border border-white/10 rounded-xl p-5 space-y-4">
        <div className="pb-3 border-b border-white/10">
          <h3 className="text-sm font-semibold text-white">Tambah Kode GameShark Kustom</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Masukkan kode hex PS1 (`XXXXXXXX YYYY`) untuk memodifikasi alamat memori MIPS R3000A (`0x80000000 - 0x801FFFFF`).
          </p>
        </div>

        <form onSubmit={handleSubmitCustom} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Nama Cheat</label>
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Contoh: Infinite Cash / Max HP"
                maxLength={64}
                className="w-full bg-[#12151C] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#4C6EF5]"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1.5">Target Game</label>
              <select
                value={targetGame}
                onChange={(e) => setTargetGame(e.target.value as GameDefinition['id'] | 'all')}
                className="w-full bg-[#12151C] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-[#4C6EF5]"
              >
                <option value="all">Semua Game / Global</option>
                {BUILTIN_GAMES.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title} ({g.serial})
                  </option>
                ))}
                <option value="custom-psx">PS-X EXE / Homebrew RAM</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Deskripsi Singkat (Opsional)</label>
            <input
              type="text"
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              placeholder="Efek kode pada game..."
              maxLength={120}
              className="w-full bg-[#12151C] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#4C6EF5]"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Baris Kode GameShark (1 instruksi per baris)
            </label>
            <textarea
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              rows={3}
              spellCheck={false}
              className="w-full bg-[#12151C] border border-white/10 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#4C6EF5]"
            />
            <div className="mt-2 space-y-1">
              {parsedLines.map((line, i) => (
                <div
                  key={i}
                  className={`text-[11px] font-mono ${
                    line.valid ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {line.valid ? `OK: ${line.summary}` : `Invalid: ${line.summary}`}
                </div>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={!titleInput.trim() || !allLinesValid}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-medium bg-[#3B5BDB] hover:bg-[#4C6EF5] disabled:opacity-50 text-white rounded-lg transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Simpan & Aktifkan Kode</span>
          </button>
        </form>
      </section>
    </div>
  );
};
