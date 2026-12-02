# Testing

## 1. Automated (run by `npm run check`)

These are verified automatically, in Node and happy-dom, with a `FakeClock` and no real timers:

- **Schedule:** Tabata 4:00 (16 segments), final rest off (3:50), set-rest replacing the rest, no zero-length segments, EMOM label cycling, get-ready placement.
- **Engine:** status/phase lifecycle, pause/resume with no drift (100 cycles, exact ms), pause during get-ready, reset keeping the config, AMRAP counter ≥ 0, stopwatch laps/splits/finish, remaining time never negative, completion frozen, invalid commands returning the state unchanged.
- **Alerts:** exactly-once countdowns, transitions and completion; suspension skipping stale alerts; silent completion after suspension; straddling ticks; pause just before a point.
- **Prev / Next navigation:**
  - Next skips the rest of a round with none of its countdowns firing.
  - Prev restarts the previous round, and its countdowns fire again.
  - Round 1 restarts itself. Get-ready: Prev does nothing and Next starts round 1.
  - Next on the last round (and on the final rest) completes the workout silently, and `complete` never fires later.
  - Crossing sets skips the set-rest.
  - Paused jumps stay paused, and resume has no drift.
  - Every jump is silent (no alert, not even the boundary transition at the target), and no stale alerts follow.
  - Stopwatch, AMRAP, idle and completed timers are unchanged.
- **Format:** ceil for countdowns, floor for count-ups, hours rollover, no negative output.
- **Validation and storage:** clamping, corrupt JSON, storage missing or throwing.
- **Platform and display:** the alert output mapping (beep/flash per setting), the wake-lock lifecycle, and the per-mode running-screen display model.
- **Running screen (happy-dom):**
  - PREV and NEXT flank PAUSE for EMOM and Intervals, and don't exist for Stopwatch and AMRAP.
  - PREV is disabled during get-ready (also when paused there). Both are hidden when idle or completed.
  - After a jump the screen shows the new round, its label, the work colour and the full time.
  - The jump announcement text is checked.
- **Audio module:** `src/audio/*` is byte-identical to SPEC Appendix A.

`npm run verify` also builds and checks the following:

- The initial JS is under 50 KB gzipped.
- Asset URLs are relative, so `dist/` works from a sub-path.
- No `vibrate`, `<audio`/`<video`, `mediaSession`, `new Audio(`, or `window.alert/confirm/prompt` appears in `dist/` or in the source code (comments excluded).

**None of the above proves R1 (music keeps playing).** Automated tests and desktop emulation can't observe another app's audio focus, ducking, the iOS silent switch, wake lock on a real screen, or OS-level suspension.

## 2. Manual real-device checklist (SPEC §11): required before "done"

**Baseline:** an iPhone 17 with iOS Safari and music from Spotify passed the original audio spike (no pause or duck, beeps audible). **Re-verify it with this final build.**

Status values: `NOT VERIFIED` / `PASS` / `FAIL` (add notes). The building agent had no access to real devices, so **every device item is NOT VERIFIED**.

| #   | Check                                                                                                                                                                                                                                                                            | iPhone (iOS Safari) | Android (Chrome) | Desktop browser |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------------- | --------------- |
| 1   | With music playing in another app, open the app and tap **Start** → the music does not pause, duck or skip.                                                                                                                                                                      | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 2   | During **EMOM 10 × 60 s** → countdown and transition beeps are audible over the music, the screen flashes at each minute, and the music is unaffected after every beep.                                                                                                          | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 3   | **Bluetooth headphones** and the **phone speaker** both behave as in 1–2.                                                                                                                                                                                                        | NOT VERIFIED        | NOT VERIFIED     | n/a             |
| 4   | iPhone **silent switch on** → document what happens (in ambient mode iOS may mute the beeps; flashes are then the fallback). Observed: _____                                                                                                                                     | NOT VERIFIED        | n/a              | n/a             |
| 5   | A **20+ minute** workout with the screen on → the screen never sleeps, and the timing matches a reference stopwatch to within **±1 s**.                                                                                                                                          | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 6   | Switch to the music app for **30 s** and back → the correct phase is shown, there is no burst of missed beeps, and the beeps resume.                                                                                                                                             | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 7   | **Lock the phone for 30 s** and unlock → same as 6 (time keeps counting in real time).                                                                                                                                                                                           | NOT VERIFIED        | NOT VERIFIED     | n/a             |
| 8   | **Pause / resume / hold-to-reset / exit confirmation** (✕ and the browser Back button) all behave as in SPEC §7.                                                                                                                                                                 | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 9   | **Readability:** the digits and phase are readable from **2–3 m** in a bright gym.                                                                                                                                                                                               | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 10  | **Portrait and landscape:** notch and safe areas respected, no accidental scrolling on the running screen.                                                                                                                                                                       | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 11  | **EMOM 10 × 60 s with music playing:** tap **NEXT ▶** mid-round → the next round starts at 01:00 with **no beep and no flash**; the music is unaffected; no countdown beeps from the skipped round, and the next minute's 3-2-1 and boundary beep sound normally over the music. | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 12  | With music playing, tap **◀ PREV** in round 3 → round 2 restarts at 01:00 with **no beep and no flash**, and its 3-2-1 countdown beeps sound again at :57–:59; the music is unaffected.                                                                                          | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 13  | **Fast double tap** on NEXT ▶ (sweaty or chalky finger) → only one round is skipped. A deliberate second tap after about ½ s skips again.                                                                                                                                        | NOT VERIFIED        | NOT VERIFIED     | n/a             |
| 14  | During **get-ready**: ◀ PREV is visible but dimmed and does nothing; NEXT ▶ starts round 1 at once.                                                                                                                                                                              | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 15  | **Paused**, then NEXT ▶ / ◀ PREV → still PAUSED, showing the new round at full time; RESUME continues from there and the next minute beeps on time.                                                                                                                              | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 16  | NEXT ▶ on the **last round** → DONE screen, **silently** (no completion beep or flash); the wake lock is released (the screen may sleep again).                                                                                                                                  | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 17  | **Intervals, 2 sets × 3 rounds:** NEXT ▶ from round 3 of set 1 (in work or set rest) → SET 2/2, ROUND 1/3 with no set rest; ◀ PREV from there → set 1, round 3.                                                                                                                  | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED    |
| 18  | PREV / PAUSE / NEXT and hold-to-reset are easy to hit from 1 m with the phone on the floor, in portrait and landscape, and never cause the page to scroll or zoom.                                                                                                               | NOT VERIFIED        | NOT VERIFIED     | n/a             |
| 19  | Desktop: **←** / **→** jump rounds; holding a key skips one round only; Space still pauses.                                                                                                                                                                                      | n/a                 | n/a              | NOT VERIFIED    |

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
- **Prev / Next**, at 320×568, 375×667, 390×844, 667×375, 844×390, 844×340 and 1440×900:
  - All targets are at least 64 px tall with 12 px gaps, and there is no overflow or page scroll.
  - During get-ready PREV is dimmed and does nothing, and NEXT goes to round 1 at 01:00.
  - A double tap 80 ms apart skips one round. ← / → work.
  - Paused + NEXT stays PAUSED at the next round with 01:00.
  - NEXT through every Tabata round ends on DONE 04:00 with "Done. Workout complete." announced.
  - With an instrumented `AudioContext` and a watch on the flash overlay, jumps (including Next during get-ready, while paused and on the last round) created no oscillator and no flash. The get-ready countdown still beeped and flashed.
- The app works when served from a nested sub-path.
- **Audio call order, with a stubbed `navigator.audioSession` and an instrumented `AudioContext`:**
  - Nothing touches audio before Start.
  - On Start, the ambient session is set, _then_ the context is created, _then_ ambient is set again before `ensureRunning`.
  - Every beep is preceded by an ambient re-assertion.
  - A jump past the workout's end completes silently.
  - No `<audio>`/`<video>` elements exist, and Media Session metadata is never set.

Desktop Chrome has no `navigator.audioSession`, no other app holding audio focus, no silent switch, no real screen sleep and no OS-level app suspension. Every item in section 2 is still open.
