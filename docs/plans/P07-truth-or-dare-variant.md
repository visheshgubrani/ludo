# P07 Truth-or-Dare capture variant and prompt UI

Format: 6
Kind: feature
Approved: 2026-12-28 all
Depends on: P06
Touches: src/engine/, src/protocol/, server/src/, src/state/, src/feedback/, src/components/match/, src/screens/
Read: engine R3 R7 R10 R11, rooms R1 R6 R7 R9, match R1 R7 R8 R9, D002, I01, I02

## Goal
Players pick Classic or Truth-or-Dare in local and online setup, pause on captures for a Truth-or-Dare prompt with synced resolution and timeout recovery, and resume without regressing Classic Ludo.

In: Reshapes of `room-do.ts` and `useOnlineRoomController`, `truthOrDareVariant` + built-in deck + registry, online prompt deadline/bot resolution, controller wiring, `ChallengePromptModal`, and Lobby/Room/Match variant UI.
Out: Custom decks, skip board penalties, rematch variant switching, chat/emotes, or new WAV assets.

## Requirements
C1. [engine new] `src/engine/` exports a canonical variant registry (`classic`, `truth-or-dare`) via `getVariantRules` and metadata; `truthOrDareVariant` bundles a party-safe Truth/Dare deck (≥20 each, voice/remote-friendly), pure TS (I01).
C2. [engine new] On `pawn_captured`, `truthOrDareVariant.afterMove` opens a `truth_or_dare` `PendingPrompt` for the first captured `human` player (skipping CPU-only captures) with deterministic `truthText`/`dareText` in `payload`, leaving `rngState` unchanged.
C3. [engine R11] `VariantRules` adds optional `validateResolution`; `resolvePrompt` rejects invalid outcomes with `INVALID_PROMPT_OUTCOME` leaving state unchanged. `truthOrDareVariant` allows `truth_done`, `dare_done`, `skipped`, `timed_out`, `auto_skipped`; `classicVariant` stays unchanged.
C4. [rooms R1] `src/protocol/` exports `PROMPT_TIMEOUT_MS` (60 s) and adds `promptDeadlineMs: number | null` to `RoomSnapshot`, validated in `parseServerMessage` and `parseRoomSessionResponse` (I02).
C5. [rooms R6] Online rooms accept `variantId: 'truth-or-dare'` on `POST /rooms`, reuse engine `getVariantRules`, reject non-actor or non-player outcomes (`truth_done`/`dare_done`/`skipped` only from clients) on `resolve_prompt`, and replay duplicate `clientActionId` receipts.
C6. [rooms R9] `awaiting_prompt` online arms a 60 s DO alarm (`promptDeadlineMs` in SQLite with column migration); expiry resolves `timed_out`. Bot-takeover actors resolve `auto_skipped` in `CPU_TAKEOVER_STEP_MS`; reclaim re-arms 60 s.
C7. Local `useMatchController` resolves moves/prompts with `getVariantRules(match.variantId) ?? classicVariant`, persists mid-prompt snapshots for force-close resume, exposes `resolveChallenge`, and auto-resolves synthetic CPU prompts without deadlock.
C8. Online `useOnlineRoomController` exposes `resolveChallenge` gated on prompt actor, connection, and single in-flight `clientActionId` lock; `sound-haptics.ts` adds subtle haptics on `prompt_opened`/`prompt_resolved` (board R8).
C9. `ChallengePromptModal` renders Truth/Dare choice → card reveal → Done/Skip for the actor (disabled/error states, reduced motion) and a read-only spectator countdown view, blocking accidental back dismiss.
C10. [match R1] Local Lobby, Online Create Room, Resume Match card, and Waiting Room select/display the variant (`Classic` or `Truth or Dare`, default `Classic`).
C11. [match R9] Local `MatchScreen` and online `RoomMatchView` show `ChallengePromptModal` after capture animation settles (or immediately on resume/reconnect) and show outcome copy in the status tray.
engine R3 R7 R10, rooms R7, match R7 R8, and board R8 keep holding.

## Design
- Reshape: extract WS handlers from `server/src/room-do.ts` → `server/src/room-handlers.ts` (new); extract FIFO queue/watchdogs from `src/state/online-room-controller.ts` → `src/state/room-event-queue.ts` (new).
- `src/engine/truth-or-dare.ts` (new) + `src/engine/variant.ts`: `truthOrDareVariant`, `SUPPORTED_VARIANTS`, `getVariantRules`, `TRUTH_OR_DARE_OUTCOMES`; `server/src/room-logic.ts` drops its duplicate `VARIANT_REGISTRY` and imports `getVariantRules`.
- `src/engine/types.ts` & `src/engine/game.ts`: optional `VariantRules.validateResolution`, `EngineErrorCode` adds `'INVALID_PROMPT_OUTCOME'`.
- `src/protocol/types.ts` & `src/protocol/server-validate.ts`: `PROMPT_TIMEOUT_MS = 60_000`; `RoomSnapshot.promptDeadlineMs: number | null`.
- `server/src/room-storage.ts`, `room-logic.ts`, `room-alarms.ts`: `prompt_deadline_ms INTEGER` in `room_meta` (`PRAGMA table_info` + `ALTER TABLE` if absent); `isActiveSeatBot` checks `pendingPrompt.actorPlayerId` in `awaiting_prompt`; `processAlarmTick` handles `timed_out` and `auto_skipped`.
- `src/components/match/ChallengePromptModal.tsx` (new): shared local/online prompt sheet.

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| Truth vs Dare draw | Pre-draw both cards in `PendingPrompt.payload` | Second WS round-trip | Fewer messages; survives resume/reconnect |
| Local CPU captured | Skip prompt if only CPU captured | Flash modal for CPU | Bots skip social challenges; Human captured by CPU triggers |
| Online abandonment | 60 s DO alarm (`timed_out`) + bot `auto_skipped` | Host force-skip / wait | Prevents soft-lock without letting opponents cancel early |
| Skip consequence | Social only (normal capture bonus roll) | Extra board penalty | Preserves D002 seam and Classic rules |

## Tasks
- [x] P07-T01 Split server DO handlers and online event queue
  Done when: `server/src/room-handlers.ts` and `src/state/room-event-queue.ts` are extracted with no behavior change, both parent files are <400 lines, and Jest + `workerd` tests pass.
- [x] P07-T02 Add Truth-or-Dare variant, deck, and registry in engine
  Done when: C1–C3 hold with Jest tests (capture trigger, CPU skip, multi-capture, deterministic draw, validation, JSON round-trip, Classic regression, I01).
- [x] P07-T03 Add prompt deadline field and validation to protocol
  Done when: C4 holds with Jest tests for `promptDeadlineMs` in HTTP/WS parsers and I02 purity.
- [x] P07-T04 Wire Truth-or-Dare, prompt timeout, and bot resolution in server
  Done when: C5–C6 hold with `workerd`/unit tests for `truth-or-dare` rooms, actor/outcome guards, receipt replay, 60 s `timed_out`, bot `auto_skipped`, reclaim re-arm, and legacy SQLite migration.
- [x] P07-T05 Wire prompt resolution in local and online controllers
  Done when: C7–C8 hold with Jest tests for local variant execution, mid-prompt persistence, CPU-prompt fallback, online `resolve_prompt` lock/guards, and haptics.
- [x] P07-T06 Build tactile ChallengePromptModal component
  Done when: C9 holds with Jest tests for choice/reveal, Done/Skip callbacks, spectator countdown, clamped timer, disabled/error states, reduced motion, and `prompt.id` reset.
- [x] P07-T07 Wire variant UI across Lobby, Waiting Room, and Match
  Done when: C10–C11 hold with Jest tests for variant selection, Waiting Room badge, post-animation modal trigger, status copy, mid-prompt resume, plus `pnpm check:full` and `check_docs.py` green.

## Acceptance
Auto:
- `pnpm check` → pass under 60 s
- `pnpm check:full` → pass (Android Hermes export + `wrangler deploy --dry-run`)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Local Truth-or-Dare: capture a human pawn, force-close mid-prompt, reopen, resolve → prompt restores and attacker gets bonus roll.
- Online Truth-or-Dare (2 devices): trigger capture, verify actor vs spectator modal/countdown, resolve one and let another time out at 60 s → both sync cleanly.

## Log

### Ready for review · 2026-12-28
`pnpm check:full` passed (27 Jest suites / 277 tests, 6 `workerd` suites / 28 tests, Worker dry-run, Android Hermes 4.5 MB).
Phase diff: `P07-T01` is pure refactor (no logic change, covered by existing tests); long hooks/views/switches are declarative UI + `StyleSheet` (`ChallengePromptModal`, `OnlineSetupCard`, `LocalSetupCard`, `MatchScreen`, `RoomMatchView`) and single-concern `useMatchController`, `useRoomEventQueue`, `dispatchServerMessage`, `processAlarmTick`.

### Review · 2026-12-28
By: fresh subagent
- `src/state/match-controller.ts` (495 lines) and `src/components/match/ChallengePromptModal.tsx` (462 lines) — grew past 400 lines; each stays single-concern today (controller hook and modal + StyleSheet) — split before adding another variant → backlog
- `docs/ROADMAP.md` Backlog — two cleanup lines for `room-do.ts` and `useOnlineRoomController` splits are done by P07-T01 — removed in Close → fixed
Builder's `Choices:` and Ready-for-review answers accepted: `P07-T01` is a pure refactor covered by existing tests; `pnpm check:full` passed (27 Jest suites / 277 tests, 6 `workerd` suites / 28 tests, Worker dry-run, Android Hermes 4.5 MB). No functional defects found across C1–C11.

### Outcome · 2026-12-28
Delivered: Truth-or-Dare capture variant, canonical variant registry, built-in 24+24 party-safe deck, online prompt deadline/timeout/bot resolution with SQLite migration, local/online controller wiring and haptics, shared `ChallengePromptModal`, and Lobby/Waiting Room/Match variant UI.
Specs: engine R11 changed, R13 added; rooms R1, R6, R9 changed; match R1, R9 changed, R10 added.
Manual: 2 to check (local force-close mid-prompt resume; online 2-device actor/spectator + 60 s timeout).
