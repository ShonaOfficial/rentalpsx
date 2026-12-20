export interface InstalledBios {
  id: string;
  fileName: string;
  fileSize: number;
  region: 'NTSC-U' | 'NTSC-J' | 'PAL' | 'Universal';
  model: string;
  sha256Short: string;
  bytes: Uint8Array;
  installedAt: number;
}

export interface BiosMetaOnly {
  fileName: string;
  fileSize: number;
  region: 'NTSC-U' | 'NTSC-J' | 'PAL' | 'Universal';
  model: string;
  sha256Short: string;
  installedAt: number;
}

const DB_NAME = 'psx_cloudstation_bios_v1';
const STORE_NAME = 'bios_files';
const RECORD_KEY = 'active_ps1_bios';

function openBiosDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function bytesToAsciiSample(bytes: Uint8Array): string {
  // Scan ASCII strings for Sony BIOS model/region signatures
  let out = '';
  const limit = Math.min(bytes.length, 524288);
  for (let i = 0; i < limit; i++) {
    const c = bytes[i];
    if (c >= 32 && c < 127) {
      out += String.fromCharCode(c);
    } else if (out.length > 0 && !out.endsWith(' ')) {
      out += ' ';
    }
  }
  return out;
}

async function computeSha256Short(bytes: Uint8Array): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
      return hex.slice(0, 12);
    }
  } catch {
    // Fallback if subtle crypto unavailable in non-secure context
  }
  let h = 2166136261 >>> 0;
  for (let i = 0; i < bytes.length; i += Math.max(1, Math.floor(bytes.length / 4096))) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).toUpperCase().padStart(8, '0');
}

export async function inspectBiosFile(file: File): Promise<InstalledBios> {
  if (file.size < 65536 || file.size > 4 * 1024 * 1024) {
    throw new Error(
      'Ukuran file BIOS tidak sesuai. BIOS PlayStation 1 asli umumnya berukuran 512 KB (524.288 byte), misalnya SCPH1001.BIN atau SCPH5501.BIN.',
    );
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const sha256Short = await computeSha256Short(bytes);
  const ascii = bytesToAsciiSample(bytes).toUpperCase();
  const nameUpper = file.name.toUpperCase();

  let region: InstalledBios['region'] = 'Universal';
  let model = 'PS1 BIOS';

  const modelMatch =
    nameUpper.match(/SCPH[_-]?(\d{4})/) || ascii.match(/SCPH[_-]?(\d{4})/);
  if (modelMatch) {
    model = `SCPH-${modelMatch[1]}`;
  } else if (nameUpper.includes('PSXONPSP') || ascii.includes('PSP')) {
    model = 'PSXONPSP660';
    region = 'Universal';
  } else if (nameUpper.includes('OPENBIOS') || ascii.includes('OPENBIOS')) {
    model = 'OpenBIOS';
    region = 'Universal';
  }

  if (region === 'Universal') {
    if (
      model.endsWith('01') ||
      model.endsWith('001') ||
      nameUpper.includes('USA') ||
      ascii.includes('NORTH AMERICA')
    ) {
      region = 'NTSC-U';
    } else if (
      model.endsWith('00') ||
      nameUpper.includes('JPN') ||
      nameUpper.includes('JAPAN') ||
      ascii.includes('JAPAN')
    ) {
      region = 'NTSC-J';
    } else if (
      model.endsWith('02') ||
      nameUpper.includes('EUR') ||
      ascii.includes('EUROPE')
    ) {
      region = 'PAL';
    }
  }

  return {
    id: `bios_${sha256Short}`,
    fileName: file.name,
    fileSize: file.size,
    region,
    model,
    sha256Short,
    bytes,
    installedAt: Date.now(),
  };
}

export async function saveStoredBios(bios: InstalledBios): Promise<void> {
  const db = await openBiosDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(bios, RECORD_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save BIOS'));
  });
  db.close();
}

export async function loadStoredBios(): Promise<InstalledBios | null> {
  try {
    const db = await openBiosDb();
    const record = await new Promise<InstalledBios | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => resolve((req.result as InstalledBios) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record && record.bytes instanceof Uint8Array && record.bytes.length >= 65536) {
      return record;
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearStoredBios(): Promise<void> {
  try {
    const db = await openBiosDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore cleanup failures
  }
}
