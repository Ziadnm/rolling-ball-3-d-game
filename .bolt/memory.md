# Project memory

## Product intent & audience

- Browser-based game (physics/gameplay logic exists and is actively protected from refactoring; exact genre not yet documented).
- Playable in the Bolt preview; production build prerenders the game page.

## Brand personality & voice

- Not yet inferred; no explicit branding surfaced in this turn.

## Visual design & UX direction

- No redesign or theme/color changes permitted during fixes — existing UI direction treated as intentional and stable.
- Audio and vibration are progressive enhancements: modules are guarded so browsers without support stay silent/haptic-free by design.

## Decisions, constraints & rationale

- Fix scope limited to critical build, TypeScript, bundling, and runtime errors; no features, refactors, or visual changes without explicit request.
- Physics/gameplay logic is off-limits for modification.
- Install dependencies only when strictly required (this occurred: missing deps were the cause of the earlier install error — error was environmental, not a code bug).
- Missing dependencies are now installed; typecheck and production build both pass.

## Open questions & assumptions

- Genre, platform targets, and audience not yet documented — infer from code in later turns.
- Ads, audio, and save modules exist and were verified for browser-guarded storage access; deeper product intent around them unknown.