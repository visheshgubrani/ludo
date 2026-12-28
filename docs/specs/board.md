# Board

Covers: 15×15 board layout, static SVG grid, animated pawns, capture bursts, tumbling die, audio/haptics feedback, and reduced-motion behavior. Code: `src/components/board/`, `src/components/dice/`, `src/feedback/`.

## Rules
- R1 `board-layout.ts` maps 52 outer tiles clockwise with red at bottom-left (`red→green→yellow→blue`), 4 yards, 4 five-tile home columns, and 4 finish zones to normalized `(0..1)` coordinates, deriving star safe tiles from engine `SAFE_TILES` and `START_TILES`.
- R2 Pawns sharing an outer tile, home-column tile, or finish zone receive deterministic non-overlapping offsets and reduced scale; legal active-player pawns sort above non-legal pawns so safe-tile stacks remain tappable.
- R3 `BoardGrid` stays a memoized static SVG layer decoupled from pawn and dice animations.
- R4 Pawn hops, yard deploys, capture bursts, and captured pawn returns animate strictly via Reanimated UI-thread transform and opacity worklets with zero per-frame React state updates; completion callbacks must be explicit `'worklet'` functions or direct inline lambdas.
- R5 Stacked legal pawns scale `hitSlop` by `44 / stackScale` inside their scaled container so effective screen touch targets stay ≥44pt.
- R6 Capture sequences render a burst ring on arrival followed by a delayed return-to-yard animation for every captured pawn; clearing `sequencePlan` resets completed-sequence tracking so identical moves after Reset/rematch unlock cleanly, and mid-move layout changes release the board lock.
- R7 `TactileDie` settles on the authoritative engine face and resets transform/opacity to rest if rolling stops mid-tumble; die and pawn taps are ignored during in-flight animations or invalid phases, and post-action `MatchState` persists immediately on roll and move.
- R8 `sound-haptics.ts` configures `expo-audio` with `mixWithOthers` and no mic/background permissions, bundles 5 WAV cues in `assets/sounds/`, honors live mute toggles, releases pooled players on unmount, and degrades silently on native errors.
- R9 Under OS reduced motion, die tumble, hop bounce, and capture burst drop overshoot and rotation for brief settles while keeping legal-move rings and phase cues visible.
