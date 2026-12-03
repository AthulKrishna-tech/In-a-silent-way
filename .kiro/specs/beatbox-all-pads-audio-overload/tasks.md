# Implementation Plan

Notes for the whole plan:
- The fix itself changes only `src/components/BeatboxStudio.jsx`.
- The test scripts are NEW files under `scripts/`. They sit outside the single-file scope of the fix, are not part of the app bundle, and add no dependencies. They use a mocked `tone` (`scripts/mockTone.js`) loaded through Vite `ssrLoadModule`.
- Tasks 1 to 3 run on the UNFIXED code. No engine code changes before task 1 passes.
- Keep the code simple, well commented and beginner friendly (workspace rules).

- [ ] 1. Probe the design's assumptions about files outside BeatboxStudio.jsx
  - Create `scripts/mockTone.js`: a small fake `tone` that counts constructed and disposed nodes, records `Part`, `Loop` and `Sequence` creation, and returns harmless objects for every class the themes use. No new dependencies.
  - Create `scripts/probe-beatbox-data.mjs`. It loads the theme files with Vite `ssrLoadModule` and `tone` aliased to `scripts/mockTone.js`. For 5 themes x 12 pads it calls `build(sink)` and `withNoteSpeed(track, 0.5 | 2)` and prints the track keys, `length` and a sample of `events`.
  - Check assumption A: `build()` and `withNoteSpeed()` both return `events` and `length`.
  - Check assumption B: every event time uses the `"bar:beat:sixteenth"` format (for example `"0:0:2.67"`). Print the set of distinct fractional sixteenth values found.
  - Check assumption C: event fields `kind`, `stroke`, `note`, `length` and `velocity` match what the routing table in the design expects. Print every distinct `kind` and `stroke` value and every distinct `length` string that cannot be parsed.
  - Check assumption D: the pad ids used by the themes match the ids in `SLOTS` (`src/music/pads.js`), for all 5 themes.
  - Also print any `Reverb` or other node that `build()` creates, so the dispose-after-build risk in the design is visible.
  - **STOP RULE**: if any of A to D fails, STOP. Do not change `BeatboxStudio.jsx` or any other engine code. Report the exact failing assumption and the evidence to the user and wait for a decision, as `bugfix.md` requires when the theme files cannot be read without editing them.
  - If all four pass, save the printed summary (distinct kinds, strokes, swing values, role per pad) as a comment block at the top of the script for later tasks.
  - _Requirements: 2.3, 2.5, 2.6, 2.7, 3.2_

- [ ] 2. Write bug condition exploration test
  - **Property 1: Bug Condition** - All pads play clean with 4 or more active pads
  - **CRITICAL**: This test MUST FAIL on unfixed code. The failure confirms the bug exists.
  - **DO NOT attempt to fix the test or the code when it fails**
  - **NOTE**: The test encodes the expected behavior, so it validates the fix when it passes after implementation.
  - **GOAL**: Surface counterexamples that show the per-pad timers and per-toggle node creation.
  - **Scoped PBT Approach**: Scope the property to concrete failing cases: 4, 8 and 12 active pads in each of the 5 themes, plus the first use of 0.5x on a playing pad.
  - Create `scripts/explore-beatbox-bug.mjs`, using `scripts/mockTone.js` and `ssrLoadModule`.
  - Bug condition from design: `isBugCondition(X) = COUNT(X.activePads) >= 4` (previews count).
  - Measure and print: nodes created per pad toggle, nodes created by the first speed change, number of `Tone.Part` / `Loop` / `Sequence` objects with 12 pads active, number of `PolySynth` voices requested per instrument, and any `Max polyphony exceeded` warning.
  - On unfixed code the component cannot run headless, so drive the old per-pad path the way the old code does (theme `build()` per pad plus one `Tone.Part` per pad). State this approximation in the script header. Also list the manual check: Chrome DevTools, Web Audio tab, node count while toggling pads.
  - Assertions (expected behavior from design, Property 1 and Property 6): exactly 1 `Tone.Sequence`, 0 per-pad `Loop` / `Part`, 0 nodes created or disposed after `ensureAudio()` while toggling, a speed change or a preview, and 0 polyphony warnings.
  - When `createEngine` is exported (after the fix), the script drives the real engine instead of the approximation, using the same assertions.
  - Run on UNFIXED code. **EXPECTED OUTCOME**: the test FAILS (this proves the bug exists).
  - Document the counterexamples found (for example "12 pads: 12 Tone.Part, N nodes created during toggles") in the script output and in a short comment.
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.4_

- [ ] 3. Write preservation property tests (BEFORE implementing the fix)
  - **Property 2: Preservation** - Themes, unlock prices, preview, note speed, tension filter and chime
  - **IMPORTANT**: Follow the observation-first methodology. Observe the unfixed code first, then write the test.
  - Non-bug condition: fewer than 4 active pads, and all UI, unlock, preview, theme, tension and chime behavior.
  - Create `scripts/check-beatbox-preservation.mjs` (same loader and mock as task 1).
  - Observe and record on UNFIXED code, then save to `scripts/preservation-baseline.json`: the unlock price of every pad in every theme, the preview length (5 s, 40 steps at 120 BPM), and the BPM (120).
  - Test: 5 themes x 12 pads x speeds 1 / 0.5 / 2 all build without throwing and expose `events` and `length`. Loop lengths follow `withNoteSpeed` (0.5x doubles, 2x halves).
  - Test: unlock prices and per-theme lists equal the baseline file.
  - Test: preview constants equal 5 s and 40 steps.
  - Test: the 0.5x, 1x and 2x event timing is taken from `withNoteSpeed` output (reference timeline built from raw events with the `Tone.Part` loop wrap rule). This reference helper is reused by task 4.10 and 4.14.
  - Test (source check on `BeatboxStudio.jsx`): the tension filter still pulses between 2400 Hz and 700 Hz and returns to 20000 Hz, the claim chime still uses a 900 Hz low-pass and is triggered by `claimBurstId`, `Tone.start()` is still called only from click handlers, and `onThemeChange` is still called on theme change.
  - Use a seeded random loop over themes, pads, speeds and join bars for the timing test. No new dependency.
  - Run on UNFIXED code. **EXPECTED OUTCOME**: all tests PASS (this confirms the baseline to preserve).
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.8, 3.9, 3.10, 3.11_

- [ ] 4. Fix for all-pads audio overload in `src/components/BeatboxStudio.jsx`

  - [ ] 4.1 Add constants and pure time helpers
    - Add named constants at the top: `BPM`, `SIXTEENTH`, `STEPS_PER_BAR`, `PREVIEW_STEPS`, `MAX_VOICES`, `STEP_BUDGET`, `PRESETS` (empty for now).
    - Add `parseBBS`, `parseLength`, `parseDuration` as plain functions with a comment above each. Bad input throws or returns a reported error, never a guess.
    - Export them for tests only.
    - _Bug_Condition: isBugCondition(input) where COUNT(input.activePads) >= 4_
    - _Expected_Behavior: swing `0:0:2.67` parses to 2.67 sixteenths; `1m` / `2m` / `4m` parse to 16 / 32 / 64_
    - _Preservation: timing and rhythm of every pattern unchanged_
    - _Requirements: 2.5, 2.6, 3.1_

  - [ ] 4.2 Add the pattern compiler (`routeEvent`, `compilePad`, step tables)
    - `routeEvent(padRole, ev)` follows the routing table in the design. Unknown kind, unknown stroke without a note, or an invalid note name is skipped and reported.
    - `compilePad(track, padRole, speed, themeId, padId)` builds a table of `loopSteps` entries. Each event goes to `floor(pos)` with `offset = (pos - step) * SIXTEENTH` (swing and 2x sub-step positions). Events outside the loop are reported.
    - Speed variants come from `withNoteSpeed` at compile time. 0.5x loops run up to 128 steps. Multi-bar patterns are indexed by `globalStep % loopSteps`.
    - One bad event, one bad pad or one bad `build()` never aborts the rest (try/catch at each level).
    - Add the default pad role table from `SLOTS` (confirmed by task 1), with a note-based fallback that the test flags.
    - _Bug_Condition: isBugCondition(input) where patterns are multi-bar, swung or sped up_
    - _Expected_Behavior: table output equals the old `Tone.Part` notes, bar order and chord changes (Property 3, Property 9)_
    - _Preservation: pitches, chords, rhythm and swing of all 5 themes_
    - _Requirements: 2.3, 2.5, 2.6, 2.7, 2.11, 3.2_

  - [ ] 4.3 Add the compile cache and idle compilation
    - Add the module-level `compiledCache` (plain data only, no Tone objects). `compileTheme(theme)` calls each pad's `build()` once with a throwaway `Tone.Gain` sink, reads `events` and `length`, then disposes the part and every node it built (await a node's `ready` first if the probe showed a `Reverb`).
    - Compile one theme per timer tick shortly after mount. The audio context is still suspended, so nothing sounds.
    - Provide a synchronous "finish any uncompiled theme" function for `ensureAudio()`.
    - Clear the compile timers on unmount.
    - _Bug_Condition: isBugCondition(input) where a pad or speed is first used during playback_
    - _Expected_Behavior: no `build()` or node creation during playback_
    - _Preservation: `Tone.start()` still only after a click_
    - _Requirements: 1.3, 2.4, 3.10_

  - [ ] 4.4 Add the fixed shared synth pool and per-theme voicing presets
    - In a `createPool()` helper build once: `drumSynth` (`PolySynth(MembraneSynth)`, 6 voices), `fxSynth` (`NoiseSynth`), `bassSynth` (`PolySynth(Synth)`, 6), `chordSynth` (`PolySynth(Synth)`, 40), `leadSynth` (`PolySynth(Synth)`, 12). No `FMSynth`, no effects.
    - Fill `PRESETS` for the 5 themes plus a `default`, using the table in the design. Only `sine`, `triangle`, `square`, `sawtooth` oscillators. Attack at least 0.015 s, release 0.08 to 0.4 s.
    - Add `applyVoicing(themeId)` that calls `set()` and sets `volume.value` only. Wrap each call in try/catch.
    - Prewarm voices (trigger N distinct notes at velocity 0, then `releaseAll()`) so no voice is created during playback.
    - _Bug_Condition: isBugCondition(input) where each pad owns heavy instruments_
    - _Expected_Behavior: one fixed pool of 5 lightweight instruments serves all 12 pads of every theme_
    - _Preservation: attacks of at least 15 ms and releases of 80 to 400 ms_
    - _Requirements: 2.3, 2.8, 2.9, 3.2, 3.11_

  - [ ] 4.5 Add the voice ledger, merging and allocation
    - Add `mergeHits(hits)`: hits with the same `inst + note + offset` become one hit with `vel = min(1, sqrt(sum of vel^2))`, `dur = max(dur)` and all owners kept.
    - Add the ledger per instrument: prune finished entries, compute `room = min(MAX_VOICES - ledger.length, STEP_BUDGET)`, keep the lowest `rank` first (chord roots), sort by offset. Count dropped notes.
    - `fxSynth` is single voice: force each start time to be at least `lastNoiseTime + 0.001`.
    - Never ask Tone for a voice that is not free, so `Max polyphony exceeded` cannot occur.
    - _Bug_Condition: isBugCondition(input) where several pads share chord voices_
    - _Expected_Behavior: requested voices <= maxPolyphony at every step, roots survive first (Property 4)_
    - _Preservation: chord notes still capped at 4 per chord_
    - _Requirements: 1.5, 2.8_

  - [ ] 4.6 Add the gain stage and output chain
    - Add `gainForPadCount(N) = 1 / Math.sqrt(Math.max(1, N))`.
    - Chain: pool -> one `Tone.Gain` (`padGain`) -> tension filter -> `Tone.Limiter(-2)` -> `Tone.Destination`. Remove the compressor and the stepped trim (`updateTrim`, trim constants).
    - `updateGain(count, time)` ramps `padGain.gain.rampTo(target, 0.15, time)` only when the count changed. Previews count.
    - Keep the tension filter pulse logic and the chime code unchanged. The chime joins at the tension filter and bypasses `padGain`.
    - _Bug_Condition: isBugCondition(input) where the stepped trim lets peaks hit the limiter_
    - _Expected_Behavior: gain = 1 / sqrt(max(1, N)) with a 0.1 to 0.2 s ramp into a single Limiter(-2) (Property 5)_
    - _Preservation: tension filter 2400 to 700 Hz on each beat and back to 20000 Hz; chime through 900 Hz low-pass_
    - _Requirements: 1.6, 2.10, 3.8, 3.9_

  - [ ] 4.7 Add the master 16-step sequence callback
    - Create one `Tone.Sequence(onStep, [0..15], '16n')` started at 0. Read `globalStep` from the Transport ticks at `time`, with a `lastStep + 1` fallback inside try/catch.
    - Per step: run bar tasks, loop over `activePads`, read `table[step % loopSteps]`, collect hits, update gain, then `playHits`.
    - Wrap the whole step and each pad in its own try/catch with `warnOnce(key, err)`. In `playHits`, wrap each instrument and each trigger.
    - Every trigger passes `time + offset` and never `Tone.now()`.
    - _Bug_Condition: isBugCondition(input) where each pad runs its own `Tone.Part`_
    - _Expected_Behavior: one shared sequence drives all pads; a failing call never stops the sequence (Property 1, Property 7)_
    - _Preservation: every note is scheduled with an explicit `time`_
    - _Requirements: 2.1, 2.2, 2.5, 2.6, 2.11, 3.11_

  - [ ] 4.8 Add the active-pad map: add, remove, speed change and release
    - Add `activePads` (`from`, `until`, `speed`, `pendingSpeed`). `addPad` starts on a bar-aligned step at least `lookAhead + 0.05 s` away. If the Transport is stopped, `from = 0` and the Transport starts at `+0.1`.
    - `setSpeed` stores `pendingSpeed` for the next bar. The callback swaps it at `atStep`, with the same global modulo so the pad stays on the beat.
    - `removePad` / `until` handling calls `releasePadNotes(padId, time)`, which releases only ledger entries owned by that pad alone.
    - The Transport starts with the first pad and stops when none is active. Reset pending state when it stops.
    - Toggles, speed changes and previews only edit the `Map` and never create or dispose a node.
    - _Bug_Condition: isBugCondition(input) where a pad is toggled or its speed changes during playback_
    - _Expected_Behavior: no node created or disposed; speed changes on a bar line (Property 6)_
    - _Preservation: new pads start on the next bar; speed per pad kept across off and on_
    - _Requirements: 1.3, 2.4, 2.7, 3.1, 3.5_

  - [ ] 4.9 Add previews as active-set entries
    - A preview is an `activePads` entry with `from = nextBar` and `until = from + PREVIEW_STEPS` (40). It counts in the gain.
    - Keep the existing 5 s `setTimeout` (`finishPreview`) for the UI state. Only one preview at a time. Starting another preview or turning the pad on removes the current one first. A speed change during a preview restarts it, as today.
    - _Bug_Condition: isBugCondition(input) where a preview adds to 3 or more other pads_
    - _Expected_Behavior: preview plays through the shared sequence and pool with no new node_
    - _Preservation: exactly 5 s, next bar, one at a time_
    - _Requirements: 2.4, 2.10, 3.4_

  - [ ] 4.10 Add theme switch re-voicing at a bar boundary
    - `switchTheme(newThemeId, keepIds)`: when the Transport is running, pick `atStep` = the first bar boundary at least 6 steps away. Pads locked in the new theme get `until = atStep`.
    - In the callback: at `atStep - 4` fade `padGain` to 0 over about 0.15 s, at `atStep - 1` call `applyVoicing(newThemeId)` and ramp the gain back up, at `atStep` set `soundThemeId` so the new tables are read. The fade comes first because `set()` takes effect at once.
    - If the Transport is stopped, apply the voicing immediately.
    - Keep `onThemeChange` and the existing "pad locked" messages. No `build()`, no dispose, no timers for old instruments.
    - _Bug_Condition: isBugCondition(input) where a theme switch happens with 4 or more pads playing_
    - _Expected_Behavior: `set()` only, on a bar boundary under a short fade (Property 8)_
    - _Preservation: playing pads move to the new theme on the next bar, locked pads stop with the same messages_
    - _Requirements: 1.4, 2.9, 3.7_

  - [ ] 4.11 Wire the component to the engine and remove the old per-pad code
    - Add `createEngine()` that owns every Tone object and exposes `ensureAudio`, `addPad`, `removePad`, `setSpeed`, `switchTheme`, `stopAll`, `setTension`, `playChime`, `dispose`. `ensureAudio()` runs once after `await Tone.start()` from the click handlers, finishes uncompiled themes, builds the pool, gain, filter, limiter, chime and sequence, and sets BPM 120. `playVictoryBurst` uses only the output and chime part.
    - Change the handlers (`handleSlotClick`, preview, speed, theme click, Stop All) to call the engine. Keep props, state, JSX, texts, colors, `handleUnlockAll` and the unlock path unchanged.
    - Delete: `runAtTime`, `wrapPartCallback`, `resolveTime`, `fillMissingTime`, `hardenInstruments`, `limitPolySynth`, `guardSingleNoteSynth`, `getEntry`, `trackAtSpeed`, `retireEntries`, `disposeEntry`, `resetAllParts`, `startTrackAt`, `playTrack`, `stopTrack`, `FADE_SECONDS`, the trim constants and `updateTrim`. `withNoteSpeed` stays imported for compile time only.
    - Update the file header comment to describe the shared sequence and pool.
    - _Bug_Condition: isBugCondition(input) where per-pad entries and parts exist at all_
    - _Expected_Behavior: no per-pad `Loop`, `Sequence` or `Part` exists anywhere in the file_
    - _Preservation: UI contract, unlock path, `onThemeChange`, glow, badges, Demo Mode button_
    - _Requirements: 2.2, 2.3, 2.4, 3.3, 3.5, 3.6, 3.10_

  - [ ] 4.12 Add lifecycle and cleanup
    - Create the engine once, build audio only after `Tone.start()`. Stop All stops the Transport, releases every pad and preview, and clears the glow.
    - On unmount: stop the Transport, `cancel()`, dispose the sequence, pool, gain, tension loop, filter, limiter and chime, and clear the compile and preview timers. The compiled cache stays (plain data).
    - Check the App Real / Demo mode switch leaves no sound and no leaked node.
    - _Bug_Condition: isBugCondition(input) where audio objects outlive the studio_
    - _Expected_Behavior: all audio and timers released on unmount_
    - _Preservation: Stop All and unmount behavior_
    - _Requirements: 2.11, 3.6_

  - [ ] 4.13 Add the pad-off note release
    - When a pad is removed by the user, by Stop All, by a locked theme switch or by the preview timeout, call `releasePadNotes` so long chord tails stop within about 10 ms plus the release time.
    - Entries shared with another pad stay. Wrap each release in try/catch.
    - _Bug_Condition: isBugCondition(input) where several long chords ring after pads are turned off_
    - _Expected_Behavior: only the leaving pad's notes are released_
    - _Preservation: release of 80 to 400 ms, no clicks_
    - _Requirements: 2.8, 3.6, 3.11_

  - [ ] 4.14 Export test hooks and write the engine tests
    - Export the pure helpers and `createEngine` for tests only (comment saying so).
    - Create `scripts/check-beatbox.mjs` with the checks from the design: parse helpers, `routeEvent` (every kind and stroke, unknown ones skipped and reported), compile all (5 themes x 12 pads x 3 speeds, `mapped + skipped = total`, step and offset ranges), swing (`0:0:2.67` gives step 2, offset about 0.0837), loop lengths (16 / 32 / 64, max 128), gain law N = 0..12, presets (all 5 themes, basic oscillators, attack >= 0.015, release 0.08 to 0.4).
    - Seeded property loops: alignment against the task 3 reference timeline for random join steps, speeds and themes; voice budget for all 12 pads and 1000 random subsets (requested <= maxPolyphony, 0 dropped for the full set, roots survive under forced pressure); merge never raises voice count or `vel > 1`.
    - Mock-engine loop: after `ensureAudio()`, random `addPad`, `removePad`, `setSpeed`, `switchTheme`, previews and `stopAll` while stepping the captured sequence callback with a fake clock. Node created and disposed counts must not change, and every trigger must carry a `time`.
    - Fault isolation: a mock whose `triggerAttackRelease` throws on random calls must not stop later steps or other pads.
    - If measured voice peaks exceed the table, raise `MAX_VOICES` to the peak plus 10 percent.
    - _Bug_Condition: isBugCondition(input) where COUNT(input.activePads) >= 4_
    - _Expected_Behavior: Properties 1 and 3 to 9 from design_
    - _Preservation: Property 3 note-for-note fidelity_
    - _Requirements: 2.1, 2.4, 2.5, 2.6, 2.7, 2.8, 2.10, 2.11_

  - [ ] 4.15 Verify bug condition exploration test now passes
    - **Property 1: Expected Behavior** - All pads play clean with 4 or more active pads
    - **IMPORTANT**: Re-run the SAME test from task 2 (`scripts/explore-beatbox-bug.mjs`). Do NOT write a new test.
    - The test from task 2 encodes the expected behavior, so passing confirms it is satisfied.
    - **EXPECTED OUTCOME**: the test PASSES (confirms the bug is fixed): 1 `Tone.Sequence`, 0 per-pad parts, 0 nodes created or disposed during toggles, 0 polyphony warnings, with 4, 8 and 12 pads in all 5 themes.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.8, 2.10_

  - [ ] 4.16 Verify preservation tests still pass
    - **Property 2: Preservation** - Themes, unlock prices, preview, note speed, tension filter and chime
    - **IMPORTANT**: Re-run the SAME tests from task 3 (`scripts/check-beatbox-preservation.mjs`). Do NOT write new tests.
    - Update only the compile check to use `compilePad` where task 3 used raw `build()`, without weakening any assertion.
    - **EXPECTED OUTCOME**: tests PASS (confirms no regressions). Also run `scripts/check-beatbox.mjs` and `scripts/probe-beatbox-data.mjs` again.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.8, 3.9, 3.10, 3.11_

- [ ] 5. Checkpoint - Ensure all tests pass
  - Run `npm run build` and confirm the production build passes with no errors.
  - Run all test scripts and confirm they pass: `node scripts/probe-beatbox-data.mjs`, `node scripts/explore-beatbox-bug.mjs`, `node scripts/check-beatbox-preservation.mjs`, `node scripts/check-beatbox.mjs`.
  - Confirm with `git status` that only `src/components/BeatboxStudio.jsx` changed in `src/`, and that the only other new files are under `scripts/`.
  - **Manual listening check (left for the user)**: with all 12 pads active in each theme, on PC (Chrome) and mobile (iOS Safari and Android Chrome), listen for at least 2 minutes for static, clicks or dropouts. Check the console for `Max polyphony exceeded`, the Web Audio node count staying constant while toggling pads, previewing, changing speeds and switching themes, multi-bar chord changes when joined late, the theme-switch dip, tension pulse, claim chime with 0 and 12 pads, and Stop All.
  - Ask the user if questions arise, and tune preset volumes and polyphony numbers by ear with them.
  - _Requirements: 2.1, 2.10, 3.1, 3.2, 3.6, 3.8, 3.9_
