# Gym Timer — Product & Technical Specification

Version 1.0 · Status: ready to build

A free, minimal, browser-based workout timer for CrossFit. It runs on any device with a modern browser and **never interrupts music** playing from another app.

---

## 1. Goal and scope

### 1.1 Problem
Existing timer apps are either paid or interfere with music playback (pausing or ducking Spotify/Apple Music when they beep). The user needs a timer they can configure in seconds, read from across the gym, and run alongside their music.

### 1.2 Users and context
- One user (an athlete) per device. The phone is propped up or lying on the floor 1–3 m away during the workout.
- Hands are sweaty or chalky, and the athlete is breathing hard, so they can only glance at the screen and tap it.
- Music plays from another app (e.g. Spotify) through phone speakers, wired headphones or Bluetooth.

### 1.3 In scope (v1)
Four modes: **Stopwatch (with laps)**, **EMOM**, **AMRAP**, **Tabata / Custom intervals**. There are customizable alerts (beeps and screen flash), a big gym-clock UI, and local persistence of settings and of the last-used config for each mode.

### 1.4 Out of scope (do not build)
- Vibration or haptics **in any form** (it drains the battery, adds no benefit and annoys users).
- Accounts, a backend, analytics, tracking or cookies.
- Workout history or logs, a saved-workout library or named presets (beyond the built-in Tabata preset).
- PWA install, service worker or offline mode. An internet connection is assumed.
- Voice callouts, music playback controls and integration with music apps.
- Persisting a running workout across page refresh.

---

## 2. Non-negotiable requirements

### R1 — Music must keep playing (critical)
- Beeps are synthesized with the **Web Audio API** (`OscillatorNode` + `GainNode`) only.
- Never use `<audio>`/`<video>` elements, `HTMLMediaElement`, the Media Session API, or anything else that claims audio focus.
- **Ordering is mandatory:** set `navigator.audioSession.type = 'ambient'` (where the API exists) **before** the `AudioContext` is created and **before every** `resume()`.
- Create the `AudioContext` lazily, inside a user gesture (the Start button). Play one silent 1-sample buffer inside that same gesture (iOS unlock).
- **Reuse the verified audio module in Appendix A as-is.** It was tested on a real **iPhone 17** with music playing: the music did not pause or duck, and the beeps were audible over it. Do not change its unlock order or swap its mechanism.
- Automated tests can't prove this requirement. **Never claim music compatibility based on automated tests.** It is verified only by the manual device checklist in §11.

### R2 — Correct timing
- Workout time is derived from **timestamps** read from an injected `Clock`. Never derive it from counting ticks or intervals.
- The UI rendering frequency must **never** determine elapsed workout time.
- The app must handle throttled tabs, a backgrounded browser and device sleep. On return it reconciles to the correct current phase and **skips outdated alerts** (missed beeps are never replayed).

### R3 — Screen stays awake
- Use the Screen Wake Lock API while a workout is active. Fail silently if it's unsupported.

### R4 — Gym-clock UI
- The running screen feels like a dedicated gym clock, not a website (see §8).

### R5 — Minimal
- Configure and go. A static frontend only, deployable to any static host.

---

## 3. Tech stack

| Concern | Decision |
|---|---|
| Language | **TypeScript**, `strict: true`, `noUncheckedIndexedAccess: true`, no `any` (explicit or implicit) |
| Build | Vite, static output, `base: './'` so it works under any sub-path (GitHub Pages) |
| UI | Vanilla TypeScript and DOM, **no UI framework** (the UI is a handful of screens) |
| Styling | Plain CSS with custom properties, no CSS framework |
| Tests | Vitest (engine runs in Node with no DOM, and the platform tests use `happy-dom` where needed) |
| Lint/format | ESLint (typescript-eslint, recommended-type-checked) + Prettier |
| Runtime deps | **None** (font files excepted) |

npm scripts: `dev`, `build`, `preview`, `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `lint`, `check` (typecheck + lint + test).

Target browsers: iOS Safari 16.4+, Android Chrome (last 2 versions), and desktop Chrome, Safari, Firefox and Edge (last 2 versions).

---

## 4. Architecture

```
src/
  audio/
    audioSession.ts      # Appendix A, verbatim
    beeper.ts            # Appendix A, verbatim
  engine/
    clock.ts             # Clock interface, SystemClock, FakeClock (tests)
    types.ts             # TimerStatus, TimerPhase, ModeConfig, Segment, Alert, TimerView
    schedule.ts          # buildSchedule(config): Segment[]  (pure)
    engine.ts            # pure reducer-style engine (commands + tick + view)
    alerts.ts            # alert point generation + staleness filtering (pure)
    format.ts            # time formatting helpers (pure)
  modes/
    defaults.ts          # default config per mode, Tabata preset
    validate.ts          # clamp/validate configs (also used on load from storage)
  platform/
    wakeLock.ts          # acquire/release/re-acquire on visibility
    visibility.ts        # visibilitychange wiring
    storage.ts           # versioned localStorage read/write, try/catch, validation
    alertOutput.ts       # maps engine Alerts -> beeper + flash, respecting settings
  ui/
    app.ts               # screen routing: config <-> running
    configScreen.ts      # mode tabs + per-mode form + Start
    runningScreen.ts     # gym clock view + controls
    settingsSheet.ts     # alert settings
    confirmDialog.ts     # in-page dialog (never window.confirm/alert)
    stepper.ts           # big +/- numeric control
    holdButton.ts        # hold-to-confirm button (Reset)
    styles.css
  main.ts
tests/
  schedule.test.ts
  engine.test.ts
  alerts.test.ts
  format.test.ts
  validate.test.ts
  storage.test.ts
```

**Layering rule:** `engine/` and `modes/` must not import from `ui/`, `platform/` or `audio/`, and must not touch `window`, `document` or `Date` directly. All time comes from the `Clock` passed in, so the engine is deterministic and fully unit-testable.

---

## 5. Timer engine

### 5.1 Clock

```ts
export interface Clock {
  /** Milliseconds. Must never decrease between calls. */
  now(): number;
}
```

- `SystemClock` is based on **`Date.now()`**, not `performance.now()`. On iOS Safari (and some other browsers), `performance.now()` does not advance while the device sleeps, which would make the workout appear to pause during screen lock. `Date.now()` keeps real time.
- `SystemClock` adds a **monotonic guard**: if `Date.now()` returns less than the last value returned (a wall-clock adjustment), it returns the last value instead.
- `FakeClock` (tests) has `set(ms)` and `advance(ms)`.

### 5.2 Types

```ts
export type TimerStatus = 'idle' | 'preparing' | 'running' | 'paused' | 'completed';
export type TimerPhase  = 'get-ready' | 'work' | 'rest' | 'set-rest';
export type ModeId      = 'stopwatch' | 'emom' | 'amrap' | 'intervals';

export type ModeConfig =
  | { mode: 'stopwatch'; getReadySec: number }
  | { mode: 'emom'; getReadySec: number; intervalSec: number; rounds: number;
      display: 'countdown' | 'countup'; labels: string[] }
  | { mode: 'amrap'; getReadySec: number; capSec: number }
  | { mode: 'intervals'; getReadySec: number; workSec: number; restSec: number;
      rounds: number; sets: number; setRestSec: number; finalRest: boolean };

export interface Segment {
  phase: TimerPhase;
  /** Offset from timeline start (timeline includes get-ready). */
  startMs: number;
  /** null = open-ended (stopwatch work segment). */
  durationMs: number | null;
  round?: number; totalRounds?: number;
  set?: number;   totalSets?: number;
  label?: string;
}

export type Alert =
  | { kind: 'countdown'; secondsLeft: 3 | 2 | 1; phase: TimerPhase }
  | { kind: 'transition'; to: TimerPhase }
  | { kind: 'complete' };
```

### 5.3 Status vs phase

**Status** is the lifecycle and **phase** is where the timeline is. They are independent fields.

| Status | Meaning | Phase |
|---|---|---|
| `idle` | Configured, not started | none |
| `preparing` | Inside the get-ready segment | `get-ready` |
| `running` | Inside a workout segment | `work` / `rest` / `set-rest` |
| `paused` | Frozen; remembers `pausedFrom: 'preparing' \| 'running'` | frozen phase |
| `completed` | Timeline finished (or stopwatch finished) | last phase, frozen |

Transitions:
```
idle --start--> preparing (if getReadySec > 0) | running (if 0)
preparing --timeline passes get-ready--> running
preparing|running --pause--> paused
paused --resume--> pausedFrom
running --timeline end | stopwatch finish--> completed
any --reset--> idle   (config preserved)
```

### 5.4 Timeline model

- The engine state stores `anchorMs` (the clock time at which timeline offset 0 occurred) and, when paused, `pausedOffsetMs`.
- `offset(now) = status === 'paused' ? pausedOffsetMs : now - anchorMs`.
- **Pause:** `pausedOffsetMs = now - anchorMs`.
- **Resume:** `anchorMs = now - pausedOffsetMs`. The timer continues from exactly where it paused, with no drift.
- **Workout elapsed time** = `max(0, offset - getReadyMs)`. Get-ready **never** counts toward workout duration.
- `view(state, now)` is a pure function that returns everything the UI renders:

```ts
interface TimerView {
  status: TimerStatus;
  phase: TimerPhase | null;
  segmentIndex: number;
  remainingMs: number | null;     // clamped >= 0; null for open-ended
  segmentElapsedMs: number;
  workoutElapsedMs: number;       // excludes get-ready
  workoutTotalMs: number | null;  // null for stopwatch
  round?: number; totalRounds?: number; set?: number; totalSets?: number; label?: string;
  laps: Lap[];                    // stopwatch
  amrapRounds: number;            // AMRAP
}
```

### 5.5 Commands (pure functions returning new state)

`start(state, now)`, `pause(state, now)`, `resume(state, now)`, `reset(state)`, `lap(state, now)`, `finish(state, now)` (stopwatch only), `adjustRounds(state, delta)` (AMRAP), `skipNext(state, now)` and `skipPrev(state, now)` (EMOM and Intervals), and `tick(state, now): { state, alerts: Alert[] }`. `skipNext` and `skipPrev` also return `{ state, alerts }`.

Rules:
- `pause` is valid in `preparing` and `running`. `resume` is valid only in `paused`. Invalid commands return the state unchanged (they don't throw).
- `reset` clears laps, the round counter, the anchor, pause data and alert bookkeeping, and **preserves the config**.
- `adjustRounds` never takes the counter below **0**. It is allowed in `running`, `paused` and `completed` (to correct a miscount before reading the result).
- When the offset reaches the end of the timeline, `tick` sets the status to `completed` and freezes the view at the final values (`remainingMs = 0`).

**Round navigation (`skipNext` / `skipPrev`, EMOM and Intervals only):**
- A **round** starts at its `work` segment. A `rest` belongs to the round before it, and a `set-rest` belongs to the last round of the set it follows. Rounds are counted across the whole workout, so navigation crosses set boundaries. The current round is worked out from the clock offset, like every other command.
- The target of a jump is always the **start of a work segment**, with the full interval time remaining.
- `skipNext`: from get-ready → round 1. From round N (its work or its rest) → round N+1. From the last round (its work, or the final rest if enabled) → `completed`. From a set-rest → round 1 of the next set, so the set-rest is skipped.
- `skipPrev`: from round N > 1 → round N−1. From round 1 → round 1 restarts. During get-ready → no change. From a set-rest → the round before the set's last round (the same rule as a rest).
- Valid in `preparing`, `running` and `paused`. Anything else (another mode, `idle`, `completed`, or a timeline that has already ended before the tick notices) returns the state unchanged with no alerts.
- A jump changes only the timeline position:
  - running: `anchorMs = now − target`
  - paused: `pausedOffsetMs = target`, and the timer **stays paused** (`pausedFrom` becomes `running`)
  - preparing → Next: moves to round 1 and the status becomes `running`
- A jump sets `lastProcessedOffsetMs = target`. Countdown and transition alerts for the skipped part never fire. After a backward jump, the repeated round's alerts fire again at their normal offsets.
- A jump is **silent**: it emits no alert (no beep, no flash), whether running, paused or preparing. The boundary transition at the target doesn't fire either. A jump that completes the workout is silent too: it sets `completionFired` (so `complete` never fires later) and sets `endOffsetMs` to the timeline end. The screen itself changes at once, and the live region announces the new round.
- Workout elapsed time stays derived from the offset, so skipped time counts as passed and a rewound round counts again. The completed screen shows the planned total.
- Laps, AMRAP rounds and the config are not affected.

### 5.6 Schedule builder (`buildSchedule`)

- If `getReadySec > 0`, segment 0 is `get-ready`.
- Never emit zero-length segments (e.g. `restSec = 0` means no rest segments).
- **Stopwatch:** get-ready (optional) + one `work` segment with `durationMs: null`.
- **EMOM:** `rounds` × `work` segments of `intervalSec`. `label` = `labels[(round - 1) % labels.length]` when labels are present.
- **AMRAP:** one `work` segment of `capSec`.
- **Intervals / Tabata:** for each set `s` in 1..S and each round `r` in 1..R:
  1. `work` (workSec)
  2. then exactly one of:
     - if `r < R`: `rest` (restSec)
     - if `r == R` and `s < S`: `set-rest` (setRestSec). This **replaces** the normal rest; it is not added to it.
     - if `r == R` and `s == S` and `finalRest`: `rest` (restSec)
     - otherwise nothing.
- Standard Tabata (20/10 × 8, 1 set, finalRest = true) totals exactly **4:00**.

### 5.7 Alerts (`alerts.ts`)

**Alert points** are timeline offsets where an alert may fire. For every segment with a finite duration ending at offset `E`:
- `countdown` at `E-3000`, `E-2000`, `E-1000` (only those that fall inside the segment)
- at `E`: a `transition` (to the next segment's phase), or `complete` if it is the last segment.

The stopwatch work segment is open-ended, so it has no points (only its get-ready produces alerts).

**Firing rule** (in `tick`):
- The state keeps `lastProcessedOffsetMs`.
- On each tick, collect the points in `(lastProcessedOffsetMs, currentOffset]`, then set `lastProcessedOffsetMs = currentOffset`.
- Discard points older than **`STALE_MS = 1000`** (`currentOffset - point > STALE_MS`). This is how a suspended tab returns silently to the correct phase without replaying missed beeps.
- Emit at most one alert of each kind per tick (the latest one).
- `complete` fires **at most once** (`completionFired` flag). If completion happened while the tab was suspended and the point is stale, the screen shows the completed state silently.
- Pausing doesn't create or skip points, because the offset is frozen. Resuming continues from the same offset.
- A Prev/Next jump moves `lastProcessedOffsetMs` to the target (§5.5). The window is half-open, so the boundary point at the target never fires and the jump stays silent.
- On `reset`, all alert bookkeeping is cleared.

**Output mapping** (`platform/alertOutput.ts`, outside the engine):

| Alert | Beep (if beeps on) | Flash (if flash on) |
|---|---|---|
| `countdown` | `countdownBeep()` (880 Hz, 120 ms), only if *countdown beeps* is on | 150 ms flash in the current phase color at 35% opacity |
| `transition` | `transitionBeep()` (1320 Hz, 400 ms) | 300 ms full flash in the **new** phase's color |
| `complete` | `transitionBeep()` twice, 500 ms apart | 300 ms white flash, twice |

Before every beep call `beeper.ensureRunning()`, which re-asserts the ambient session and resumes the context.

### 5.8 Tick and render loop
- Run `tick()` on `setInterval` every **100 ms** while the status is `preparing` or `running`. Alert latency must stay ≤ ~150 ms on a visible tab.
- Render with `requestAnimationFrame`, using `view(state, clock.now())`. Rendering never mutates timing state.
- On `visibilitychange` → `visible`: run `tick()` immediately (stale alerts are dropped automatically), call `beeper.ensureRunning()`, and re-acquire the wake lock if a workout is active.

---

## 6. Modes — behaviour and defaults

All numeric inputs use a big **stepper** (− value +), with press-and-hold auto-repeat and the value clamped to the range.

| Field | Default | Range | Step |
|---|---|---|---|
| Get ready (all modes, incl. stopwatch) | 10 s | 0–60 s (0 = off) | 5 s |
| EMOM interval | 60 s | 10–600 s | 5 s (10 s above 60) |
| EMOM rounds | 10 | 1–99 | 1 |
| EMOM display | countdown | countdown / count-up | — |
| EMOM labels | empty | 0–10 labels, ≤ 20 chars each | — |
| AMRAP time cap | 12:00 | 1:00–90:00 | 30 s |
| Intervals work | 20 s | 5–600 s | 5 s |
| Intervals rest | 10 s | 0–600 s | 5 s |
| Intervals rounds | 8 | 1–50 | 1 |
| Intervals sets | 1 | 1–20 | 1 |
| Intervals rest between sets | 60 s | 0–600 s (shown only when sets > 1) | 15 s |
| Intervals final rest | on | on/off | — |

### 6.1 Stopwatch
- Counts up from 00:00.0 (shown as `mm:ss.t`, or `h:mm:ss.t` from 60 min).
- Has an optional get-ready countdown.
- **Lap** records `{ index, lapMs, splitMs }`. The list shows the newest lap first and scrolls inside its own region (the page never scrolls).
- **Finish** → `completed`, which shows the final time and all laps.

### 6.2 EMOM
- Each round counts down from the interval to **00:00** by default (`display: 'countdown'`). The *count-up* option shows 00:00 → interval instead.
- The next round starts automatically. The screen shows `ROUND X / Y` and the round's label when set.
- Countdown beeps sound at the end of each minute, and a transition beep at each boundary.
- **◀ PREV / NEXT ▶** restart the previous round, or skip to the next one, from the start of its interval (§5.5). Next on the last round ends the workout.

### 6.3 AMRAP
- Counts down from the cap to 00:00, then completes.
- A huge **+1 ROUND** button (the largest control on screen) and a small **−1** button. The counter is shown prominently and never goes below 0.
- The completed screen shows the final round count and the cap.

### 6.4 Tabata / Custom intervals
- A one-tap **Tabata** preset fills in 20 / 10 / 8 rounds / 1 set / final rest on. All fields stay editable afterwards.
- The screen shows the phase (WORK / REST / SET REST), the time remaining, `ROUND X / Y` and, when sets > 1, `SET A / B`.
- The config screen shows the computed **total duration** (excluding get-ready) live.
- **◀ PREV / NEXT ▶** move between rounds (§5.5). A round's rest goes with it. Navigation crosses sets, and Next from round R or its set-rest skips the set-rest.

---

## 7. Behaviour rules (authoritative)

| Scenario | Behaviour |
|---|---|
| Tabata final rest | Configurable. Default **on**, so standard Tabata is exactly 4:00 |
| Rest between sets | **Replaces** the normal rest after the last round of a set |
| EMOM display | Counts down to 00:00 by default. Configurable to count up. Default interval 1:00 |
| Get ready | Never counts toward workout duration or totals |
| Stopwatch | Optional get-ready countdown, same as the other modes |
| AMRAP round counter | Never negative |
| Countdown display | Never shows negative time (`remainingMs` clamped to ≥ 0) |
| Countdown rounding | Remaining time is shown as `ceil(remainingMs / 1000)` seconds, so it reads 00:01 until the boundary and 00:00 only at the end |
| Count-up rounding | `floor`, so the elapsed time never runs ahead |
| Pause | Freezes the phase and the remaining time exactly. Also works during get-ready |
| Resume | Continues from exactly where it paused |
| Reset | Clears laps, rounds and elapsed time. **Keeps the config**. Requires a 1 s hold (hold-to-confirm button with a visible fill) |
| Leaving or switching mode during an active workout (`preparing` / `running` / `paused`) | In-page confirmation dialog: "End workout?" (End / Keep going). Never `window.confirm` |
| Workout finished | Results stay visible until the user resets or exits |
| Page refresh | Always returns to the config screen. The running state is not persisted |
| Returning from a suspended or backgrounded tab | Jumps to the correct current phase. Missed beeps are not replayed |
| Completion alert | Fires at most once (silently skipped if it is stale) |
| Wake lock | Acquired on start. Held while `preparing` / `running` / `paused`. Re-acquired on visible. **Released on completion, reset and exit** |
| Prev / Next (EMOM, Intervals only) | Each jump lands on the start of a round's work segment with the full time left |
| Prev in round N > 1 (work or its rest) | Restarts round N−1 |
| Prev in round 1 | Restarts round 1 |
| Prev during get-ready | Disabled (visible, dimmed). No change |
| Next in round N (work or its rest) | Starts round N+1 |
| Next during get-ready | Skips get-ready and starts round 1 |
| Next on the last round (work, or the final rest) | Ends the workout: the completed screen, silently (no completion alert) |
| Prev / Next from a set-rest after set A | Prev: the round before set A's last round (the rest rule). Next: round 1 of set A+1, skipping the set-rest |
| Prev / Next while paused | Moves to the target and **stays paused** there, except Next on the last round, which completes |
| Prev / Next when idle or completed | Hidden |
| Alerts around a jump | None: a jump never beeps or flashes. No countdowns or transitions from skipped time. A repeated round's countdowns and boundary beep again as it plays |
| Repeat taps | Ignored for 300 ms after a jump, so a fast double tap skips one round |

---

## 8. Visual design

### 8.1 Direction (from the product owner, verbatim intent)
- Industrial, athletic, minimalist aesthetic inspired by professional CrossFit gym clocks.
- OLED-friendly near-black background.
- Oversized, bold, tabular numerals as the dominant visual element.
- **Green** for work, **amber** for rest, **blue** for preparation.
- No gradients, decorative illustrations, unnecessary cards or excessive animations.
- Hide nonessential navigation and configuration controls during workouts.
- The running screen should feel like a dedicated gym clock, not a typical website.
- Prevent accidental scrolling during workouts, and account for mobile safe areas and dynamic viewport height.

### 8.2 Tokens

```css
--bg: #050505;        /* near-black, OLED friendly */
--surface: #111111;   /* config controls only */
--line: #262626;
--text: #F2F2F2;
--muted: #8A8A8A;
--work: #22C55E;      /* green */
--rest: #F5A623;      /* amber (rest and set-rest) */
--prep: #3B82F6;      /* blue (get-ready) */
--danger: #EF4444;    /* reset/end */
```
Contrast must be at least WCAG AA (4.5:1) for all text against `--bg`.

### 8.3 Typography
- Digits: a bold, condensed typeface with tabular figures, self-hosted (e.g. *Barlow Condensed* 700 or *Oswald* 700, OFL-licensed, `woff2`, `font-display: block` on the running screen). Always set `font-variant-numeric: tabular-nums`. The fallback is the system UI font stack with tabular-nums.
- Labels: uppercase, letter-spaced, bold, `--muted` or phase color.

### 8.4 Running screen layout (portrait)
```
┌──────────────────────────────┐  ← safe-area-inset-top
│ ✕ (exit, small)     EMOM     │
│ ███ phase progress bar ███   │  (phase color, 6px)
│                              │
│            WORK              │  (phase label, phase color)
│                              │
│          00:42               │  (digits ≈ 70–80% of width)
│                              │
│        ROUND 3 / 10          │
│         Deadlifts            │  (EMOM label, if any)
│                              │
│ [◀ PREV] [ PAUSE ] [NEXT ▶]  │  (mode controls; ≥ 64px tall)
│ [     HOLD TO RESET      ]   │
└──────────────────────────────┘  ← safe-area-inset-bottom
```
- The background stays `--bg`. The phase color is applied to the digits, the phase label and the progress bar. Flashes are a full-screen overlay (`position: fixed; inset: 0; pointer-events: none`).
- Digit size: `font-size: min(38vw, 48dvh)` in portrait. In landscape, the digits take the left ~70% and the controls stack on the right, with `font-size: min(30vw, 70dvh)`.
- When **paused**, the digits keep the phase color at 50% opacity and a `PAUSED` label replaces the phase label.
- **Completed:** a `DONE` label in white plus the mode's results (final time and laps, AMRAP rounds, or total time and rounds).
- Mode controls:
  - Stopwatch: **LAP** (large), **PAUSE/RESUME**, **FINISH**, hold-to-reset.
  - AMRAP: **+1 ROUND** (largest), **−1** (small), **PAUSE/RESUME**, hold-to-reset.
  - EMOM / Intervals: **◀ PREV**, **PAUSE/RESUME** (large) and **NEXT ▶** in one row, with hold-to-reset below. In landscape they stack: PAUSE, then PREV | NEXT, then reset. PREV and NEXT have `aria-label` "Previous round" / "Next round". They are hidden when idle or completed, and PREV is disabled (dimmed) during get-ready. After a jump, the screen shows the new round, its label, its phase color and the full interval time at once.
- Tap targets are at least **64 px** on the running screen and at least **56 px** elsewhere, with ≥ 12 px gaps between adjacent targets.

### 8.5 Viewport and scroll
- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.
- Pad with `env(safe-area-inset-*)`, and use `100dvh` (falling back to `100vh`).
- Running screen: `overflow: hidden`, `overscroll-behavior: none`, `touch-action: manipulation` on controls, `user-select: none`, and a `touchmove` preventDefault everywhere except the lap list. Double-tap zoom is disabled on controls.
- The config screen may scroll normally.

### 8.6 Motion
- Only these: the flash overlay (opacity), the hold-to-reset fill, and the progress bar width. No other transitions. Respect `prefers-reduced-motion` for the progress bar (flashes stay, since they are functional alerts and the user can turn them off).

### 8.7 Accessibility
- Semantic `<button>`s with visible focus rings (keyboard users on desktop).
- An `aria-live="polite"` region announces **phase changes, Prev/Next jumps and completion only**, never every second. A jump announces the new round, e.g. "Round 4 of 10" (plus the set when sets > 1 and the EMOM label), even while paused.
- Desktop keyboard: `Space` = pause/resume, `L` = lap, `+`/`-` = AMRAP rounds, `←` / `→` = Prev / Next round (key auto-repeat ignored).

---

## 9. Settings and persistence

### 9.1 Alert settings (a settings sheet reached from the config screen; hidden during workouts)
| Setting | Default |
|---|---|
| Beeps | on |
| Volume | 60% (slider, 0–100) |
| Countdown beeps (last 3 s) | on |
| Screen flash | on |

There are no other settings. In particular there is **no vibration option**.

### 9.2 Storage
- `localStorage` keys: `gymtimer.v1.settings` and `gymtimer.v1.config.<mode>` (the last-used config per mode, saved on Start).
- Every read and write is wrapped in try/catch. Values are validated and clamped on load, and anything invalid falls back to defaults. The app must work fully with storage unavailable.
- Nothing else is persisted.

### 9.3 Hints
- The config screen shows a single line: *"Keep this screen open during your workout."* This is the honest limitation: if the user locks the phone manually, the browser may suspend JS and audio.

---

## 10. Testing requirements (automated)

All engine tests use `FakeClock`, with no real timers and no DOM.

**schedule.test.ts**
- Standard Tabata totals 240 000 ms with 16 segments (8 work + 8 rest).
- Tabata with `finalRest: false` → 230 000 ms, and the last segment is work.
- 2 sets × 3 rounds, setRest 60: the set-rest replaces the rest after round 3 of set 1, and there's no set-rest after the final set.
- `restSec: 0` → no rest segments. `setRestSec: 0` → no set-rest segment.
- `getReadySec: 0` → no get-ready segment. Otherwise it is segment 0.
- EMOM labels cycle (3 labels, 7 rounds).
- No segment has `durationMs === 0`.

**engine.test.ts**
- Start with a get-ready of 10 s: `preparing` until 10 000 ms, then `running`, with `workoutElapsedMs` 0 at the boundary.
- Pause during get-ready, advance 60 s, resume: the remaining get-ready is unchanged.
- Pause mid-work, advance 5 min, resume: the phase, round and remaining time are identical to the moment of pausing.
- Repeated pause/resume cycles (100×) produce no drift (exact ms).
- Reset preserves the config and clears laps, rounds and timing.
- The AMRAP counter can't go below 0. `adjustRounds` works in completed.
- The stopwatch lap and split values are correct. Finish → completed with the final time frozen.
- The countdown `remainingMs` is never negative, including at and after the end.
- A tick far past the end → `completed` with the final values frozen.
- Invalid commands (e.g. `resume` while running) return the state unchanged.

**alerts.test.ts**
- EMOM 3 × 60 s ticked every 100 ms → 3 countdowns + 1 transition per boundary (2 transitions) + 1 complete, each exactly once.
- Simulated suspension: tick at 10 s, then jump to 95 s in EMOM 60 s. There's no countdown or transition from the 57–60 s window, the view shows round 2 correctly, and the next alerts fire normally.
- Completion during suspension → `completed` with no `complete` alert, and a later tick also emits none.
- Ticks of 400 ms that straddle a countdown point still fire it once.
- Countdown points don't exist inside segments shorter than 3 s, where they would cross into the previous segment.
- Pausing just before a countdown point and resuming fires the point once, at the right offset.

**navigation.test.ts** (Prev/Next, §5.5)
- EMOM 10 × 60 s: Next at 0:25 into round 3 → round 4 with 60 s left, and no countdowns from round 3 fire.
- Prev in round 3 → round 2 restarts at full time, and its countdowns fire again at the right offsets.
- Prev in round 1 → round 1 restarts. Prev during get-ready → no change. Next during get-ready → `running`, round 1, full time.
- Next on the last round → `completed` with no alert, and a later tick never emits `complete`.
- Intervals 2 sets × 3 rounds: Next from round 3 of set 1 (work or set-rest) → round 1 of set 2. Prev from round 1 of set 2 → round 3 of set 1.
- Next from a rest → the next round's work. Paused + Next → still paused at full time, and resume has no drift.
- Stopwatch and AMRAP: both commands return the state unchanged. Every jump is silent (no alert, including the boundary at the target), and no stale alerts follow.

**format.test.ts**: the ceil/floor rules, the hours rollover and no negative output.
**validate.test.ts / storage.test.ts**: clamping, corrupt JSON, and missing or throwing `localStorage`.

Coverage target: ≥ 90% lines for `engine/` and `modes/`.

---

## 11. Manual real-device verification (required before "done")

Automated tests do not verify R1. The building agent must produce `TESTING.md` with this checklist and mark every device item **NOT VERIFIED** until the product owner tests it on hardware.

**Baseline:** iPhone 17, iOS Safari, music from Spotify. The audio spike passed (no pause or duck, beeps audible). Re-verify with the final build.

For each device (iPhone Safari, Android Chrome, desktop browser):
1. With music playing in another app, open the app and tap Start → the music does not pause, duck or skip.
2. During EMOM 10 × 60 s → the countdown beeps and transition beeps are audible over the music, the screen flashes at each minute, and the music is unaffected after every beep.
3. Bluetooth headphones and phone speaker both behave as in 1–2.
4. iPhone silent switch on → document the observed behaviour (in ambient mode, iOS may mute the beeps, in which case flashes are the fallback).
5. A 20+ minute workout with the screen on → the screen never sleeps and the timing matches a reference stopwatch to within ±1 s.
6. Switch to the music app for 30 s and back → the correct phase is shown, there's no burst of missed beeps, and the beeps resume.
7. Lock the phone for 30 s and unlock → the same as 6 (time keeps counting in real time).
8. Pause / resume / hold-to-reset / exit confirmation all behave as in §7.
9. Readability: the digits and phase are readable from 2–3 m in a bright gym.
10. Portrait and landscape, with notch and safe areas respected and no accidental scrolling on the running screen.

---

## 12. Definition of done
- All four modes work end to end according to §5–§7.
- `npm run check` passes: `tsc` reports zero errors, ESLint is clean and Vitest is green, with coverage ≥ 90% on `engine/` and `modes/`.
- `npm run build` produces a static `dist/` that works from a sub-path.
- The initial JS bundle is under 50 KB gzipped (fonts excluded).
- No vibration, no `<audio>` elements and no Media Session usage anywhere (grep-verifiable).
- `README.md` covers running locally, building, deploying to Vercel, Netlify and GitHub Pages, the architecture overview and the known browser limitations.
- `TESTING.md` exists with the §11 checklist. The final report states plainly which items were verified automatically and which still require device testing.

---

## Appendix A — Verified audio module (reuse verbatim)

Tested on an iPhone 17 with music playing: the music did not pause or duck, and the beeps were audible over it.

### `src/audio/audioSession.ts`
```ts
/**
 * iOS Safari 16.4+ exposes `navigator.audioSession`. Setting its type to
 * 'ambient' makes Web Audio mix with other apps' audio (music keeps playing,
 * no ducking). It MUST be set before the AudioContext is created or resumed.
 *
 * Other browsers do not implement it; Web Audio already mixes there.
 */

export type AudioSessionType =
  | 'auto'
  | 'playback'
  | 'transient'
  | 'transient-solo'
  | 'ambient'
  | 'play-and-record';

export interface AudioSessionLike extends EventTarget {
  type: AudioSessionType;
  readonly state?: string;
}

export function getAudioSession(): AudioSessionLike | null {
  const nav = navigator as Navigator & { audioSession?: AudioSessionLike };
  return nav.audioSession ?? null;
}

export interface AmbientResult {
  supported: boolean;
  type: AudioSessionType | null;
  error?: string;
}

/** Idempotent. Call before creating/resuming the AudioContext, every time. */
export function setAmbientSession(): AmbientResult {
  const session = getAudioSession();
  if (!session) return { supported: false, type: null };
  try {
    if (session.type !== 'ambient') session.type = 'ambient';
    return { supported: true, type: session.type };
  } catch (e) {
    return {
      supported: true,
      type: session.type,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
```

### `src/audio/beeper.ts`
```ts
import { setAmbientSession } from './audioSession';

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

export interface BeepOptions {
  freq?: number;
  durationMs?: number;
  /** Seconds from now (AudioContext clock) for sample-accurate scheduling. */
  delaySec?: number;
}

/**
 * Short synthesized beeps via Web Audio. Never uses <audio>, MediaSession
 * or anything that claims audio focus, so other apps' music keeps playing.
 */
export class Beeper {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  volume = 0.6;
  onStateChange: ((state: string) => void) | null = null;

  get state(): string {
    return this.ctx ? this.ctx.state : 'not-created';
  }

  get sampleRate(): number | null {
    return this.ctx ? this.ctx.sampleRate : null;
  }

  /** Must be called from a user gesture (tap on Start). */
  async unlock(): Promise<string> {
    // 1. Ambient session FIRST, before the context exists or resumes.
    setAmbientSession();

    // 2. Create the context lazily, inside the gesture.
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
      if (!Ctor) throw new Error('Web Audio API not supported');
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      this.ctx.onstatechange = () => this.onStateChange?.(this.ctx?.state ?? 'closed');

      // iOS unlock: play one silent sample inside the gesture.
      const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start(0);
    }

    await this.ensureRunning();
    return this.ctx.state;
  }

  /** Re-assert ambient and resume if the OS suspended/interrupted the context. */
  async ensureRunning(): Promise<void> {
    if (!this.ctx) return;
    setAmbientSession();
    // 'interrupted' is an iOS-only state not in the TS union.
    const state = this.ctx.state as AudioContextState | 'interrupted';
    if (state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* needs a user gesture; caller can surface this */
      }
    }
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.master) this.master.gain.value = this.volume;
  }

  beep({ freq = 880, durationMs = 150, delaySec = 0 }: BeepOptions = {}): boolean {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || ctx.state !== 'running') return false;

    const t0 = ctx.currentTime + Math.max(0, delaySec) + 0.005;
    const dur = durationMs / 1000;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;

    // Short attack/release envelope avoids clicks.
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(1, t0 + 0.008);
    env.gain.setValueAtTime(1, t0 + Math.max(0.009, dur - 0.03));
    env.gain.linearRampToValueAtTime(0, t0 + dur);

    osc.connect(env);
    env.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
    };
    return true;
  }

  countdownBeep(): boolean {
    return this.beep({ freq: 880, durationMs: 120 });
  }

  transitionBeep(): boolean {
    return this.beep({ freq: 1320, durationMs: 400 });
  }
}
```

**Usage contract:**
- Call `await beeper.unlock()` synchronously from the Start button's click handler, before starting the engine.
- Call `beeper.ensureRunning()` before beeps and on `visibilitychange`.
- Volume comes from settings via `setVolume()`.
- For the double `complete` beep, use `beep({ freq: 1320, durationMs: 400, delaySec: 0.5 })` for the second beep.
