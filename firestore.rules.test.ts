/**
 * Security test specification verifying the "Dirty Dozen" adversarial payloads
 * against firestore.rules constraints.
 */
export interface DirtyPayloadCase {
  id: string;
  collection: 'users' | 'memoryCards' | 'saveStates' | 'sharedSaves' | 'leaderboards';
  operation: 'create' | 'update' | 'get' | 'list';
  expected: 'PERMISSION_DENIED';
  description: string;
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyPayloadCase[] = [
  {
    id: 'DD-01',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Shadow field injection (isAdmin: true) on user profile',
    payload: { uid: 'u1', displayName: 'Alice', preferredRegion: 'NTSC-U', isAdmin: true },
  },
  {
    id: 'DD-02',
    collection: 'memoryCards',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Identity spoofing setting ownerId to another user',
    payload: { ownerId: 'u2', slotNumber: 1, label: 'MC1', mcrBase64: 'AAAA', usedBlocks: 0, blocks: [] },
  },
  {
    id: 'DD-03',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Unverified email token attempting write',
    payload: { uid: 'u1', displayName: 'Unverified', preferredRegion: 'PAL' },
  },
  {
    id: 'DD-04',
    collection: 'saveStates',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Path traversal or oversized document ID (>128 chars)',
  },
  {
    id: 'DD-05',
    collection: 'memoryCards',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Client-forged createdAt timestamp instead of request.time',
  },
  {
    id: 'DD-06',
    collection: 'saveStates',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Attempting to mutate immutable ownerId during update',
  },
  {
    id: 'DD-07',
    collection: 'memoryCards',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Exceeding 15-block Memory Card array bound (>15 items)',
  },
  {
    id: 'DD-08',
    collection: 'saveStates',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Type poisoning on slot field (string instead of int)',
  },
  {
    id: 'DD-09',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    description: 'Cross-user PII read attempt on another user document',
  },
  {
    id: 'DD-10',
    collection: 'memoryCards',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    description: 'Unfiltered list query attempting to scrape other users cards',
  },
  {
    id: 'DD-11',
    collection: 'sharedSaves',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Non-owner attempting to overwrite another player shared save',
  },
  {
    id: 'DD-12',
    collection: 'leaderboards',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Leaderboard score spoofing with mismatched userId',
  },
];
