import type { DiscMetadata } from './types';

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i++) {
    const ch = bytes[offset + i];
    if (ch === 0) break;
    if (ch >= 32 && ch < 127) out += String.fromCharCode(ch);
  }
  return out.trim();
}

export function parsePsxExe(bytes: Uint8Array, fileName: string): DiscMetadata | null {
  if (bytes.length < 2048) return null;
  const magic = readAscii(bytes, 0, 8);
  if (magic !== 'PS-X EXE') return null;

  const pc0 = readUint32LE(bytes, 0x10);
  const gp0 = readUint32LE(bytes, 0x14);
  const ramBase = readUint32LE(bytes, 0x18);
  const ramSize = readUint32LE(bytes, 0x1c);
  const license = readAscii(bytes, 0x4c, 128);

  let region = 'NTSC-U / Homebrew';
  if (license.includes('Europe')) region = 'PAL (Europe)';
  else if (license.includes('Japan')) region = 'NTSC-J (Japan)';
  else if (license.includes('North America')) region = 'NTSC-U (North America)';

  return {
    format: 'PS-X EXE',
    fileName,
    fileSize: bytes.length,
    serial: 'PSX-HOMEBREW',
    bootPath: fileName,
    region,
    pc0,
    gp0,
    ramBase,
    ramSize,
    isExecutable: true,
    exeBytes: bytes,
    notes: 'Executable loaded into MIPS R3000A RAM (0x80000000) for direct execution.',
  };
}

function extractSectorData(bytes: Uint8Array, lba: number, sectorSize: 2048 | 2352): Uint8Array | null {
  const offset = lba * sectorSize + (sectorSize === 2352 ? 24 : 0);
  if (offset + 2048 > bytes.length) return null;
  return bytes.subarray(offset, offset + 2048);
}

function findFileInIsoDir(
  bytes: Uint8Array,
  sectorSize: 2048 | 2352,
  dirLba: number,
  dirSize: number,
  targetName: string,
): { lba: number; size: number } | null {
  const cleanTarget = targetName.toUpperCase().replace(/^\\+/, '').split(';')[0];
  const sectorsCount = Math.max(1, Math.ceil(dirSize / 2048));
  for (let s = 0; s < sectorsCount; s++) {
    const sector = extractSectorData(bytes, dirLba + s, sectorSize);
    if (!sector) break;
    let pos = 0;
    while (pos < 2048) {
      const recLen = sector[pos];
      if (recLen === 0) break;
      const extentLba = readUint32LE(sector, pos + 2);
      const dataLen = readUint32LE(sector, pos + 10);
      const nameLen = sector[pos + 32];
      const name = readAscii(sector, pos + 33, nameLen).toUpperCase().split(';')[0];
      if (name === cleanTarget) {
        return { lba: extentLba, size: dataLen };
      }
      pos += recLen;
    }
  }
  return null;
}

export function parsePlayStationFile(bytes: Uint8Array, fileName: string): DiscMetadata {
  // 1. Check direct PS-X EXE
  const directExe = parsePsxExe(bytes, fileName);
  if (directExe) return directExe;

  // 2. Detect ISO9660 (2048-byte sectors) vs RAW Mode2 BIN (2352-byte sectors)
  let sectorSize: 2048 | 2352 | null = null;
  const pvd2048 = extractSectorData(bytes, 16, 2048);
  if (pvd2048 && readAscii(pvd2048, 1, 5) === 'CD001') {
    sectorSize = 2048;
  } else {
    const pvd2352 = extractSectorData(bytes, 16, 2352);
    if (pvd2352 && readAscii(pvd2352, 1, 5) === 'CD001') {
      sectorSize = 2352;
    }
  }

  if (!sectorSize) {
    return {
      format: 'UNKNOWN',
      fileName,
      fileSize: bytes.length,
      serial: 'UNKNOWN',
      bootPath: 'N/A',
      region: 'Unknown',
      pc0: 0,
      gp0: 0,
      ramBase: 0,
      ramSize: 0,
      isExecutable: false,
      notes: 'File tidak memiliki header PS-X EXE atau ISO9660 CD001 yang valid.',
    };
  }

  const pvd = extractSectorData(bytes, 16, sectorSize)!;
  const rootLba = readUint32LE(pvd, 156 + 2);
  const rootSize = readUint32LE(pvd, 156 + 10);

  let bootPath = 'PSX.EXE';
  let serial = 'DISC-IMAGE';
  const sysCnfEntry = findFileInIsoDir(bytes, sectorSize, rootLba, rootSize, 'SYSTEM.CNF');
  if (sysCnfEntry) {
    const sysSector = extractSectorData(bytes, sysCnfEntry.lba, sectorSize);
    if (sysSector) {
      const text = readAscii(sysSector, 0, Math.min(sysCnfEntry.size, 2048));
      const match = text.match(/BOOT\s*=\s*cdrom:\\?([^\s;]+)/i);
      if (match && match[1]) {
        bootPath = match[1].trim();
        const serialMatch = bootPath.match(/([A-Z]{4}[_-]\d{3}\.?\d{2})/i);
        if (serialMatch) {
          serial = serialMatch[1].toUpperCase().replace('_', '-').replace('.', '');
        } else {
          serial = bootPath.replace(/\.EXE$/i, '').slice(0, 16);
        }
      }
    }
  }

  const exeEntry = findFileInIsoDir(bytes, sectorSize, rootLba, rootSize, bootPath);
  if (exeEntry && exeEntry.size >= 2048 && exeEntry.size <= 4 * 1024 * 1024) {
    const sectorsNeeded = Math.ceil(exeEntry.size / 2048);
    const exeBuf = new Uint8Array(sectorsNeeded * 2048);
    for (let s = 0; s < sectorsNeeded; s++) {
      const sec = extractSectorData(bytes, exeEntry.lba + s, sectorSize);
      if (sec) exeBuf.set(sec, s * 2048);
    }
    const parsedExe = parsePsxExe(exeBuf.subarray(0, exeEntry.size), bootPath);
    if (parsedExe) {
      return {
        ...parsedExe,
        format: sectorSize === 2352 ? 'RAW BIN/2352' : 'ISO9660',
        fileName,
        fileSize: bytes.length,
        serial,
        bootPath: `cdrom:\\${bootPath}`,
        notes: `ISO9660 SYSTEM.CNF parsed (${bootPath}). Extracted executable into MIPS R3000A RAM.`,
      };
    }
  }

  return {
    format: sectorSize === 2352 ? 'RAW BIN/2352' : 'ISO9660',
    fileName,
    fileSize: bytes.length,
    serial,
    bootPath: `cdrom:\\${bootPath}`,
    region: serial.startsWith('SLES') || serial.startsWith('SCES') ? 'PAL' : serial.startsWith('SLPS') || serial.startsWith('SCPS') ? 'NTSC-J' : 'NTSC-U',
    pc0: 0,
    gp0: 0,
    ramBase: 0,
    ramSize: 0,
    isExecutable: false,
    notes: 'Disc mounted and SYSTEM.CNF inspected. Commercial multi-overlay CD-XA binaries require full BIOS; homebrew PS-X EXE binaries run natively.',
  };
}

async function readFileSlice(file: File, offset: number, length: number): Promise<Uint8Array | null> {
  if (offset < 0 || offset + length > file.size) return null;
  const buf = await file.slice(offset, offset + length).arrayBuffer();
  return new Uint8Array(buf);
}

async function extractSectorFromFile(
  file: File,
  lba: number,
  sectorSize: 2048 | 2352,
): Promise<Uint8Array | null> {
  const offset = lba * sectorSize + (sectorSize === 2352 ? 24 : 0);
  return readFileSlice(file, offset, 2048);
}

async function findFileInIsoDirAsync(
  file: File,
  sectorSize: 2048 | 2352,
  dirLba: number,
  dirSize: number,
  targetName: string,
): Promise<{ lba: number; size: number } | null> {
  const cleanTarget = targetName.toUpperCase().replace(/^\\+/, '').split(';')[0];
  const sectorsCount = Math.max(1, Math.min(32, Math.ceil(dirSize / 2048)));
  for (let s = 0; s < sectorsCount; s++) {
    const sector = await extractSectorFromFile(file, dirLba + s, sectorSize);
    if (!sector) break;
    let pos = 0;
    while (pos < 2048) {
      const recLen = sector[pos];
      if (recLen === 0) break;
      const extentLba = readUint32LE(sector, pos + 2);
      const dataLen = readUint32LE(sector, pos + 10);
      const nameLen = sector[pos + 32];
      const name = readAscii(sector, pos + 33, nameLen).toUpperCase().split(';')[0];
      if (name === cleanTarget) {
        return { lba: extentLba, size: dataLen };
      }
      pos += recLen;
    }
  }
  return null;
}

export function isCommercialDiscExtension(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    lower.endsWith('.bin') ||
    lower.endsWith('.iso') ||
    lower.endsWith('.img') ||
    lower.endsWith('.chd') ||
    lower.endsWith('.pbp') ||
    lower.endsWith('.cue') ||
    lower.endsWith('.zip') ||
    lower.endsWith('.m3u')
  );
}

/**
 * Memory-safe PS1 file inspector using File.slice() so 500MB+ commercial
 * .bin/.iso/.chd files never OOM on smartphone browsers.
 */
export async function inspectPlayStationFile(file: File): Promise<DiscMetadata> {
  const lowerName = file.name.toLowerCase();

  // Direct standalone homebrew PS-X EXE (only read full bytes if <= 8MB)
  if (lowerName.endsWith('.exe') && file.size <= 8 * 1024 * 1024) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const exe = parsePsxExe(bytes, file.name);
    if (exe) return exe;
  }

  // Compressed / playlist disc formats
  if (lowerName.endsWith('.chd') || lowerName.endsWith('.pbp') || lowerName.endsWith('.zip') || lowerName.endsWith('.cue')) {
    const serialGuess = file.name.match(/([A-Z]{4}[_-]\d{3}\.?\d{2})/i);
    const serial = serialGuess ? serialGuess[1].toUpperCase().replace('_', '-').replace('.', '') : 'DISC-IMAGE';
    let region = 'NTSC-U / Multi';
    if (lowerName.includes('(eur)') || lowerName.includes('(europe)') || serial.startsWith('SLES') || serial.startsWith('SCES')) {
      region = 'PAL (Europe)';
    } else if (lowerName.includes('(jpn)') || lowerName.includes('(japan)') || serial.startsWith('SLPS') || serial.startsWith('SCPS')) {
      region = 'NTSC-J (Japan)';
    } else if (lowerName.includes('(usa)')) {
      region = 'NTSC-U (North America)';
    }
    return {
      format: lowerName.endsWith('.chd') ? 'ISO9660' : 'RAW BIN/2352',
      fileName: file.name,
      fileSize: file.size,
      serial,
      bootPath: file.name,
      region,
      pc0: 0,
      gp0: 0,
      ramBase: 0,
      ramSize: 0,
      isExecutable: false,
      notes: 'Dimuat ke mesin WebAssembly PCSX-ReARMed (EmulatorJS).',
    };
  }

  // Check ISO9660 (2048) vs RAW Mode2 BIN (2352) via sector 16 slice only
  let sectorSize: 2048 | 2352 | null = null;
  const pvd2048 = await extractSectorFromFile(file, 16, 2048);
  if (pvd2048 && readAscii(pvd2048, 1, 5) === 'CD001') {
    sectorSize = 2048;
  } else {
    const pvd2352 = await extractSectorFromFile(file, 16, 2352);
    if (pvd2352 && readAscii(pvd2352, 1, 5) === 'CD001') {
      sectorSize = 2352;
    }
  }

  if (!sectorSize) {
    // Small fallback check for misnamed PS-X EXE
    if (file.size <= 4 * 1024 * 1024) {
      const header = await readFileSlice(file, 0, Math.min(2048, file.size));
      if (header && readAscii(header, 0, 8) === 'PS-X EXE') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const exe = parsePsxExe(bytes, file.name);
        if (exe) return exe;
      }
    }
    return {
      format: 'UNKNOWN',
      fileName: file.name,
      fileSize: file.size,
      serial: 'UNKNOWN',
      bootPath: 'N/A',
      region: 'Unknown',
      pc0: 0,
      gp0: 0,
      ramBase: 0,
      ramSize: 0,
      isExecutable: false,
      notes: 'Header CD001 / PS-X EXE tidak ditemukan. Pastikan file adalah ROM PS1 valid (.bin, .chd, .iso, .pbp, atau .exe).',
    };
  }

  const pvd = (await extractSectorFromFile(file, 16, sectorSize))!;
  const rootLba = readUint32LE(pvd, 156 + 2);
  const rootSize = readUint32LE(pvd, 156 + 10);

  let bootPath = 'PSX.EXE';
  let serial = 'DISC-IMAGE';
  const sysCnfEntry = await findFileInIsoDirAsync(file, sectorSize, rootLba, rootSize, 'SYSTEM.CNF');
  if (sysCnfEntry) {
    const sysSector = await extractSectorFromFile(file, sysCnfEntry.lba, sectorSize);
    if (sysSector) {
      const text = readAscii(sysSector, 0, Math.min(sysCnfEntry.size, 2048));
      const match = text.match(/BOOT\s*=\s*cdrom:\\?([^\s;]+)/i);
      if (match && match[1]) {
        bootPath = match[1].trim();
        const serialMatch = bootPath.match(/([A-Z]{4}[_-]\d{3}\.?\d{2})/i);
        if (serialMatch) {
          serial = serialMatch[1].toUpperCase().replace('_', '-').replace('.', '');
        } else {
          serial = bootPath.replace(/\.EXE$/i, '').slice(0, 16);
        }
      }
    }
  }

  const region =
    serial.startsWith('SLES') || serial.startsWith('SCES')
      ? 'PAL (Europe)'
      : serial.startsWith('SLPS') || serial.startsWith('SCPS')
      ? 'NTSC-J (Japan)'
      : 'NTSC-U (North America)';

  return {
    format: sectorSize === 2352 ? 'RAW BIN/2352' : 'ISO9660',
    fileName: file.name,
    fileSize: file.size,
    serial,
    bootPath: `cdrom:\\${bootPath}`,
    region,
    pc0: 0,
    gp0: 0,
    ramBase: 0,
    ramSize: 0,
    isExecutable: false,
    notes: `Disc PS1 terdeteksi (${serial}). Dijalankan menggunakan core WebAssembly PCSX-ReARMed (EmulatorJS).`,
  };
}
