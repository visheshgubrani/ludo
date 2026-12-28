# P05 Online room server on Cloudflare Durable Objects

Format: 6
Kind: feature
Approved: 2026-12-28 all
Depends on: P04
Touches: src/protocol/, server/, pnpm-workspace.yaml, package.json, tsconfig.json, jest.config.js, eslint.config.js
Read: engine R1 R2 R3 R4 R10 R11, D002, D005, I01, `src/engine/cpu.ts`

## Goal
Host joinable 6-character rooms on Cloudflare Workers and SQLite Durable Objects with Hibernating WebSockets, authoritative `src/engine/` execution, and 60 s disconnect recovery.

In: Pure-TS `src/protocol/`, `server/` Worker + `RoomDurableObject`, HTTP create/join/WS upgrade, WebSocket auth and lobby/match sync, idempotent actions, 60 s disconnect grace with CPU takeover, expiry alarms, and `workerd` Vitest tests.
Out: Mobile online UI, Truth-or-Dare prompts, accounts, matchmaking, spectators, and production deploy credentials.

## Requirements
C1. [rooms new] `src/protocol/` exports pure room/WS types, 6-char room code normalizer, nickname sanitizer (1–20 chars), strict validators (≤8 KB), and `sanitizeMatchForClient`, with zero React/RN/Expo/Node/UI imports.
C2. [rooms new] `POST /rooms` creates a room with a CSPRNG 6-char unambiguous code (retrying collisions), returns `201 { code, playerId, sessionToken, room }`, and rejects oversized (>4 KB) or invalid bodies (`400`).
C3. [rooms new] `POST /rooms/:code/join` seats a human player in an open `lobby` room with a CSPRNG `sessionToken`, rejecting missing (`404`), full/started (`409`), and invalid nickname (`400`).
C4. [rooms new] `GET /rooms/:code/ws` upgrades to a Hibernating WebSocket authenticated by first-message `{ type: 'auth', sessionToken }` verified via SHA-256 + `crypto.subtle.timingSafeEqual`; bad tokens close without leaking secrets.
C5. [rooms new] In `lobby`, players toggle `set_ready`, leave (promoting host or deleting empty rooms), and the host starts once ≥2 seats exist and all non-host seats are ready, assigning `getDefaultSeatColors`.
C6. [rooms new] In `playing`, only the active player may `roll_dice`/`apply_move` and only the prompt actor may `resolve_prompt`; rolls mix fresh CSPRNG uint32 entropy while outbound `MatchState` scrubs `seed` and `rngState` to `0`.
C7. [rooms new] Mutations persist synchronously to DO SQLite before broadcasting monotonic `seq`-stamped messages; duplicate `clientActionId` requests replay idempotently.
C8. [rooms new] Reconnecting with a valid `sessionToken` replaces any prior socket cleanly (no false disconnect), clears grace timers, and sends `room_snapshot` at current `seq` (plus `request_sync`).
C9. [rooms new] Disconnected seats survive 60 s via DO alarms; afterward, `lobby` seats are removed (promoting host) and `playing` seats enter CPU takeover via `chooseCpuMove` until reclaimed.
C10. [rooms new] Idle `lobby`/`finished` rooms (30 min) or rooms with all seats disconnected past 60 s delete SQLite storage and close sockets with `room_closed`.
C11. Local Worker + DO turn sync takes < 15 ms, emits structured JSON logs with observability enabled, and keeps Android Hermes export green.
engine R1–R4, R10, and R11 keep holding.

## Design
- `src/protocol/`: pure TS types, code/nickname/message validators, and `sanitizeMatchForClient`. ESLint guards purity and keeps `src/engine/` from importing `protocol` or `server`.
- `server/` (pnpm workspace member): `wrangler.jsonc` (SQLite DO `v1`, `nodejs_compat`, `observability` logs + traces), generated `worker-configuration.d.ts`, `@cloudflare/vitest-plugin`.
- `server/src/index.ts`: `GET /health`, `POST /rooms`, `POST /rooms/:code/join`, `GET /rooms/:code/ws` routing via `env.ROOMS.getByName(code)`.
- `server/src/room-do.ts`, `room-storage.ts`, `room-logic.ts`, `room-alarms.ts`: SQLite tables (`room_meta`, `room_seats`, `action_receipts`), Hibernation WS with ping/pong auto-response, earliest-deadline alarm scheduler, and `src/engine/` execution.

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| Package layout | `server/` workspace importing `../../src/engine` | Root devDeps | Isolates Wrangler/Vitest from Expo while sharing engine directly |
| WS auth | First-message `auth` + SHA-256 `timingSafeEqual` | `?token=` query | Keeps tokens out of URLs/logs |
| Post-60 s drop | CPU takeover (`chooseCpuMove`), reclaimable | Abort room | Lets 3–4P games finish; reuses engine AI |
| RNG secrecy | Mix CSPRNG before `rollDice`; scrub wire `seed`/`rngState` | Expose `rngState` | Prevents roll prediction while staying `isMatchState`-valid |
| Worker CLI | Local `wrangler` + `wrangler.jsonc` | Global `cf` | No global install/login; works with Vitest plugin |

## Tasks
- [x] P05-T01 Spike Worker scaffold, shared engine import, and Metro coexistence
  Done when: `server/` builds (`wrangler deploy --dry-run`), runs `workerd` Vitest importing `src/engine/`, and root `pnpm check:full` passes.
- [x] P05-T02 Define shared room protocol types and runtime validators
  Done when: C1 and engine R1/R3 hold with Jest tests for codes, nicknames, malformed/oversized frames, `sanitizeMatchForClient`, and ESLint purity rules.
- [x] P05-T03 Build room state machine and SQLite storage repository
  Done when: C5–C7 and engine R2/R4/R10/R11 hold with `workerd` tests for SQLite persistence, colors, CSPRNG rolls, `resolve_prompt` actor checks, and idempotency.
- [x] P05-T04 Implement Worker HTTP routes for create, join, and upgrade
  Done when: C2–C3 and C11 (no token logs) hold with `workerd` tests for create, collision retry, join errors (`400`/`404`/`409`), body cap, and WS upgrade.
- [x] P05-T05 Implement Hibernating WebSocket auth, lobby, and match sync
  Done when: C4–C8 hold with multi-client `workerd` tests for auth, socket replacement, lobby ready/leave/start, turn ownership, scrubbed RNG, and SQLite state.
- [x] P05-T06 Add disconnect grace, CPU takeover, and expiry alarms
  Done when: C9–C10 hold with `runDurableObjectAlarm` tests for <60 s reconnect, >60 s lobby removal/host promotion, CPU takeover/reclaim, and idle cleanup.
- [x] P05-T07 Wire workspace checks and add end-to-end room tests
  Done when: C11 holds with E2E match + reconnect tests (< 15 ms local sync), `pnpm check` (<60 s), and `pnpm check:full` passing.
- [x] P05-T08 Fix review findings
  Done when: finished-room disconnects cannot trigger a hot alarm loop, authenticated sockets reject duplicate `auth`, duplicate disconnect events are suppressed, oversized binary WS frames skip decoding, and `room_snapshot` scrubs RNG state in tests.

## Acceptance
Auto:
- `pnpm check` → pass under 60 s
- `pnpm check:full` → pass (Android Hermes export + `wrangler deploy --dry-run`)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Run `pnpm --filter ludo-server dev` with two WS clients, test <60 s and >60 s disconnects → rolls sync, <60 s restores seat, >60 s triggers CPU takeover.

## Log

### P05-T01 · result · 2026-12-28
`server/` workspace with `wrangler@4.177.0`, `vitest@5.1.2`, and `@cloudflare/vitest-plugin@1.13.2` imports `../../src/engine` directly: `workerd` Vitest smoke test passed (593 ms), `wrangler deploy --dry-run` bundled 3.95 KiB (1.48 KiB gzip), and root `pnpm check:full` exported Android Hermes bundle (4.4 MB, 18 Jest suites / 170 tests). Proceed with `server/` workspace layout.

### Ready for review · 2026-12-28
`pnpm check:full` passed in 19.9 s (19 Jest suites, 6 `workerd` suites, Worker dry-run 65.65 KiB, Android Hermes 4.4 MB).
Phase diff: approval recorded on `P05-T01` for parallel build; long handlers are flat message/phase switches; `room-do.ts`/`room-logic.ts` own one concern; `P05-T03` bundles crypto/logic/storage; `isPlainObject` avoided touching `src/engine/` during P04; `console.log(JSON.stringify(...))` is structured Workers observability logging.

### Review · 2026-12-28
By: fresh subagent
- `server/src/room-alarms.ts` `processAlarmTick` & `server/src/room-do.ts` `handleSocketDisconnect` — finished-room disconnect leaves past `graceDeadlineMs`, re-arming `alarm()` in a hot loop until TTL — ignore/clear grace on `finished` → P05-T08
- `server/src/room-do.ts` `webSocketMessage` — `auth` on an authenticated socket switches seat identity without disconnecting the prior seat — reject re-auth → P05-T08
- `server/src/room-do.ts` `handleSocketDisconnect` — `webSocketError` followed by `webSocketClose` emits duplicate disconnects and extends grace — mark socket handled → P05-T08
- `server/src/room-do.ts` `webSocketMessage` — oversized binary frames decode before the 8 KB check — reject by `byteLength` first → P05-T08
- `docs/plans/P05-online-room-server.md` `Ready for review` — 93 words triggered doc warning — trimmed under 80 → fixed
- `server/src/room-do.ts` — 624 lines; split lobby vs match handlers before adding M3 prompts → backlog
- `src/protocol/validate.ts` `sanitizeNickname` — S3 C1 control/bidi chars aren't stripped → backlog

### Outcome · 2026-12-28
Delivered: pure-TS `src/protocol/`, Cloudflare Worker + SQLite `RoomDurableObject` in `server/`, HTTP create/join/WS upgrade, Hibernating WS auth and match sync, idempotent action receipts, 60 s disconnect grace with CPU takeover, expiry alarms, and review hardening (finished-room alarm loop, duplicate auth, duplicate disconnect, oversized binary frames).
Specs: rooms R1–R10 added.
Manual: 1 to check
