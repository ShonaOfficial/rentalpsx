import type { MipsR3000Core } from './mipsR3000';
import type { GameDefinition } from './types';

export interface GameSharkCheat {
  id: string;
  gameId: GameDefinition['id'] | 'all';
  title: string;
  description: string;
  codes: string[];
  enabled: boolean;
  isBuiltin: boolean;
  effectKey?:
    | 'ridge_turbo'
    | 'ridge_grip'
    | 'ridge_freeze_cpu'
    | 'ridge_final_lap'
    | 'cyber_inf_hp'
    | 'cyber_rapid_fire'
    | 'cyber_instant_dash'
    | 'cyber_one_hit_ko'
    | 'valkyrie_inf_lives'
    | 'valkyrie_double_score'
    | 'valkyrie_wide_paddle';
}

export interface ParsedGsInstruction {
  raw: string;
  valid: boolean;
  typeCode: number;
  address: number;
  value: number;
  summary: string;
}

export interface ActiveGameSharkEffects {
  ridgeTurbo: boolean;
  ridgeNoFriction: boolean;
  ridgeFreezeCpu: boolean;
  ridgeFinalLap: boolean;
  cyberInfHp: boolean;
  cyberRapidFire: boolean;
  cyberInstantDash: boolean;
  cyberOneHitKo: boolean;
  valkyrieInfLives: boolean;
  valkyrieDoubleScore: boolean;
  valkyrieWidePaddle: boolean;
}

const STORAGE_KEY = 'psx_cloudstation_gameshark_v1';

export const BUILTIN_GAMESHARK_CHEATS: GameSharkCheat[] = [
  {
    id: 'gs_ridge_turbo',
    gameId: 'ridge-apex',
    title: 'Turbo Boost 375 KM/H',
    description: 'Meningkatkan akselerasi dan batas kecepatan puncak mobil Player 1.',
    codes: ['8001A410 0177'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'ridge_turbo',
  },
  {
    id: 'gs_ridge_grip',
    gameId: 'ridge-apex',
    title: 'No Off-Road Friction',
    description: 'Menghilangkan perlambatan saat keluar jalur aspal atau menyentuh bahu jalan.',
    codes: ['8001A414 0001'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'ridge_grip',
  },
  {
    id: 'gs_ridge_freeze',
    gameId: 'ridge-apex',
    title: 'Freeze Rival CPU',
    description: 'Menghentikan mobil rival CPU di garis start.',
    codes: ['8001A428 0000'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'ridge_freeze_cpu',
  },
  {
    id: 'gs_ridge_lap3',
    gameId: 'ridge-apex',
    title: 'Jump to Final Lap (Lap 3)',
    description: 'Langsung mengunci posisi ke putaran terakhir saat balapan berjalan.',
    codes: ['D001A420 0001', '8001A420 0003'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'ridge_final_lap',
  },
  {
    id: 'gs_cyber_hp',
    gameId: 'cyber-strikers',
    title: 'Infinite Armor (HP 100)',
    description: 'Mengunci HP Mech Player 1 agar selalu penuh (100/100).',
    codes: ['8002B100 0064'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'cyber_inf_hp',
  },
  {
    id: 'gs_cyber_rapid',
    gameId: 'cyber-strikers',
    title: 'Rapid Fire Cannon',
    description: 'Menghapus jeda cooldown tembakan meriam plasma.',
    codes: ['8002B104 0000'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'cyber_rapid_fire',
  },
  {
    id: 'gs_cyber_dash',
    gameId: 'cyber-strikers',
    title: 'Zero Cooldown Dash',
    description: 'Memungkinkan manuver dash berulang tanpa jeda pemulihan.',
    codes: ['8002B108 0001'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'cyber_instant_dash',
  },
  {
    id: 'gs_cyber_ohko',
    gameId: 'cyber-strikers',
    title: 'One-Hit KO Enemy',
    description: 'Membatasi HP lawan menjadi 20 sehingga satu tembakan langsung menjatuhkan.',
    codes: ['8002B110 0014'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'cyber_one_hit_ko',
  },
  {
    id: 'gs_valk_lives',
    gameId: 'valkyrie-grid',
    title: 'Infinite Lives (9 Lives)',
    description: 'Mengunci jumlah nyawa menjadi 9 sepanjang permainan.',
    codes: ['8003C200 0009'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'valkyrie_inf_lives',
  },
  {
    id: 'gs_valk_2x',
    gameId: 'valkyrie-grid',
    title: 'Double Score Multiplier (2×)',
    description: 'Menggandakan poin setiap kali menghancurkan prisma energi.',
    codes: ['8003C204 0002'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'valkyrie_double_score',
  },
  {
    id: 'gs_valk_wide',
    gameId: 'valkyrie-grid',
    title: 'Mega Deflector Paddle',
    description: 'Memperlebar jangkauan pantulan deflector Player 1 hingga 2× lipat.',
    codes: ['8003C208 0001'],
    enabled: false,
    isBuiltin: true,
    effectKey: 'valkyrie_wide_paddle',
  },
];

export function parseGameSharkLine(rawLine: string): ParsedGsInstruction {
  const clean = rawLine.trim().toUpperCase().replace(/\s+/g, ' ');
  const match = clean.match(/^([0-9A-F]{8})\s+([0-9A-F]{4})$/);
  if (!match) {
    return {
      raw: rawLine,
      valid: false,
      typeCode: 0,
      address: 0,
      value: 0,
      summary: 'Format harus 8 digit hex + spasi + 4 digit hex (contoh: 8001A410 0064)',
    };
  }

  const word = parseInt(match[1], 16) >>> 0;
  const value = parseInt(match[2], 16) & 0xffff;
  const typeCode = (word >>> 24) & 0xff;
  const address = (0x80000000 | (word & 0x00ffffff)) >>> 0;
  const addrHex = '0x' + address.toString(16).toUpperCase().padStart(8, '0');
  const valHex = '0x' + value.toString(16).toUpperCase().padStart(4, '0');

  let summary = '';
  if (typeCode === 0x80) summary = `16-bit Write @ ${addrHex} ← ${valHex}`;
  else if (typeCode === 0x30) summary = `8-bit Write @ ${addrHex} ← 0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
  else if (typeCode === 0xd0) summary = `If [${addrHex}] == ${valHex} execute next`;
  else if (typeCode === 0xd1) summary = `If [${addrHex}] != ${valHex} execute next`;
  else if (typeCode === 0x10) summary = `16-bit Increment @ ${addrHex} by ${valHex}`;
  else if (typeCode === 0x20) summary = `16-bit Decrement @ ${addrHex} by ${valHex}`;
  else if (typeCode === 0x50) summary = `Serial Repeater (${match[1].slice(2)} / ${valHex})`;
  else {
    return {
      raw: rawLine,
      valid: false,
      typeCode,
      address,
      value,
      summary: `Prefix ${typeCode.toString(16).toUpperCase().padStart(2, '0')} tidak dikenali (gunakan 80, 30, D0, D1, 10, 20, atau 50)`,
    };
  }

  return { raw: clean, valid: true, typeCode, address, value, summary };
}

export function applyGameSharkToMips(core: MipsR3000Core, cheats: GameSharkCheat[]): void {
  for (const cheat of cheats) {
    if (!cheat.enabled) continue;
    const parsed = cheat.codes.map(parseGameSharkLine);
    let skipNext = false;

    for (let i = 0; i < parsed.length; i++) {
      const ins = parsed[i];
      if (!ins.valid) continue;
      if (skipNext) {
        skipNext = false;
        continue;
      }

      if (ins.typeCode === 0x80) {
        core.writeRam16(ins.address, ins.value);
      } else if (ins.typeCode === 0x30) {
        core.writeRam8(ins.address, ins.value & 0xff);
      } else if (ins.typeCode === 0xd0) {
        const cur = core.readRam16(ins.address);
        if (cur !== ins.value) skipNext = true;
      } else if (ins.typeCode === 0xd1) {
        const cur = core.readRam16(ins.address);
        if (cur === ins.value) skipNext = true;
      } else if (ins.typeCode === 0x10) {
        const cur = core.readRam16(ins.address);
        core.writeRam16(ins.address, (cur + ins.value) & 0xffff);
      } else if (ins.typeCode === 0x20) {
        const cur = core.readRam16(ins.address);
        core.writeRam16(ins.address, (cur - ins.value) & 0xffff);
      } else if (ins.typeCode === 0x50 && i + 1 < parsed.length && parsed[i + 1].valid) {
        const count = (ins.address >>> 8) & 0xff;
        const step = ins.address & 0xff;
        const valStep = ins.value;
        const template = parsed[i + 1];
        for (let r = 0; r < count; r++) {
          const targetAddr = (template.address + r * step) >>> 0;
          const targetVal = (template.value + r * valStep) & 0xffff;
          if (template.typeCode === 0x30) core.writeRam8(targetAddr, targetVal & 0xff);
          else core.writeRam16(targetAddr, targetVal);
        }
        i++;
      }
    }
  }
}

export function deriveActiveEffects(
  masterEnabled: boolean,
  cheats: GameSharkCheat[],
): ActiveGameSharkEffects {
  const has = (key: GameSharkCheat['effectKey']) =>
    masterEnabled && cheats.some((c) => c.enabled && c.effectKey === key);

  return {
    ridgeTurbo: has('ridge_turbo'),
    ridgeNoFriction: has('ridge_grip'),
    ridgeFreezeCpu: has('ridge_freeze_cpu'),
    ridgeFinalLap: has('ridge_final_lap'),
    cyberInfHp: has('cyber_inf_hp'),
    cyberRapidFire: has('cyber_rapid_fire'),
    cyberInstantDash: has('cyber_instant_dash'),
    cyberOneHitKo: has('cyber_one_hit_ko'),
    valkyrieInfLives: has('valkyrie_inf_lives'),
    valkyrieDoubleScore: has('valkyrie_double_score'),
    valkyrieWidePaddle: has('valkyrie_wide_paddle'),
  };
}

export function loadStoredGameShark(): { masterEnabled: boolean; cheats: GameSharkCheat[] } {
  if (typeof window === 'undefined') {
    return { masterEnabled: true, cheats: BUILTIN_GAMESHARK_CHEATS };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { masterEnabled: true, cheats: BUILTIN_GAMESHARK_CHEATS };
    const parsed = JSON.parse(raw) as {
      masterEnabled?: boolean;
      enabledIds?: string[];
      customCheats?: GameSharkCheat[];
    };
    const enabledSet = new Set(Array.isArray(parsed.enabledIds) ? parsed.enabledIds : []);
    const mergedBuiltins = BUILTIN_GAMESHARK_CHEATS.map((c) => ({
      ...c,
      enabled: enabledSet.has(c.id),
    }));
    const customCheats = Array.isArray(parsed.customCheats)
      ? parsed.customCheats.filter(
          (c) =>
            c &&
            typeof c.id === 'string' &&
            typeof c.title === 'string' &&
            Array.isArray(c.codes),
        )
      : [];
    return {
      masterEnabled: typeof parsed.masterEnabled === 'boolean' ? parsed.masterEnabled : true,
      cheats: [...mergedBuiltins, ...customCheats],
    };
  } catch {
    return { masterEnabled: true, cheats: BUILTIN_GAMESHARK_CHEATS };
  }
}

export function saveStoredGameShark(masterEnabled: boolean, cheats: GameSharkCheat[]): void {
  if (typeof window === 'undefined') return;
  try {
    const enabledIds = cheats.filter((c) => c.isBuiltin && c.enabled).map((c) => c.id);
    const customCheats = cheats.filter((c) => !c.isBuiltin);
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ masterEnabled, enabledIds, customCheats }),
    );
  } catch {
    // Ignore storage quota issues
  }
}
