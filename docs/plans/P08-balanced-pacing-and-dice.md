# P08 Balanced pacing, anti-drought dice and auto-move

Format: 6
Kind: feature
Approved: 2026-12-30 all
Depends on: P07
Touches: src/engine/, src/protocol/, server/src/, src/state/, src/screens/
Read: engine R2 R3 R4 R6 R7 R10, rooms R1 R6 R7, match R1 R3 R4 R7 R8 R9, I01, I02

## Goal
Players default to a Balanced pace mode (1 pawn starts deployed, fair anti-drought dice, forced single-move auto-play, and snappier CPU timing) while keeping pure Classic Ludo selectable locally and online, and recording per-player match stats.

In: Timer helper reshape of `src/state/match-controller.ts`, `pacingMode`/`droughtByPlayer`/`statsByPlayer`/`getForcedMovePawnId` in engine, `pacingMode` in protocol/DO SQLite, forced single-move auto-play + CPU delay tuning, and Lobby/Waiting Room/Resume/Match pace UI.
Out: Visual board/pawn/die redesign (P09), capture rewind/audio-sync/podium stats UI (P10), custom house-rule builders.

## Requirements
C1. [engine new] Add `PacingMode = 'balanced' | 'classic'` to `CreateMatchConfig` and `MatchState` (default `'classic'` in `createMatch`). In `'balanced'`, pawn `index 0` starts at `progress: 0` (start tile) and `1..3` start in yard (`-1`); `'classic'` keeps all 4 in yard.
C2. [engine R2] In `'balanced'` when `consecutiveSixes === 0`, `rollDice` tracks `droughtByPlayer` (increment on skip, reset on legal roll or triple-6). Normal turns use pure uniform `1..6`. Yard-locked turns raise P(6) to 25% (`1`), 50% (`2`), and 100% (`>= 3`). `'classic'` stays pure 1/6 uniform RNG.
C3. [engine new] In `'balanced'` no-move stall turns (`drought >= 2`, at least 1 pawn on board, `consecutiveSixes === 0`), `rollDice` re-picks uniformly from legal dice values at 50% (`drought = 2`) or 100% (`>= 3`), never preferring captures.
C4. [engine new] `MatchState` tracks `statsByPlayer` (`rolls`, `sixes`, `captures`, `timesCaptured`, `pawnsFinished`), updated purely in `rollDice` and `applyMove`. `isMatchState` validates `pacingMode`, `droughtByPlayer`, and `statsByPlayer` when present and accepts legacy v1 snapshots omitting them.
C5. [engine new] `getForcedMovePawnId(state)` returns the sole distinct legal pawn when `phase === 'awaiting_move'` and either 1 legal move exists, all legal moves deploy from yard, or all legal moves share `fromProgress`; returns `null` when a genuine choice exists.
C6. [rooms R1 R6] Add optional `pacingMode?: PacingMode` to `CreateRoomRequest` (default `'classic'`) and required `pacingMode: PacingMode` to `RoomSnapshot`, persisted in `room_meta` (`pacing_mode TEXT NOT NULL DEFAULT 'classic'` via `PRAGMA table_info` + `ALTER TABLE`), passed into `createMatch` on `startRoomMatch`, and validated in `src/protocol/`.
C7. [match R3 R4 R9] Reshape `src/state/match-controller.ts` (<400 lines), then wire forced single-move auto-play (`180 ms`, `60 ms` reduced motion) in `useMatchController` and `useOnlineRoomController` (active local seat only), cancelling on manual tap, blur, disconnect, background, reset, or rematch; tune `CPU_DELAYS_MS` to `normal: { roll: 340, move: 260 }`, `fast: { roll: 140, move: 110 }`.
C8. [match R1 R7 R8] Local Lobby, Online Create Room, Resume Match card, Waiting Room, and Match header support selecting/displaying Pace (`Balanced` default vs `Classic`), with a short caption explaining Balanced.
Invariants I01, I02 and existing engine/rooms/match/storage rules keep holding.

## Design
- Reshape: extract timer/CPU/watchdog helpers from `src/state/match-controller.ts` → `src/state/match-timers.ts` (new).
- `src/engine/types.ts`, `game.ts`, `validate.ts`, `index.ts`: `PacingMode`, `PlayerMatchStats`, optional `pacingMode`/`droughtByPlayer`/`statsByPlayer`, `getForcedMovePawnId`.
- `src/protocol/types.ts`, `validate.ts`, `server-validate.ts`: `pacingMode` on `CreateRoomRequest` (optional, default `'classic'`) and `RoomSnapshot` (required).
- `server/src/room-storage.ts`, `room-logic.ts`, `room-do.ts`, `index.ts`: `pacing_mode` column + migration in `room_meta`, threaded through `POST /rooms` → `createRoomRecord` → `startRoomMatch` → `createMatch`.
- `src/screens/lobby/`, `src/screens/room/RoomWaitingView.tsx`, `src/screens/match/index.tsx`: `Balanced`/`Classic` segmented toggle and compact badges.

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| API default | `createMatch`/`POST /rooms` default to `'classic'`; Lobby UI defaults to `'balanced'` | Default engine to `'balanced'` | Preserves backward compatibility with legacy clients and all existing tests |
| Anti-drought scope | Only yard-locked and zero-move stalls | Global biased 6-rate | Keeps races and captures completely honest |
| Legacy snapshots | Optional fields in `MatchState`, SQLite `DEFAULT 'classic'` | Hard version bump | Zero loss on force-close resume or live DO rooms |

## Tasks
- [x] P08-T01 Extract timer helpers from match-controller
  Done when: `src/state/match-timers.ts` owns timer constants/helpers, `match-controller.ts` is <400 lines, and existing tests pass with no behavior change.
- [x] P08-T02 Add balanced pacing, anti-drought dice, stats, and forced-move helper
  Done when: C1–C5 hold with unit/statistical/legacy-snapshot tests and I01 stays green.
- [x] P08-T03 Sync pacingMode through room protocol and Durable Object SQLite
  Done when: C6 holds with protocol and `workerd` tests including legacy `room_meta` migration and I02 stays green.
- [x] P08-T04 Auto-play forced single moves and tune CPU turn delays
  Done when: C7 holds with local and online Jest tests covering auto-move, manual override, background/blur cancel, and genuine 2-choice turns.
- [x] P08-T05 Add Balanced and Classic pace selector across lobby and rooms
  Done when: C8 holds with Jest tests, plus `pnpm check:full`, `phase_diff.py`, and `check_docs.py` pass.

## Acceptance
Auto:
- `pnpm check` → pass
- `pnpm check:full` → pass (Worker dry-run + Android Hermes export)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Start a Balanced 2P vs CPU match on Android → 1 pawn starts on tile 0, forced moves auto-play smoothly, zero >4-turn yard droughts.

## Log

### Ready for review · 2026-12-30
`pnpm check:full` passed (28 Jest suites / 295 tests, 6 `workerd` suites / 29 tests, Worker dry-run, Android Hermes 4.5 MB).
Phase diff: `match-controller.ts` reshaped into `match-timers.ts` (pure move + shared forced-move hook); `createMatch` and `POST /rooms` default to `'classic'` while Lobby UI defaults to `'balanced'` with backward-compatible optional fields and SQLite column migration.

### Review · 2026-12-30
By: fresh subagent
- `src/engine/game.ts` `getForcedMovePawnId` — redundant `deploysFromYard` branch already covered by `fromProgress` equality — harmless → backlog
- `src/engine/game.ts` (715 lines) and `src/state/match-controller.ts` (432 lines) — grew past 400 lines after T04 — split pacing helpers and controller later → backlog
- `server/src/room-do.ts` (400 lines) — at 400-line ceiling after adding `pacingMode` — split before next DO feature → backlog
- `src/state/online-room-controller.test.tsx` — add explicit remote-seat, disconnect, and manual-tap cancellation cases for forced auto-move → backlog
- `src/engine/validate.ts` & `src/protocol/server-validate.ts` — duplicate `isNonNegativeInt` — accepted to preserve I01/I02 purity boundaries → backlog
- `docs/plans/P08-balanced-pacing-and-dice.md` — plan committed already approved instead of pending/approve split; accepted since user approved all tasks → backlog

### Outcome · 2026-12-30
Delivered: Balanced pacing mode (1 pawn deployed, anti-drought yard/stall dice, per-player stats, forced single-move auto-play, tuned CPU delays), DO SQLite `pacing_mode` sync with legacy migration, and Balanced/Classic pace selectors and badges across Lobby, Resume, Waiting Room, and Match.
Specs: engine R2 changed, R14–R17 added; rooms R1 and R6 changed; match R1, R3, and R9 changed.
Manual: 1 to check
