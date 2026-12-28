# P06 Online room lobby, sync and reconnect UI

Format: 6
Kind: feature
Approved: 2026-12-28 all
Depends on: P05
Touches: src/protocol/, src/storage/, src/state/, src/components/match/, src/screens/lobby/, src/screens/room/, src/app/
Read: rooms R1–R10, match R2 R5 R6, board R6–R9, storage R1, D005, I02

## Goal
Players create or join 6-character online rooms by nickname from Lobby, ready up in a waiting room, play synced turns with authoritative server dice and animated moves, and recover cleanly from backgrounding or disconnects.

In: Client wire validators, room session storage, HTTP/WS transport with heartbeat and backoff, online room controller with bounded animation queue, Local/Online lobby switch, unified `/room/[code]` screen, `TurnHud` presence badges, and reconnect/terminal banners.
Out: Truth-or-Dare prompts (M3), online rematch RPC, deep-link invites, push notifications, chat/emotes, production Worker deploy credentials.

## Requirements
C1. [rooms R1] `src/protocol/` exports pure runtime validators for HTTP room responses (`CreateRoomResponse`, `JoinRoomResponse`, `ApiErrorBody`) and `ServerMessage` payloads, rejecting malformed frames or invalid `MatchState` snapshots (I02).
C2. [storage new] Online room sessions (`version: 1`, `code`, `playerId`, `sessionToken`, `nickname`) persist under `ludo:active-room:v1` with serialized write/clear ordering, returning `null` on missing/corrupt data and keeping `sessionToken` out of URLs, logs, and errors.
C3. [match new] Lobby switches between Local and Online; Online validates nicknames (1–20 chars) and 6-char codes, calls `POST /rooms` (2–4P) or `POST /rooms/:code/join` (10 s timeout, double-submit guard), shows errors inline, saves the session, and opens `/room/[code]`.
C4. [match R2] Cold launch with a saved online session navigates once to `/room/[code]` (else local auto-resume); returning to Lobby shows a Rejoin Room card (Rejoin/Dismiss) alongside any local Resume Match card.
C5. [rooms new] WS connects to `GET /rooms/:code/ws` via `EXPO_PUBLIC_ROOM_SERVER_URL` (`__DEV__` fallback), authenticates via first-message `auth`, runs `ping`/`pong` heartbeats, reconnects with backoff, ignores stale sockets, and stops + clears session on terminal closes (`room_closed`, `4001`, `4004`).
C6. [match new] In `lobby`, `/room/[code]` shows the 6-char code with native Share, seat list (color, nickname, host, ready, offline, open slots), Ready toggle, host Start Match (≥2 seats, all non-hosts ready), and Leave Room clearing session before returning to Lobby.
C7. [match new] In `playing`, only the local seat rolls/moves on its turn under one in-flight `clientActionId` lock; `game_events` animate in monotonic `seq` order via a bounded FIFO queue without regressing newer `room` presence.
C8. [match new] Gaps (`seq > lastSeq + 1`) send `request_sync`; `room_snapshot` or foreground return flushes queued animations, cancels watchdogs, clears `lastEvents`, unlocks input, and snaps to authoritative state.
C9. [match new] Rooms show a reconnecting banner on drops, `You`/`Offline`/`Bot` badges on `TurnHud`, live Settings without dropping WS, `PodiumModal` on `finished` (Back to Lobby only), and terminal banners on `room_closed` or invalid session.
C10. Local Pass-and-Play, CPU bots, auto-resume, and settings keep passing; `LobbyScreen` splits into modular cards before Online UI lands.
rooms R1–R10, match R2 R5 R6, board R6–R9, and storage R1 keep holding.

## Design
- `src/protocol/server-validate.ts` (new; re-exported): `parseRoomSessionResponse`, `parseApiErrorBody`, `parseServerMessage`.
- `src/storage/room-session-storage.ts` (new): `ROOM_SESSION_STORAGE_KEY = 'ludo:active-room:v1'`, `StoredRoomSession`, load/save/clear.
- `src/state/room-api.ts` (new): `resolveRoomServerUrl` (`EXPO_PUBLIC_ROOM_SERVER_URL`; `__DEV__` fallback `10.0.2.2:8787` Android / `localhost:8787` else), `toRoomWebSocketUrl`, `createOnlineRoom`, `joinOnlineRoom`.
- `src/state/room-socket.ts` (new): `RoomSocketClient` (generation guard, first-message `auth`, `ping` heartbeat, backoff, terminal close handling).
- `src/state/online-room-controller.ts` (new): `useOnlineRoomController` (session lookup, monotonic `seq`/gap sync, FIFO queue cap 4, watchdogs, `clientActionId` lock, `useMatchFeedback`). `leave_room` runs in `lobby` only; exiting `playing`/`finished` closes WS and clears session locally.
- `src/components/match/`: optional presence props on `TurnHud.tsx`; optional `onPlayAgain` on `PodiumModal.tsx`.
- `src/screens/lobby/`: extract `ResumeMatchCard.tsx`, `LocalSetupCard.tsx`; add `OnlineSetupCard.tsx`, `RejoinRoomCard.tsx`.
- `src/app/room/[code].tsx` (new) → `src/screens/room/` (`index.tsx`, `RoomWaitingView.tsx`, `RoomMatchView.tsx`, new).

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| Route layout | Single `/room/[code]` route | Separate lobby/match routes | Preserves one WS across `lobby → playing` |
| Token handoff | Lookup session by `code` in storage | Token in route params | Keeps `sessionToken` out of URLs/logs |
| Reconnect queue | FIFO cap 4; flush on snapshot/foreground | Replay all or drop all | Keeps remote hops without stale replay |
| Online rematch | Omit Play Again (optional prop) | Server rematch RPC | Rooms are single-match in P05 |
| Code sharing | Built-in `Share.share` | `expo-clipboard` | Zero new native dependencies |

## Tasks
- [x] P06-T01 Reshape LobbyScreen into modular local setup cards
  Done when: `ResumeMatchCard` and `LocalSetupCard` are extracted with no behavior change, `src/screens/lobby/index.tsx` is under 300 lines, and Lobby tests pass.
- [x] P06-T02 Add server response and message validators in protocol
  Done when: C1 holds with Jest tests for HTTP responses, every `ServerMessage` variant, invalid `MatchState`, and ESLint I02 purity.
- [x] P06-T03 Add room session storage and HTTP API client
  Done when: C2 and C3 HTTP flows hold with tests for serialized storage, corrupt fallback, URL resolution, timeouts, error mapping, and zero token leaks.
- [x] P06-T04 Build WebSocket transport with heartbeat and reconnect
  Done when: C5 holds with fake-timer tests for `auth`, `ping`/`pong` timeout reconnect, backoff, stale sockets, and terminal closes (`room_closed`, `4001`, `4004`).
- [x] P06-T05 Build online room controller with animation queue
  Done when: C7 and C8 hold with fake-timer tests for turn locks, `clientActionId`, FIFO playback, cap flush, `seq` gap sync, snapshot flush, presence non-regression, and `AppState` recovery.
- [x] P06-T06 Extend TurnHud, PodiumModal, and Lobby for Online mode
  Done when: C3, C4, C9 (HUD/podium), and C10 hold with tests for Local/Online switch, validation, double-submit guard, Rejoin card, cold-launch priority, badges, and podium exit.
- [x] P06-T07 Build unified Room screen and `/room/[code]` route
  Done when: C6–C10 hold with tests for waiting room, synced play, reconnect/terminal banners, Settings without WS drop, podium exit, plus `pnpm check:full` and `check_docs.py` green.
- [x] P06-T08 Fix review findings
  Done when: `server-validate.ts` reuses `validate.ts` object/JSON/string helpers, `OnlineSetupCard` accepts pasted room codes with spaces/hyphens before slicing to 6 chars, and `room-socket.ts` clears any prior `pongTimer` before scheduling a new one; tests pass.

## Acceptance
Auto:
- `pnpm check` → pass under 60 s
- `pnpm check:full` → pass (Android Hermes export + `wrangler deploy --dry-run`)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Run `pnpm --filter ludo-server dev` with two devices at `EXPO_PUBLIC_ROOM_SERVER_URL`, create/join a 6-char room, play turns, test <60 s and >60 s drops, and finish → rolls/hops sync, <60 s restores seat, >60 s triggers Bot takeover and reclaim.

## Log

### Ready for review · 2026-12-28
`pnpm check:full` passed (25 Jest suites / 260 tests, 6 `workerd` suites / 26 tests, Worker dry-run, Android Hermes 4.5 MB).
Phase diff: `P06-T01` is pure refactor (no logic change, covered by existing Lobby tests); long functions/files are flat protocol switches (`server-validate.ts`), declarative screen views + `StyleSheet` (`RoomWaitingView`, `RoomMatchView`, `OnlineSetupCard`, `LocalSetupCard`, `RoomScreen`), and single-concern `useOnlineRoomController`/`openSocket`; duplicated helpers in `server-validate.ts` and `room-session-storage.ts` keep each module standalone (flagged for reviewer).

### Review · 2026-12-28
By: fresh subagent
- `src/protocol/server-validate.ts` — duplicates `isPlainObject`, `hasOnlyKeys`, `isNonEmptyString`, `isJsonValue`, `isJsonObject` from `src/protocol/validate.ts` — reuse the owner → P06-T08
- `src/screens/lobby/OnlineSetupCard.tsx` `roomCode` input — `maxLength={ROOM_CODE_LENGTH}` truncates pasted codes with spaces/hyphens before `normalizeRoomCode` runs — allow separators then slice normalized code to 6 chars → P06-T08
- `src/state/room-socket.ts` `scheduleHeartbeat` — clear any existing `pongTimer` before assigning a new one → P06-T08
- `src/state/online-room-controller.ts` `useOnlineRoomController` (507 lines) — consider splitting the event/animation queue helper before M3 adds prompt handling → backlog
Accepted: `room-session-storage.ts` keeping its own `enqueueWrite` queue so room and match writes stay independent; flat switches and declarative views.

### Outcome · 2026-12-28
Delivered: client wire validators, room session storage, HTTP/WS transport with heartbeat and backoff, online room controller with bounded FIFO animation queue, Local/Online Lobby switch, Rejoin Room card, unified `/room/[code]` screen, `TurnHud` presence badges, and reconnect/terminal banners.
Specs: rooms R1 changed, R11 added; storage R3 added; match R2 R6 changed, R7 R8 R9 added.
Manual: 1 to check
