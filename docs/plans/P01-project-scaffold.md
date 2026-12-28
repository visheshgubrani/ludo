# P01 Project scaffold and walking skeleton

Format: 6
Kind: feature
Approved: 2026-12-28 all
Depends on: none
Read: D001, D002, D003, D004, D005

## Goal
Stand up the Expo Router TypeScript app under `src/` with verified Fast and Full checks, an ESLint-enforced pure `src/engine/` boundary, and a tactile smoke screen that rolls a seeded die through the engine and restores it after reload.

In: Expo Router `src/` layout, `pnpm` checks (`pnpm check`, `pnpm check:full`), pure engine skeleton, safe AsyncStorage snapshot adapter, tactile animated smoke screen.
Out: Full 52-tile Ludo board/rules, CPU bots, sound FX, online rooms, variants.

## Requirements
C1. Expo Router TypeScript app boots with `src/` layout (`src/app`, `src/screens`, `src/engine`, `src/storage`, `src/theme`) and removes unused Expo starter demo tabs.
C2. [engine new] `src/engine/` runs unit tests with zero React, React Native, Expo, or UI/storage imports; ESLint rejects any forbidden import into `src/engine/`.
C3. Tapping Roll on the smoke screen calls the pure engine (`rollDice`), animates the die with Reanimated, and persists the match snapshot to local storage.
C4. Mounting the smoke screen restores the persisted snapshot; empty or corrupted storage falls back safely to a fresh initial snapshot without throwing.
C5. Fast check (`pnpm check`: ESLint, `tsc --noEmit`, Jest/RNTL) completes under 60 s and passes; Full check (`pnpm check:full`) exports an Android bundle cleanly.

## Design
Owners: pure engine → `src/engine/match.ts` (new); snapshot storage → `src/storage/match-storage.ts` (new); theme tokens → `src/theme/tokens.ts` (new); smoke screen → `src/screens/home/index.tsx` (new).

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| pnpm layout | Default isolated `pnpm` | `.npmrc` `node-linker=hoisted` | `pnpm 12` ignores `.npmrc` `node-linker`; Expo SDK 58 Metro and `jest-expo` 58 work cleanly isolated |
| Storage | `@react-native-async-storage/async-storage` | SQLite / MMKV | Single < 50 KB snapshot needs minimal setup (D004) |

## Tasks
- [x] P01-T01 Scaffold Expo Router TypeScript project under `src/` with `pnpm`
  Done when: C1 holds; Expo Router uses `src/app/`, unused starter demo routes/components are removed, and `pnpm install` succeeds.
- [x] P01-T02 Configure Fast check, engine import boundary, and Full check
  Done when: C2 lint boundary and C5 scripts work; ESLint rejects a forbidden import in `src/engine/` and `pnpm check` passes.
- [x] P01-T03 Add pure engine skeleton and safe match storage with tests
  Done when: C2 and C4 hold via red-then-green unit tests covering seeded `rollDice` (1..6), save/load round-trip, empty storage, and corrupted JSON fallback.
- [x] P01-T04 Build tactile smoke screen wired to engine and storage
  Done when: C3 and C4 hold in RNTL component tests (roll updates die and persists; reload restores; corrupted storage recovers) and `pnpm check:full` passes.
- [x] P01-T05 Fix review findings
  Done when: ESLint rejects deep relative UI/storage imports and Node built-ins in `src/engine/`; `isMatchState` rejects `seed`/`rngState` above `0xffffffff`; rapid double-taps on Roll in `HomeScreen` advance both turns without losing a roll.

## Acceptance
Auto:
- `pnpm check` → pass in under 60 s
- `pnpm check:full` → pass (Android bundle export succeeds)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Launch the app on an Android emulator or device, tap Roll, force-close and reopen → the last rolled die value is restored with smooth animation.

## Log

### Ready for review · 2026-12-28
Full check (`pnpm check:full`) → pass (lint, typecheck, Jest/RNTL, Android Hermes export).
Auto acceptance → pass.
Phase diff: P01-T01 and P01-T02 are Expo scaffold, theme tokens, ESLint, and Jest config (no unit logic). `HomeScreen` is 127 lines of straightforward single-screen layout and handlers; splitting it now would add indirection without a second caller.

### Review · 2026-12-28
By: fresh subagent
- `eslint.config.js` `engineForbiddenPatterns` — relative imports 3+ levels deep (`../../../storage/match-storage`) and Node built-ins (`node:fs`) pass ESLint, weakening C2 and D005 — broaden relative path and Node built-in restrictions → P01-T05
- `src/screens/home/index.tsx` `handleRoll` — reads `match` from the render closure so rapid double-taps compute duplicate rolls from stale state — track the latest match in a ref → P01-T05
- `src/engine/match.ts` `isMatchState` — accepts `seed` and `rngState` above `0xffffffff` (e.g. `1e20`) despite uint32 LCG state — bound both to `<= 0xffffffff` → P01-T05
- `.npmrc` — `pnpm 12.11.2` ignores `node-linker=hoisted` (`node_modules/metro` is not hoisted) while D001 and `AGENTS.md` specify hoisted; drop `.npmrc` and update D001/`AGENTS.md` to isolated pnpm, or set `nodeLinker: hoisted` in `pnpm-workspace.yaml`? → user
- `package.json` `check:full` — `npx expo export` emits an npm unknown-config warning for `node-linker` — switch to `pnpm exec expo export` → fixed
- `assets/images/` — unused Expo starter images (`tabIcons/*`, `tutorial-web.png`, `react-logo*.png`, `expo-badge*.png`, `expo-logo.png`, `logo-glow.png`) remain after removing demo routes → backlog

### Decision · 2026-12-28
Drop `.npmrc` and use default isolated `pnpm` (`D001`), since `pnpm 12.11.2` ignores `node-linker=hoisted` in `.npmrc` and Expo SDK 58 Metro and `jest-expo` 58 already pass in isolated mode.

### Outcome · 2026-12-28
Delivered: Expo Router `src/` scaffold, ESLint-enforced pure/runtime-agnostic `src/engine/` boundary, deterministic `rollDice` skeleton, validated AsyncStorage snapshot adapter, tactile animated smoke screen, and Fast/Full checks.
Specs: engine R1–R3 added.
Manual: 1 to check
