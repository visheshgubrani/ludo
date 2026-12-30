# P10 Cut drama, arrival-synced audio and podium stats

Format: 6
Kind: feature
Approved: 2026-12-30 all
Depends on: P09
Touches: src/components/board/, src/components/match/, src/feedback/, src/state/, src/screens/match/, src/screens/room/
Read: board R4 R6 R8 R9, match R5 R9, engine R16

## Goal
Captures feel dramatic (impact hit-stop, board micro-shake, dual-ring spark burst, floating `"CUT!"` badge, fast reverse-track rewind, and arrival-synced crunch/heavy haptic), pawn finishes pop with a golden `"HOME!"` burst and live yard rank crowns, and matches end with an animated perspective-aware Victory/Defeat podium showing match stats.

In: Reverse-track capture rewind, hit-stop & micro-shake, dual-ring spark/callout `CaptureBurst` (`capture`/`home`), `BOARD_WATCHDOG_MS = 3400`, arrival-synced audio/per-hop ticks, live yard rank crests, and animated Victory/Defeat `PodiumModal` with stats.
Out: New WAV audio files, shareable podium images, or custom confetti themes.

## Requirements
C1. [board R6 R9] `getCaptureRewindWaypoints` returns reverse outer-track waypoints from the captured tile back to the victim's start tile and yard slot. Captured pawns wait `HIT_STOP_MS = 65` ms after attacker arrival, then rewind in `clamp(220 + waypoints.length * 6, 260, 480)` ms; `BOARD_WATCHDOG_MS` is `3400` ms.
C2. [board R6 R9] `CaptureBurst` renders dual shockwave rings, 6 radial sparks, and a floating `"CUT!"` (for `'capture'`) or `"HOME!"` (for `'home'`) badge. `LudoBoard` triggers a damped `±5 px` board micro-shake on capture arrival (skipped under reduced motion) and fires `'home'` bursts on pawn finish.
C3. [board R8] `sound-haptics.ts` schedules per-step `hop` ticks, delays `capture` crunch + `Heavy` haptic until exact attacker arrival, delays `finish` chime + `Success` haptic until pawn finish arrival, and clears pending timers on dispose, mute toggle, or new batch override. Controllers pass `reducedMotion`.
C4. [match R5 R9] `LudoBoard` renders live `1st`/`2nd`/`3rd` rank crests over finished players' yards. `PodiumModal` accepts optional `localPlayerId` and `statsByPlayer`, shows perspective-aware Victory (with confetti shower, skipped under reduced motion) vs Defeat framing, per-player `Cuts`/`6s` stats, and a top highlight pill when captures occurred.
Existing board R1–R5, R7 and engine/rooms/match/storage rules keep holding.

## Design
- `src/components/board/board-layout.ts`: add `getCaptureRewindWaypoints(color, slotIndex, capturedTile)`.
- `src/components/board/pawn-animations.ts`: add `HIT_STOP_MS = 65` and speed-scaled reverse-track waypoint sequence for `'captured_return'`.
- `src/components/board/CaptureBurst.tsx`: add `kind?: 'capture' | 'home'`, dual rings, 6 spark dots, floating callout text.
- `src/components/board/LudoBoard.tsx`: damped frame shake on capture arrival, finish `'home'` burst, and live yard rank crests.
- `src/feedback/sound-haptics.ts`: arrival-synced timer scheduler with cancellation on dispose/mute/reset.
- `src/components/match/PodiumModal.tsx`: optional `localPlayerId` + `statsByPlayer`, Victory/Defeat header, UI-thread confetti shower, stats pills.

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| Capture sound timing | Timer-scheduled inside `sound-haptics.ts` on `attackerDurationMs` | Fire from Reanimated worklet callback | Keeps audio/haptics decoupled from UI layer and testable in Jest |
| Rewind duration | Clamped `260–480 ms` scaled by distance | Fixed `100 ms/tile` | A tile-48 cut stays snappy instead of taking ~4.8 s |

## Tasks
- [x] P10-T01 Add capture rewind, hit-stop, shake, and bursts
  Done when: C1–C2 hold with unit/board tests for reverse waypoints, hit-stop/duration math, capture/home bursts, and reduced motion.
- [x] P10-T02 Sync audio and haptics to pawn arrival
  Done when: C3 holds with fake-timer Jest tests verifying delayed capture/finish cues, per-hop cadence, and cancellation on dispose/mute.
- [x] P10-T03 Add yard rank crowns and Victory/Defeat podium stats
  Done when: C4 holds with Jest tests, plus `pnpm check:full`, `phase_diff.py`, and `check_docs.py` pass.
- [x] P10-T04 Fix review findings
  Done when: `LudoBoard` cancels/resets `shakeX` on clear/unmount, `PodiumModal` cancels `emblemScale` on close/unmount, and `sound-haptics.test.ts` covers `dispose()` and batch-override cancellation; `pnpm check` passes.

## Acceptance
Auto:
- `pnpm check` → pass
- `pnpm check:full` → pass (Worker dry-run + Android Hermes export)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Capture a pawn and finish a match on Android → crisp hit-stop, shake, `"CUT!"` burst, fast track rewind, arrival-synced crunch/haptic, and animated Victory/Defeat podium with stats.

## Log

### Ready for review · 2026-12-30
`pnpm check:full` passed (28 Jest suites / 303 tests, 6 `workerd` suites / 29 tests, Worker dry-run, Android Hermes 4.6 MB).
Phase diff: reverse-track capture rewind uses clamped `260–480 ms` with `65 ms` hit-stop; audio/haptics are timer-scheduled in `sound-haptics.ts` with clean teardown; `PodiumModal` frames perspective-aware Victory/Defeat with confetti gated on `reducedMotion` and per-player match stats.

### Review · 2026-12-30
By: fresh subagent
- `src/components/board/LudoBoard.tsx` `useEffect` — `shakeX` isn't cancelled/reset when `sequencePlan` clears or on unmount — cancel and reset to `0` → P10-T04
- `src/feedback/sound-haptics.test.ts` — cancellation test checks mute only, missing `dispose()` and new-move batch override — add both cases → P10-T04
- `src/components/match/PodiumModal.tsx` `useEffect` — `emblemScale` isn't cancelled on close/unmount — call `cancelAnimation` → P10-T04
- `src/components/board/pawn-animations.ts` & `PawnToken.tsx` `RETURN_DURATION_MS` — unused constant replaced by `getCaptureRewindDurationMs` — deleted → fixed
- `src/components/match/PodiumModal.tsx` (430 lines) — single-concern modal JSX + confetti + StyleSheet, split if adding sections → backlog
Process note: plan committed pre-approved and `P10-T01` edited `docs/ROADMAP.md` (already in history; noted only).

### Outcome · 2026-12-30
Delivered: reverse-track capture rewind with `65 ms` hit-stop and damped board shake, dual-ring spark bursts with `"CUT!"`/`"HOME!"` callouts, arrival-synced audio/haptics with clean cancellation, live yard rank crests, and perspective-aware Victory/Defeat `PodiumModal` with confetti and stats.
Specs: board R6, R8, R9 changed; match R5 changed.
Manual: 1 to check (capture drama, arrival audio, and podium stats on Android).
