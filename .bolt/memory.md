# Project memory

## Product intent & audience

- 3D rolling ball game ("Rolling Ball 3D"), distributed as an Android APK via Capacitor (appId: `com.elhoot.rollingball3d`, appName: "Rolling Ball 3D").
- Also runs as a static/client-side web app in the Bolt preview; production build prerenders the game page.

## Brand personality & voice

- Not yet inferred; no explicit branding surfaced.

## Visual design & UX direction

- No redesign or theme/color changes permitted during fixes — existing UI direction treated as intentional and stable.
- Mobile touch controls: left/right on-screen buttons that only write the existing steering input value; styled in `globals.css`, rendered in `lib/game/visuals.tsx`.
- Audio and vibration are progressive enhancements: modules are guarded so unsupported browsers stay silent/haptic-free.

## Decisions, constraints & rationale

- Fix scope limited to critical build, TypeScript, bundling, routing, and runtime errors; no features, refactors, or visual changes without explicit request.
- Physics/gameplay logic is off-limits for modification (touch controls only write existing input values).
- Static/client-side architecture: no server-only API routes; manifest link added in `app/layout.tsx`, `public/manifest.json` created.
- Capacitor Android configured in `capacitor.config.ts`; workflow is `cap add android` → `cap sync android` → `cap open android` → build APK in Android Studio.
- Install dependencies only when strictly required (earlier install error was environmental — parent-folder path issue, not a code bug; missing deps since installed).
- Typecheck and production build pass with zero errors.

## Open questions & assumptions

- Audience and platform targets beyond Android/web not yet documented.
- Ads, audio, and save modules exist and were verified for browser-guarded storage access; deeper product intent around them unknown.
- Exact Capacitor package versions/native config beyond appId/appName not yet recorded.