# Security Specification & Invariants (Phase 0 TDD)

## 1. Data Invariants
1. **User Profile Isolation (`users/{userId}`)**: Only the authenticated owner (`request.auth.uid == userId`) with a verified email (`request.auth.token.email_verified == true`) can read or write their profile document containing PII (`email`).
2. **Owner-Scoped Memory Cards (`memoryCards/{cardId}`)**: A virtual PS1 Memory Card belongs exclusively to `ownerId == request.auth.uid`. `ownerId` and `createdAt` are immutable after creation; `slotNumber` must be `1` or `2`; `usedBlocks` is bounded `0..15`; `mcrBase64` is bounded `<= 200000` bytes; `blocks` array is bounded `<= 15`.
3. **Owner-Scoped Save States (`saveStates/{saveId}`)**: A save state belongs strictly to `ownerId == request.auth.uid`. `slot` must be `1..8`, `stateData` must be a map (`size() <= 40`), `thumbnailDataUrl` bounded `<= 80000`, `createdAt` and `ownerId` immutable.
4. **Shared Room Saves (`sharedSaves/{saveId}`)**: Only signed-in, verified users can create a shared save with `ownerId == request.auth.uid` and `isPublic == true`. Updates and deletes are restricted strictly to `existing().ownerId == request.auth.uid`.
5. **Leaderboard Records (`leaderboards/{entryId}`)**: Signed-in verified players can read public entries (`resource.data.isPublic == true`) and create/update/delete only their own records (`userId == request.auth.uid`).
6. **Temporal Integrity**: All `createdAt` fields must equal `request.time` on create; all `updatedAt` fields must equal `request.time` on create and update.

## 2. "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Shadow Field Injection on Profile**: `{ uid: "u1", displayName: "A", preferredRegion: "NTSC-U", isAdmin: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`
2. **Identity Spoofing on Memory Card**: Authenticated as `u1`, create `memoryCards/c1` with `ownerId: "u2"`.
3. **Unverified Email Bypass**: Authenticated with `email_verified: false`, write to `users/u1`.
4. **Oversized Document ID Poisoning**: Create `saveStates/` with a 200-character document ID or invalid characters (`../etc`).
5. **Timestamp Forgery**: Create `memoryCards/c1` with client-supplied `createdAt: Timestamp(2020-01-01)`.
6. **Immutable Owner Tampering**: Update `saveStates/s1` changing `ownerId` to `"u2"`.
7. **Array Exhaustion on Memory Card**: Create `memoryCards/c1` with `blocks` array of 20 items (`> 15`).
8. **Type Poisoning on Save State**: Update `saveStates/s1` with `slot: "one"` instead of integer.
9. **PII Cross-User Read**: Authenticated as `u2`, `get(/users/u1)` to read `u1`'s email.
10. **Blanket List Query Scraping**: Query `memoryCards` without filtering `ownerId == u1` (evaluates documents belonging to `u2`).
11. **Shared Save Hijack**: Authenticated as `u2`, update or delete `sharedSaves/ss1` owned by `u1`.
12. **Leaderboard Spoofing**: Authenticated as `u2`, write `leaderboards/e1` with `userId: "u1"`.
