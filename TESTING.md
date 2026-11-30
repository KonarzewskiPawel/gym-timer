# Testing

## 1. Automated (run by `npm run check`)

These are verified automatically, in Node and happy-dom, with a `FakeClock` and no real timers:

- **Schedule:** Tabata 4:00 (16 segments), final rest off (3:50), set-rest replacing the rest, no zero-length segments, EMOM label cycling, get-ready placement.
- **Engine:** status/phase lifecycle, pause/resume with no drift (100 cycles, exact ms), pause during get-ready, reset keeping the config, AMRAP counter ≥ 0, stopwatch laps/splits/finish, remaining time never negative, completion frozen, invalid commands returning the state unchanged.
- **Alerts:** exactly-once countdowns, transitions and completion; suspension skipping stale alerts; silent completion after suspension; straddling ticks; pause just before a point.
- **Format:** ceil for countdowns, floor for count-ups, hours rollover, no negative output.
- **Validation and storage:** clamping, corrupt JSON, storage missing or throwing.
- **Platform and display:** the alert output mapping (beep/flash per setting), the wake-lock lifecycle, and the per-mode running-screen display model.
- **Audio module:** `src/audio/*` is byte-identical to SPEC Appendix A.

`npm run verify` also builds and checks the following:

- The initial JS is under 50 KB gzipped.
- Asset URLs are relative, so `dist/` works from a sub-path.
- No `vibrate`, `<audio`/`<video`, `mediaSession`, `new Audio(`, or `window.alert/confirm/prompt` appears in `dist/` or in the source code (comments excluded).

**None of the above proves R1 (music keeps playing).** Automated tests and desktop emulation can't observe another app's audio focus, ducking, the iOS silent switch, wake lock on a real screen, or OS-level suspension.

## 2. Manual real-device checklist (SPEC §11): required before "done"

**Baseline:** an iPhone 17 with iOS Safari and music from Spotify passed the original audio spike (no pause or duck, beeps audible). **Re-verify it with this final build.**

Status values: `NOT VERIFIED` / `PASS` / `FAIL` (add notes). The building agent had no access to real devices, so **every device item is NOT VERIFIED**.

| #   | Check                                                                                                                                                                   | iPhone (iOS Safari) | Android (Chrome) | Desktop browser |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------------- | --------------- |
| 1   | With music playing in another app, open the app and tap **Start** → the music does not pause, duck or skip.                                                             | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 2   | During **EMOM 10 × 60 s** → countdown and transition beeps are audible over the music, the screen flashes at each minute, and the music is unaffected after every beep. | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 3   | **Bluetooth headphones** and the **phone speaker** both behave as in 1–2.                                                                                               | NOT VERIFIED        | NOT VERIFIED     | n/a             |
| 4   | iPhone **silent switch on** → document what happens (in ambient mode iOS may mute the beeps; flashes are then the fallback). Observed: _____                            | NOT VERIFIED        | n/a              | n/a             |
| 5   | A **20+ minute** workout with the screen on → the screen never sleeps, and the timing matches a reference stopwatch to within **±1 s**.                                 | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 6   | Switch to the music app for **30 s** and back → the correct phase is shown, there is no burst of missed beeps, and the beeps resume.                                    | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 7   | **Lock the phone for 30 s** and unlock → same as 6 (time keeps counting in real time).                                                                                  | NOT VERIFIED        | NOT VERIFIED     | n/a             |
| 8   | **Pause / resume / hold-to-reset / exit confirmation** (✕ and the browser Back button) all behave as in SPEC §7.                                                        | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 9   | **Readability:** the digits and phase are readable from **2–3 m** in a bright gym.                                                                                      | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 10  | **Portrait and landscape:** notch and safe areas respected, no accidental scrolling on the running screen.                                                              | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |

### Suggested procedure

1. Run `npm run build` and deploy `dist/` to an HTTPS host. Wake Lock and `navigator.audioSession` need a secure context; `localhost` also counts as one on desktop.
2. Start music in Spotify or Apple Music at a normal volume, then open the app in the browser (not as a home-screen web app).
3. Run each check, then fill in the table with the date, device model, OS and browser version.
4. For check 5, start a phone stopwatch at the same moment as the app's Start and compare at the end. Get-ready time doesn't count toward the workout.

## 3. What the building agent checked in desktop Chrome (headless), and what that doesn't prove

These were automated runs against the production build in desktop headless Chrome, with mobile viewport emulation and a skewed `Date.now()` to jump time. They catch layout and logic regressions only. **They are not device verification.**

- All four modes run end to end. Jumping time forward lands in the correct round with no burst of alerts. Pause freezes the digits. Completion shows the results.
- No layout overflow or overlap at 390×844, 375×667 and 844×390. The 844×340 run stood in for landscape Safari with its address bar showing. 1440×900 desktop was also checked.
- ✕ and Back show the in-page "End workout?" dialog only while a workout is active. "Keep going" resumes. Hold-to-reset cancels if released early and resets after 1 s.
- Settings and the last-used config persist to `localStorage`.
- The app works when served from a nested sub-path.
- **Audio call order, with a stubbed `navigator.audioSession` and an instrumented `AudioContext`:**
  - Nothing touches audio before Start.
  - On Start, the ambient session is set, _then_ the context is created, _then_ ambient is set again before `ensureRunning`.
  - Every beep is preceded by an ambient re-assertion.
  - A jump past the workout's end completes silently.
  - No `<audio>`/`<video>` elements exist, and Media Session metadata is never set.

Desktop Chrome has no `navigator.audioSession`, no other app holding audio focus, no silent switch, no real screen sleep and no OS-level app suspension. Every item in section 2 is still open.
