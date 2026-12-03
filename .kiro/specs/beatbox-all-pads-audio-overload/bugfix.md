# Bugfix Requirements Document

## Introduction

In the Beatbox Studio, each active pad runs its own looping `Tone.Part` and owns its own set of instruments (some are `PolySynth` or `FMSynth` with per-pad effects). Each pad's instruments are built the first time the pad is played, and a pad's own instruments and loop are created on the fly when a note speed is first used. With 4 or more pads active, and especially all 12, the audio thread is overloaded. Players hear static, clipping and dropouts. The current mitigations (voice caps, a volume trim that falls by 2 dB per extra pad up to 12 dB, a compressor and a limiter) do not prevent this.

Players must be able to activate all 12 pads at once with no static, clipping or overload, and the number of active pads must not be capped.

The requested fix has three parts, all inside `src/components/BeatboxStudio.jsx` (the only file in scope):

1. One shared 16-step master `Tone.Sequence` replaces every per-pad loop. On each step it reads the active pad IDs and triggers their notes using the `time` it is given.
2. A fixed, pre-built pool of 4 to 5 lightweight shared instruments (`drumSynth`, `bassSynth`, `chordSynth`, `leadSynth`, `fxSynth`) serves all 12 pads of every theme. No `FMSynth` and no per-pad effects. No audio node is created or disposed while pads toggle during playback.
3. Output gain is scaled by `1 / Math.sqrt(Math.max(1, activePadCount))` into a single `Tone.Limiter(-2)` that feeds `Tone.Destination`.

Decision points to confirm during design (not resolved here):

- **Longer patterns, swing and note speed.** Theme patterns include 2-bar and 4-bar loops and swung off-beats (about 2.67 sixteenths). A 0.5x note speed stretches a loop to as long as 8 bars. A 16-step (1-bar) sequence cannot hold these directly. Requirements 2.5 to 2.7 state the outcome that must hold. The design must choose the mechanism (for example a running bar counter that, with the step, indexes into longer patterns, plus a per-step swing offset).
- **Theme sound versus a shared pool.** Theme files define distinct instruments, and a generic pool will sound different. Requirement 2.9 states that the pool is re-voiced when the theme changes, and that this happens at a bar boundary, never on a pad toggle.
- **Voice allocation.** A shared `chordSynth` serving several chord pads needs enough voices. Requirement 2.8 states that notes must not be dropped.
- **Theme-switch reconfiguration.** Re-voicing the pool is allowed only without creating or disposing nodes mid-playback, or at a bar boundary with a short fade (requirement 2.9).
- **Dependence on theme files.** Patterns and instrument definitions live outside `BeatboxStudio.jsx`. The fix must read them without editing those files. If that proves impossible, the scope must be revisited with the user.

Bug condition, using C(X) for the buggy inputs, F for the current code and F' for the fixed code:

```pascal
FUNCTION isBugCondition(X)
  INPUT: X of type StudioState   // X.activePads = pad IDs currently playing (previews included)
  OUTPUT: boolean

  // The overload appears from 4 active pads and gets worse up to all 12
  RETURN COUNT(X.activePads) >= 4
END FUNCTION
```

```pascal
// Property: Fix Checking - all pads at once stay clean
FOR ALL X WHERE isBugCondition(X) DO
  result ← playStudio'(X)
  ASSERT no_clipping(result) AND no_static(result) AND no_audio_thread_overload(result)
     AND all_pads_audible(result)                  // no pad is dropped or capped
     AND nodes_created_or_disposed_during_toggle(result) = 0
END FOR

// Property: Preservation Checking
FOR ALL X WHERE NOT isBugCondition(X) DO
  ASSERT playStudio(X) = playStudio'(X)            // same musical result and same UI behavior
END FOR
```

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN 4 or more pads are active at the same time THEN the system produces static, clipping and audio-thread overload, because every pad runs its own `Tone.Part` timer and owns its own instruments.

1.2 WHEN all 12 pads are active at the same time THEN the system overloads the audio thread, and the audio breaks up and clips even though the volume trim, compressor and limiter are in place.

1.3 WHEN a pad is turned on for the first time in a theme, or a note speed is used for the first time THEN the system builds new instruments or loops during playback, which adds load and can cause clicks.

1.4 WHEN a theme is switched during playback THEN the system builds each playing pad's new instruments and disposes the old ones on a timer, which adds audio-thread load while music plays.

1.5 WHEN several pads play chords through a shared voice supply THEN the system can run out of voices and drop notes ("Max polyphony exceeded") or trims chords to fit.

1.6 WHEN the number of active pads rises THEN the system lowers the mix with a stepped volume trim (2 dB per pad beyond 2, at most 12 dB) rather than a smooth gain scale into a single limiter, so loudness changes in steps and peaks can still hit the limiter hard.

### Expected Behavior (Correct)

2.1 WHEN 4 or more pads, up to all 12, are active at the same time THEN the system SHALL play them with no static, no clipping and no audio-thread overload, and SHALL NOT cap the number of active pads.

2.2 WHEN any pads are active THEN the system SHALL drive all of them from ONE shared 16-step master `Tone.Sequence`. The sequence SHALL read the currently active pad IDs on each step and trigger their notes using the `time` passed to the callback. No per-pad `Tone.Loop`, `Tone.Sequence` or `Tone.Part` SHALL exist.

2.3 WHEN the studio starts THEN the system SHALL build, once, a fixed pool of 4 to 5 lightweight shared instruments (`drumSynth`, `bassSynth`, `chordSynth`, `leadSynth`, `fxSynth`) using only `Tone.Synth`, `Tone.MembraneSynth`, `Tone.NoiseSynth` or a `Tone.PolySynth` of these, with no `FMSynth` and no per-pad effects. All 12 pads of every theme SHALL route their notes to this pool.

2.4 WHEN pads are toggled on or off, previewed, or have their note speed changed during playback THEN the system SHALL NOT create or dispose any Web Audio node. Toggling SHALL only change which pad IDs the master sequence reads.

2.5 WHEN a pad's pattern is longer than one bar (2 or 4 bars) THEN the system SHALL play it with the same notes, bar order and chord changes as the current code, with all pads staying in step as they do now. The design SHALL choose how the 16-step sequence tracks position inside longer patterns, and all pads SHALL agree on the position no matter when each was switched on.

2.6 WHEN a pattern has swung off-beats (about 2.67 sixteenths) THEN the system SHALL preserve that swing timing by offsetting the note's scheduled time from the step's `time`, without adding timers.

2.7 WHEN a pad's note speed is 0.5x, 1x or 2x THEN the system SHALL play its notes at that speed on the beat, including 0.5x patterns that last up to 8 bars, and a speed change SHALL take effect on a bar boundary so the pad never drifts off the beat.

2.8 WHEN several pads send notes to the same shared instrument on the same step THEN the system SHALL allocate enough voices (for example a `PolySynth` with enough `maxPolyphony` for all 12 pads) so no notes are dropped, and SHALL schedule single-voice instruments so that no two notes start at the same time or out of order. No "Max polyphony exceeded" warning SHALL appear when all 12 pads play.

2.9 WHEN the theme is changed THEN the system SHALL re-voice the shared pool for the new theme (oscillator type, envelope, volume and pitch material) without creating or disposing nodes while notes are sounding. The change SHALL happen on a bar boundary, with a short fade if needed, and never as a result of a pad toggle.

2.10 WHEN `N` pads are active THEN the system SHALL scale the output gain by `1 / Math.sqrt(Math.max(1, N))` (changing smoothly with a short ramp, to avoid clicks), and SHALL send all output through a single `Tone.Limiter(-2)` into `Tone.Destination`. A preview SHALL count as an active pad.

2.11 WHEN any Tone.js call is made (building the pool, starting or stopping the sequence, triggering notes, re-voicing, gain changes) THEN the system SHALL wrap it in `try/catch`, so one failed call SHALL NOT stop the sequence or break the other pads.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN fewer than 4 pads are active THEN the system SHALL CONTINUE TO play them in time, at the transport's 120 BPM, with new pads and previews starting on the next bar.

3.2 WHEN the player picks any of the 5 themes (Stand Synth, Jazz, Rock, Lo-Fi Chill, Dark Synth) THEN the system SHALL CONTINUE TO offer all 5 themes, with each theme's 12 pads, names and musical patterns, and each theme SHALL still be recognizable by its notes, chords and rhythm.

3.3 WHEN the player clicks a locked pad with enough tokens THEN the system SHALL CONTINUE TO unlock it for that theme at its current price. WHEN there are not enough tokens THEN the system SHALL CONTINUE TO show the "need more tokens" message and not unlock it. Unlocks SHALL stay per theme.

3.4 WHEN the player clicks "Preview (5s)" on a locked pad THEN the system SHALL CONTINUE TO play it for exactly 5 seconds on the next bar, together with the pads already playing, allow only one preview at a time, and then stop it.

3.5 WHEN the player changes a pad's note speed between 0.5x, 1x and 2x THEN the system SHALL CONTINUE TO show and apply the speed per pad, and the choice SHALL be kept across turning the pad off and on.

3.6 WHEN the player clicks "Stop All" THEN the system SHALL CONTINUE TO silence all pads and previews, clear the glow on the pads and stop the transport. WHEN the studio leaves the screen THEN the system SHALL CONTINUE TO release all of its audio and timers, including when App switches between Real and Demo mode.

3.7 WHEN the player switches themes while pads are playing THEN the system SHALL CONTINUE TO move the playing pads to the new theme on the next bar, stop pads that are locked in the new theme and show the same messages, and call `onThemeChange`.

3.8 WHEN a capture trail is open on the map (`tension` is true) THEN the system SHALL CONTINUE TO pulse the master tension filter on every beat between 2400 Hz and 700 Hz. WHEN the trail closes THEN the system SHALL CONTINUE TO glide the filter back to 20000 Hz.

3.9 WHEN the claim counter (`claimBurstId`) goes up THEN the system SHALL CONTINUE TO play the soft claim chime, a major-7th-plus-9th chord on the theme's root note through a warm 900 Hz low-pass filter, even with no pads on. The chime SHALL be audible without causing clipping or static when all 12 pads are playing.

3.10 WHEN audio is not yet started by the browser THEN the system SHALL CONTINUE TO start audio only after a click (`Tone.start()`), and SHALL CONTINUE TO show the pad glow in the player's accent color, the Demo Mode "Unlock All Beats" button and the tier badges (Master, Encore, Mythic) unchanged.

3.11 WHEN notes are triggered THEN the system SHALL CONTINUE TO avoid clicks, using attacks of at least 15 ms and releases of 80 to 400 ms, and SHALL CONTINUE TO pass the scheduled `time` to every note.
