# Board

Covers: 15×15 board layout, static SVG grid, animated pawns, capture bursts, tumbling die, audio/haptics feedback, and reduced-motion behavior. Code: `src/components/board/`, `src/components/dice/`, `src/feedback/`.

## Rules
- R1 `board-layout.ts` maps 52 outer tiles clockwise with red at bottom-left (`red→green→yellow→blue`), 4 yards, 4 five-tile home columns, and 4 finish zones to normalized `(0..1)` coordinates, deriving star safe tiles from engine `SAFE_TILES` and `START_TILES`.
- R2 Pawns sharing an outer tile, home-column tile, or finish zone receive deterministic non-overlapping offsets and reduced scale; legal active-player pawns sort above non-legal pawns so safe-tile stacks remain tappable.
- R3 `BoardGrid` stays a memoized static SVG layer decoupled from pawn and dice animations; `LudoBoard` overlays a pulsing active-yard glow and landing preview markers (normal dot, pulsing cut crosshair, safe shield, gold finish star) when ≥2 moves exist.
- R4 Pawn hops (`100 ms`/step), yard deploys (`200 ms`), capture bursts, and captured returns animate via Reanimated UI-thread worklets with squash-and-stretch arcs, selectable bob, and a detached grounded contact shadow; completion callbacks use explicit `'worklet'` functions or inline lambdas.
- R5 Stacked legal pawns scale `hitSlop` by `44 / stackScale` inside their scaled container so effective screen touch targets stay ≥44pt.
- R6 Captures trigger a `65 ms` hit-stop, damped `±5 px` board micro-shake, dual-ring spark burst with floating `"CUT!"` badge, and reverse-track rewind (`260–480 ms`) for every captured pawn; finishes trigger a gold `"HOME!"` burst. Clearing `sequencePlan` resets locks for Reset/rematch, and mid-move layout changes unlock cleanly.
- R7 `TactileDie` cycles non-authoritative faces during a `360 ms` tumble before settling on the engine face, resets transforms if interrupted, flares on rolled `6`, shows triple-6 streak pips, and shakes on forfeit. Die and pawn taps ignore invalid phases, and post-action `MatchState` persists immediately.
- R8 `sound-haptics.ts` configures `expo-audio` with `mixWithOthers`, bundles 5 WAV cues in `assets/sounds/`, schedules per-step `hop` ticks, delays `capture` (`Heavy`), `finish` (`Success`), and `prompt_opened` (`Warning`) cues until pawn arrival, cancels pending timers on dispose/mute/new move batch, releases players on unmount, and degrades silently on native errors.
- R9 Under OS reduced motion, die tumble, hop bounce, board micro-shake, burst sparks, and confetti drop overshoot/rotation for brief settles while keeping legal-move rings, `"CUT!"`/`"HOME!"` badges, and phase cues visible.
