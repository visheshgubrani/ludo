# Roadmap

Goal: Friends and solo players play tactile, animated Classic Ludo locally (Pass-and-Play or vs CPU) or together across distances via joinable online rooms, with interchangeable party variants like Truth-or-Dare.
Not doing: User accounts or passwords, friend graphs, real-money wagering, ads/monetization, Unity/3D WebGL engines, or web-first desktop layouts.
Constraints:
- Users: 1–4 players per match (local Pass-and-Play, CPU bots, or online rooms across regions).
- Data: Active local match snapshot (< 50 KB JSON) and user settings survive force-close with zero loss; online rooms survive mobile disconnects under 60 s.
- Latency: 60 fps UI-thread board/pawn/dice animations; online room turn sync < 150 ms p95 within region / < 300 ms cross-country.
- Runs on: Android (primary test target) and iOS via Expo Managed / Dev Client; Cloudflare Workers + Durable Objects for M2 online rooms.

## Phases

### Milestone 1: Classic Ludo (Pass-and-Play + CPU + Tactile UI & Auto-Resume)
Exit: Complete a 2-player (Human vs CPU) and 4-player (Pass-and-Play) match on Android at 60 fps with haptics, audio, and verified force-close mid-game resume.
Exit result: pending

| ID | Phase | Status | Plan |
| --- | --- | --- | --- |
| P01 | Project scaffold and walking skeleton | done | [plan](plans/P01-project-scaffold.md) |
| P02 | Classic Ludo engine and variant hook seam | done | [plan](plans/P02-classic-ludo-engine.md) |
| P03 | Tactile tabletop board, animations, dice and audio | done | [plan](plans/P03-tactile-board-animations-audio.md) |
| P04 | Local lobby, CPU bots and auto-resume UI | done | [plan](plans/P04-local-lobby-cpu-auto-resume.md) |

### Milestone 2: Online Rooms (Play Anywhere)
Exit: Two devices on separate networks create and join a 6-character room with nicknames, play turns with authoritative server dice rolls, and recover cleanly from a disconnect.
Exit result: pending

| ID | Phase | Status | Plan |
| --- | --- | --- | --- |
| P05 | Online room server on Cloudflare Durable Objects | done | [plan](plans/P05-online-room-server.md) |
| P06 | Online room lobby, sync and reconnect UI | done | [plan](plans/P06-online-room-ui.md) |

### Milestone 3: Interchangeable Game Variants (Truth or Dare)
Exit: Select Truth-or-Dare in local and online setup, trigger and resolve a capture challenge prompt on capture, and continue without regressing Classic Ludo tests.
Exit result: pending

| ID | Phase | Status | Plan |
| --- | --- | --- | --- |
| P07 | Truth-or-Dare capture variant and prompt UI | done | [plan](plans/P07-truth-or-dare-variant.md) |

### Milestone 4: Tactile Game Feel, Elevated Board & Balanced Pacing
Exit: Complete a 2P vs CPU and 4P Pass-and-Play Balanced match on Android with anti-drought dice, auto-move forced turns, 4-corner player pods, sculpted 3D pin pawns, tumbling die, dramatic capture rewind with arrival-synced audio/haptics, and Victory/Defeat podium stats.
Exit result: pending

| ID | Phase | Status | Plan |
| --- | --- | --- | --- |
| P08 | Balanced pacing, anti-drought dice and auto-move | done | [plan](plans/P08-balanced-pacing-and-dice.md) |
| P09 | Elevated board, corner pods, 3D pawns and tumbling die | done | [plan](plans/P09-elevated-board-pawns-dice.md) |
| P10 | Cut drama, arrival-synced audio and podium stats | done | [plan](plans/P10-cut-drama-audio-podium.md) |

## To check
- [ ] P01: launch the app on an Android emulator or device, tap Roll, force-close and reopen → the last rolled die value is restored with smooth animation
- [ ] P02: launch the app on an Android emulator or device after upgrading from a saved skeleton snapshot → recovers cleanly to a fresh match and rolls without crashing
- [ ] P03: play a 2P match on mid-range Android (roll, deploy, 6-step hop, stack, capture, mute, Reset + repeat turn 1, force-close mid-hop) → 60 fps motion, crisp audio/haptics, no lockup, accurate resume
- [ ] P04: complete a 2P Human vs CPU match and a 4P Pass-and-Play match on Android, background mid-hop, force-close mid-game, reopen, and verify settings persist → 60 fps motion, responsive CPU turns, accurate auto-resume, and podium celebration
- [ ] P05: run `pnpm --filter ludo-server dev` with two WS clients and test <60 s and >60 s disconnects → rolls sync, <60 s restores seat, >60 s triggers CPU takeover
- [ ] P06: run `pnpm --filter ludo-server dev` with two devices at `EXPO_PUBLIC_ROOM_SERVER_URL`, create/join a 6-char room, play turns, test <60 s and >60 s drops, and finish → rolls/hops sync, <60 s restores seat, >60 s triggers Bot takeover and reclaim
- [ ] P07: local Truth-or-Dare — capture a human pawn, force-close mid-prompt, reopen, resolve → prompt restores and attacker gets bonus roll
- [ ] P07: online Truth-or-Dare (2 devices) — trigger capture, verify actor vs spectator modal/countdown, resolve one and let another time out at 60 s → both sync cleanly
- [ ] P08: start a Balanced 2P vs CPU match on Android → 1 pawn starts on tile 0, forced moves auto-play smoothly, zero >4-turn yard droughts
- [ ] P09: play a Balanced 2P vs CPU and 4P match on Android → near-edge-to-edge board, corner pods align with yards, pawns cast grounded shadows, die cycles faces smoothly at 60 fps
- [ ] P10: capture a pawn and finish a match on Android → crisp hit-stop, shake, `"CUT!"`/`"HOME!"` bursts, fast track rewind, arrival-synced crunch/haptic, live yard rank crests, and animated Victory/Defeat podium with stats

## Next
- None queued beyond P10; pick next from Backlog.

## Backlog

### Variants & Polish
- Custom user-authored Truth-or-Dare decks (user, 2026-12-28)
- Additional tabletop board themes (user, 2026-12-28)
- Configurable Classic house rules (quick 2-pawn mode, blockades) (user, 2026-12-28)

### Cleanup
- Remove unused Expo starter images in `assets/images/` (`tabIcons/*`, `tutorial-web.png`, `react-logo*.png`, `expo-badge*.png`, `expo-logo.png`, `logo-glow.png`) (P01 review, 2026-12-28)
- Extract shared `withNextRoll`/`rollExact` helpers across `src/engine/*.test.ts` (P02 review, 2026-12-28)
- S3 Surface error or keep Resume card when `clearMatchSnapshot` fails in `LobbyScreen.handleDiscardSaved` (P04 review, 2026-12-28)
- S3 Align player-count toggle ARIA roles (`tablist` vs `radiogroup`/`radio`) in `LobbyScreen` (P04 review, 2026-12-28)
- S3 Strip C1 control and bidi override chars in `src/protocol/validate.ts` `sanitizeNickname` (P05 review, 2026-12-28)
- Split `src/components/match/ChallengePromptModal.tsx` (462 lines) before adding another variant (P07 review, 2026-12-28)
- Split `src/engine/game.ts` (715 lines), `src/state/match-controller.ts` (432 lines), and `server/src/room-do.ts` (400 lines) before adding more rules or DO handlers (P08 review, 2026-12-30)
- Remove redundant `deploysFromYard` branch in `src/engine/game.ts` `getForcedMovePawnId` (P08 review, 2026-12-30)
- Add explicit remote-seat, disconnect, and manual-tap cancellation cases for forced auto-move in `src/state/online-room-controller.test.tsx` (P08 review, 2026-12-30)
- S3 Trigger `turn_forfeited` die shake on the forfeiting player's pod instead of the next player's pod after turn advance (low, P09 review, 2026-12-30)
- Split `src/components/dice/TactileDie.tsx` (446 lines) if more die animations are added (P09 review, 2026-12-30)
- Split `src/components/match/PodiumModal.tsx` (435 lines) if more podium sections are added (P10 review, 2026-12-30)
