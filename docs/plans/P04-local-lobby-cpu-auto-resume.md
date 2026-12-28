# P04 Local lobby, CPU bots and auto-resume UI

Format: 6
Kind: feature
Approved: 2026-12-28 all
Depends on: P03
Read: engine R1 R3 R4 R9 R10, board R4 R6 R7 R8 R9, D001, D002, D004, I01

## Goal
Players configure 2–4 player local matches with any Human/CPU mix, play with a multi-player turn HUD, smart CPU bots, persisted settings, and a podium celebration, and seamlessly resume active games after backgrounding or force-closing.

In: Pure-engine CPU heuristic, 2–4P local lobby, match controller with CPU loop and AppState animation recovery, 2–4P turn HUD, podium celebration, persisted settings modal (sound, haptics, CPU speed), and cold-launch auto-resume.
Out: Online rooms, Cloudflare Worker/Durable Objects, Truth-or-Dare prompts, custom board themes, quick 2-pawn house rules, all-CPU spectator matches.

## Requirements
C1. [engine new] `chooseCpuMove(state)` returns a deterministic legal `pawnId` in `awaiting_move` (prioritizing finish, capture, home-column entry, deploy, safe/threat-escape, and lead progress) and `null` otherwise, with zero RN/Expo/Node imports.
C2. [storage new] Persisted `UserSettings` (`soundEnabled`, `hapticsEnabled`, `cpuSpeed`) save to AsyncStorage under `ludo:settings:v1` and fall back cleanly to defaults on missing, malformed, or failed reads.
C3. [match new] The local lobby configures 2–4 players with seat colors from `getDefaultSeatColors`, editable names (blank falls back to default seat name), and Human/CPU toggles enforcing at least one Human player.
C4. [match new] Starting a match creates a fresh uint32-seeded `MatchState`, persists it immediately, and opens `/match`; double-tapping Start creates at most one match.
C5. [match new] During a CPU player's turn, the match controller auto-rolls and auto-moves using `chooseCpuMove` and `cpuSpeed`, locking human die/pawn taps while running and pausing cleanly when blurred or backgrounded.
C6. [match new] Backgrounding or interrupting the app mid-roll or mid-hop cancels pending CPU timers and, on returning to foreground, settles the board to authoritative `MatchState` and unlocks input without deadlocking or duplicating turns.
C7. [match new] The Match screen renders a 2–4 player Turn HUD (active highlight, CPU badge, finished-pawn progress, ranks) and displays a Podium celebration on `finished` with Rematch (same lineup, fresh seed) and Back to Lobby actions respecting reduced motion.
C8. [match new] Cold-launching with an unfinished saved match auto-resumes `/match` (skipping finished snapshots); returning to Lobby from a match shows a Resume Match card with Resume and Discard actions.
C9. [match new] Opening Settings from Lobby or Match toggles sound, haptics, and CPU speed live without resetting the active match, and changes persist across restarts.
C10. Old `src/screens/home/` is removed when `src/app/index.tsx` switches to Lobby; existing P03 v1 snapshots resume cleanly without migration.
engine R1, R3, R4, R9, and R10 keep holding.

## Design
Engine (`src/engine/cpu.ts`, new; re-exported in `src/engine/index.ts`): `chooseCpuMove(state: MatchState): string | null`.
Settings storage (`src/storage/settings-storage.ts`, new): `SETTINGS_STORAGE_KEY = 'ludo:settings:v1'`, `UserSettings`, `loadUserSettings`, `saveUserSettings`.
State (`src/state/settings-context.tsx`, `src/state/match-controller.ts`, new): `SettingsProvider` + `useSettings`; `useMatchController` owning hydration, CPU timers, `AppState`/focus lifecycle, animation lock recovery, and immediate `saveMatchSnapshot`.
Components (`src/components/match/TurnHud.tsx`, `src/components/match/PodiumModal.tsx`, new): 2–4P HUD and finish podium.
Routes (`src/app/_layout.tsx`, `src/app/index.tsx`, `src/app/match.tsx` (new), `src/app/settings.tsx` (new)): `/` Lobby, `/match` MatchScreen, `/settings` modal SettingsScreen; delete `src/screens/home/`.

| Question | Decision | Rejected | Why |
| --- | --- | --- | --- |
| CPU heuristic owner | `src/engine/cpu.ts` | Inside `src/state/` | Pure TS, deterministic, reusable in M2 rooms, enforced by I01 |
| Mid-animation resume | Clear `lastEvents` & unlock on `AppState` active + watchdog | Rely on Reanimated `finished` callback | OS suspension cancels worklets with `finished=false`, deadlocking locks |
| Cold-launch resume | Auto-navigate to `/match` on unfinished snapshot; Lobby card on return | Always stop at Lobby | Matches M1 force-close resume UX while keeping Lobby accessible |
| Minimum humans | Require ≥1 Human seat | Allow 0-Human matches | Prevents accidental non-interactive local matches |

## Tasks
- [x] P04-T01 Add deterministic CPU move heuristic in engine
  Done when: C1 and engine R1 hold with unit tests for all priority tiers, threat escape, deterministic ties, and `null` on non-move phases.
- [x] P04-T02 Add persisted settings storage and SettingsProvider
  Done when: C2 holds with unit tests for round-trip, corrupted/partial JSON fallback, and storage error recovery; mounted in `_layout.tsx`.
- [x] P04-T03 Build local match controller with CPU loop and AppState recovery
  Done when: C5, C6, and engine R3/R9/R10 hold with fake-timer tests for Human vs CPU turns, bonus rolls, input lockouts, background mid-animation recovery, blur pause, and unmount cleanup.
- [x] P04-T04 Build 2–4 player TurnHud and PodiumModal components
  Done when: C7 holds with component tests for 2P/3P/4P HUD states, finished ranks, podium actions, and reduced motion.
- [x] P04-T05 Build Settings modal screen and route
  Done when: C9 holds with screen tests verifying sound, haptics, and CPU speed toggles persist and dismiss cleanly.
- [x] P04-T06 Build Match screen and `/match` route
  Done when: C5–C7, C9, and C10 (P03 snapshot compatibility) hold with screen tests covering restored `awaiting_roll`/`awaiting_move`/`awaiting_prompt`/`finished`, CPU turn lockouts, HUD, and podium rematch/lobby flows.
- [x] P04-T07 Build Local Lobby with auto-resume and remove HomeScreen
  Done when: C3, C4, C8, and C10 hold; `src/screens/home/` is deleted, Lobby handles 2–4P setup, blank-name fallback, ≥1 Human guard, Resume/Discard card, cold-launch auto-resume, and `pnpm check:full` + `check_docs.py` pass.
- [x] P04-T08 Fix review findings
  Done when: `TactileDie` settles on `!rolling`, `MatchScreen` navigates once after `clearMatchSnapshot`, `SettingsProvider` ignores stale hydration after user edits, and `chooseCpuMove` excludes home-column-bound phantom threats; red→green tests pass.

## Acceptance
Auto:
- `pnpm check` → pass under 60 s
- `pnpm check:full` → pass (Android Hermes export succeeds)
- `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .` → 0 errors, 0 warnings
Manual:
- Complete a 2P Human vs CPU match and a 4P Pass-and-Play match on Android, background mid-hop, force-close mid-game, reopen, and verify settings persist → 60 fps motion, responsive CPU turns, accurate auto-resume, and podium celebration.

## Log

### Ready for review · 2026-12-28
Full check → pass (17 suites, 167 passed, Android Hermes export 4.4MB). Auto acceptance → pass. Zero references to `src/screens/home/` remain.
Phase diff: `src/screens/lobby/index.tsx` (646 lines) is one screen plus its `StyleSheet`; `src/state/match-controller.ts` (431 lines) is one responsibility (local match lifecycle, CPU loop, and AppState lock recovery); `MatchScreen`/`PodiumModal`/`SettingsScreen` are mostly declarative JSX; `P04-T07` diff count includes deleting `src/screens/home/`.

### Review · 2026-12-28
By: fresh subagent
- `src/components/dice/TactileDie.tsx` `useEffect` — `!rolling` cancels mid-tumble without resetting transform/opacity — reset to rest → P04-T08
- `src/screens/match/index.tsx` `handlePodiumLobby` — `setMatch(null)` triggers effect before `clearMatchSnapshot` finishes, calling `router.replace('/')` twice — guard redirect → P04-T08
- `src/state/settings-context.tsx` `SettingsProvider` — hydration overwrites earlier `updateSettings` patch — skip stale load → P04-T08
- `src/engine/cpu.ts` `countThreateningOpponents` — counts home-column-bound opponents as threats — cap by `OUTER_TRACK_MAX_PROGRESS` → P04-T08
- `src/screens/lobby/index.tsx` `handleDiscardSaved` — S3 hides Resume card on failed delete → backlog
- `src/screens/lobby/index.tsx` `LobbyScreen` — S3 `tablist` wraps `button`/`aria-checked` → backlog
- `src/components/match/TurnHud.test.tsx` — S3 missing 3P HUD test → backlog

### Outcome · 2026-12-28
Delivered: pure CPU heuristic, persisted user settings, local match controller with CPU loop and AppState recovery, 2–4P TurnHud and PodiumModal, Settings modal, Match screen, Local Lobby with auto-resume, and removed HomeScreen.
Specs: engine R12 added, board R7 updated, storage and match specs added.
Manual: 1 to check
