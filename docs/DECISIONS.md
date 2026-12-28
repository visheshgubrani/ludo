# Decisions

## D001 Expo Router with TypeScript and pnpm — accepted (P01)
Context: Need a cross-platform Android and iOS game with fast iteration and dev-client support for animations and haptics.
Decision: Use Expo managed workflow with Expo Router, strict TypeScript, `src/` layout, and default isolated `pnpm`.
Rejected: Bare React Native CLI — slower native setup and upgrade overhead without needing custom native code in v1.
Consequence: Install Expo/RN packages via `@expo/agent-cli install` to stay SDK-aligned.
Revisit when: Required native modules cannot be configured through Expo config plugins.

## D002 Pure zero-RN engine with event-hook variant seam — accepted (P01)
Context: Game rules must run reliably on mobile, inside Cloudflare Durable Objects (M2), and support interchangeable variants like Truth-or-Dare (M3).
Decision: Keep `src/engine/` pure TypeScript with zero framework imports, emitting typed events and supporting optional prompt pauses.
Rejected: Rules inside React hooks or UI stores — cannot share with the server or test deterministically.
Consequence: ESLint enforces the pure import boundary; UI and network layers adapt around engine outputs.
Revisit when: A variant requires non-deterministic server-only side effects that cannot be modeled as events.

## D003 Tactile SVG and Reanimated rendering — accepted (P01)
Context: The app needs a crisp, elevated modern tabletop feel with smooth 60 fps dice and pawn hop animations.
Decision: Render the board and glossy pawns with `react-native-svg` animated on the UI thread via Reanimated and Gesture Handler, paired with `expo-haptics`.
Rejected: `@shopify/react-native-skia` for v1 — heavier native setup and build times before we need custom shaders.
Consequence: Keep animated transforms on UI-thread worklets and avoid JS-thread state churn during hops.
Revisit when: Profiling on a mid-range Android device drops below 60 fps during chained animations.

## D004 AsyncStorage JSON snapshots for auto-resume — accepted (P01)
Context: Force-closing or crashing mid-match must never lose an active local game or user settings.
Decision: Persist serialized pure-engine snapshots (< 50 KB JSON) and settings via `@react-native-async-storage/async-storage`, validated on load.
Rejected: SQLite or MMKV for v1 — unnecessary schema or native setup for one active match snapshot.
Consequence: Corrupted or outdated snapshots must fall back cleanly to a fresh match without crashing.
Revisit when: Local match history, analytics, or storage exceeds a few hundred kilobytes.

## D005 Cloudflare Workers and Durable Objects for rooms — accepted (P01)
Context: Milestone 2 needs cross-country rooms joinable by room code and nickname with cheat-proof dice and low latency.
Decision: Use one Cloudflare Durable Object per 6-character room code with WebSockets, importing the shared `src/engine/` directly.
Rejected: Supabase Realtime — lacks an authoritative TypeScript runtime per room; FastAPI — duplicates game rules in Python.
Consequence: Keep `src/engine/` runtime-agnostic (no Node-only or RN-only APIs) so Wrangler bundles it unchanged.
Revisit when: Concurrent room costs or persistence exceed Cloudflare Workers free/baseline limits.
