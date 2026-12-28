# Match

Covers: local lobby setup, match controller, CPU turn loop, AppState animation recovery, Turn HUD, podium, settings modal, and cold-launch auto-resume. Code: `src/state/`, `src/components/match/`, `src/screens/lobby/`, `src/screens/match/`, `src/screens/settings/`.

## Rules
- R1 The local lobby configures 2–4 seats with default colors from `getDefaultSeatColors`, falls back to default seat names on blank input, enforces at least one Human seat, and guards Start Match against double taps while generating a fresh uint32 seed.
- R2 Cold-launching with an unfinished saved match auto-navigates once to `/match` (skipping finished or invalid snapshots); returning to Lobby shows a Resume Match card with Resume and Discard actions.
- R3 During a CPU player's turn, `useMatchController` auto-rolls and auto-moves via `chooseCpuMove` at `cpuSpeed`, locking human taps and pausing when blurred, backgrounded, or in `awaiting_prompt`/`finished`.
- R4 Backgrounding cancels pending CPU and watchdog timers; returning to foreground clears stale `lastEvents` and unlocks animation locks without deadlocking or duplicating turns.
- R5 Match renders a 2–4 player `TurnHud` and a `PodiumModal` on `finished` (respecting reduced motion); Rematch keeps the lineup with a fresh seed, and exiting from the podium clears the snapshot before navigating to Lobby once.
- R6 Opening Settings from Lobby or Match toggles sound, haptics, and CPU speed live without resetting the active match; hydration never overwrites an earlier user edit.
