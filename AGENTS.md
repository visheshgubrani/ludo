# Ludo

Tactile React Native (Expo) Ludo for solo (vs CPU), local Pass-and-Play, and cross-region Online Rooms, with interchangeable party variants.
Stack: TypeScript, Expo (Expo Router), React Native, Reanimated, SVG, pnpm, Cloudflare Workers + Durable Objects (M2).

## Commands
- Setup: `pnpm install`
- Test one file: `pnpm jest <file>`
- Fast check: `pnpm check`
- Full check: `pnpm check:full`
- Docs check: `python3 ~/.agents/skills/clean-dev/scripts/check_docs.py .`
- Phase diff: `python3 ~/.agents/skills/clean-dev/scripts/phase_diff.py <phase>`

## Where things live
One owner per concern. Extend it; never add a second.
- Pure game rules & variant seam: `src/engine/`
- Shared room & WebSocket protocol: `src/protocol/`
- Online room Worker & Durable Object: `server/`
- Local match persistence: `src/storage/`
- Design tokens & tactile theme: `src/theme/`
- Expo Router routes (routes only): `src/app/`
- Screen bodies: `src/screens/`
- Tabletop board, pawn, and dice UI: `src/components/`
- Sound FX and haptics feedback: `src/feedback/`

## Gotchas
- `pnpm 12` ignores `.npmrc` `node-linker`; use default isolated `pnpm` and `pnpm exec` (not `npx`) in scripts.
- Keep ESLint pinned to v9 for `eslint-config-expo` peer compatibility.
- Reanimated completion callbacks passed via factories or ternaries skip autoworkletization; mark them `'worklet';` (Jest mocks run synchronously on JS and hide this).

## Rules
- `src/engine/` never imports React, React Native, Expo, Node.js built-ins, or UI/state/storage/theme modules (enforced by ESLint).
- Install Expo/RN packages with `npx --yes @expo/agent-cli@latest install <pkg>` so versions match the SDK.

## Workflow
Every change follows the clean-dev skill (`~/.agents/skills/clean-dev`). Load it before you plan, build, fix, or review.
- Read the code and its callers first. Write the test first for logic and every bug.
- Find a bug's cause before you fix it, and give it as `Cause:` in the `fix:` commit.
- A small change with no contract, schema, dependency, or architecture change is one `fix: …` or `chore: …` commit. Anything else is a plan in `docs/plans/`, approved before it's built, and reviewed by a session that didn't build it.
- Every commit has a `Check:` line with the command you ran and its result.
- When you replace code, move its callers and delete it in the same commit.
- Status lives only in `docs/ROADMAP.md`, and open work only in its Backlog. No plan or decision IDs in code.
- A folder may have its own `AGENTS.md`; read it before changing files there.
- Run the Docs check before you finish.
