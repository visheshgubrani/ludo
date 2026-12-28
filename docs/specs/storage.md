# Storage

Covers: AsyncStorage persistence for active match snapshots and user settings. Code: `src/storage/`.

## Rules
- R1 Match snapshots persist under `ludo:active-match:v1` with serialized write/clear ordering so a slow save cannot overwrite a later clear; missing, malformed, or invalid snapshots return `null` without throwing.
- R2 User settings (`version: 1`, `soundEnabled`, `hapticsEnabled`, `cpuSpeed`) persist under `ludo:settings:v1` with serialized writes and fall back to defaults on missing, malformed, invalid, or failed reads.
