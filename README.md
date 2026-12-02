# Gym Timer

A free, minimal workout timer for CrossFit. It has four modes: **Stopwatch (with laps)**, **EMOM**, **AMRAP** and **Tabata / custom intervals**. It is built to beep **over** music from another app (Spotify, Apple Music) without pausing or ducking it.

It's a static site with no backend, accounts, tracking or cookies, and no runtime dependencies. It's built from [`SPEC.md`](./SPEC.md), which is the single source of truth.

> **Device status:** music compatibility, wake lock, readability and suspension behaviour must be checked on real phones using [`TESTING.md`](./TESTING.md). Automated tests can't prove them.

## Running locally

Requires Node.js 20.19+ (or 22.12+).

```sh
npm install
npm run dev        # http://localhost:5173
```

Use `npm run dev -- --host` to open it from a phone on the same Wi-Fi. Wake Lock and the iOS audio session need a secure context, though, so for real-device checks deploy over HTTPS (see below).

| Script              | What it does                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`       | Vite dev server                                                                                                               |
| `npm run build`     | Static production build into `dist/`                                                                                          |
| `npm run preview`   | Serve `dist/` locally                                                                                                         |
| `npm run typecheck` | `tsc --noEmit` (strict, `noUncheckedIndexedAccess`)                                                                           |
| `npm run lint`      | ESLint (typescript-eslint `recommended-type-checked` plus layering and forbidden-API rules) and `prettier --check`            |
| `npm run test`      | Vitest, with coverage (≥ 90% lines enforced for `engine/` and `modes/`)                                                       |
| `npm run check`     | typecheck + lint + test                                                                                                       |
| `npm run verify`    | check + build + `verify:dist`: initial JS < 50 KB gzipped, relative asset URLs, and no `vibrate` / `<audio>` / `mediaSession` |
| `npm run format`    | Prettier write                                                                                                                |

## Building and deploying

`npm run build` writes a fully static `dist/` folder. Vite runs with `base: './'`, so every asset URL is relative and the build works from any sub-path (e.g. `https://user.github.io/gym-timer/`). Serve it over **HTTPS**: Wake Lock and `navigator.audioSession` are only available in secure contexts.

### Vercel

1. Import the repository in Vercel. The framework preset is **Vite**.
2. Set the build command to `npm run build` and the output directory to `dist`.

Or from the CLI: `npx vercel` (preview) and `npx vercel --prod`.

### Netlify

- Set the build command to `npm run build` and the publish directory to `dist`.
- Or build locally and drag the `dist/` folder onto <https://app.netlify.com/drop>.
- Or add this `netlify.toml`:

  ```toml
  [build]
    command = "npm run build"
    publish = "dist"
  ```

### Cloudflare Pages

- Connect the repository in Cloudflare Pages and set the build command to `npm run build` and the build output directory to `dist`.
- The build needs Node.js 20.19+ (see `engines` in `package.json`).

### GitHub Pages

The relative `base` means no extra configuration is needed for `https://<user>.github.io/<repo>/`.

**Option A: GitHub Actions** (Settings → Pages → Source: GitHub Actions). Add `.github/workflows/pages.yml`:

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run verify
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
      - id: deployment
        uses: actions/deploy-pages@v4
```

**Option B: a `gh-pages` branch.** Build, then publish only `dist/`: `git subtree push --prefix dist origin gh-pages`. This only works if `dist/` is committed; it's git-ignored by default.

## Architecture

```
src/
  audio/      Verified Web Audio beeper + iOS ambient audio session (SPEC Appendix A, verbatim)
  engine/     Pure, deterministic timer: Clock, types, schedule, engine, alerts, format
  modes/      Defaults, Tabata preset, field ranges/steps, validation (pure)
  platform/   Wake lock, visibility, versioned localStorage, alert → beep/flash mapping
  ui/         Vanilla DOM screens: config, running clock, settings sheet, dialog, stepper, hold button
  main.ts
tests/        Vitest (engine/modes in Node; storage/wake lock in happy-dom)
scripts/      verify-dist.mjs (bundle budget + grep checks)
```

**Layering.** `engine/` and `modes/` never import `ui/`, `platform/` or `audio/`. They never touch `window`, `document` or timers, and the only `Date` use is `SystemClock`. ESLint enforces this.

**Timing model.**

- All time comes from an injected `Clock`. `SystemClock` uses `Date.now()` with a monotonic guard. `performance.now()` is avoided because it stops while iOS sleeps.
- The engine stores an `anchorMs` (the clock time of timeline offset 0) and derives everything from `offset = now − anchorMs`.
- Pausing freezes the offset, and resuming re-anchors, so there is no drift. Render frequency never affects elapsed time.
- ◀ PREV / NEXT ▶ (EMOM, Intervals; `←` / `→` on desktop) only move the offset: they re-anchor (or set the paused offset) to the start of a round's work and restart alert bookkeeping there, so skipped beeps never fire and a repeated round beeps again.
- `buildSchedule(config)` turns a config into a timeline of segments (get-ready, work, rest, set-rest). `view(state, now)` is a pure projection the UI renders every animation frame.

**Alerts.**

- Every finite segment contributes alert points: countdowns at −3/−2/−1 s and a transition (or `complete`) at its end.
- `tick(state, now)` runs every 100 ms. It emits the points crossed since the last tick and drops any older than 1 s.
- After the tab was hidden or the phone slept, the timer therefore jumps silently to the right phase; missed beeps are never replayed. `complete` fires at most once.
- `platform/alertOutput.ts` maps alerts to beeps and flashes according to the settings.

**Audio.**

- Beeps are synthesized with `OscillatorNode` + `GainNode` only. There are no `<audio>` elements and no Media Session.
- The `AudioContext` is created inside the Start tap.
- `navigator.audioSession.type = 'ambient'` is set before the context is created and before every `resume()`. That is what lets iOS mix the beeps with other apps' music.

**State and persistence.** Only the alert settings (`gymtimer.v1.settings`) and the last-used config per mode (`gymtimer.v1.config.<mode>`) are stored. Both are validated and clamped on load. A running workout is never persisted, so a refresh returns to the config screen.

Decisions not covered by the spec are listed in [`DECISIONS.md`](./DECISIONS.md).

## Known browser limitations

- **Locking the phone or leaving the browser.** iOS and Android may suspend JavaScript and audio, so beeps can't play while suspended. On return, the clock shows the correct phase (time is wall-clock based) and missed beeps are skipped on purpose. Keep the screen open during a workout; the app holds a screen wake lock for this.
- **iPhone silent switch.** The `ambient` audio session that lets beeps mix with music also obeys the ring/silent switch. With silent mode on, iOS may mute the beeps; the screen flashes are the fallback. Check this on your device (TESTING.md item 4).
- **`navigator.audioSession` exists only in Safari 16.4+.** Other browsers ignore it. Whether their Web Audio output mixes with another app's music, rather than taking audio focus or ducking, depends on the browser, OS and device. It is unverified until tested.
- **Screen Wake Lock** needs a secure context and a visible page: Safari 16.4+, Chromium 84+ and recent Firefox. Where unsupported or denied (e.g. by some battery-saver modes), the app carries on and the screen may sleep on the system timeout.
- **Background tabs.** Browsers throttle timers in hidden tabs, so beeps from a hidden desktop tab can be late or skipped. The displayed time stays correct.
- **Bluetooth audio** adds the headset's own latency to every beep.
- **Audio needs a tap.** Beeps can only start after the Start tap. If iOS interrupts audio (a call or Siri), tapping Pause/Resume gives the app a gesture to resume the audio context.
- **Storage.** With storage disabled (some private modes), the app works but doesn't remember settings or configs.
- **Online only.** There's no service worker or offline mode; the first load needs a connection.

## Licence notes

The clock face uses **Barlow Condensed** Bold (latin subset), © The Barlow Project Authors, under the SIL Open Font License 1.1. See [`src/assets/fonts/OFL.txt`](./src/assets/fonts/OFL.txt).
