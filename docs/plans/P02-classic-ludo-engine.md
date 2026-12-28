# P02 Classic Ludo engine and variant hook seam

Format: 6
Kind: feature
Approved: 2026-12-28 all
Depends on: P01
Read: engine R1 R2 R3, D002, D004, D005, I01

## Goal
Implement the pure TypeScript Classic Ludo game engine with deterministic dice, full 52-tile movement and capture rules, typed `GameEvent` emissions, and a serializable `VariantRules` prompt-pause seam ready for UI animation, online rooms, and party variants.

In: 2–4 player rules, LCG RNG, legal moves, captures, safe tiles, triple-6 forfeit, bonus rolls, podium rankings, `GameEvent` stream, `VariantRules` (`classicVariant`), snapshot validation, and migrating `src/storage/` and `HomeScreen`.
Out: Board SVG/animations, CPU heuristic, audio/haptics, lobby/board UI, Durable Object server, Truth-or-Dare, blockades.

## Requirements
C1. [engine new] `createMatch` accepts a uint32 seed and 2–4 players with unique IDs, unique colors (`red`, `green`, `yellow`, `blue`), non-empty names, and kind (`human` | `cpu`), places 4 pawns per player in yard (`-1`), starts at `players[0]` in `awaiting_roll`, and rejects invalid configs.
C2. [engine new] The outer track has 52 tiles (`0..51`) with start tiles `0, 13, 26, 39` and 8 safe tiles (`0, 8, 13, 21, 26, 34, 39, 47`); each pawn traverses 51 outer steps (`0..50`), 5 private home-column tiles (`51..55`), and requires an exact roll to finish (`56`).
C3. [engine R2] `rollDice` advances the deterministic uint32 LCG without mutating input state, produces an integer die in `1..6`, increments `turnCount`, enters `awaiting_move` if legal moves exist, or skips to the next active player with `turn_skipped` when none exist.
C4. [engine new] A yard pawn deploys only on a `6` to its start tile; rolling three consecutive `6`s within one turn forfeits that third roll without moving, resets `consecutiveSixes`, emits `turn_forfeited`, and advances the turn.
C5. [engine new] Landing on a non-safe outer tile occupied by opponent pawn(s) returns every opponent pawn there to yard (`-1`) and emits `pawn_captured` for each; safe tiles, home columns, and friendly stacks never capture.
C6. [engine new] Rolling a `6`, capturing an opponent pawn, or finishing a pawn grants at most one bonus roll per move unless the player just finished all 4 pawns; any non-6 roll resets `consecutiveSixes` even when a capture or finish grants a bonus roll.
C7. [engine new] Finishing all 4 pawns appends the player to `rankings` and emits `player_finished`; once one active player remains, they are appended last and the match enters `finished` with `match_finished`.
C8. [engine new] Every accepted `rollDice`, `applyMove`, and `resolvePrompt` emits ordered, JSON-serializable `GameEvent` items; invalid actions (wrong phase, unknown or illegal pawn, mismatched prompt ID, finished match) return `{ ok: false, error, state }` leaving input state unchanged.
C9. [engine new] `VariantRules` receives post-move state and events and may emit a `PendingPrompt`, pausing the match in `awaiting_prompt` until `resolvePrompt` resumes the saved turn transition; `classicVariant` never pauses.
C10. [engine R3] `isMatchState` validates the full schema (version, uint32 `seed`/`rngState`, players, 4 pawns per player, phase/roll/prompt consistency, rankings), serialized snapshots stay under 50 KB JSON, and malformed or earlier skeleton snapshots return `null` from storage without throwing.
engine R1 keeps holding.

## Design
Public API (`src/engine/index.ts`, new): `createMatch`, `getLegalMoves`, `rollDice`, `applyMove`, `resolvePrompt`, `isMatchState`, `classicVariant`, board helpers.
Owners: types → `src/engine/types.ts` (new); geometry → `src/engine/board.ts` (new); rules → `src/engine/game.ts` (new); variant seam → `src/engine/variant.ts` (new); validation → `src/engine/validate.ts` (new).
Callers: `src/storage/match-storage.ts` and `src/screens/home/index.tsx` move to `@/engine`; delete `src/engine/match.ts` in the same task. Keep `MATCH_STORAGE_KEY` (`ludo:active-match:v1`) since `isMatchState` rejects old snapshots.

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| Invalid actions | `{ ok: false, error, state }` union | Throw | Clean rejection on double-taps and WebSockets |
| Single legal move | Wait for `applyMove` | Auto-move in `rollDice` | Keeps roll and hop animations discrete |
| Opponent stack | Capture all pawns on tile | Blockades / single | Blockades are Backlog; full capture is unambiguous |
| 3–4 player finish | Play to one active player | End on first winner | Gives full podium rankings for celebration UI |
| Triple-6 forfeit | Forfeit only the 3rd roll | Roll back earlier moves | Matches digital Ludo; avoids rollback animations |
| Pause state | `pendingPrompt` + resume in `MatchState` | UI/server memory | Survives force-close (D004) and disconnects (D005) |

## Tasks
- [x] P02-T01 Define engine types, board geometry, and match initialization
  Done when: C1 and C2 hold with unit tests for 2–4 player setup, invalid config rejection, track wrapping, home-column bounds, and all 8 safe tiles.
- [x] P02-T02 Implement deterministic rolling, legal moves, and triple-6 forfeit
  Done when: C3, C4, and C8 (roll errors) hold with tests for seeded sequences, yard deploy on 6, no-move turn skip, triple-6 forfeit, and wrong-phase rejection.
- [x] P02-T03 Implement pawn movement, captures, bonus rolls, and podium finish
  Done when: C5, C6, C7, and C8 (move errors) hold with tests for safe-tile immunity, multi-pawn captures, chained bonus-roll/streak-reset edge cases, exact finish, and 2–4 player podium completion.
- [x] P02-T04 Add VariantRules hook seam and PendingPrompt pause-resume lifecycle
  Done when: C8 (prompt errors) and C9 hold with tests for `classicVariant` and a fake capture-prompt variant verifying pause, action rejection while paused, and exact turn resume.
- [x] P02-T05 Validate full snapshots and switch callers from skeleton
  Done when: C10 and engine R1 hold, earlier skeleton snapshots fall back to `null`, `src/engine/match.ts` is deleted, storage and `HomeScreen` tests pass, and `pnpm check:full` passes.
- [x] P02-T06 Fix review findings
  Done when: `isMatchState` accepts valid winning-move `awaiting_prompt` snapshots and rejects `rankings`/pawn-completion, zero-move `awaiting_move`, and `pendingTurn` inconsistencies, with tests for each.

## Acceptance
Auto:
- `pnpm check` → pass in under 60 s
- `pnpm check:full` → pass (Android Hermes bundle export succeeds)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Launch the app on an Android emulator or device after upgrading from a saved skeleton snapshot → recovers cleanly to a fresh match and rolls without crashing.

## Log

### Ready for review · 2026-12-28
Full check (`pnpm check:full`) → pass (lint, typecheck, 97 tests, Android Hermes export).
Auto acceptance → pass.
Phase diff: `src/engine/game.ts` is 537 lines of one cohesive responsibility (core Classic Ludo rules split into focused step helpers); `HomeScreen` grew 131→145 lines only to call `rollDice` and auto-pick the first legal move on the smoke screen.

### Review · 2026-12-28
By: fresh subagent
- `src/engine/validate.ts` `validateRankings` — rejects valid `awaiting_prompt` states when a variant pauses on the winning move (`pendingTurn.nextPhase === 'finished'` with full `rankings`), dropping the match on reload — allow full `rankings` for pending-finish prompts → P02-T06
- `src/engine/validate.ts` `isMatchState` — accepts snapshots where `rankings` disagrees with finished pawns, `awaiting_move` has zero legal moves, or `pendingTurn` resumes a ranked player or pairs `bonusRollReason` with `finished` — cross-check those invariants → P02-T06
- `src/engine/game.test.ts` — `withNextRoll` and `rollExact` are copied in three engine test files — extract a shared helper module → backlog
- `src/screens/home/index.test.tsx` `Roll is tapped twice` — concurrent `fireEvent.press` logs React 19 overlapping `act()` errors (from P01) — rework test press sequencing → backlog
- `src/screens/home/index.tsx` `HomeScreen` — restored `awaiting_move` or `awaiting_prompt` snapshot makes Roll silently no-op until Reset — low priority; replaced by M1 board UI → backlog

### Outcome · 2026-12-28
Delivered: pure TypeScript Classic Ludo engine, deterministic rolling, full movement/capture/bonus/podium rules, `VariantRules` prompt pause-resume seam, full `isMatchState` boundary validation, and migrated storage and `HomeScreen` callers (skeleton deleted).
Specs: engine R2 and R3 changed; R4–R11 added.
Manual: 1 to check
