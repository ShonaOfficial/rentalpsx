import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { CloudMemoryCard, CloudSaveState, SharedRoomSave } from '../emulator/types';
import { createBlankMemoryCard, parseMemoryCard, uint8ToBase64 } from '../emulator/memoryCard';

export interface LeaderboardRecord {
  id: string;
  userId: string;
  playerName: string;
  gameId: string;
  metricLabel: string;
  scoreValue: number;
  formattedValue: string;
  isPublic: boolean;
  updatedAt?: unknown;
}

function getTimestampMillis(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'PSX Player').slice(0, 80);
    const email = (user.email || '').slice(0, 160);
    const photoURL = (user.photoURL || '').slice(0, 500);

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        photoURL,
        preferredRegion: 'NTSC-U',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureDefaultMemoryCards(uid: string): Promise<void> {
  const slots: Array<1 | 2> = [1, 2];
  for (const slot of slots) {
    const cardId = `${uid}_slot_${slot}`;
    const path = `memoryCards/${cardId}`;
    try {
      const ref = doc(db, 'memoryCards', cardId);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        const blank = createBlankMemoryCard();
        await setDoc(ref, {
          ownerId: uid,
          slotNumber: slot,
          label: slot === 1 ? 'Memory Card Slot 1 (Main)' : 'Memory Card Slot 2 (Backup)',
          mcrBase64: uint8ToBase64(blank),
          usedBlocks: 0,
          blocks: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export function subscribeUserMemoryCards(
  uid: string,
  onData: (cards: CloudMemoryCard[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'memoryCards'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const cards: CloudMemoryCard[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          slotNumber: data.slotNumber === 2 ? 2 : 1,
          label: String(data.label || `Slot ${data.slotNumber || 1}`),
          mcrBase64: String(data.mcrBase64 || ''),
          usedBlocks: Number(data.usedBlocks || 0),
          blocks: Array.isArray(data.blocks) ? data.blocks : [],
          updatedAt: data.updatedAt,
        };
      });
      cards.sort((a, b) => a.slotNumber - b.slotNumber);
      onData(cards);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'memoryCards');
    },
  );
}

export async function saveMemoryCardToCloud(
  uid: string,
  slotNumber: 1 | 2,
  label: string,
  mcrBytes: Uint8Array,
): Promise<void> {
  const cardId = `${uid}_slot_${slotNumber}`;
  const path = `memoryCards/${cardId}`;
  const parsedBlocks = parseMemoryCard(mcrBytes)
    .filter((b) => b.status === 'used')
    .slice(0, 15)
    .map((b) => ({
      blockIndex: b.blockIndex,
      serial: b.serial.slice(0, 32),
      title: b.title.slice(0, 64),
      sizeKb: b.sizeKb,
    }));

  const mcrBase64 = uint8ToBase64(mcrBytes).slice(0, 200000);
  try {
    const ref = doc(db, 'memoryCards', cardId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        slotNumber,
        label: label.slice(0, 64),
        mcrBase64,
        usedBlocks: parsedBlocks.length,
        blocks: parsedBlocks,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        label: label.slice(0, 64),
        mcrBase64,
        usedBlocks: parsedBlocks.length,
        blocks: parsedBlocks,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserSaveStates(
  uid: string,
  onData: (saves: CloudSaveState[]) => void,
): Unsubscribe {
  const q = query(collection(db, 'saveStates'), where('ownerId', '==', uid), limit(24));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: CloudSaveState[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          gameId: String(data.gameId || 'ridge-apex'),
          gameTitle: String(data.gameTitle || 'PS1 Game'),
          serial: String(data.serial || 'SLUS-00000'),
          slot: Number(data.slot || 1),
          stateData: (typeof data.stateData === 'object' && data.stateData !== null ? data.stateData : {}) as Record<string, unknown>,
          thumbnailDataUrl: typeof data.thumbnailDataUrl === 'string' ? data.thumbnailDataUrl : undefined,
          playTimeSeconds: Number(data.playTimeSeconds || 0),
          updatedAt: data.updatedAt,
        };
      });
      list.sort((a, b) => a.slot - b.slot);
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'saveStates');
    },
  );
}

export async function saveQuickStateToCloud(
  uid: string,
  gameId: string,
  gameTitle: string,
  serial: string,
  slot: number,
  stateData: Record<string, unknown>,
  thumbnailDataUrl: string | undefined,
  playTimeSeconds: number,
): Promise<void> {
  const safeGameId = gameId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'game';
  const safeSlot = Math.max(1, Math.min(8, Math.floor(slot)));
  const saveId = `${uid}_${safeGameId}_s${safeSlot}`;
  const path = `saveStates/${saveId}`;

  const cleanThumb = thumbnailDataUrl && thumbnailDataUrl.length <= 80000 ? thumbnailDataUrl : undefined;

  try {
    const ref = doc(db, 'saveStates', saveId);
    const snap = await getDoc(ref);
    const payload: Record<string, unknown> = {
      ownerId: uid,
      gameId: safeGameId,
      gameTitle: gameTitle.slice(0, 100),
      serial: serial.slice(0, 32),
      slot: safeSlot,
      stateData,
      playTimeSeconds: Math.max(0, Math.round(playTimeSeconds)),
      updatedAt: serverTimestamp(),
    };
    if (cleanThumb) {
      payload.thumbnailDataUrl = cleanThumb;
    }

    if (!snap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        gameTitle: payload.gameTitle,
        serial: payload.serial,
        stateData: payload.stateData,
        ...(cleanThumb ? { thumbnailDataUrl: cleanThumb } : {}),
        playTimeSeconds: payload.playTimeSeconds,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudSaveState(saveId: string): Promise<void> {
  const path = `saveStates/${saveId}`;
  try {
    await deleteDoc(doc(db, 'saveStates', saveId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePublicSharedSaves(onData: (items: SharedRoomSave[]) => void): Unsubscribe {
  const q = query(
    collection(db, 'sharedSaves'),
    where('isPublic', '==', true),
    limit(20),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SharedRoomSave[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId || ''),
          ownerName: String(data.ownerName || 'Player'),
          roomCode: String(data.roomCode || 'PUBLIC'),
          gameId: String(data.gameId || 'ridge-apex'),
          gameTitle: String(data.gameTitle || 'PS1 Title'),
          serial: String(data.serial || 'SLUS-00000'),
          stateData: (typeof data.stateData === 'object' && data.stateData !== null ? data.stateData : {}) as Record<string, unknown>,
          mcrBlockBase64: typeof data.mcrBlockBase64 === 'string' ? data.mcrBlockBase64 : undefined,
          isPublic: Boolean(data.isPublic),
          updatedAt: data.updatedAt,
        };
      });
      items.sort((a, b) => getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'sharedSaves');
    },
  );
}

export async function publishSharedSave(
  uid: string,
  ownerName: string,
  roomCode: string,
  gameId: string,
  gameTitle: string,
  serial: string,
  stateData: Record<string, unknown>,
  mcrBlockBase64?: string,
): Promise<void> {
  const cleanRoom = roomCode.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16) || 'LOBBY';
  const cleanGame = gameId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'game';
  const saveId = `${uid}_${cleanRoom}_${Date.now().toString(36)}`;
  const path = `sharedSaves/${saveId}`;

  try {
    await setDoc(doc(db, 'sharedSaves', saveId), {
      ownerId: uid,
      ownerName: (ownerName || 'PSX Player').slice(0, 80),
      roomCode: cleanRoom,
      gameId: cleanGame,
      gameTitle: gameTitle.slice(0, 100),
      serial: serial.slice(0, 32),
      stateData,
      ...(mcrBlockBase64 && mcrBlockBase64.length <= 16000 ? { mcrBlockBase64 } : {}),
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeLeaderboard(onData: (entries: LeaderboardRecord[]) => void): Unsubscribe {
  const q = query(
    collection(db, 'leaderboards'),
    where('isPublic', '==', true),
    limit(25),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const entries: LeaderboardRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          userId: String(data.userId || ''),
          playerName: String(data.playerName || 'Player'),
          gameId: String(data.gameId || 'ridge-apex'),
          metricLabel: String(data.metricLabel || 'Score'),
          scoreValue: Number(data.scoreValue || 0),
          formattedValue: String(data.formattedValue || '0'),
          isPublic: Boolean(data.isPublic),
          updatedAt: data.updatedAt,
        };
      });
      entries.sort((a, b) => getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt));
      onData(entries);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'leaderboards');
    },
  );
}

export async function submitLeaderboardRecord(
  uid: string,
  playerName: string,
  gameId: string,
  metricLabel: string,
  scoreValue: number,
  formattedValue: string,
): Promise<void> {
  const cleanGame = gameId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'game';
  const entryId = `${uid}_${cleanGame}`;
  const path = `leaderboards/${entryId}`;
  try {
    const ref = doc(db, 'leaderboards', entryId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userId: uid,
        playerName: (playerName || 'Player').slice(0, 80),
        gameId: cleanGame,
        metricLabel: metricLabel.slice(0, 40),
        scoreValue,
        formattedValue: formattedValue.slice(0, 40),
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        playerName: (playerName || 'Player').slice(0, 80),
        metricLabel: metricLabel.slice(0, 40),
        scoreValue,
        formattedValue: formattedValue.slice(0, 40),
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
