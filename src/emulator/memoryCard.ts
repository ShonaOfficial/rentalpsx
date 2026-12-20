import type { MemoryCardBlockSummary } from './types';

export const MCR_TOTAL_BYTES = 131072; // 128 KB (16 blocks x 8192 bytes)
export const MCR_BLOCK_BYTES = 8192;
export const MCR_FRAME_BYTES = 128;

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function xorChecksum(frame: Uint8Array, length = 127): number {
  let xor = 0;
  for (let i = 0; i < length; i++) {
    xor ^= frame[i];
  }
  return xor;
}

function rgb555ToHex(lo: number, hi: number): string {
  const val = lo | (hi << 8);
  const r = ((val & 0x1f) * 255) >> 5;
  const g = (((val >> 5) & 0x1f) * 255) >> 5;
  const b = (((val >> 10) & 0x1f) * 255) >> 5;
  return `rgb(${r}, ${g}, ${b})`;
}

function hexToRgb555(r: number, g: number, b: number): [number, number] {
  const r5 = (r >> 3) & 0x1f;
  const g5 = (g >> 3) & 0x1f;
  const b5 = (b >> 3) & 0x1f;
  const val = r5 | (g5 << 5) | (b5 << 10);
  return [val & 0xff, (val >> 8) & 0xff];
}

export function createBlankMemoryCard(): Uint8Array {
  const data = new Uint8Array(MCR_TOTAL_BYTES);
  // Frame 0: Header frame "MC"
  data[0] = 0x4d; // 'M'
  data[1] = 0x43; // 'C'
  data[127] = xorChecksum(data.subarray(0, 128));

  // Frames 1..15: Directory entries for blocks 1..15 (free = 0xA0)
  for (let i = 1; i <= 15; i++) {
    const offset = i * MCR_FRAME_BYTES;
    data[offset] = 0xa0; // Free block
    data[offset + 8] = 0xff;
    data[offset + 9] = 0xff;
    data[offset + 127] = xorChecksum(data.subarray(offset, offset + 128));
  }

  // Frames 16..35: Broken sector list markers (0xFF)
  for (let i = 16; i < 36; i++) {
    const offset = i * MCR_FRAME_BYTES;
    data[offset] = 0xff;
    data[offset + 1] = 0xff;
    data[offset + 2] = 0xff;
    data[offset + 3] = 0xff;
    data[offset + 8] = 0xff;
    data[offset + 9] = 0xff;
    data[offset + 127] = xorChecksum(data.subarray(offset, offset + 128));
  }

  return data;
}

export function parseMemoryCard(bytes: Uint8Array): MemoryCardBlockSummary[] {
  const safeBytes = bytes.length === MCR_TOTAL_BYTES ? bytes : createBlankMemoryCard();
  const blocks: MemoryCardBlockSummary[] = [];

  for (let blockIndex = 1; blockIndex <= 15; blockIndex++) {
    const dirOffset = blockIndex * MCR_FRAME_BYTES;
    const statusByte = safeBytes[dirOffset];
    const isUsed = statusByte === 0x51 || statusByte === 0x52 || statusByte === 0x53;

    if (!isUsed) {
      blocks.push({
        blockIndex,
        status: 'free',
        serial: '',
        title: 'Empty Block',
        sizeKb: 0,
        iconColors: Array(16).fill('#1e293b'),
        iconPixels: Array(256).fill(0),
      });
      continue;
    }

    // Product serial in directory entry bytes 0x0A..0x1D (20 bytes)
    let serial = '';
    for (let i = 10; i < 30; i++) {
      const ch = safeBytes[dirOffset + i];
      if (ch === 0) break;
      if (ch >= 32 && ch < 127) serial += String.fromCharCode(ch);
    }

    // Block data header at blockIndex * 8192
    const dataOffset = blockIndex * MCR_BLOCK_BYTES;
    let title = '';
    // Read ASCII/Shift-JIS fallback title from bytes 4..67 or our custom ASCII tag at 68..95
    for (let i = 4; i < 68; i += 2) {
      const b1 = safeBytes[dataOffset + i];
      const b2 = safeBytes[dataOffset + i + 1];
      if (b1 === 0 && b2 === 0) break;
      if (b1 === 0x82 && b2 >= 0x4f && b2 <= 0x58) {
        title += String.fromCharCode(0x30 + (b2 - 0x4f));
      } else if (b1 >= 32 && b1 < 127) {
        title += String.fromCharCode(b1);
      }
    }

    // Prefer clean ASCII title stored at 0x200 in our payload header if present
    const marker = String.fromCharCode(
      safeBytes[dataOffset + 0x200],
      safeBytes[dataOffset + 0x201],
      safeBytes[dataOffset + 0x202],
      safeBytes[dataOffset + 0x203],
    );
    if (marker === 'PSXC') {
      const titleLen = safeBytes[dataOffset + 0x204];
      const titleBytes = safeBytes.subarray(dataOffset + 0x205, dataOffset + 0x205 + Math.min(titleLen, 48));
      const decodedTitle = new TextDecoder().decode(titleBytes).trim();
      if (decodedTitle) title = decodedTitle;
    }

    if (!title) {
      title = serial || `Save Block ${blockIndex}`;
    }

    // 16-color palette at dataOffset + 0x60..0x7F
    const iconColors: string[] = [];
    for (let c = 0; c < 16; c++) {
      const lo = safeBytes[dataOffset + 0x60 + c * 2];
      const hi = safeBytes[dataOffset + 0x60 + c * 2 + 1];
      iconColors.push(rgb555ToHex(lo, hi));
    }

    // 16x16 4-bit icon pixels at dataOffset + 0x80..0xFF
    const iconPixels: number[] = [];
    for (let p = 0; p < 128; p++) {
      const byte = safeBytes[dataOffset + 0x80 + p];
      iconPixels.push(byte & 0x0f);
      iconPixels.push((byte >> 4) & 0x0f);
    }

    blocks.push({
      blockIndex,
      status: 'used',
      serial: serial || 'PSX-HOME',
      title,
      sizeKb: 8,
      iconColors,
      iconPixels,
    });
  }

  return blocks;
}

export function writeBlockToMemoryCard(
  mcrBytes: Uint8Array,
  blockIndex: number,
  serial: string,
  title: string,
  payloadData: Record<string, unknown>,
  iconPreset: 'car' | 'mech' | 'prism' | 'disc' = 'disc',
): Uint8Array {
  const next = new Uint8Array(mcrBytes.length === MCR_TOTAL_BYTES ? mcrBytes : createBlankMemoryCard());
  if (blockIndex < 1 || blockIndex > 15) return next;

  // 1. Update Directory Entry
  const dirOffset = blockIndex * MCR_FRAME_BYTES;
  next.fill(0, dirOffset, dirOffset + MCR_FRAME_BYTES);
  next[dirOffset] = 0x51; // Allocated first block
  // File size = 8192 (0x00002000 little-endian)
  next[dirOffset + 4] = 0x00;
  next[dirOffset + 5] = 0x20;
  next[dirOffset + 6] = 0x00;
  next[dirOffset + 7] = 0x00;
  // Next block = 0xFFFF (single block)
  next[dirOffset + 8] = 0xff;
  next[dirOffset + 9] = 0xff;
  // Serial
  const cleanSerial = ('BA' + serial).slice(0, 20);
  for (let i = 0; i < cleanSerial.length; i++) {
    next[dirOffset + 10 + i] = cleanSerial.charCodeAt(i);
  }
  next[dirOffset + 127] = xorChecksum(next.subarray(dirOffset, dirOffset + 128));

  // 2. Write 8KB Data Block
  const dataOffset = blockIndex * MCR_BLOCK_BYTES;
  next.fill(0, dataOffset, dataOffset + MCR_BLOCK_BYTES);

  // 'SC' magic + 1-frame icon (0x11)
  next[dataOffset] = 0x53; // 'S'
  next[dataOffset + 1] = 0x43; // 'C'
  next[dataOffset + 2] = 0x11; // 1 icon frame
  next[dataOffset + 3] = 0x01; // 1 block

  // Simple ASCII fallback in title slot
  const cleanTitle = title.slice(0, 30);
  for (let i = 0; i < cleanTitle.length; i++) {
    next[dataOffset + 4 + i * 2] = cleanTitle.charCodeAt(i);
  }

  // Palette (16 colors)
  const palette: Array<[number, number, number]> = [
    [14, 16, 21],     // 0: bg
    [241, 245, 249],  // 1: white
    [76, 110, 245],   // 2: psx cobalt
    [239, 68, 68],    // 3: crimson
    [16, 185, 129],   // 4: emerald
    [245, 158, 11],   // 5: amber
    [148, 163, 184],  // 6: silver
    [51, 65, 85],     // 7: slate
    [30, 41, 59],     // 8: dark slate
    [99, 102, 241],   // 9: indigo
    [236, 72, 153],   // 10: rose
    [56, 189, 248],   // 11: sky
    [250, 204, 21],   // 12: gold
    [100, 116, 139],  // 13: mid gray
    [203, 213, 225],  // 14: light gray
    [2, 6, 23],       // 15: deep black
  ];
  for (let c = 0; c < 16; c++) {
    const [r, g, b] = palette[c];
    const [lo, hi] = hexToRgb555(r, g, b);
    next[dataOffset + 0x60 + c * 2] = lo;
    next[dataOffset + 0x60 + c * 2 + 1] = hi;
  }

  // Draw crisp 16x16 PS1 pixel icon
  const grid = Array(256).fill(0);
  const put = (x: number, y: number, col: number) => {
    if (x >= 0 && x < 16 && y >= 0 && y < 16) grid[y * 16 + x] = col;
  };
  if (iconPreset === 'car') {
    for (let y = 5; y <= 11; y++) for (let x = 2; x <= 13; x++) put(x, y, 3);
    for (let y = 3; y <= 5; y++) for (let x = 5; x <= 10; x++) put(x, y, 11);
    put(3, 11, 1); put(4, 11, 1); put(11, 11, 1); put(12, 11, 1);
    put(3, 12, 7); put(4, 12, 7); put(11, 12, 7); put(12, 12, 7);
    put(2, 7, 12); put(13, 7, 12);
  } else if (iconPreset === 'mech') {
    for (let y = 3; y <= 10; y++) for (let x = 4; x <= 11; x++) put(x, y, 2);
    for (let x = 5; x <= 10; x++) put(x, 5, 11);
    for (let y = 11; y <= 13; y++) { put(5, y, 6); put(6, y, 6); put(9, y, 6); put(10, y, 6); }
    put(2, 6, 5); put(3, 6, 6); put(12, 6, 6); put(13, 6, 5);
  } else if (iconPreset === 'prism') {
    for (let i = 0; i < 6; i++) {
      for (let x = 7 - i; x <= 8 + i; x++) put(x, 2 + i, i % 2 === 0 ? 11 : 2);
      for (let x = 7 - i; x <= 8 + i; x++) put(x, 13 - i, i % 2 === 0 ? 5 : 12);
    }
  } else {
    for (let y = 2; y < 14; y++) {
      for (let x = 2; x < 14; x++) {
        const dx = x - 7.5;
        const dy = y - 7.5;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d <= 5.8 && d >= 1.8) put(x, y, 14);
        if (d <= 2.4 && d >= 1.5) put(x, y, 2);
      }
    }
  }

  for (let p = 0; p < 128; p++) {
    const p1 = grid[p * 2] & 0x0f;
    const p2 = grid[p * 2 + 1] & 0x0f;
    next[dataOffset + 0x80 + p] = p1 | (p2 << 4);
  }

  // Store clean UTF-8 title + JSON payload starting at 0x200 within the 8KB block
  const encoder = new TextEncoder();
  const titleBytes = encoder.encode(title.slice(0, 48));
  next[dataOffset + 0x200] = 0x50; // 'P'
  next[dataOffset + 0x201] = 0x53; // 'S'
  next[dataOffset + 0x202] = 0x58; // 'X'
  next[dataOffset + 0x203] = 0x43; // 'C'
  next[dataOffset + 0x204] = titleBytes.length;
  next.set(titleBytes, dataOffset + 0x205);

  const jsonBytes = encoder.encode(JSON.stringify(payloadData));
  const payloadLen = Math.min(jsonBytes.length, MCR_BLOCK_BYTES - 0x260);
  next[dataOffset + 0x250] = payloadLen & 0xff;
  next[dataOffset + 0x251] = (payloadLen >> 8) & 0xff;
  next.set(jsonBytes.subarray(0, payloadLen), dataOffset + 0x260);

  return next;
}

export function readPayloadFromBlock(
  mcrBytes: Uint8Array,
  blockIndex: number,
): Record<string, unknown> | null {
  if (mcrBytes.length !== MCR_TOTAL_BYTES || blockIndex < 1 || blockIndex > 15) return null;
  const dataOffset = blockIndex * MCR_BLOCK_BYTES;
  const marker = String.fromCharCode(
    mcrBytes[dataOffset + 0x200],
    mcrBytes[dataOffset + 0x201],
    mcrBytes[dataOffset + 0x202],
    mcrBytes[dataOffset + 0x203],
  );
  if (marker !== 'PSXC') return null;

  const len = mcrBytes[dataOffset + 0x250] | (mcrBytes[dataOffset + 0x251] << 8);
  if (len <= 0 || len > MCR_BLOCK_BYTES - 0x260) return null;
  try {
    const jsonStr = new TextDecoder().decode(mcrBytes.subarray(dataOffset + 0x260, dataOffset + 0x260 + len));
    const parsed = JSON.parse(jsonStr);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function deleteBlockFromMemoryCard(mcrBytes: Uint8Array, blockIndex: number): Uint8Array {
  const next = new Uint8Array(mcrBytes.length === MCR_TOTAL_BYTES ? mcrBytes : createBlankMemoryCard());
  if (blockIndex < 1 || blockIndex > 15) return next;
  const dirOffset = blockIndex * MCR_FRAME_BYTES;
  next.fill(0, dirOffset, dirOffset + MCR_FRAME_BYTES);
  next[dirOffset] = 0xa0;
  next[dirOffset + 8] = 0xff;
  next[dirOffset + 9] = 0xff;
  next[dirOffset + 127] = xorChecksum(next.subarray(dirOffset, dirOffset + 128));
  const dataOffset = blockIndex * MCR_BLOCK_BYTES;
  next.fill(0, dataOffset, dataOffset + MCR_BLOCK_BYTES);
  return next;
}

export function extractSingleBlockBase64(mcrBytes: Uint8Array, blockIndex: number): string {
  const dirOffset = blockIndex * MCR_FRAME_BYTES;
  const dataOffset = blockIndex * MCR_BLOCK_BYTES;
  const combined = new Uint8Array(MCR_FRAME_BYTES + MCR_BLOCK_BYTES);
  combined.set(mcrBytes.subarray(dirOffset, dirOffset + MCR_FRAME_BYTES), 0);
  combined.set(mcrBytes.subarray(dataOffset, dataOffset + MCR_BLOCK_BYTES), MCR_FRAME_BYTES);
  return uint8ToBase64(combined);
}

export function importSingleBlockBase64(
  mcrBytes: Uint8Array,
  targetBlock: number,
  blockBase64: string,
): Uint8Array {
  const next = new Uint8Array(mcrBytes.length === MCR_TOTAL_BYTES ? mcrBytes : createBlankMemoryCard());
  if (targetBlock < 1 || targetBlock > 15) return next;
  const raw = base64ToUint8(blockBase64);
  if (raw.length < MCR_FRAME_BYTES + MCR_BLOCK_BYTES) return next;
  const dirOffset = targetBlock * MCR_FRAME_BYTES;
  const dataOffset = targetBlock * MCR_BLOCK_BYTES;
  next.set(raw.subarray(0, MCR_FRAME_BYTES), dirOffset);
  next.set(raw.subarray(MCR_FRAME_BYTES, MCR_FRAME_BYTES + MCR_BLOCK_BYTES), dataOffset);
  return next;
}
