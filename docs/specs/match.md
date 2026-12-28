# Match

Covers: local lobby setup, match controller, CPU turn loop, AppState animation recovery, Turn HUD, podium, settings modal, and cold-launch auto-resume. Code: `src/state/`, `src/components/match/`, `src/screens/lobby/`, `src/screens/match/`, `src/screens/settings/`.

## Rules
- R1 The local lobby configures 2–4 seats with `getDefaultSeatColors` and variant (`Classic` or `Truth or Dare`, default `Classic`), fills blank names, enforces ≥1 Human seat, and guards Start Match against double taps with a fresh uint32 seed. Resume, Online Create Room, and Waiting Room also show or pick the variant.
- R2 Cold-launching navigates once to `/room/[code]` when a saved online room session exists, else to `/match` for an unfinished local match (skipping finished or invalid snapshots); returning to Lobby shows Rejoin Room (Rejoin/Dismiss) alongside Resume Match (Resume/Discard).
- R3 During a CPU player's turn, `useMatchController` auto-rolls and auto-moves via `chooseCpuMove` at `cpuSpeed`, locking human taps and pausing when blurred, backgrounded, or in `awaiting_prompt`/`finished`.
- R4 Backgrounding cancels pending CPU and watchdog timers; returning to foreground clears stale `lastEvents` and unlocks animation locks without deadlocking or duplicating turns.
- R5 Match renders a 2–4 player `TurnHud` and a `PodiumModal` on `finished` (respecting reduced motion); Rematch keeps the lineup with a fresh seed, and exiting from the podium clears the snapshot before navigating to Lobby once.
- R6 Opening Settings from Lobby, Match, or an online Room toggles sound, haptics, and CPU speed live without resetting the active match or dropping the WebSocket; hydration never overwrites an earlier user edit.
- R7 Online Lobby switches between Local and Online, validates nicknames (1–20 chars) and 6-char codes (stripping spaces/hyphens on paste), calls `POST /rooms` or `POST /rooms/:code/join` (10 s timeout, double-submit guard), shows errors inline, saves the session, and opens `/room/[code]` without the token in route params.
- R8 In `lobby`, `/room/[code]` shows the 6-char code with native Share, seat list (color, nickname, host, ready, offline, open slots), Ready toggle, host Start Match (≥2 seats, all non-hosts ready), and Leave Room sending `leave_room`, clearing session, and returning to Lobby.
- R9 In `playing`, only the local seat rolls, moves, or resolves prompts under one in-flight `clientActionId` lock; `game_events` animate in monotonic `seq` order via a bounded FIFO queue (cap 4). Gaps send `request_sync`; `room_snapshot` or foreground return flushes animations and snaps to server state. Rooms show reconnect/terminal banners, HUD badges, and `PodiumModal`.
- R10 Local matches and online rooms show `ChallengePromptModal` after capture animations settle (or immediately on resume/reconnect) and render prompt outcome copy in the status tray.
