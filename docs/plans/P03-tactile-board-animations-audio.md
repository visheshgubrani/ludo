# P03 Tactile tabletop board, animations, dice and audio

Format: 6
Kind: feature
Approved: 2026-12-28 all
Depends on: P02
Read: engine R1 R3 R5 R7 R10, D001, D003, D004, I01

## Goal
Players roll a tumbling tactile die and move glossy animated pawns on an elevated 15×15 Classic Ludo SVG board with spring hops, stacking offsets, capture bursts, haptics, and sound FX.

In: 15×15 layout math, static SVG board, Reanimated pawns, hop/capture animations, stacking offsets, tumbling die, `expo-audio` SFX + `expo-haptics` with mute toggle, reduced-motion fallback, and playable 2P local screen with auto-resume.
Out: Lobby, 2–4P setup, CPU bots, multi-player HUD, podium modal, persisted settings, online rooms, Truth-or-Dare prompts.

## Requirements
C1. [board new] A pure 15×15 layout maps yard slots, 52 outer tiles (red bottom-left, clockwise red→green→yellow→blue), 8 safe tiles, 4 five-tile home columns, and 4 finish zones to normalized coordinates, plus ordered step waypoints per move.
C2. [board new] Pawns sharing an outer tile, home-column tile, or finish zone get deterministic non-overlapping offsets and reduced scale; legal active-player pawns sort above non-legal pawns so safe-tile stacks stay tappable.
C3. [board new] The elevated 15×15 SVG board renders 4 yards, colored start tiles with arrows, star safe tiles, home columns, and center crown in a memoized static layer unaffected by dice or pawn animations.
C4. [board new] Glossy pawns animate on the UI thread via Reanimated transforms (`translateX`, `translateY`, `scale`) with per-tile spring hops, yard deploy hops, and pulsing legal-move rings (≥44pt targets) during `awaiting_move`.
C5. [board new] Capturing an opponent triggers a burst ring on arrival followed by a return-to-yard animation for every captured pawn, using only transform/opacity worklets with zero per-frame React state updates.
C6. [board new] Tapping the die rolls through the engine with a UI-thread tumble settling on the authoritative face; rolls and pawn taps are ignored during in-flight animations or wrong phases.
C7. [board new] Bundled SFX (roll, hop, capture, finish, skip/forfeit) play via `expo-audio` (`mixWithOthers`, no mic/background permissions) paired with `expo-haptics`, honor a live mute toggle, and fail silently.
C8. [board new] With OS reduced motion enabled, tumble, hop bounce, and capture burst drop overshoot and rotation for brief settles while keeping legal-move highlights and phase cues intact.
C9. HomeScreen replaces the smoke tray with a 2P local match on the real board, persists post-action `MatchState` immediately on every roll/move, and highlights legal pawns on restored `awaiting_move` snapshots.
C10. [board new] Chained 6-step hop + capture animations hold 60 fps on mid-range Android without layout thrashing or JS-thread churn (device/emulator check).
engine R1, R3, R5, R7, and R10 keep holding.

## Design
Layout (`src/components/board/board-layout.ts`, new): pure coordinate, waypoint, and stack-offset helpers consuming `src/engine/` unchanged.
Board (`src/components/board/LudoBoard.tsx`, new): memoized static SVG board, animated pawns, capture burst overlay, and taps driven by `MatchState`, `lastEvents`, and `onSelectPawn`.
Dice (`src/components/dice/TactileDie.tsx`, new): animated die (`value`, `accentColor`, `disabled`, `rolling`, `onRoll`); replaces inline `DieFace`.
Feedback (`src/feedback/sound-haptics.ts`, new): `expo-audio` pool over `assets/sounds/` WAVs (new) + `expo-haptics`, live mute toggles, and `release()`.
Theme/config: extend `src/theme/tokens.ts`; register `expo-audio` in `app.json` with mic and background options `false`.
Screen (`src/screens/home/index.tsx`): 2P Pass-and-Play (`red` vs `yellow`) wired to board, die, feedback, mute, Reset, and immediate `saveMatchSnapshot`.

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| Audio | `expo-audio` + bundled WAVs | `react-native-audio-api`; `expo-av`; JS | No built-in RN audio; `expo-audio` ships in SDK 58/Expo Go, `expo-av` is deprecated, DSP is overkill |
| Layers | Static SVG board + `Animated.View` pawns | Animated SVG tree | Animating ~100 SVG nodes drops below 60 fps on Android (D003) |
| Red corner | Bottom-left (red→green→yellow→blue) | Top-left red | Near thumb in portrait; diagonal from yellow in 2P |
| Save timing | Persist post-action state immediately | Save after hop | Avoids lost turns on mid-hop force-close (D004) |
| Legal stack | Lift legal pawns above non-legal | Modal picker | Friendly stacked pawns share identical moves; saves a tap |

## Tasks
- [x] P03-T01 Add board theme tokens and 15×15 layout geometry
  Done when: C1–C2 hold with unit tests for 52 outer tiles, 8 safe tiles, yards, home columns, finish zones, waypoints, and 2–4+ pawn offsets.
- [x] P03-T02 Build static SVG board and glossy pawn overlay
  Done when: C2–C4 and C8 (reduced motion) hold with component tests for static board, pawn placement, legal rings, safe-tile z-order, and taps.
- [x] P03-T03 Add step-hop and capture burst Reanimated sequences
  Done when: C4–C5, C8, and C10 (transform/opacity worklets) hold with tests for multi-step hops, deploy, multi-pawn capture + return, and reduced motion.
- [x] P03-T04 Build tumbling tactile die component
  Done when: C6 and C8 hold with tests for tumble trigger, face settle, disabled/in-flight guard, accent color, and reduced motion.
- [x] P03-T05 Add expo-audio sound FX and haptics feedback
  Done when: C7 holds with `expo-audio` installed, WAVs in `assets/sounds/`, zero mic/background permissions in `app.json`, event tests, mute, and silent fallback.
- [x] P03-T06 Wire playable tabletop board into HomeScreen
  Done when: C6, C9, and engine R1/R3/R5/R7/R10 hold; inline `DieFace` deleted, restored `awaiting_move` highlights legal pawns, double-taps ignored cleanly without `act()` warnings, and `pnpm check:full` passes.
- [x] P03-T07 Fix review findings
  Done when: `PawnToken` completion callback is a real worklet, `LudoBoard` clears `completedSequenceRef` when `sequencePlan` is null, stacked `hitSlop` preserves ≥44pt touch target, mid-move prop updates don't strand `isBoardAnimating`, and `SAFE_STAR_TILES` derives from engine `SAFE_TILES`/`START_TILES`.

## Acceptance
Auto:
- `pnpm check` → pass under 60 s
- `pnpm check:full` → pass (Android Hermes export succeeds)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Play a 2P match on mid-range Android (roll, deploy, hop, stack, capture, mute, force-close mid-hop) → 60 fps motion, crisp audio/haptics, accurate resume.

## Log

### Ready for review · 2026-12-28
Full check (`pnpm check:full`) → pass (lint, typecheck, 10 suites / 129 tests, zero console errors, Android Hermes export 4.4MB with 5 WAVs).
Phase diff: `PawnToken.tsx` (419 lines, `PawnToken` 308) holds one cohesive pawn animation state machine (hop/deploy/return/pulse); `HomeScreen` (210) wires board, die, storage, and feedback; `LudoBoard` (182) plans move/capture sequences; `BoardGridInner` (167) is declarative SVG; `TactileDie` (149) and `createMatchFeedback` (102) each own one concern.

### Review · 2026-12-28
By: fresh subagent
- `src/components/board/PawnToken.tsx` `finishCallback` — non-worklet factory call/ternary passed to `withTiming`/`withSpring` skips workletization, risking UI-thread errors and locked board state — use a `'worklet'` callback directly → P03-T07
- `src/components/board/LudoBoard.tsx` `completedSequenceRef` — never cleared when `sequencePlan` is null; Reset/rematch with identical seed and turn-1 move drops `onAnimationStateChange(false)` and locks the board — clear when `!sequencePlan` → P03-T07
- `src/components/board/PawnToken.tsx` `hitSlop` — ignores parent `stackScale` transform, shrinking 4-pawn stack touch targets to ~34pt on 360dp phones — compute from `44 / stackScale` → P03-T07
- `src/components/board/PawnToken.tsx` `useEffect` — mid-move prop changes (`boardSize`/`stackScale`/`reducedMotion`) cancel active animation without calling `onMoveComplete` — release completion guard safely → P03-T07
- `src/components/board/board-layout.ts` `SAFE_STAR_TILES` — duplicates non-start tiles from engine `SAFE_TILES` — derive from `SAFE_TILES` and `START_TILES` → P03-T07
- `src/screens/home/index.tsx` `createInitialMatch` — hardcoded seed repeats identical rolls after Reset/rematch — randomize local match seed → backlog
- `src/feedback/sound-haptics.ts` `playEvents` — `capture` cue plays immediately on tap instead of pawn arrival — delay to impact → backlog
- `src/screens/home/index.tsx` `handleReset` — in-flight `saveMatchSnapshot` isn't sequenced ahead of `clearMatchSnapshot` — guard with reset counter → backlog
- `src/components/board/PawnToken.tsx` — 419 lines; consider splitting animation builders if touched again for new effects → backlog

### Outcome · 2026-12-28
Delivered: elevated 15×15 static SVG board, glossy Reanimated pawns with spring hops/deploy/stacking/capture bursts, tumbling tactile die, pooled `expo-audio` SFX + `expo-haptics` with live mute, reduced-motion fallback, and playable 2P local `HomeScreen` with immediate snapshot persistence.
Specs: board R1–R9 added.
Manual: 1 to check (mid-range Android 60 fps + audio/haptics + Reset/force-close resume).
