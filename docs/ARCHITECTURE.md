# Architecture

## Overview
Ludo is an Expo (React Native) mobile app backed by a pure TypeScript game engine with zero framework imports. UI screens call the engine through local state and persist match snapshots locally so active games survive restarts. In Milestone 2, a Cloudflare Durable Object room server imports the exact same engine for authoritative dice rolls and cross-region WebSocket turn sync. In Milestone 3, interchangeable game variants plug into typed engine events.

```mermaid
flowchart TB
  subgraph Mobile["Expo React Native App (Android & iOS)"]
    routes["src/app/ (Expo Router routes)"]
    screens["src/screens/ (Lobby, Board, Settings)"]
    ui["src/components/ (Board SVG, Pawns, Dice, Sheets)"]
    state["src/state/ (Match controller, adapters)"]
    storage["src/storage/ (AsyncStorage persistence)"]
    engine["src/engine/ (Pure TS Ludo rules, RNG, VariantRules)"]
  end
  subgraph Edge["Cloudflare Edge (Milestone 2)"]
    do["Room Durable Object (WebSocket + Authoritative Engine)"]
    protocol["src/protocol/ (Pure TS wire types, validators, RNG scrub)"]
  end
  routes --> screens --> ui
  screens --> state
  state --> storage
  state --> engine
  state -. "WebSocket (M2)" .-> do
  do --> protocol --> engine
  do --> engine
```

Imports flow: `src/app/` → `src/screens/` → `src/components/`, `src/state/`, `src/engine/`, `src/protocol/`, `src/storage/`, `src/theme/`; `src/state/` → `src/storage/`, `src/feedback/`, `src/protocol/`, `src/engine/`; `src/storage/` → `src/protocol/`, `src/engine/`; `src/protocol/` → `src/engine/`; `server/` → `src/protocol/`, `src/engine/`; `src/engine/` imports only from `src/engine/`. Enforced by ESLint `no-restricted-imports` rule.

## Modules
| Path | Owns |
| --- | --- |
| `src/app/` | Expo Router route files only |
| `src/screens/lobby/` | Local and Online room setup, Resume/Rejoin cards, and cold-launch auto-resume |
| `src/screens/match/` | Active 2–4P tabletop match screen wired to controller, HUD, and podium |
| `src/screens/room/` | Unified online waiting room, synced match view, and reconnect/terminal banners |
| `src/screens/settings/` | Persisted sound, haptics, and CPU speed modal |
| `src/components/` | Tactile SVG board, overlays, 3D pin pawns, tumbling die, corner player pods, and Podium UI |
| `src/feedback/` | Pooled `expo-audio` sound FX and `expo-haptics` wrapper |
| `src/engine/` | Pure TypeScript Classic Ludo rules, deterministic RNG, VariantRules seam, and snapshot validator |
| `src/protocol/` | Pure TypeScript room/WebSocket wire types, client/server validators, and RNG-scrubbing helpers |
| `server/` | Cloudflare Worker + SQLite `RoomDurableObject` for online rooms and Hibernating WebSockets |
| `src/state/` | Local match controller, online room HTTP/WS client and controller, CPU loop, AppState recovery, and settings context |
| `src/storage/` | AsyncStorage match snapshot, online room session, and settings persistence with boundary validation |
| `src/theme/` | Tactile tabletop color, spacing, radius, and shadow tokens |

## Invariants
- I01 `src/engine/` stays pure and runtime-agnostic: zero React, React Native, Expo, Node.js built-in, or UI/state/storage/theme/protocol/server imports at any relative depth — enforced by ESLint `no-restricted-imports` in `eslint.config.js`.
- I02 `src/protocol/` stays pure and runtime-agnostic: zero React, React Native, Expo, Node.js built-in, or UI/state/storage/theme/server imports at any relative depth — enforced by ESLint `no-restricted-imports` in `eslint.config.js`.

## Glossary
- **Pawn**: One of the 4 colored tokens belonging to a player.
- **Yard**: A player's corner starting area holding pawns not yet in play.
- **Outer Track**: The shared 52-tile loop around the board.
- **Safe Tile**: A start or star tile (8 total) where pawns cannot be captured.
- **Home Column**: A player's colored 5-tile final stretch leading to the center finish.
- **Capture**: Landing on an opponent's pawn on a non-safe tile, sending it back to its yard.
- **VariantRules**: Pluggable hook interface reacting to engine events without changing core rules.
- **PendingPrompt**: A pause payload emitted by a variant (e.g., Truth-or-Dare) awaiting player resolution.
- **Room Code**: A 6-character code identifying a Cloudflare Durable Object online room.
