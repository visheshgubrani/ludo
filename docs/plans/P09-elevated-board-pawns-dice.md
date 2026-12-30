# P09 Elevated board, corner pods, 3D pawns and tumbling die

Format: 6
Kind: feature
Approved: 2026-12-30 all
Depends on: P08
Touches: src/theme/, src/components/board/, src/components/dice/, src/components/match/, src/screens/match/, src/screens/room/
Read: board R1 R2 R3 R4 R5 R6 R7 R9, match R5 R9, D003

## Goal
Players see a near-edge-to-edge elevated tactile board flanked by 4 corner player pods (matching the 4 yards), sculpted 3D pin pawns with detached grounded shadows and squash-and-stretch hops, live landing/cut previews, and an expressive face-cycling tumbling die with 6-roll flare and triple-6 streak pips.

In: `PawnToken.tsx` split, tactile theme & `BoardGrid` polish, pulsing active-yard glow, landing preview markers, 3D pin pawns + grounded shadow layer, face-cycling `TactileDie`, and 2×2 corner pods in `MatchScreen` and `RoomMatchView`.
Out: Capture reverse-track rewind, hit-stop/micro-shake, arrival-synced audio, and Victory/Defeat podium stats (P10).

## Requirements
C1. Split `src/components/board/PawnToken.tsx` into `pawn-animations.ts`, `PawnGraphic.tsx`, and `PawnToken.tsx` with zero behavior change; each file stays under 400 lines.
C2. [board R3] Upgrade `src/theme/tokens.ts` and static `BoardGrid.tsx` (tile bevels, recessed yard wells, home-entry arrows, gold-tinted safe shields/stars, faceted center crown). Add a pulsing `ActiveYardGlow` overlay and `LandingPreviewLayer` in `LudoBoard.tsx` when ≥2 distinct moves exist (dot normal, pulsing ember cut crosshair, safe shield, gold finish star).
C3. [board R4 R5 R9] Upgrade `PawnGraphic.tsx` to a sculpted 3D pin silhouette and render the contact shadow in a separate `Animated.View` anchored to the tile (shrinking/fading with `liftY`). Tune `STEP_DURATION_MS = 100` and `DEPLOY_DURATION_MS = 200` with squash-and-stretch hops, selectable bob, `'worklet';` callbacks, reduced-motion settle, and ≥44pt stacked `hitSlop`.
C4. [board R7 R9] Upgrade `TactileDie.tsx` with face-cycling tumble (~360 ms, flipping random pip faces before landing on the authoritative face), golden 6-roll flare pop, triple-6 streak warning pips (`consecutiveSixes`), horizontal shake on `forfeited`, `compact` size for corner pods, and reduced-motion settle.
C5. [match R5 R9] Replace the top HUD strip and bottom tray in `MatchScreen` and `RoomMatchView` with 2×2 corner player pods (`TurnHud.tsx` / corner layout) flanking a larger `LudoBoard` (`Math.max(260, Math.min(width - 16, height * 0.58, 460))`), showing 4 home-progress pips, role/rank tags, active-turn glow, and an integrated corner die socket (tapping die or active pod rolls).
Existing board R1–R2, R6, R8 and match R1–R4, R6–R10 keep holding.

## Design
- Reshape: `src/components/board/PawnToken.tsx` → `pawn-animations.ts` (new), `PawnGraphic.tsx` (new), `PawnToken.tsx`.
- `src/theme/tokens.ts` + `src/components/board/BoardGrid.tsx` + `src/components/board/LudoBoard.tsx`: elevated static board SVG, `ActiveYardGlow`, and `LandingPreviewLayer`.
- `src/components/dice/TactileDie.tsx`: optional `consecutiveSixes?: number`, `forfeited?: boolean`, `compact?: boolean`, face-cycling tumble timer cleared on stop/unmount.
- `src/components/match/TurnHud.tsx` (extended with `CornerHudRow` / `CornerPod` owner) reused by `src/screens/match/index.tsx` and `src/screens/room/RoomMatchView.tsx`.

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| Corner pod layout | 2×2 flanking pods aligned to yard corners | Top strip + bottom tray | Gives maximum board size and immediate spatial turn clarity |
| Mid-roll die face | Random face cycle during tumble, authoritative face on settle | Show final value during tumble | Builds real anticipation without leaking the outcome |
| Detached shadow | Separate `Animated.View` outside `liftY` transform | Shadow inside SVG | Keeps the shadow grounded on the board during hop arcs |

## Tasks
- [x] P09-T01 Split PawnToken into pawn-animations, PawnGraphic, and PawnToken
  Done when: C1 holds, all files <400 lines, and existing board tests pass unchanged.
- [x] P09-T02 Elevate board SVG, add active-yard glow and landing previews
  Done when: C2 holds with board tests verifying preview markers (normal, cut, safe, finish) and active-yard glow.
- [x] P09-T03 Sculpt 3D pin pawns with detached grounded shadows and hops
  Done when: C3 holds with tests for detached shadow, `STEP_DURATION_MS = 100`, reduced motion, and stacked `hitSlop`.
- [x] P09-T04 Upgrade TactileDie with face cycling, 6-flare, and streak pips
  Done when: C4 holds with tests for face-cycling cleanup, streak pips, forfeit shake, compact mode, and reduced motion.
- [x] P09-T05 Build 4-corner player pods and expand board in Match and Room
  Done when: C5 holds with Jest tests, plus `pnpm check:full`, `phase_diff.py`, and `check_docs.py` pass.
- [x] P09-T06 Fix review findings
  Done when: `TactileDie` avoids first-frame face leaks and mount flares, `TurnHud` is deleted with tests on `CornerPodRow`, and `LandingPreviewLayer` renders distinct cut/safe/home markers with tests.

## Acceptance
Auto:
- `pnpm check` → pass
- `pnpm check:full` → pass (Worker dry-run + Android Hermes export)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Play a Balanced 2P vs CPU and 4P match on Android → near-edge-to-edge board, corner pods align with yards, pawns cast grounded shadows, die cycles faces smoothly at 60 fps.

## Log

### Ready for review · 2026-12-30
`pnpm check:full` passed (28 Jest suites / 298 tests, 6 `workerd` suites / 29 tests, Worker dry-run, Android Hermes 4.6 MB).
Phase diff: `PawnToken.tsx` split cleanly under 400 lines; static `BoardGrid` remains memoized; detached shadow keeps contact shadow grounded on tile during hops; corner pods reuse `TurnHud.tsx` + `CornerPlayerPod.tsx` across both `MatchScreen` and `RoomMatchView`.

### Review · 2026-12-30
By: fresh subagent
- `src/components/match/TurnHud.tsx` `TurnHud` — no production callers remain after both screens switched to `CornerPodRow` — delete `TurnHud` and migrate its tests → P09-T06
- `src/components/dice/TactileDie.tsx` `TactileDie` — `cycledFace` leaked `value` on frame 1 and the 6-flare fired on mount for `lastRoll === 6` — track `wasRollingRef`, derive a non-authoritative initial face, cancel `flareOpacity`, and add tests → P09-T06
- `src/components/board/BoardOverlays.tsx` `LandingPreviewLayer` — all four preview kinds render as plain circles instead of cut crosshair, safe shield, and gold finish star — add distinct SVG markers and test `safe`/`home` → P09-T06
- `src/screens/match/index.tsx` / `RoomMatchView.tsx` — on `turn_forfeited`, `currentPlayerIndex` has already advanced so the forfeit shake plays on the next player's pod (low) → backlog
Note (`phase_diff.py`): plan was committed already approved and `P09-T01` touched `docs/ROADMAP.md`; `TactileDie.tsx` grew to 446 lines (single concern) and `P09-T05` title is 11 words; no history rewrite.

### Outcome · 2026-12-30
Delivered: split `PawnToken` into animation/SVG/token modules, elevated static `BoardGrid` with pulsing active-yard glow and distinct landing preview markers (normal, cut crosshair, safe shield, gold finish star), sculpted 3D pin pawns with detached grounded contact shadows and squash-and-stretch hops, face-cycling `TactileDie` with 6-roll flare and triple-6 streak pips, and 2×2 corner player pods flanking an expanded board in `MatchScreen` and `RoomMatchView`.
Specs: board R3 R4 R7 changed, match R5 R9 changed.
Manual: 1 to check
