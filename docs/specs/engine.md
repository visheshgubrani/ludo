# Engine

Covers: pure game state, deterministic dice rolls, and snapshot shape validation. Code: `src/engine/`.

## Rules
- R1 `src/engine/` must not import React, React Native, Expo, Node.js built-ins, or UI/state/storage/theme modules (enforced by ESLint).
- R2 `rollDice` uses a deterministic LCG PRNG, returns integer die values in `1..6`, increments `turnCount`, and never mutates the input state.
- R3 `isMatchState` rejects objects with non-uint32 `seed` or `rngState`, negative or non-integer `turnCount`, or `lastRoll` outside `null` or integer `1..6`.
