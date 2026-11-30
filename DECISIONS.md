# Decisions

Each line is a decision that SPEC.md doesn't settle, with the reason for it.

## Tooling

- **TypeScript pinned to 6.0.3, not 7.x.** typescript-eslint 8.74 (required for `recommended-type-checked`) supports TypeScript `<6.1` only.
- **`@typescript-eslint/no-unnecessary-type-assertion` is off for `src/audio/**` only.** TS 6's DOM lib already includes `'interrupted'` in `AudioContextState`, which makes the verbatim module's cast redundant, and Appendix A must not be edited.
- **Prettier ignores `src/audio/`, and `tests/audioVerbatim.test.ts` asserts the two files are byte-identical to SPEC Appendix A.** This guarantees the verified module is never reformatted or edited by accident.
- **`lint` runs `eslint . && prettier --check .`.** The spec lists ESLint and Prettier but no script for formatting checks.
- **Coverage is enabled in the Vitest config, with a 90% line threshold scoped to `engine/` and `modes/`.** This keeps `test` exactly `vitest run` while still enforcing the target.
- **Extra scripts `verify:dist` and `verify` (check + build + verify:dist).** They automate the SPEC §12 size, sub-path and grep checks.
- **ESLint enforces the layering rule and the forbidden APIs** (`no-restricted-imports`/`-globals`/`-syntax`: no `vibrate`, `mediaSession`, `<audio>`/`<video>`, `new Audio`, `window.alert/confirm/prompt`). Violations fail `npm run check`, not just a later grep.
- **Extra tests beyond SPEC §10:** `clock`, `audioVerbatim`, `alertOutput`, `wakeLock` (including visibility) and `runningModel`. They cover the output mapping table, the wake-lock lifecycle and the per-mode display.

## Engine

- **`SystemClock` stays in `engine/clock.ts` as the single sanctioned `Date.now()` read.** §4 places it there, while the layering rule bans `Date` in `engine/`. ESLint allows `Date` in that file only.
- **Countdown points must fall strictly inside their segment (`start < point < end`).** A 3 s segment gets no "3" beep landing on the same instant as the previous segment's transition beep.
- **Staleness is measured against the real, unclamped offset.** Then a completion that happened during suspension is skipped silently (SPEC §10), rather than looking fresh against an offset clamped to the timeline end.
- **`tick` marks `completionFired` whenever the status becomes `completed`, whether the alert fired or was stale.** The alert can then never fire later.
- **Commands work out the phase from the clock offset, not from the last ticked status.** For example, a pause 50 ms after get-ready ends records `pausedFrom: 'running'`.
- **`pause` once the timeline has already ended (before the tick notices) is a no-op.** The next tick completes the workout and fires `complete`.
- **The UI reconciles with a tick before every command.** Commands then act on the state the screen shows, which can be up to one tick ahead. Without this, a +1 tap right after get-ready was rejected.
- **LAP is valid only while running.** A lap of frozen time while paused is meaningless.
- **FINISH is valid once the workout has begun (running, or paused after get-ready).** Finishing during get-ready would record 00:00.0.
- **`adjustRounds` is refused during get-ready, including when paused during get-ready.** The workout hasn't begun, so there's nothing to count yet.
- **Finishing the stopwatch produces no alert.** §5.7 defines no alert point for the open-ended segment, and the user just tapped Finish.
- **While idle, `view` previews the first workout segment** (e.g. 12:00 for AMRAP, `ROUND 1 / 10` for EMOM) with `phase: null`. The reset screen then shows what the clock will show once it starts.
- **Hours rollover (`h:mm:ss`) applies to every clock and config value, not just the stopwatch.** This keeps formatting consistent, so a 90 min AMRAP cap shows as `1:30:00`.

## UI and behaviour

- **After Reset, the running screen stays in `idle` showing READY and a START button (config kept); ✕ returns to the config screen.** "Reset keeps the config" reads as "ready to go again".
- **The browser Back button or gesture during an active workout opens the same in-page "End workout?" dialog.** A history entry is pushed on Start and re-pushed on "Keep going", a user gesture, so browsers honour it. This covers "Leaving … during an active workout".
- **No `beforeunload` prompt.** §7 says a page refresh returns to the config screen, and that prompt would be a native dialog.
- **`await beeper.unlock()` is raced against a 1 s timeout before the engine starts.** iOS can leave `resume()` pending after an interruption, and Start must never hang. The module's mechanism and unlock order are untouched; it is called synchronously inside the Start click, before the wake-lock request.
- **`beeper.ensureRunning()` is also called on Pause/Resume taps**, in addition to before every beep and on visible. A tap is a user gesture, so it's the best chance to recover an interrupted context.
- **The countdown flash fires whenever Screen flash is on, even with Countdown beeps off.** In the §5.7 table, the "countdown beeps" condition is written in the Beep column only.
- **Flashes are skipped while the page is hidden.** Nobody can see them, and it avoids piling up overlay elements.
- **LAP fires on `pointerdown`, the press moment, for lap accuracy. START and PAUSE use `click`,** because on touch screens only a release (click) grants the user activation that audio unlock and resume need.
- **On the running screen, Space always means pause/resume, even when a button has focus.** Enter activates focused buttons, and holding Enter works for hold-to-reset.
- **Completed screens:**
  - Stopwatch: final `mm:ss.t`, the lap count and the full lap list.
  - AMRAP: the round count as the big number, plus `ROUNDS` and `CAP mm:ss`. +1/−1 stay available to fix a miscount, as §5.5 requires.
  - EMOM and Intervals: total time plus rounds (and sets when there are more than 1).
- **The default tab on load is Stopwatch (first in spec order).** The last-selected mode isn't persisted, because §9.2 says "Nothing else is persisted".
- **The Intervals total (excluding get-ready) sits at the top of its panel,** so it stays visible while editing, above the sticky Start bar.
- **Config values display as `m:ss` (e.g. `0:20`), and get-ready 0 shows as "Off".** This matches the spec's "0 = off".
- **In the settings sheet, Volume and Countdown beeps are disabled while Beeps is off.** They have no effect then.
- **EMOM labels are trimmed and capped at 20 characters; empty labels are dropped, and at most 10 are kept.** This happens on Start, on save and on load. The input also has `maxlength=20`.
- **Long digit strings scale down to fit the width:** `mm:ss.t` and `h:mm:ss` × 0.74, longer × 0.6 / 0.52.
- **In landscape, the phase label moves into the header row,** and the digits are capped by the height left over after each mode's info block. On phones in landscape, `min(30vw, 70dvh)` digits plus labels otherwise overflow. The spec value remains the upper bound and is what desktops get.
- **Under `prefers-reduced-motion`, the progress bar moves in whole-second steps instead of every frame.** Flashes stay, as §8.6 requires.
- **Font: Barlow Condensed 700, latin subset (OFL, licence in `src/assets/fonts/OFL.txt`).** It is declared as two families on the same file: `font-display: block` for the running clock and `swap` for the UI. The file is fetched once. The subset keeps the `tnum` feature.
- **Settings types, defaults and validation live in `modes/`.** That keeps them pure and unit-tested. `modes/fields.ts` is the single source of ranges and step grids, and stepping snaps off-grid stored values onto the grid.

## Noted, not built

- **A "test beep" button in the settings sheet.** It would help set the volume, but it isn't in the spec.
- **A live total duration on the EMOM and AMRAP config screens.** §6.4 asks for it on Intervals only.
- **A `.github/workflows` deploy file.** The README documents GitHub Pages deployment instead.
