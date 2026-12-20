export enum PS1Button {
  SELECT = 1 << 0,
  L3 = 1 << 1,
  R3 = 1 << 2,
  START = 1 << 3,
  UP = 1 << 4,
  RIGHT = 1 << 5,
  DOWN = 1 << 6,
  LEFT = 1 << 7,
  L2 = 1 << 8,
  R2 = 1 << 9,
  L1 = 1 << 10,
  R1 = 1 << 11,
  TRIANGLE = 1 << 12,
  CIRCLE = 1 << 13,
  CROSS = 1 << 14,
  SQUARE = 1 << 15,
}

export interface ControllerState {
  mask: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

export function createEmptyController(): ControllerState {
  return { mask: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
}

export interface GameDefinition {
  id: 'ridge-apex' | 'cyber-strikers' | 'valkyrie-grid' | 'custom-psx';
  serial: string;
  title: string;
  genre: string;
  players: string;
  region: 'NTSC-U' | 'NTSC-J' | 'PAL';
  coverImage: string;
  description: string;
  controlsHint: string;
}

export interface MemoryCardBlockSummary {
  blockIndex: number;
  status: 'used' | 'free';
  serial: string;
  title: string;
  sizeKb: number;
  iconColors: string[];
  iconPixels: number[]; // 16x16 palette indices (0..15)
}

export interface CloudMemoryCard {
  id: string;
  ownerId: string;
  slotNumber: 1 | 2;
  label: string;
  mcrBase64: string;
  usedBlocks: number;
  blocks: Array<{
    blockIndex: number;
    serial: string;
    title: string;
    sizeKb: number;
  }>;
  updatedAt?: unknown;
}

export interface CloudSaveState {
  id: string;
  ownerId: string;
  gameId: string;
  gameTitle: string;
  serial: string;
  slot: number;
  stateData: Record<string, unknown>;
  thumbnailDataUrl?: string;
  playTimeSeconds: number;
  updatedAt?: unknown;
}

export interface SharedRoomSave {
  id: string;
  ownerId: string;
  ownerName: string;
  roomCode: string;
  gameId: string;
  gameTitle: string;
  serial: string;
  stateData: Record<string, unknown>;
  mcrBlockBase64?: string;
  isPublic: boolean;
  updatedAt?: unknown;
}

export interface DiscMetadata {
  format: 'PS-X EXE' | 'ISO9660' | 'RAW BIN/2352' | 'UNKNOWN';
  fileName: string;
  fileSize: number;
  serial: string;
  bootPath: string;
  region: string;
  pc0: number;
  gp0: number;
  ramBase: number;
  ramSize: number;
  isExecutable: boolean;
  exeBytes?: Uint8Array;
  notes: string;
}

export interface PlayerSeat {
  clientId: string;
  uid: string;
  displayName: string;
  port: 1 | 2 | 0;
  ready: boolean;
  joinedAt: number;
}

export interface SyncedSavePacket {
  id: string;
  senderName: string;
  gameId: string;
  gameTitle: string;
  serial: string;
  mcrBlockBase64?: string;
  stateData: Record<string, unknown>;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  senderName: string;
  port: 1 | 2 | 0;
  text: string;
  timestamp: number;
}

export interface MultiplayerRoomState {
  code: string;
  name: string;
  gameId: string;
  customGameTitle?: string;
  customGameSerial?: string;
  isPublic: boolean;
  hostClientId: string;
  players: PlayerSeat[];
  syncedSave: SyncedSavePacket | null;
  chat: ChatMessage[];
  createdAt: number;
}
