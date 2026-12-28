# Engine

Covers: pure game state, board geometry, Classic Ludo rules, deterministic dice rolls, variant prompt pauses, and snapshot validation. Code: `src/engine/`.

## Rules
- R1 `src/engine/` must not import React, React Native, Expo, Node.js built-ins, or UI/state/storage/theme modules (enforced by ESLint).
- R2 `rollDice` advances the deterministic uint32 LCG without mutating input state, returns integer die values in `1..6`, increments `turnCount`, enters `awaiting_move` when legal moves exist, or skips to the next active player with `turn_skipped` when none exist.
- R3 `isMatchState` validates version, uint32 `seed`/`rngState`, player/pawn layout, phase/roll/prompt consistency (including full rankings during pending-finish prompts), rankings vs finished pawns, non-empty legal moves in `awaiting_move`, and `pendingTurn` targets; malformed or skeleton snapshots return `null` from storage without throwing.
- R4 `createMatch` accepts a uint32 seed and 2–4 players with unique IDs, unique colors (`red`, `green`, `yellow`, `blue`), non-empty names, and kind (`human` | `cpu`), places 4 pawns per player in yard (`-1`), starts at `players[0]` in `awaiting_roll`, and rejects invalid configs.
- R5 The outer track has 52 tiles (`0..51`) with start tiles `0, 13, 26, 39` and 8 safe tiles (`0, 8, 13, 21, 26, 34, 39, 47`); each pawn traverses 51 outer steps (`0..50`), 5 home-column tiles (`51..55`), and requires an exact roll to finish (`56`).
- R6 A yard pawn deploys only on a `6` to its start tile; three consecutive `6`s within one turn forfeit the third roll without moving, reset `consecutiveSixes`, emit `turn_forfeited`, and advance the turn.
- R7 Landing on a non-safe outer tile occupied by opponent pawn(s) returns every opponent pawn there to yard (`-1`) and emits `pawn_captured` for each; safe tiles, home columns, and friendly stacks never capture.
- R8 Rolling a `6`, capturing, or finishing a pawn grants at most one bonus roll per move unless the player just finished all 4 pawns; any non-6 roll resets `consecutiveSixes` even when a bonus roll is granted.
- R9 Finishing all 4 pawns appends the player to `rankings` and emits `player_finished`; once one active player remains, they are appended last and the match enters `finished` with `match_finished`.
- R10 Accepted `rollDice`, `applyMove`, and `resolvePrompt` calls emit ordered, JSON-serializable `GameEvent` items; invalid actions return `{ ok: false, error, state }` leaving input state unchanged.
- R11 `VariantRules` inspects post-move state and events and may return a `PendingPrompt`, pausing in `awaiting_prompt` with saved `pendingTurn` until `resolvePrompt` resumes. Optional `validateResolution` rejects invalid outcomes with `INVALID_PROMPT_OUTCOME`, leaving state unchanged; `classicVariant` never pauses.
- R12 `chooseCpuMove(state)` returns a deterministic legal `pawnId` in `awaiting_move` (prioritizing finish, capture, home-column entry, deploy, safe/threat escape, and lead progress) or `null` otherwise; outer-track threat checks count only opponents that can reach the tile before entering their home column.
- R13 `src/engine/` exports the canonical variant registry (`classic`, `truth-or-dare`) via `SUPPORTED_VARIANTS`, `getVariantRules`, and `getVariantMeta`. `truthOrDareVariant` opens a `truth_or_dare` prompt for the first captured `human` player (skipping CPU-only captures), deterministically pre-draws party-safe `truthText`/`dareText` without mutating `rngState`, and allows `truth_done`, `dare_done`, `skipped`, `timed_out`, or `auto_skipped`.
