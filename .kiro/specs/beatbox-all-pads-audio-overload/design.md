# Beatbox All-Pads Audio Overload Bugfix Design

## Overview

With 4 or more pads active (worst at all 12), `BeatboxStudio.jsx` overloads the audio thread. Every pad owns a `Tone.Part` and its own instruments (`PolySynth`, `FMSynth`, effects). Instruments and note-speed loops are also built while music plays. The volume trim, compressor and limiter cannot fix a load problem.

The fix replaces the per-pad audio design with a small fixed engine. It lives in the same file (`src/components/BeatboxStudio.jsx`) and has five parts:

1. **One master `Tone.Sequence`** with 16 steps (one bar of sixteenths). It runs for the life of the studio. A global step number, read from the Transport position, tells each callback where the song is. Longer patterns, swing and note speed are handled with lookup tables, not extra timers.
2. **Compiled pad patterns.** Each theme's `build()` is called once, before any playback. The pad's `events` and `length` are copied into a plain lookup table, and the theme-built instruments are disposed at once. The theme files are not edited.
3. **A fixed pool of 5 shared instruments** (`drumSynth`, `bassSynth`, `chordSynth`, `leadSynth`, `fxSynth`). All voices are created before the first note. A theme switch only calls `set()` on them.
4. **One gain stage** (`1 / sqrt(max(1, N))`) into the tension filter and a single `Tone.Limiter(-2)`. The compressor is removed.
5. **Toggling a pad edits a `Map`** of active pads. No audio node is created or disposed by a toggle, a preview, a speed change or a theme switch.

The pure logic (parsing, routing, compiling, planning a step, voice budget) is written as plain functions. The Tone-dependent code is one `createEngine()` factory. The React component only calls the engine. This keeps the code easy to read and lets a Node script test it with a mocked `tone`.

## Glossary

- **Bug_Condition (C)**: `COUNT(activePads) >= 4`, where previews count as active pads.
- **Property (P)**: All active pads sound clean (no static, clipping or overload), none is dropped or capped, and no node is created or disposed during playback.
- **Preservation**: Behavior for fewer than 4 pads and all UI, unlock, preview, theme and tension behavior that must not change.
- **Pad**: One of the 12 slots in `SLOTS` (`src/music/pads.js`). Pad id = slot id.
- **Global step**: The number of sixteenth notes since the Transport started. Bar number = `floor(globalStep / 16)`. At 120 BPM one step = 0.125 s and one bar = 2 s.
- **Loop steps**: The length of a pad's pattern in sixteenths: 16 (`1m`), 32 (`2m`), 64 (`4m`), up to 128 at 0.5x.
- **Compiled pad**: A plain-data lookup table for one pad, one theme and one note speed (see Data Structures).
- **Action**: One note or hit in a compiled table, already routed to a pool instrument.
- **Pool**: The five shared instruments, created once.
- **Voicing preset**: The `set()` values (oscillator type, envelope, volume) that give the pool a theme's character.
- **Ledger**: A small list per pool instrument of "which notes are sounding until when, and for which pads". It is used for voice budgeting and for releasing a pad's notes when the pad is turned off.
- **Sub-step offset**: Seconds added to a step's `time` for off-grid notes (swing, and 2x speed positions).
- **`createEngine()`**: The factory in `BeatboxStudio.jsx` that owns all Tone objects and exposes simple functions to the component.

## Bug Details

### Bug Condition

The bug appears when 4 or more pads (previews included) are active. Each pad adds its own timer (`Tone.Part`) and its own instruments. Cost grows with the pad count, and some of it is paid during playback (building synths, building speed loops, disposing synths on theme change).

**Formal Specification:**
```
FUNCTION isBugCondition(X)
  INPUT: X of type StudioState   // X.activePads = pad IDs playing, previews included
  OUTPUT: boolean

  RETURN COUNT(X.activePads) >= 4
END FUNCTION
```

### Examples

- 4 pads on (kick, bass, pad, lead): static and dropouts begin. Expected: clean audio.
- All 12 pads on: audio breaks up and clips despite the trim. Expected: clean, all 12 audible.
- Pad turned on for the first time in a theme: its synths are built mid-music, which causes a click. Expected: no node is created.
- First use of 0.5x on a playing pad builds a new loop. Expected: only a table lookup changes, on a bar line.
- Theme switch with 8 pads playing: 8 sets of instruments are built and the old ones disposed on a timer. Expected: pool `set()` only.
- Several chord pads play on the same step: `Max polyphony exceeded` is logged and notes are dropped. Expected: no warning, roots always kept.
- 2 pads on (not the bug condition): must sound as before.

## Expected Behavior

### Preservation Requirements

**Unchanged Behaviors:**
- Pads, prices, per-theme unlocks, "need more tokens" message, preview rules (5 s, next bar, one at a time), "Stop All", cleanup on unmount, `onThemeChange`, glow, badges, Demo Mode button (3.3 to 3.7, 3.10).
- 120 BPM and "new pads and previews start on the next bar" (3.1).
- Note speed is chosen per pad, kept across off/on, and applied on a bar line (3.5).
- Tension filter pulse (2400 to 700 Hz on each beat, back to 20000 Hz when the trail closes) and the claim chime (3.8, 3.9).
- Notes keep their pitches, chord notes, rhythm and swing. Every note is scheduled with an explicit `time`, attack is at least 15 ms and release is 80 to 400 ms (3.2, 3.11).

**Scope:**
Everything outside the audio engine is unaffected: props, state, JSX, texts, colors, the `App.jsx` contract and the theme/pad files. Only the sound of the pads changes, because themes now share a pool (see D2).

## Hypothesized Root Cause

1. **One timer and one instrument set per pad.** `entry.base` plus a `Tone.Part` per pad and per speed means audio-thread and timer cost grows with every pad. Heavy voices (FM, effects) multiply it.
2. **Node creation during playback.** `getEntry`, `trackAtSpeed` and `handleThemeClick` build instruments on demand. `PolySynth` also creates voices lazily when a note first needs one.
3. **Voice starvation.** Pads share no allocation plan. The `MAX_CHORD_NOTES` and `VOICE_LIMIT` caps are per synth, so the sum across pads is unbounded.
4. **Stepped trim plus compressor.** `-2 dB per pad` is a coarse approximation of summing. Heavy peaks still reach the compressor and limiter.

Hypotheses 1 and 2 are confirmed by reading the file. The manual check "Web Audio node count while toggling" in the Testing Strategy confirms the fix and would expose a wrong guess.

## Correctness Properties

Property 1: Bug Condition - All pads play clean

_For any_ studio state where 4 or more pads are active (isBugCondition returns true), the fixed engine SHALL play all of them from one shared 16-step `Tone.Sequence` and a fixed pool of 5 lightweight instruments, with output gain `1 / sqrt(max(1, N))` into a single `Tone.Limiter(-2)`. No pad is dropped or capped, no per-pad `Loop`, `Sequence` or `Part` exists, and no `Max polyphony exceeded` warning is logged.

**Validates: Requirements 2.1, 2.2, 2.3, 2.8, 2.10**

Property 2: Preservation - Behavior below 4 pads and all non-audio behavior

_For any_ studio state where the bug condition does NOT hold (fewer than 4 pads), and for every UI, unlock, preview, theme, tension and chime interaction, the fixed component SHALL keep the same notes, timing, messages and state changes as the original, apart from the documented change in instrument timbre.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11**

Property 3: Pattern fidelity - Multi-bar, swing and note speed

_For any_ pad, theme, note speed in {0.5, 1, 2} and join time, the notes the master sequence schedules (step plus sub-step offset) SHALL equal the notes the original `Tone.Part` would play: same pitches, same bar order, same chord changes, swing offsets preserved, and the same position for every pad regardless of when it was switched on.

**Validates: Requirements 2.5, 2.6, 2.7**

Property 4: Voice safety - No dropped notes

_For any_ combination of active pads in any theme, the number of voices requested from each pool instrument at any time SHALL NOT exceed its `maxPolyphony`. Under pressure, the engine SHALL keep chord roots first and SHALL never rely on Tone.js to drop a note.

**Validates: Requirements 2.8**

Property 5: Gain law

_For any_ active-pad count N from 0 to 12, the target output gain SHALL equal `1 / Math.sqrt(Math.max(1, N))`, SHALL be reached with a ramp of 0.1 to 0.2 s, and SHALL include the active preview.

**Validates: Requirements 2.10**

Property 6: No node churn

_For any_ sequence of pad toggles, previews, speed changes and theme switches after the first pad start, the number of Web Audio nodes (and `PolySynth` voices) created or disposed SHALL be zero.

**Validates: Requirements 2.4, 2.9**

Property 7: Fault isolation

_For any_ single failing event, pad, Tone call or compile step, the master sequence SHALL continue, and all other events and pads SHALL still play.

**Validates: Requirements 2.11**

Property 8: Theme switch on a bar boundary

_For any_ theme switch while playing, the pool SHALL be re-voiced (with `set()` only, under a short fade) and the pad tables SHALL change on the same bar boundary. Pads locked in the new theme SHALL stop at that boundary.

**Validates: Requirements 2.9, 3.7**

Property 9: Mapping totality

_For any_ event in any of the 5 themes x 12 pads x 3 speeds, the compiler SHALL either route it to one pool instrument at a valid step and offset, or skip it and report it by name. No event is lost silently.

**Validates: Requirements 2.3, 3.2**

## Fix Implementation

### Changes Required

**File**: `src/components/BeatboxStudio.jsx` (only file changed by the fix).

The file is reorganized into three clear sections:

1. **Pure helpers** (no Tone): `parseBBS`, `parseLength`, `parseDuration`, `routeEvent`, `compilePad`, `planStep`, `mergeHits`, `gainForPadCount`.
2. **`createEngine()`**: all Tone objects, the sequence callback, the pad `Map`, theme switch and speed switch logic.
3. **The component**: same props, state, handlers (renamed calls into the engine) and JSX.

**Removed** (they exist only for the per-pad design): `runAtTime`, `wrapPartCallback`, `resolveTime`, `fillMissingTime`, `hardenInstruments`, `limitPolySynth`, `guardSingleNoteSynth`, `getEntry`, `trackAtSpeed`, `retireEntries`, `disposeEntry`, `resetAllParts`, `startTrackAt`, `playTrack`, `stopTrack`, `FADE_SECONDS`, and the trim constants and `updateTrim`. `withNoteSpeed` is still imported, but only used at compile time.

**Kept unchanged**: `setTension` (tension filter pulse), `playVictoryBurst` (chime), the JSX, `handleUnlockAll`, the unlock path in `handleSlotClick`.

### Architecture

```
 mount ──► (idle, one theme per tick) compileTheme(theme)  ──► compiledCache (plain data, module level)
                                      │ build(sink) → read events/length → dispose part + nodes
 first click ─► await Tone.start() ─► engine.ensureAudio()   (once)
                                      │ finish any uncompiled themes (sync)
                                      │ create pool, prewarm voices, padGain, filter, limiter,
                                      │ chime, master Sequence (start(0))

 5 pool instruments ─► padGain ─► tensionFilter ─► Limiter(-2) ─► Destination
 chime ─► 900 Hz lowpass ───────► tensionFilter   (bypasses padGain, see D4)

 Master Sequence callback (16 steps, '16n', loops forever)
   step = globalStepAt(time)
   bar tasks: theme switch fade / re-voice, pending speed changes
   for each pad in activePads: table[step % loopSteps] ─► actions
   gain ramp if pad count changed
   merge + budget + trigger on pool instruments (time + offset)
```

### Data Structures

```
// Module level, plain data only (no Tone objects). Survives remounts.
compiledCache: Map<themeId, Map<padId, Map<speed, CompiledPad | null>>>

CompiledPad = {
  padId:     string,
  themeId:   string,
  speed:     0.5 | 1 | 2,
  loopSteps: number,                 // 16, 32, 64, ... up to 128. Loop length in sixteenths.
  table:     Array(loopSteps) of (Action[] | undefined),   // index = step inside the loop
  report:    { total, mapped, skipped: [{ reason, ev }] }  // for tests and console warnings
}

Action = {
  inst:   'drum' | 'noise' | 'bass' | 'chord' | 'lead',  // which pool instrument
  note:   string | '',            // '' for noise
  rank:   number,                 // position inside its chord, 0 = root (used for priority)
  dur:    number,                 // seconds, at least 0.05
  vel:    number,                 // 0.05 to 1
  offset: number                  // sub-step offset in seconds, 0 <= offset < 0.125
}

// Runtime state inside createEngine()
activePads: Map<padId, {
  from:  number,                  // first global step this pad plays (bar aligned)
  until: number,                  // Infinity, or the step it stops (previews, theme lock)
  speed: 0.5 | 1 | 2,
  pendingSpeed: { speed, atStep } | null
}>
soundThemeId: string              // theme whose tables are read right now
themeSwitch:  { themeId, atStep } | null
ledger:       { drum: [], noise: [], bass: [], chord: [], lead: [] }   // [{ note, end, owners:Set }]
```

**Time conversion** (pure, no Tone, so the Node test can run it):

```
SIXTEENTH = 60 / BPM / 4          // 0.125 s
parseBBS("b:q:s")  = b * 16 + q * 4 + s           // sixteenths, s may be fractional (2.67)
parseLength("2m")  = 32 ; "1m" = 16 ; "4m" = 64    // anything else -> error, pad skipped + reported
parseDuration(x)   handles 'Nn', 'Nn.', 'Nt', 'Nm', plain seconds; unknown -> default for role, reported
```

**Compile one pad at one speed.**

```
FUNCTION compilePad(track, padRole, speed, themeId, padId)
  // The speed variant comes from the project's own withNoteSpeed, so scaling matches the old code.
  sped   ← speed == 1 ? track : withNoteSpeed({ ...track, part: { dispose() {} } }, speed)
  loop   ← parseLength(sped.length)
  table  ← new Array(loop)
  FOR EACH item IN sped.events                       // [time, ev] pairs or { time, ...ev }
    TRY
      pos ← parseBBS(item.time)                      // sixteenths, may be fractional
      IF pos < 0 OR pos >= loop THEN report('outside loop'); CONTINUE   // Tone.Part never plays these
      stepIdx ← floor(pos + 1e-6)
      offset  ← (pos - stepIdx) * SIXTEENTH          // swing / off-grid
      FOR EACH action IN routeEvent(padRole, ev)     // may return 0, 1 or several actions
        action.offset ← offset
        (table[stepIdx] ← table[stepIdx] OR []).push(action)
    CATCH → report(err)                              // one bad event never aborts the pad
  RETURN { padId, themeId, speed, loopSteps: loop, table, report }
```

### Design Decisions for the Open Points

#### D1. Multi-bar patterns, swing and note speed with ONE 16-step sequence

- **Position**: `globalStep = Math.round(Tone.getTransport().getTicksAtTime(time) / (PPQ / 4))`. This is read from the Transport, not kept in a counter. It cannot drift, and it resets with `transport.stop()` automatically. A fallback (`lastStep + 1`) is used inside `try/catch` if the call fails.
- **Index into a pattern**: `table[globalStep % loopSteps]`. This is the same rule as the old `part.start(at, at % loopSeconds)`: a pad that joins on bar 6 with a 4-bar loop is at its bar 2 because 6 mod 4 = 2. All pads agree on position no matter when they were switched on (2.5).
- **Swing**: an event at `0:0:2.67` is stored at step 2 with `offset = 0.67 * 0.125 = 0.084 s`. The callback plays it at `time + offset` (2.6). No timer is added. Offsets are always less than one step, so notes never leave their own step.
- **Note speed**: `withNoteSpeed` is called at compile time for 0.5x and 2x, so the table already contains the scaled positions and loop length (2x: a 1-bar pattern becomes 8 steps with fractional positions, handled by the offset; 0.5x of `4m` becomes 128 steps). The same modulo rule applies.
- **Speed change**: stored as `pendingSpeed` with `atStep` = the next bar boundary (at least `lookAhead + 0.05 s` away). When the callback reaches `atStep`, it swaps the table. The phase is the same global modulo, so the pad stays on the beat (2.7).
- **Pad start**: `from` is a bar-aligned global step (same margin rule as above). If the transport is stopped, `from = 0` and the Transport starts at `+0.1`.
- **Assumption (verified in task 1)**: the track returned by `build()` and by `withNoteSpeed()` exposes `events` and `length`. If `events` is not exposed, this approach is not possible without editing theme files and the scope must be revisited with the user (as bugfix.md requires).

#### D2. Mapping theme instruments onto the pool: approach (a)

**Chosen: (a)**. Call each pad's `build()` once to read its pattern data, immediately dispose what it built, and route events to pool instruments by event content, with the pad's role as the default.

- Alternatives rejected: (b) intercepting the theme's `play(time, ev)` with proxy instruments is brittle because `play` closes over the instruments it built. (c) keeping per-theme instruments contradicts the pool requirement.
- `build()` needs an output node, so compile passes a throwaway `Tone.Gain` sink and disposes it afterwards.
- **When to compile**: before any playback, never during it. Compiling creates nodes, so doing it on a theme switch would break 2.9. Themes are compiled one per timer tick shortly after mount (the audio context is still suspended, so nothing sounds and 3.10 is unaffected). Anything not finished when the first click arrives is compiled synchronously inside `ensureAudio()` before the Transport starts. Cost: a short one-time delay on the first click on slow phones if the idle compile has not finished.
- **Routing table** (`routeEvent`), checked in this order, generic and safe:

| Event has | Routed to | Details |
|---|---|---|
| `kind: 'kick'` or `stroke: 'k'` | drum | note `C1`, dur 0.25 s, vel as given |
| `kind: 'snare'` or `stroke: 's'` | noise + drum | noise dur 0.12, plus a drum tick on `E2` at 0.4 x vel |
| `kind: 'hat'` or `stroke: 'h'` | noise | dur 0.04, vel x 0.5 |
| `stroke: 'o'` (open hat) | noise | dur 0.2, vel x 0.5 |
| `stroke: 'x'` (side hit) | noise | dur 0.05, vel x 0.5 |
| `kind: 'crash'` | noise | dur 0.6, vel x 0.6 |
| `kind: 'riser'` or `'sweep'` | noise | dur from `length` (max 2 s), vel x 0.4 |
| `kind: 'fill'` | drum if it has a `note`, else noise | |
| `kind: 'bass'` or `'sub'`, or pad role bass with a plain `note` | bass | first note of an array |
| `kind: 'chord'` or `'pad'`, or `note` is an array with 2+ notes, or pad role chord | chord | notes capped at 4 (same as today), `rank` = index |
| `kind: 'arp'`, `'lead'` or `'sparkle'`, or pad role lead | lead | `sparkle`: dur capped at 0.25 s |
| `kind: 'note'`, or no `kind` | by pad role (default below) | |
| Anything else (unknown `kind`, unknown `stroke` without a `note`, invalid note name) | **skipped** | counted in `report.skipped` with the reason |

  Default pad role comes from the slot id (taken from `SLOTS` when implementing): the two drum pads (kick, hihat) are `drum`, bass is `bass`, echo / pad / choir / master / encore and the mythic pads are `chord`, lead / arp are `lead`. A slot id missing from the role table is inferred from the notes (below `C3` is `bass`, an array is `chord`, otherwise `lead`) and flagged by the test, so no pad is silent by accident.
- `velocity` defaults to 0.7 and is clamped to 0.05 to 1. `length` is parsed by `parseDuration`. A missing or unreadable length uses the role default (drum 0.15 s, others 0.3 s).
- **Sound change per theme (accepted by this design).** Theme `build()` instruments (FM voices, filters, reverbs, delays, chorus) are no longer used. Every theme keeps its own notes, chords, rhythm and swing, and gets a pool voicing (below). The result: simpler, cleaner timbres. The echo pad no longer repeats. The pad and choir pads lose their effect tails. Rock loses its distortion. Hats and snares are shorter noise bursts. Pitches and timing do not change. The tension filter and the claim chime stay as they are.

#### D3. Voice allocation

| Pool instrument | Tone type | maxPolyphony | Per-step budget | Why |
|---|---|---|---|---|
| `drumSynth` | `PolySynth(MembraneSynth)` | 6 | 4 | kick, toms, snare tick; tails up to 0.3 s |
| `fxSynth` | `NoiseSynth` (single voice) | 1 | 2 | merged and spaced by 1 ms (see below) |
| `bassSynth` | `PolySynth(Synth)` | 6 | 4 | bass pad plus sub lines with release tails |
| `chordSynth` | `PolySynth(Synth)` | 40 | 16 | up to 6 chord pads x 4 notes sounding, plus tails when all change on the same bar line |
| `leadSynth` | `PolySynth(Synth)` | 12 | 8 | lead, arp and sparkle with overlapping tails |

- Voices are **pre-created** at `ensureAudio()`. `PolySynth` builds a voice the first time a note needs it, which would be node creation during playback. Prewarm = trigger N distinct notes at velocity 0, then `releaseAll()`.
- **Ledger.** Every triggered hit adds `{ note, end: t + dur + release, owners }`. At each step the engine removes finished entries, then computes `free = maxPolyphony - ledger.length`. It never asks Tone for more voices than are free, so `Max polyphony exceeded` cannot occur.
- **Merging.** Hits with the same `inst + note + offset (ms)` in one step become one hit: `vel = min(1, sqrt(sum of vel^2))`, `dur = max(dur)`, and all owners are kept. Pads that share a chord progression collapse into fewer voices.
- **Priority when over budget** (rarely needed, the numbers above are sized so that it does not happen): sort by `rank` ascending (roots first), then keep the first `min(free, budget)`. Dropped notes are counted for the test. The test must report 0 for all 5 themes with all 12 pads (Testing Strategy), and the table above is adjusted to measured peaks if not (never lower than the peak plus 10 percent).
- **Single-voice `fxSynth`**: actions are sorted by offset and each start time is forced to be at least `lastNoiseTime + 0.001`, so no two notes start at the same time or out of order.
- **Pad turned off**: `releasePadNotes(padId, Tone.now() + 0.01)` calls `triggerRelease(note, time)` for ledger entries that only this pad owns, so long chords do not ring on for bars. Entries shared with another pad stay. If another pad re-triggers the exact same note before the old scheduled release fires, that release can cut the newer note early. This is accepted because it is rare and brief.

#### D4. Gain, limiter and compressor

```
gainForPadCount(N) = 1 / Math.sqrt(Math.max(1, N))
N = 1 -> 1.000   N = 4 -> 0.500   N = 9 -> 0.333   N = 12 -> 0.289 (-10.8 dB)
```

- `padGain` is one `Tone.Gain(1)`. All five pool instruments connect to it. The callback computes `N` for the current step (pads with `from <= step < until`, previews included) and calls `padGain.gain.rampTo(target, 0.15, time)` only when `N` changed. Gain therefore follows what is actually sounding, including pads that start on the next bar.
- Chain: `padGain -> tensionFilter -> Limiter(-2) -> Destination`.
- **The compressor is removed.** Requirement 2.10 asks for a single limiter. The sqrt law already handles the sum of uncorrelated sources. The limiter catches the rest. A compressor also adds CPU and makes the level react to what is playing.
- The chime bypasses `padGain` and joins at the tension filter, so it keeps its level (-17 dB) when 12 pads play. It is soft enough that the limiter handles any overlap, and it stays audible (3.9).
- Pool instrument volumes are fixed per theme in the presets below, chosen so one pad of each type is balanced. They are starting values to tune by ear.

#### D5. Previews

A preview is a pad id in `activePads` with `from = nextBar` and `until = from + 40` (5 s / 0.125 s). It counts toward `N` like any pad. The existing 5 s `setTimeout` (`finishPreview`) stays for the UI state (`previewId`, message, clock stop). When the callback reaches `until`, it removes the pad and releases its notes. Starting another preview or turning on the pad removes the current preview first, as today. Speed changes during a preview keep the current behavior (restart the preview).

#### D6. Theme switch

`engine.switchTheme(newTheme, stillPlayingIds)` does no node work. When the Transport is running and pads are playing:

```
atStep ← first bar boundary at least 6 steps away          // 4 for the fade, 2 for lookahead
themeSwitch ← { themeId: newTheme.id, atStep }
FOR pads locked in the new theme: pad.until ← atStep       // they stop exactly when the old tables stop
```

The callback runs the switch in three moments (all in audio time):

```
step == atStep - 4:  fade out    padGain: cancelAndHold, then linear ramp to 0 over ~0.15 s
step == atStep - 1:  re-voice    applyVoicing(newThemeId)   // set() only, gain is 0 here
                                 padGain ramps back up to gainFor(N) so it is full at atStep
step == atStep:      soundThemeId ← newThemeId               // tables of the new theme from now on
```

- Why fade first: the callback runs about 0.1 s ahead of the audio (lookahead). `set()` takes effect when called, so it is made while the gain is 0, never while a note is audible. Changing oscillator type on a sounding voice would click.
- The cost is a short dip of about 0.4 s at the end of the old bar. This is the "short fade at a bar boundary" allowed by 2.9.
- Allowed oscillator types are `sine`, `triangle`, `square`, `sawtooth` only. `fat*`, `pwm` and `fm*` types create new internal nodes when set.
- If the Transport is stopped or no pad plays, the voicing is applied immediately (silence).
- Pads not locked in the new theme keep their `activePads` entry. Only the table lookup changes.

#### D7. Lifecycle

- `ensureAudio()` runs once, lazily, after `await Tone.start()` in the click handlers (`handleSlotClick`, `startPreview`). It creates and wires everything (pool, prewarm, gain, filter, limiter, chime, sequence) and sets `transport.bpm.value = 120`. `playVictoryBurst` only needs the output and chime part (`ensureOutput()`), so a claim before any pad still works. The chime is also created here, so it is never built during playback.
- The sequence is started at 0 once and never stopped or disposed during use. The Transport starts when the first pad turns on and stops when none is active (or on Stop All). The pending theme switch, pending speeds and `from`/`until` markers are reset when the Transport stops.
- Unmount: stop the Transport, `cancel()`, dispose the sequence, pool, gain, tension loop, filter, limiter and chime, clear compile timers, and clear the preview timer. Nothing else holds audio objects. The module-level compiled cache holds only plain data and stays.

### Pool Definition and Per-Theme Voicing Presets

```js
// Created once in ensureAudio(). Lightweight types only: no FMSynth, no effects.
drumSynth  = new Tone.PolySynth(Tone.MembraneSynth)     // maxPolyphony 6
fxSynth    = new Tone.NoiseSynth({ noise: { type: 'white' } })   // type never changes
bassSynth  = new Tone.PolySynth(Tone.Synth)             // maxPolyphony 6
chordSynth = new Tone.PolySynth(Tone.Synth)             // maxPolyphony 40
leadSynth  = new Tone.PolySynth(Tone.Synth)             // maxPolyphony 12
```

Presets are applied with `set()` and `volume.value`. Every attack is at least 0.015 s and every release is between 0.08 and 0.4 s (3.11). Theme ids below are placeholders for the ids in `THEMES`; unknown ids use the `default` preset, and the test fails if a theme has no preset.

| Theme | drum (pitchDecay, octaves, decay, vol dB) | noise (decay, vol dB) | bass (osc, vol) | chord (osc, attack, release, vol) | lead (osc, vol) |
|---|---|---|---|---|---|
| Stand Synth | 0.05, 6, 0.30, -6 | 0.08, -20 | sawtooth, -12 | sawtooth, 0.02, 0.30, -22 | square, -16 |
| Jazz | 0.03, 3, 0.20, -10 | 0.06, -24 | triangle, -10 | triangle, 0.03, 0.35, -16 | sine, -12 |
| Rock | 0.06, 8, 0.35, -4 | 0.12, -16 | sawtooth, -14 | square, 0.02, 0.25, -24 | sawtooth, -18 |
| Lo-Fi Chill | 0.04, 4, 0.30, -8 | 0.09, -22 | sine, -9 | triangle, 0.04, 0.40, -18 | triangle, -14 |
| Dark Synth | 0.08, 8, 0.45, -6 | 0.15, -20 | square, -16 | sawtooth, 0.08, 0.40, -22 | sawtooth, -18 |

All envelopes also use `sustain` 0.3 to 0.5 (bass and chord) and `decay` 0.15 to 0.3. Fixed instrument settings: `NoiseSynth` envelope attack 0.015, sustain 0.2; `MembraneSynth` sustain 0.01.

### Sequencer Callback Pseudocode

```
masterSequence = new Tone.Sequence(onStep, [0, 1, ..., 15], '16n').start(0)

FUNCTION onStep(time)                                   // time = exact audio time of this step
  TRY
    step ← globalStepAt(time)
    runBarTasks(step, time)                             // theme switch moments, see D6
    hits ← []
    nowCount ← 0
    FOR EACH (padId, pad) IN activePads
      TRY
        IF step >= pad.until THEN
          releasePadNotes(padId, time) ; activePads.delete(padId) ; CONTINUE
        IF step < pad.from THEN CONTINUE
        IF pad.pendingSpeed AND step >= pad.pendingSpeed.atStep THEN
          pad.speed ← pad.pendingSpeed.speed ; pad.pendingSpeed ← null
        nowCount ← nowCount + 1
        compiled ← compiledCache[soundThemeId][padId][pad.speed]
        actions ← compiled AND compiled.table[step MOD compiled.loopSteps]
        IF actions THEN FOR EACH a IN actions: hits.push({ ...a, owner: padId })
      CATCH err → warnOnce('pad ' + padId, err)         // other pads continue
    updateGain(nowCount, time)                          // ramp only when the count changed
    playHits(hits, time)
  CATCH err → warnOnce('step', err)                     // the sequence itself keeps looping

FUNCTION playHits(hits, time)
  merged ← mergeHits(hits)                              // same inst + note + offset -> one hit
  FOR EACH inst IN ['drum', 'noise', 'bass', 'chord', 'lead']
    TRY
      list ← merged WHERE inst
      pruneLedger(inst, time)
      room ← MIN(MAX_VOICES[inst] - ledger[inst].length, STEP_BUDGET[inst])
      list ← SORT list BY rank ASC                      // roots first
      list ← FIRST room OF list                         // never ask Tone for voices that are not free
      SORT list BY offset ASC                           // single-voice instrument needs increasing times
      FOR EACH h IN list
        TRY
          t ← time + h.offset
          IF inst == 'noise' THEN t ← MAX(t, lastNoiseTime + 0.001) ; lastNoiseTime ← t
          trigger(inst, h, t)                           // always passes t, never Tone.now()
          ledger[inst].push({ note: h.note, end: t + h.dur + RELEASE[inst], owners: h.owners })
        CATCH err → warnOnce(inst + ' ' + h.note, err)  // one bad note never stops the others
    CATCH err → warnOnce('inst ' + inst, err)
```

`trigger` calls `drumSynth/bassSynth/chordSynth/leadSynth.triggerAttackRelease(note, dur, t, vel)` and `fxSynth.triggerAttackRelease(dur, t, vel)`. `warnOnce` logs each distinct key once, so a failing note cannot flood the console at 8 steps per second.

The engine functions called by the component:

```
engine.ensureAudio()                       engine.addPad(padId, speed, {preview})   // returns start step/time
engine.removePad(padId)                    engine.setSpeed(padId, speed)            // pendingSpeed on next bar
engine.switchTheme(themeId, keepIds)       engine.stopAll()
engine.setTension(on)  (unchanged logic)   engine.playChime(rootNote)  (unchanged logic)
engine.dispose()
```

### Error Handling

| Level | Guard | What happens on failure |
|---|---|---|
| Whole step | `try/catch` in `onStep` | warn once, next step runs normally |
| One pad | `try/catch` per pad in the loop | that pad skips this step only |
| One instrument | `try/catch` per instrument in `playHits` | other instruments still play |
| One note | `try/catch` per trigger | that note is skipped, ledger unchanged |
| Compile, one event | `try/catch` per event | event is reported as skipped, rest of the pad compiles |
| Compile, one pad or one `build()` | `try/catch` per pad and speed | that table is `null`, the pad is silent for that speed, warned once, others unaffected |
| Pool build, gain ramp, theme switch, speed change, `setTension`, chime, `stopAll`, `dispose` | `try/catch` around each Tone call | warn, UI stays usable; handlers set `Audio error:` message where they do today |

Unreadable data (bad time, bad length, unknown kind or stroke, invalid note name) is never guessed: it is skipped and reported.

### Beginner-Friendly Code Rules

Keep functions short, one job each, with a comment above each block saying what it does and why (for example why the fade comes before `set()`). Use named constants (`STEPS_PER_BAR`, `MAX_VOICES`, `STEP_BUDGET`, `PRESETS`) instead of numbers in the code. Keep the existing file header comment style, and update the header text to describe the shared sequence and pool. Use only Tone.js 15.1.22 APIs and no new dependencies.

## Testing Strategy

### Validation Approach

First check the data assumptions and surface the current failure on unfixed code (exploration). Then verify the fix with pure-logic tests in Node, a mock-based engine test, and manual listening checks. Plain scripts with a seeded random loop are used for the property checks, so no new dependency is added. The test scripts are new files under `scripts/` and are not part of the app bundle.

### Exploratory Bug Condition Checking

**Goal**: Confirm the assumptions the design depends on, and observe the bug before the fix.

**Test Plan**:
1. **Data probe (first task)**: a Node script using the project's Vite config and `ssrLoadModule` with `tone` aliased to `scripts/mockTone.js`. For each of 5 themes x 12 pads, call `build(sink)` and print the track's keys, `length`, a sample of `events`, and whether `withNoteSpeed` keeps `events`. This confirms `events`, `length`, event time format (`bar:beat:sixteenth`), and the real `kind`, `stroke` and `note` values.
2. **Bug reproduction in the browser (unfixed code)**: turn on 4, 8, 12 pads in each theme, watch static and the Web Audio panel (Chrome DevTools, Web Audio tab) node count rising per pad, and the console for `Max polyphony exceeded`.

**Test Cases**:
1. **Probe passes**: every pad exposes `events` and `length`. Fails if `events` is missing, which sends the scope back to the user (will fail on a theme that hides its events).
2. **12 pads in the browser**: audible break-up (will fail on unfixed code).
3. **Node count**: grows when pads or speeds are first used (will fail on unfixed code).
4. **Polyphony**: warning with several chord pads (may fail on unfixed code).

**Expected Counterexamples**:
- Node count increases on each first pad start and first speed change.
- Static and clipping at 8 to 12 pads.
- Possible causes: per-pad `Part` and instruments, lazy `PolySynth` voices, coarse trim.

### Fix Checking

**Goal**: For all states with 4 or more active pads, the fixed engine behaves as in Property 1.

**Pseudocode:**
```
FOR ALL X WHERE isBugCondition(X) DO
  result := engine_fixed(X)
  ASSERT noPerPadTimers(result) AND poolIsFixed(result)
     AND gain(result) = 1 / sqrt(N) AND noNodesCreatedAfterStart(result)
     AND droppedNotes(result) = 0 AND allPadsAudible(result)
END FOR
```

### Preservation Checking

**Goal**: For all states below 4 pads, and for all UI behavior, the fixed component keeps the same results.

**Pseudocode:**
```
FOR ALL X WHERE NOT isBugCondition(X) DO
  ASSERT notes(original, X) = notes(fixed, X)       // pitch, step, offset, bar order
END FOR
```

**Testing Approach**: Property-style checks are used for note-for-note fidelity because they cover many pad, speed and join-time combinations (3 speeds x 12 pads x 5 themes x many joins) that hand-written cases would miss.

**Test Plan**: Build the expected note list straight from the raw source events (same time parsing, the same wrap rule as `Tone.Part` loop) and compare it with the table-driven planner for each combination.

**Test Cases**:
1. **Fidelity**: planner output equals the reference for every theme, pad and speed.
2. **UI contract**: `BeatboxStudio` props, messages and JSX unchanged (diff review plus the manual checks).
3. **Locks and unlocks**: unlock cost and per-theme unlock still work (manual).
4. **Tension and chime**: filter pulses on beats, chime plays with 0 pads (manual).

### Unit Tests

Run by `node scripts/check-beatbox.mjs`, which loads the module through Vite `ssrLoadModule` (exports pure helpers and `createEngine` for tests only).
- `parseBBS`, `parseLength`, `parseDuration`: normal values, `0:0:2.67`, bad input.
- `routeEvent`: every `kind` and `stroke` in the table, plus unknown ones (must be skipped and reported), note arrays, invalid note names.
- **Compile all**: 5 themes x 12 pads x 3 speeds compile without throwing. Every mapped event has `inst` in the pool, `0 <= step < loopSteps`, `0 <= offset < 0.125`. `mapped + skipped = total` (no silent loss). Unknown `kind` / `stroke` list is printed and must be empty or on a short reviewed allowlist.
- **Swing**: `0:0:2.67` gives step 2 and offset about 0.0837.
- **Loop lengths**: `1m`/`2m`/`4m` give 16/32/64 steps, and 0.5x and 2x give double and half. Maximum is 128.
- **Gain law**: N = 0..12 gives `1 / sqrt(max(1, N))`.
- **Presets**: every theme id has a preset, only basic oscillator types, attacks at least 0.015 s, releases within 0.08 to 0.4 s.

### Property-Based Tests

Seeded random loops in the same script:
- **Alignment**: for random join steps, speeds and themes, the notes planned for steps 0 to 255 equal the reference timeline computed from raw events. A pad joined at any bar gives the same notes as a pad that was always on.
- **Voice budget**: simulate all 12 pads, and 1000 random pad subsets, for 8 bars in every theme and speed mix. At every step `requested <= maxPolyphony[inst]`, dropped notes (budget) = 0 for the full set, and when pressure is forced (small test limits) chord roots always survive before upper notes.
- **Merge**: merged hits never increase the voice count, never have `vel > 1`, and keep the longest `dur`.
- **Mock-engine node count**: with `mockTone.js` counting constructors, voices and disposals, call `ensureAudio()`, then run random sequences of `addPad`, `removePad`, `setSpeed`, `switchTheme`, previews and `stopAll` while stepping the captured sequence callback with a fake clock. Created and disposed counts must not change after `ensureAudio()`, and no trigger may be called without a `time`.
- **Fault isolation**: a mock whose `triggerAttackRelease` throws on random calls must not stop later steps or other pads.

### Integration Tests

Manual, with all 12 pads, on PC (Chrome) and a phone (iOS Safari and Android Chrome):
- **All 12 pads in each theme**: no static, clicks or dropouts for at least 2 minutes. Console has no `Max polyphony exceeded` and no repeated warnings. Each pad is still audible when soloed against the full mix.
- **Web Audio node count** (Chrome DevTools, Web Audio tab): the count after the first click stays constant while toggling pads, previewing, changing speeds and switching themes.
- **Gain**: adding pads makes the mix smoothly quieter without steps or pumping; the meter or limiter reduction stays small.
- **Multi-bar and speed**: 4-bar chord pads change chords on the right bar when joined late. 0.5x, 1x, 2x on a playing pad changes on the next bar with no drift. Swung hats keep their feel.
- **Theme switch**: while 8 pads play, switch each theme pair. The dip is short, the change lands on a bar line, locked pads stop with the same message.
- **Preview**: a locked pad previews for exactly 5 s on the next bar and then stops, counted in gain.
- **Tension and chime**: tension pulse works with 12 pads; the chime is clear with 0 and with 12 pads.
- **Cleanup**: Stop All silences everything including long notes. Switching Real and Demo mode leaves no sound.
- **First-click delay**: on the phone, the first pad start has no audible delay or glitch (the idle compile finished or the sync fallback is acceptable).

### Risks and Open Items

- Event shape, `track.events`, `withNoteSpeed` output and slot ids are assumed from the task description, not read from the theme files. Task 1 (data probe) confirms them before coding. If `events` is not available, the scope needs a decision from the user.
- If a theme `build()` creates a `Tone.Reverb`, disposing it right away may log a pending-generation error. The probe will show this. The fallback is to await the node's `ready` promise before disposing it.
- Preset volumes and polyphony numbers are starting values. They are fixed by the voice-budget simulation and by listening tests.
