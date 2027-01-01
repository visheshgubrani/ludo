# Rooms

Covers: shared room/WebSocket protocol, HTTP create/join/upgrade, Hibernating WebSocket auth and match sync, SQLite persistence, disconnect grace, CPU takeover, and room expiry. Code: `src/protocol/`, `server/`.

## Rules
- R1 `src/protocol/` stays pure TS (ESLint): it exports `PROMPT_TIMEOUT_MS` (60 s), optional `pacingMode` on `CreateRoomRequest` (default `'classic'`), required `pacingMode` and `promptDeadlineMs: number | null` on `RoomSnapshot`, normalizes codes/nicknames (stripping control, C1, and bidi override characters), validates HTTP/WS payloads (4 KB HTTP, 8 KB WS, 64 KB outbound), rejects unknown keys or invalid `MatchState`, and scrubs `seed`/`rngState` to `0`.
- R2 `POST /rooms` allocates a CSPRNG 6-char code (retrying collisions), re-checks SQLite after async hashing to prevent concurrent overwrite, rejects oversized or invalid bodies with `400`, and returns `201` without logging `sessionToken` or exposing `tokenHash`.
- R3 `POST /rooms/:code/join` seats a human player in an open `lobby` room with a CSPRNG `sessionToken`, rejecting malformed codes or invalid nicknames (`400`), missing rooms (`404`), and full or started/finished rooms (`409`).
- R4 `GET /rooms/:code/ws` upgrades to a Hibernating WebSocket with JSON `ping`/`pong` auto-response. Clients authenticate via first-message `auth` verified with SHA-256 and `crypto.subtle.timingSafeEqual`; bad tokens close without leaking secrets, and already-authenticated sockets reject duplicate `auth` frames.
- R5 In `lobby`, players toggle `set_ready` and leave (promoting the next seat as host, or deleting storage when empty). Only the host starts a match once ≥2 seats exist and all non-host seats are ready, assigning `getDefaultSeatColors`.
- R6 In `playing`, only the active player may `roll_dice`/`apply_move` and only the prompt actor may `resolve_prompt`. `pacing_mode` persists in `room_meta` (`DEFAULT 'classic'` via `PRAGMA table_info` + `ALTER TABLE`) and passes into `createMatch`. Rooms reuse `getVariantRules`; `truth-or-dare` accepts `truth_done`, `dare_done`, or `skipped`. Rolls mix fresh CSPRNG uint32 entropy and scrub `seed`/`rngState` to `0`.
- R7 Room mutations persist synchronously to DO SQLite before broadcasting monotonic `seq`-stamped messages. Duplicate `clientActionId` requests from the same player replay cached receipts (bounded to 50 per player).
- R8 Reconnecting with a valid `sessionToken` replaces any prior socket tagged `replaced` (emitting no false disconnect), clears grace timers and `cpuStepAtMs` if reclaiming the active seat, and returns `room_snapshot` at current `seq` (also available via `request_sync`).
- R9 Disconnected seats in `lobby`/`playing` survive 60 s via DO alarms; duplicate close/error callbacks for an already-disconnected seat are suppressed. Afterward, `lobby` seats are removed (promoting host) and `playing` seats enter `chooseCpuMove` takeover until reclaimed. `awaiting_prompt` arms a 60 s `promptDeadlineMs` alarm (`timed_out` on expiry); bot-takeover prompt actors resolve `auto_skipped` in `CPU_TAKEOVER_STEP_MS`, and actor reclaim re-arms 60 s.
- R10 Idle `lobby`/`finished` rooms (30 min) or `playing` rooms with all seats disconnected past 60 s delete SQLite storage, clear alarms, and close sockets with `room_closed`. Finished rooms never arm or re-arm disconnect grace alarms.
- R11 The client WS transport connects via `EXPO_PUBLIC_ROOM_SERVER_URL` (`__DEV__` fallback), authenticates via first-message `auth`, runs `ping`/`pong` heartbeats with backoff reconnect, ignores stale socket generations, and halts reconnect + clears the saved session on terminal closes (`room_closed`, `INVALID_TOKEN`/`4001`, `ROOM_NOT_FOUND`/`4004`, `replaced`).

## Contracts
- Protocol types and validators: `src/protocol/types.ts`, `src/protocol/validate.ts`, `src/protocol/server-validate.ts`
- Worker routes and DO binding: `server/src/index.ts`, `server/wrangler.jsonc`
