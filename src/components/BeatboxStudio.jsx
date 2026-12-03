// BeatboxStudio.jsx — the Incredibox-style stage for "In a Silent Way"
//
// What this file does:
//   1. Shows 5 music themes (Stand Synth, Jazz, Rock, Lo-Fi Chill, Dark Synth).
//      The sounds for each theme live in src/music/themes/.
//   2. Shows 12 pads per theme: 2 free starters, 6 standard pads, two
//      premium evolutions (Master and Grand Encore) and two endgame Mythic
//      pads (built in src/music/evolutions.js). Unlocks are PER THEME:
//      buying a pad in Jazz doesn't unlock the same pad in Rock.
//   3. Clicking a locked pad spends Music Tokens to unlock it.
//      Clicking an unlocked slot turns its loop on or off.
//      Locked slots have a "Preview (5s)" button to hear them before buying.
//   4. All loops run on Tone's Transport at 120 BPM. New loops, previews and
//      theme switches start on the next bar, so everything stays in sync.
//      Each slot also has a note speed (0.5x, 1x, 2x) that makes its notes
//      come slower or faster while staying on the beat.
//   5. "Stop All" clears the stage. In Demo Mode, "Unlock All Beats" opens
//      every slot for free.

import { useEffect, useRef, useState } from 'react'
import * as Tone from 'tone'
import { THEMES, getTheme } from '../music/themes'
import { withNoteSpeed } from '../music/patterns'
import { ALL_UNLOCK_KEYS, SLOTS, isSlotUnlocked, unlockKey } from '../music/pads'

// ─── Settings ───────────────────────────────────────────────────────────────
const BPM = 120

// How long a stopped instrument is kept so its last notes can ring out
const FADE_SECONDS = 4

// How long a locked slot plays when previewed
const PREVIEW_SECONDS = 5

// Note-speed choices for each slot (1 = normal)
const NOTE_SPEEDS = [0.5, 1, 2]

// The master "tension" filter: wide open normally, pulsing between these
// two values while the player is outside drawing a capture trail
const OPEN_FILTER_HZ = 20000
const TENSION_HIGH_HZ = 2400
const TENSION_LOW_HZ = 700

// The 12 pads and their prices live in src/music/pads.js (shared with
// App.jsx and the achievements). Badge labels for the premium tiers:
const TIER_LABELS = { master: 'Master', encore: 'Encore', mythic: 'Mythic' }

// ─── Mixing safety (keeps 4–6 heavy loops clean on PC and phones) ───────────
const MAX_CHORD_NOTES = 4         // a chord plays at most 4 notes at once
const VOICE_LIMIT = 12            // voices per chord synth (sounding + fading)
const MAX_RELEASE_SECONDS = 0.4   // note tails end quickly so voices free up
const MIN_NOTE_GAP = 0.001        // single-note synths: notes at least 1 ms apart
const PADS_BEFORE_TRIM = 2        // up to 2 pads play at full volume...
const TRIM_DB_PER_EXTRA_PAD = 2   // ...each extra pad lowers the whole mix by 2 dB
const MAX_TRIM_DB = 12            // but never by more than 12 dB in total

// ─── The scheduling time of the loop callback that is running right now ─────
// Tone.js calls each loop's callback slightly ahead of time with an exact
// `time`. Every note inside it must use that `time` (Tone.now() would be
// early and out of step, and Tone warns "Events scheduled inside of
// scheduled callbacks should use the passed in scheduling time").
// While a callback runs, its time is stored here, so a note that forgot to
// pass a time gets the right one. It is null outside callbacks.
let currentCallbackTime = null

// Run `fn` as a scheduled callback at `time`, remembering that time
function runAtTime(time, fn) {
  const previous = currentCallbackTime
  currentCallbackTime = time
  try {
    fn()
  } catch (err) {
    console.warn('A scheduled note was skipped:', err) // the loop keeps going
  } finally {
    currentCallbackTime = previous
  }
}

// Wrap a loop (Tone.Part) so its callback always runs through runAtTime
function wrapPartCallback(track) {
  const original = track.part.callback
  track.part.callback = (time, event) => runAtTime(time, () => original(time, event))
}

// A Tone time value (number or text like '8n') in seconds
function toSeconds(value) {
  return Tone.Time(value).toSeconds()
}

// The time a note should play at: the one it was given, else the running
// callback's time, else "now" (only for notes played outside any loop)
function resolveTime(time) {
  if (time !== undefined) return toSeconds(time)
  return currentCallbackTime !== null ? currentCallbackTime : Tone.now()
}

// Fill in a missing time argument (at position `index`) for one method
function fillMissingTime(synth, method, index) {
  const original = synth[method]
  if (typeof original !== 'function') return
  const bound = original.bind(synth)
  synth[method] = (...args) => {
    args[index] = resolveTime(args[index])
    return bound(...args)
  }
}

// ─── Smooth envelopes ───────────────────────────────────────────────────────
// A note that starts or stops instantly makes the speaker jump, which you
// hear as a click. A tiny fade-in (attack) and fade-out (release) fixes it.
const MIN_ATTACK_SECONDS = 0.015
const MIN_RELEASE_SECONDS = 0.08

// The smoothed { attack, release } for an envelope's settings
function smoothedTimes(envelope) {
  const attack = Math.max(MIN_ATTACK_SECONDS, toSeconds(envelope.attack))
  const release = Math.min(MAX_RELEASE_SECONDS, Math.max(MIN_RELEASE_SECONDS, toSeconds(envelope.release)))
  return { attack, release }
}

// Smooth one envelope in place (attack ≥ 15 ms, release 80–400 ms)
function smoothEnvelope(envelope) {
  if (!envelope) return
  const { attack, release } = smoothedTimes(envelope)
  envelope.attack = attack
  envelope.release = release
}

// ─── Chord synths (PolySynth): voices, chord size, tails and timing ─────────
function limitPolySynth(synth) {
  synth.maxPolyphony = VOICE_LIMIT

  // Smooth every voice's envelopes (attack ≥ 15 ms, release 80–400 ms)
  const options = synth.get()
  const changes = {}
  if (options.envelope) changes.envelope = smoothedTimes(options.envelope)
  if (options.modulationEnvelope) changes.modulationEnvelope = smoothedTimes(options.modulationEnvelope)
  if (Object.keys(changes).length > 0) synth.set(changes)

  // Every other way of playing or stopping notes gets an exact time too
  fillMissingTime(synth, 'triggerAttack', 1)   // (notes, time)
  fillMissingTime(synth, 'triggerRelease', 1)  // (notes, time)
  fillMissingTime(synth, 'releaseAll', 0)      // (time)

  // Chords: at most 4 notes, and never more than the voices that are free.
  // Tone.js drops notes it has no voice for (and logs a warning); checking
  // first means we choose what to leave out: the top notes (in our voicings
  // those are octave doubles), never the root.
  const original = synth.triggerAttackRelease.bind(synth)
  synth.triggerAttackRelease = (notes, duration, time, velocity) => {
    try {
      const busy = Number.isFinite(synth.activeVoices) ? synth.activeVoices : 0
      const free = Math.max(0, VOICE_LIMIT - busy)
      const list = Array.isArray(notes) ? notes : [notes]
      const playable = list.slice(0, Math.min(MAX_CHORD_NOTES, free))
      if (playable.length === 0) return synth // every voice is busy: skip quietly
      return original(Array.isArray(notes) ? playable : playable[0], duration, resolveTime(time), velocity)
    } catch (err) {
      console.warn('Chord skipped:', err)
    }
  }
}

// ─── Single-note synths (Synth, FMSynth, MembraneSynth, NoiseSynth, ...) ────
// A single-note synth can't start two notes at the same moment, or a note
// earlier than the one before it: Tone.js throws an error, and the loop
// stutters. This guard nudges any such note 1 ms after the previous one.
function guardSingleNoteSynth(synth) {
  smoothEnvelope(synth.envelope)
  smoothEnvelope(synth.modulationEnvelope)

  // Where the time argument sits: NoiseSynth is (duration, time) and
  // (time) to start; every other synth is (note, duration, time) and
  // (note, time) to start. Releasing is (time) for all of them.
  const isNoise = synth instanceof Tone.NoiseSynth
  const timeIndex = isNoise ? 1 : 2
  fillMissingTime(synth, 'triggerAttack', isNoise ? 0 : 1)
  fillMissingTime(synth, 'triggerRelease', 0)

  const original = synth.triggerAttackRelease.bind(synth)
  let lastTime = 0

  synth.triggerAttackRelease = (...args) => {
    try {
      let time = resolveTime(args[timeIndex])
      if (time <= lastTime) time = lastTime + MIN_NOTE_GAP // always move forward
      lastTime = time
      args[timeIndex] = time
      return original(...args)
    } catch (err) {
      console.warn('Note skipped:', err)
    }
  }
}

// ─── Apply the safety rules to every instrument a theme built ───────────────
// (Filters, delays and other effects have no triggerAttackRelease, so they
// are left alone.)
function hardenInstruments(nodes) {
  nodes.forEach((node) => {
    try {
      if (node instanceof Tone.PolySynth) limitPolySynth(node)
      else if (node && typeof node.triggerAttackRelease === 'function') guardSingleNoteSynth(node)
    } catch (err) {
      console.warn('Could not tune an instrument:', err) // it still plays, just untuned
    }
  })
}

// ─── The component ──────────────────────────────────────────────────────────
// Props:
//   tokens              — how many Music Tokens the player has
//   unlockedIds         — list of "themeId:padId" keys the player owns
//   onUnlock(key, cost) — asks App to spend tokens; returns true if it worked
//   onUnlockAll()       — only given in Demo Mode: unlocks every pad in every theme
//   themeId            — the selected theme
//   onThemeChange(id)  — tells App the player picked another theme
//   accentColor        — the player's color: tints the glow of playing pads
//   tension            — true while the player is out drawing a capture trail
//   claimBurstId       — goes up on every claim: plays a soft chime
function BeatboxStudio({
  tokens, unlockedIds, onUnlock, onUnlockAll, themeId, onThemeChange,
  accentColor = '#8b5cf6', tension = false, claimBurstId = 0,
}) {
  const theme = getTheme(themeId)

  // Which slots are playing right now (used to draw the glow)
  const [playingIds, setPlayingIds] = useState([])

  // Which locked slot is being previewed (null = none)
  const [previewId, setPreviewId] = useState(null)

  // A short message under the stage ("Unlocked!", "Need more tokens", ...)
  const [message, setMessage] = useState('')

  // Each slot's note speed, e.g. { bass: 2 }. Slots not listed play at 1x.
  // The ref copy is what the audio code reads, so it is always up to date.
  const [noteSpeeds, setNoteSpeeds] = useState({})
  const noteSpeedsRef = useRef({})

  // The same playing list in a ref, so click handlers always see the latest value
  const playingRef = useRef([])

  // Tone.js objects live in refs: they are not shown on screen, so changing
  // them should not re-render the component.
  const masterRef = useRef(null)          // shared output: { input, nodes }
  const entriesRef = useRef({})           // slot id → that pad's reusable instruments (this theme)
  const tracksRef = useRef({})            // slot id → { entry, track } playing in that slot
  const retiringRef = useRef(new Set())   // old-theme entries waiting to be freed
  const previewRef = useRef(null)         // { slotId, entry, track, timer } while previewing
  const tensionRef = useRef(tension)      // is the player out drawing a trail?
  const tensionLoopRef = useRef(null)     // the beat-by-beat filter dip (Tone.Loop)
  const burstRef = useRef(null)           // { chime, filter } for the soft claim chime

  const isEverythingUnlocked = ALL_UNLOCK_KEYS.every((key) => unlockedIds.includes(key))

  // ── Shared output (created the first time it is needed) ───────────────────
  // All loops → tension filter → trim → compressor → limiter → speakers.
  //   - The tension filter is wide open normally; while the player is out
  //     drawing a capture trail it pulses lower to build suspense.
  //   - The trim turns the whole mix down a little as more pads play.
  //   - The compressor (-18 dB threshold, 3:1) glues the loops together.
  //   - The limiter (-2 dB) stops the peaks from ever clipping.
  // These are made once and shared by every pad (never rebuilt per pad).
  function getMaster() {
    if (!masterRef.current) {
      const limiter = new Tone.Limiter(-2).toDestination()
      const compressor = new Tone.Compressor({
        threshold: -18,
        ratio: 3,
        attack: 0.01,
        release: 0.2,
      }).connect(limiter)
      const trim = new Tone.Volume(0).connect(compressor)
      const tensionFilter = new Tone.Filter(OPEN_FILTER_HZ, 'lowpass').connect(trim)
      masterRef.current = {
        input: tensionFilter,
        tensionFilter,
        trim,
        nodes: [tensionFilter, trim, compressor, limiter],
      }
      if (tensionRef.current) setTension(true) // the player was already outside
    }
    return masterRef.current.input
  }

  // ── Turn the mix down 2 dB for each pad beyond the first 2 ────────────────
  // (a preview counts as a pad). Call this whenever pads start or stop.
  function updateTrim() {
    try {
      const master = masterRef.current
      if (!master) return
      const sounding = playingRef.current.length + (previewRef.current ? 1 : 0)
      const extraPads = Math.max(0, sounding - PADS_BEFORE_TRIM)
      const trimDb = -Math.min(MAX_TRIM_DB, extraPads * TRIM_DB_PER_EXTRA_PAD)
      master.trim.volume.rampTo(trimDb, 0.2) // a short glide, so there's no click
    } catch (err) {
      console.warn('Volume trim failed:', err)
    }
  }

  // ── Map → music: tension while a capture trail is open ────────────────────
  // On every beat the filter dips from bright to dark, so the whole mix
  // "breathes" nervously. When the trail closes, the filter opens again.
  function setTension(on) {
    try {
      const master = masterRef.current
      if (!master) return // no music has been made yet
      const frequency = master.tensionFilter.frequency

      if (on && !tensionLoopRef.current) {
        // Every change uses the callback's `time` (never Tone.now()), and the
        // filter always GLIDES: a quick 30 ms rise, then a slow fall. A sudden
        // jump in a filter's frequency can be heard as a click.
        tensionLoopRef.current = new Tone.Loop((time) => runAtTime(time, () => {
          frequency.cancelAndHoldAtTime(time) // continue from wherever it is now
          frequency.linearRampToValueAtTime(TENSION_HIGH_HZ, time + 0.03)
          frequency.exponentialRampToValueAtTime(TENSION_LOW_HZ, time + 0.45)
        }), '4n').start()
      } else if (!on && tensionLoopRef.current) {
        tensionLoopRef.current.dispose()
        tensionLoopRef.current = null
        frequency.cancelAndHoldAtTime(Tone.now()) // freeze, then glide back open
        frequency.rampTo(OPEN_FILTER_HZ, 0.6)
      }
    } catch (err) {
      console.warn('Tension effect failed:', err) // the music just stays as it is
    }
  }

  // ── Map → music: a soft, warm chime when turf is claimed ──────────────────
  // A gentle major-7th-plus-9th chord (root, 3rd, 5th, 7th, 9th) on the
  // current theme's root note, played on a soft triangle synth behind a warm
  // 900 Hz low-pass filter. The notes are rolled 60 ms apart for a shimmer.
  // It plays right away, even with no loops on.
  const CHIME_INTERVALS = [0, 4, 7, 11, 14] // semitones above the root

  function playVictoryBurst() {
    try {
      if (Tone.getContext().state !== 'running') return // audio not started yet
      getMaster()
      if (!burstRef.current) {
        const filter = new Tone.Filter(900, 'lowpass').connect(masterRef.current.input)
        const chime = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.08, decay: 0.3, sustain: 0.4, release: MAX_RELEASE_SECONDS },
        }).connect(filter)
        chime.volume.value = -17
        hardenInstruments([chime])
        burstRef.current = { chime, filter }
      }

      // The theme's root note, moved into octave 4 so the chime sits mid-range
      const rootMidi = 60 + (Tone.Frequency(theme.slots.encore.chords[0][0]).toMidi() % 12)
      const start = Tone.now() + 0.02
      CHIME_INTERVALS.forEach((interval, i) => {
        const note = Tone.Frequency(rootMidi + interval, 'midi').toNote()
        burstRef.current.chime.triggerAttackRelease(note, 0.5, start + i * 0.06, 0.7)
      })
    } catch (err) {
      console.warn('Claim chime failed:', err)
    }
  }

  // Run the tension effect when the map says a trail opened or closed
  useEffect(() => {
    tensionRef.current = tension
    setTension(tension)
  }, [tension])

  // Play the victory burst each time the claim counter goes up
  const lastBurstIdRef = useRef(claimBurstId)
  useEffect(() => {
    if (claimBurstId === lastBurstIdRef.current) return
    lastBurstIdRef.current = claimBurstId
    playVictoryBurst()
  }, [claimBurstId])

  // ── A pad's instruments for the current theme: built ONCE, then reused ────
  // Creating and destroying synths and effects while music plays is what
  // causes clicks and pops. So each pad's instruments are built the first
  // time that pad is played (or previewed) in a theme, and then kept:
  // turning the pad off and on again, or changing its note speed, reuses
  // the very same synths. They are only thrown away (once silent) when you
  // switch to another theme, or when the studio closes.
  //
  // An "entry" is { themeId, slotId, base, bySpeed, silenceEventId }:
  //   base    — the pad's loop at normal speed (with its instruments)
  //   bySpeed — the loop at each note speed used so far: { 1: base, 2: ... }
  function getEntry(slotId, themeToUse) {
    const existing = entriesRef.current[slotId]
    if (existing && existing.themeId === themeToUse.id) return existing
    if (existing) retireEntries([existing], 0) // left over from another theme

    Tone.getTransport().bpm.value = BPM // note lengths like '8n' depend on the tempo
    const base = themeToUse.slots[slotId].build(getMaster())
    hardenInstruments(base.nodes) // voice limits, smooth envelopes, collision guard
    wrapPartCallback(base)
    const entry = { themeId: themeToUse.id, slotId, base, bySpeed: { 1: base }, silenceEventId: undefined }
    entriesRef.current[slotId] = entry
    return entry
  }

  // ── The pad's loop at a note speed (a new loop, but the SAME instruments) ─
  // withNoteSpeed throws away the loop it is given and makes a new one, so we
  // hand it a copy with a harmless stand-in, keeping the original loop safe.
  function trackAtSpeed(entry, speed) {
    if (!entry.bySpeed[speed]) {
      const sped = withNoteSpeed({ ...entry.base, part: { dispose() {} } }, speed)
      wrapPartCallback(sped)
      entry.bySpeed[speed] = sped
    }
    return entry.bySpeed[speed]
  }

  // Every loop (one per note speed) an entry has
  function entryParts(entry) {
    return Object.values(entry.bySpeed).map((track) => track.part)
  }

  // Cancel an entry's planned "release all notes" event, if it has one
  function clearSilence(entry) {
    if (entry.silenceEventId !== undefined) {
      Tone.getTransport().clear(entry.silenceEventId)
      entry.silenceEventId = undefined
    }
  }

  // ── Throw away a theme's instruments once they have gone quiet ────────────
  // `afterSeconds` is how long until they stop; FADE_SECONDS more lets the
  // last notes ring out, so nothing is cut off while still sounding.
  function retireEntries(entries, afterSeconds) {
    entries.forEach((entry) => {
      retiringRef.current.add(entry)
      entry.disposeTimer = setTimeout(() => disposeEntry(entry), (afterSeconds + FADE_SECONDS) * 1000)
    })
  }

  // ── Free an entry's instruments and loops for good ────────────────────────
  function disposeEntry(entry) {
    if (entry.disposed) return
    entry.disposed = true
    try {
      clearTimeout(entry.disposeTimer)
      retiringRef.current.delete(entry)
      clearSilence(entry)
      entryParts(entry).forEach((part) => part.dispose())
      entry.base.nodes.forEach((node) => node.dispose())
    } catch (err) {
      console.warn('Could not free a pad:', err)
    }
  }

  // ── Forget every loop's old start/stop history ────────────────────────────
  // Used when the clock restarts from zero: without this, a loop that once
  // played from (say) bar 2 to bar 6 would play that stretch again.
  function resetAllParts() {
    const entries = [...Object.values(entriesRef.current), ...retiringRef.current]
    entries.forEach((entry) => {
      entryParts(entry).forEach((part) => {
        try {
          part.cancel(0)
        } catch (err) {
          console.warn('Could not reset a loop:', err)
        }
      })
    })
  }

  // ── The transport time of the next bar line ───────────────────────────────
  function nextBar() {
    const transport = Tone.getTransport()
    const bar = Tone.Time('1m').toSeconds()
    return Math.ceil((transport.seconds + 0.05) / bar) * bar
  }

  // ── Start a track at transport time `at`, in step with the bar count ──────
  // The offset makes a 4-bar loop that starts on bar 6 begin at its own
  // bar 2 (6 ÷ 4 leaves 2). That way every loop agrees on which chord
  // the song is on, no matter when it was switched on.
  function startTrackAt(track, at) {
    const loopSeconds = Tone.Time(track.length).toSeconds()
    track.part.start(at, at % loopSeconds)
  }

  // ── Start a pad's loop: at `at`, on the next bar, or right away ───────────
  // (right away = nothing is playing yet, so the clock starts with it)
  // Returns the transport time the loop starts at.
  function playTrack(entry, track, at = null) {
    const transport = Tone.getTransport()
    transport.bpm.value = BPM
    clearSilence(entry) // a pad turned back on must not be silenced by an old stop

    if (transport.state !== 'started') {
      resetAllParts() // so nothing from an earlier session replays
      track.part.start(0)
      transport.start('+0.1')
      return 0
    }

    const when = at === null ? nextBar() : at
    track.part.cancel(when) // drop a stop already planned for that moment
    startTrackAt(track, when)
    return when
  }

  // ── Stop a pad's loop (its instruments are kept for next time) ────────────
  // at = transport time to stop at, or null to stop right now.
  // silence = also release any held notes (not wanted when the same
  // instruments carry straight on, e.g. a note-speed change).
  function stopTrack(entry, track, at = null, silence = true) {
    const transport = Tone.getTransport()
    const release = entry.base.silence

    if (at === null) {
      track.part.stop()
      clearSilence(entry)
      if (silence && release) release()
    } else {
      track.part.stop(at)
      if (silence && release) {
        clearSilence(entry)
        entry.silenceEventId = transport.scheduleOnce(
          (time) => runAtTime(time, () => release(time)),
          at
        )
      }
    }
  }

  // ── Stop the clock if nothing is left to play ─────────────────────────────
  function stopClockIfSilent() {
    if (playingRef.current.length === 0 && !previewRef.current) {
      Tone.getTransport().stop()
    }
  }

  // ── Stop one slot's loop ──────────────────────────────────────────────────
  // at = transport time to stop at, or null to stop right now
  function stopSlot(slotId, at = null) {
    const playing = tracksRef.current[slotId]
    delete tracksRef.current[slotId]
    if (playing) stopTrack(playing.entry, playing.track, at)
  }

  // ── Start one slot's loop (on the next bar, or at `at`) ───────────────────
  function startSlot(slotId, themeToUse, at = null) {
    const entry = getEntry(slotId, themeToUse)
    const track = trackAtSpeed(entry, noteSpeedsRef.current[slotId] || 1)
    playTrack(entry, track, at)
    tracksRef.current[slotId] = { entry, track }
  }

  // ── Preview: play a locked slot for 5 seconds ─────────────────────────────
  // The preview joins the current mix on the next bar (or starts the clock),
  // so you hear exactly how it would sound with what's already playing.
  async function startPreview(slot) {
    try {
      await Tone.start() // browsers only allow audio after a click
      stopPreview()      // only one preview at a time

      const entry = getEntry(slot.id, theme)
      const track = trackAtSpeed(entry, noteSpeedsRef.current[slot.id] || 1)
      const at = playTrack(entry, track)
      stopTrack(entry, track, at + PREVIEW_SECONDS) // plan its stop right away

      const transport = Tone.getTransport()
      const msLeft = (Math.max(0, at - transport.seconds) + PREVIEW_SECONDS) * 1000
      const timer = setTimeout(finishPreview, msLeft + 100)

      previewRef.current = { slotId: slot.id, entry, track, timer }
      updateTrim()
      setPreviewId(slot.id)
      setMessage(`🎧 Previewing ${theme.slots[slot.id].name} for ${PREVIEW_SECONDS} seconds…`)
    } catch (err) {
      console.error('Preview error:', err)
      setMessage(`Audio error: ${err.message}`)
    }
  }

  // The preview's 5 seconds are over
  function finishPreview() {
    const preview = previewRef.current
    if (!preview) return
    clearTimeout(preview.timer)
    previewRef.current = null
    updateTrim()
    setPreviewId(null)
    setMessage('')
    stopClockIfSilent()
  }

  // End a preview early (another preview, Stop All, theme switch, ...)
  function stopPreview() {
    const preview = previewRef.current
    if (!preview) return
    try {
      stopTrack(preview.entry, preview.track) // stop now (instruments are kept)
    } catch (err) {
      console.warn('Could not stop the preview:', err)
    }
    finishPreview()
  }

  // ── Clear every loop and stop the clock ───────────────────────────────────
  function stopAll() {
    stopPreview()
    Object.keys(tracksRef.current).forEach(stopSlot)
    playingRef.current = []
    updateTrim()
    setPlayingIds([])
    Tone.getTransport().stop()
    setMessage('')
  }

  // ── Clean up when the studio leaves the screen ────────────────────────────
  // This also runs when App switches between Real and Demo mode, because App
  // gives the studio a different `key` for each mode. That is how demo audio
  // is stopped when Demo Mode turns off.
  useEffect(() => {
    return () => {
      const transport = Tone.getTransport()
      transport.stop()
      if (previewRef.current) clearTimeout(previewRef.current.timer)
      previewRef.current = null
      Object.values(entriesRef.current).forEach(disposeEntry)
      Array.from(retiringRef.current).forEach(disposeEntry)
      entriesRef.current = {}
      tracksRef.current = {}
      playingRef.current = []
      try {
        if (tensionLoopRef.current) tensionLoopRef.current.dispose()
        tensionLoopRef.current = null
        if (burstRef.current) {
          burstRef.current.chime.dispose()
          burstRef.current.filter.dispose()
          burstRef.current = null
        }
      } catch (err) {
        console.warn('Studio cleanup failed:', err)
      }
      transport.cancel()
      if (masterRef.current) {
        masterRef.current.nodes.forEach((node) => node.dispose())
        masterRef.current = null
      }
    }
  }, [])

  // ── Click on a theme button ───────────────────────────────────────────────
  // Playing slots swap to the new theme's instruments on the next bar:
  // the old loops stop exactly when the new ones start.
  function handleThemeClick(newTheme) {
    if (newTheme.id === theme.id) return

    try {
      stopPreview() // a preview belongs to the old theme
      const transport = Tone.getTransport()

      // The old theme's instruments are retired (freed once they're silent);
      // the new theme's are built as its pads start
      const oldEntries = Object.values(entriesRef.current)
      entriesRef.current = {}

      if (transport.state === 'started' && playingRef.current.length > 0) {
        const at = nextBar()
        const stillPlaying = []

        playingRef.current.forEach((slotId) => {
          stopSlot(slotId, at)

          // Unlocks are per theme: a pad you own here may be locked there
          const slot = SLOTS.find((s) => s.id === slotId)
          if (!isSlotUnlocked(slot, newTheme.id, unlockedIds)) return

          startSlot(slotId, newTheme, at)
          stillPlaying.push(slotId)
        })
        retireEntries(oldEntries, Math.max(0, at - transport.seconds))

        const stopped = playingRef.current.length - stillPlaying.length
        playingRef.current = stillPlaying
        updateTrim()
        setPlayingIds([...stillPlaying])
        if (stillPlaying.length === 0) Tone.getTransport().stop()

        setMessage(stopped > 0
          ? `🎚️ Switching to ${newTheme.name}. ${stopped} pad${stopped !== 1 ? 's are' : ' is'} locked there and stopped.`
          : `🎚️ Switching to ${newTheme.name} on the next bar…`)
      } else {
        retireEntries(oldEntries, 0)
        setMessage('')
      }
      onThemeChange(newTheme.id)
    } catch (err) {
      console.error('Theme switch error:', err)
      setMessage(`Audio error: ${err.message}`)
    }
  }

  // ── Click on "Unlock All Beats" (Demo Mode only) ──────────────────────────
  function handleUnlockAll() {
    onUnlockAll()
    setMessage(`🔓 All ${SLOTS.length} pads in every theme, plus every trail effect, unlocked for this Demo Sandbox!`)
  }

  // ── Change one slot's note speed ──────────────────────────────────────────
  // If that slot is playing, its loop swaps to the new speed on the next bar,
  // so it never drifts off the beat.
  function handleNoteSpeed(slot, speed) {
    if ((noteSpeedsRef.current[slot.id] || 1) === speed) return

    noteSpeedsRef.current = { ...noteSpeedsRef.current, [slot.id]: speed }
    setNoteSpeeds(noteSpeedsRef.current)

    try {
      // The same instruments carry on: only the loop's timing changes, so
      // the old loop stops (without releasing notes) as the new one starts.
      const playing = tracksRef.current[slot.id]
      const transport = Tone.getTransport()
      if (playing && transport.state === 'started') {
        const newTrack = trackAtSpeed(playing.entry, speed)
        if (newTrack !== playing.track) {
          const at = nextBar()
          stopTrack(playing.entry, playing.track, at, false)
          playTrack(playing.entry, newTrack, at)
          tracksRef.current[slot.id] = { entry: playing.entry, track: newTrack }
        }
      }

      // Restart a running preview so you hear the new speed
      if (previewRef.current && previewRef.current.slotId === slot.id) startPreview(slot)
    } catch (err) {
      console.error('Note speed error:', err)
      setMessage(`Audio error: ${err.message}`)
    }
  }

  // ── Click on a slot ───────────────────────────────────────────────────────
  async function handleSlotClick(slot) {
    const instrument = theme.slots[slot.id]
    const isUnlocked = isSlotUnlocked(slot, theme.id, unlockedIds)

    // Locked: try to buy it (for this theme only)
    if (!isUnlocked) {
      const bought = onUnlock(unlockKey(theme.id, slot.id), slot.cost)
      if (bought) {
        setMessage(`🔓 Unlocked ${instrument.name} in ${theme.name}! Click it to play.`)
      } else {
        const missing = (slot.cost - tokens).toFixed(1)
        setMessage(`🔒 ${instrument.name} costs ${slot.cost.toFixed(1)} tokens. You need ${missing} more.`)
      }
      return
    }

    // Unlocked: switch the loop on or off
    try {
      // Browsers only allow audio after a click, so we start it here.
      await Tone.start()

      // Don't play the same instrument twice if it's still being previewed
      if (previewRef.current && previewRef.current.slotId === slot.id) stopPreview()

      if (playingRef.current.includes(slot.id)) {
        stopSlot(slot.id)
        playingRef.current = playingRef.current.filter((id) => id !== slot.id)
        stopClockIfSilent()
      } else {
        startSlot(slot.id, theme)
        playingRef.current = [...playingRef.current, slot.id]
      }
      updateTrim()
      setPlayingIds([...playingRef.current])
      setMessage('')
    } catch (err) {
      console.error('Audio error:', err)
      setMessage(`Audio error: ${err.message}`)
    }
  }

  return (
    // --accent feeds the player's color into the .beat-glow animation (index.css)
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 shadow-xl shadow-black/40 p-4"
             style={{ '--accent': accentColor }}>

      {/* ── Studio header ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="flex items-center gap-2 text-base sm:text-lg font-bold tracking-widest uppercase text-slate-100">
            🎧 Beatbox Studio
            {/* Beat pulse: throbs in the player's color while music plays */}
            {playingIds.length > 0 && (
              <span className="beat-glow h-2.5 w-2.5 rounded-full" style={{ background: accentColor }}
                    aria-hidden="true" />
            )}
            {/* Shown while the map is adding musical tension */}
            {tension && playingIds.length > 0 && (
              <span className="rounded-full border border-orange-400/60 px-2 text-[10px] font-bold tracking-wider text-orange-300">
                TENSION
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-400">
            <span style={{ color: theme.color }}>{theme.name}</span>
            {' '}· {BPM} BPM · {playingIds.length} of {SLOTS.length} playing
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {/* Demo Mode only: open every slot for free */}
          {onUnlockAll && !isEverythingUnlocked && (
            <button
              onClick={handleUnlockAll}
              className="px-4 py-2 rounded-full text-sm font-bold bg-violet-600 text-white
                         hover:bg-violet-500 shadow-[0_0_14px_rgba(139,92,246,0.45)] transition-colors"
            >
              🔓 Unlock All (Demo)
            </button>
          )}
          <button
            onClick={stopAll}
            disabled={playingIds.length === 0 && !previewId}
            className="px-4 py-2 rounded-full text-sm font-semibold border border-slate-700
                       bg-slate-800 text-slate-200 hover:bg-rose-700 hover:border-rose-600
                       disabled:opacity-40 disabled:hover:bg-slate-800 disabled:hover:border-slate-700
                       transition-colors"
          >
            ⏹ Stop All<span className="hidden sm:inline"> / Clear Stage</span>
          </button>
        </div>
      </div>

      {/* ── Theme selector: a 2-column grid on phones, one row on bigger screens ── */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:w-fit gap-1 mb-4 p-1 rounded-2xl
                      bg-slate-950 border border-slate-800"
           role="group" aria-label="Music theme">
        {THEMES.map((t) => {
          const isActive = t.id === theme.id
          return (
            <button
              key={t.id}
              onClick={() => handleThemeClick(t)}
              aria-pressed={isActive}
              className={`px-4 py-1.5 rounded-full text-sm font-semibold whitespace-nowrap transition-colors
                          ${isActive ? 'text-slate-950' : 'text-slate-300 hover:bg-slate-800'}`}
              style={isActive ? { background: t.color, boxShadow: `0 0 12px ${t.color}88` } : undefined}
            >
              {t.emoji} {t.name}
            </button>
          )
        })}
      </div>

      {/* ── The 12 pads: 2 per row on phones, 4 on tablets, 6 on laptops ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {SLOTS.map((slot, index) => {
          const instrument = theme.slots[slot.id]
          const isUnlocked = isSlotUnlocked(slot, theme.id, unlockedIds)
          const isPlaying = playingIds.includes(slot.id)
          const isPreviewing = previewId === slot.id
          const isSounding = isPlaying || isPreviewing
          const canAfford = tokens >= slot.cost

          return (
            // The card is a <div> holding two separate buttons (the slot itself
            // and "Preview"), because a button can't contain another button.
            <div
              key={slot.id}
              className={`relative flex flex-col items-center rounded-xl border-2 bg-slate-950
                          transition-colors duration-200
                          ${isPlaying ? 'character-playing beat-glow' : isPreviewing ? 'character-playing' : ''}
                          ${!isUnlocked && !isPreviewing ? 'opacity-70 hover:opacity-100' : ''}`}
              style={{
                borderColor: isPlaying ? accentColor : isUnlocked || isPreviewing ? slot.color : '#1e293b',
                // Playing pads pulse with the beat in the player's color (the
                // .beat-glow animation); previewing pads get a soft glow
                boxShadow: isPreviewing && !isPlaying ? `0 0 10px 2px ${slot.color}66` : undefined,
              }}
            >
              {/* The slot itself: unlock it, or turn its loop on/off */}
              <button
                onClick={() => handleSlotClick(slot)}
                className="flex flex-col items-center gap-1 w-full px-2 pt-4 pb-2 text-center"
              >
                {/* Pad number, or a badge for the two premium evolution pads */}
                {slot.tier ? (
                  <span
                    className={`rounded-full px-2 text-[10px] font-black uppercase tracking-widest text-slate-950
                                ${slot.tier === 'mythic' ? 'mythic-badge' : ''}`}
                    style={{ background: slot.color }}
                  >
                    {TIER_LABELS[slot.tier]}
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-500 font-semibold">#{index + 1}</span>
                )}

                <span
                  className="text-4xl"
                  style={{ filter: isUnlocked || isPreviewing ? 'none' : 'grayscale(1)' }}
                >
                  {instrument.emoji}
                </span>

                <span className="text-xs font-bold leading-tight min-h-[2rem] flex items-center text-slate-100">
                  {instrument.name}
                </span>

                {/* Status line: cost, ready, or playing */}
                {isUnlocked ? (
                  <span
                    className="text-[11px] font-semibold"
                    style={{ color: isPlaying ? slot.color : '#94a3b8' }}
                  >
                    {isPlaying ? '▶ Playing' : slot.cost === 0 ? 'Free' : 'Ready'}
                  </span>
                ) : (
                  <span
                    className={`text-[11px] font-bold rounded-full px-2 py-0.5
                                ${canAfford ? 'bg-yellow-400 text-slate-900' : 'bg-slate-800 text-slate-400'}`}
                  >
                    🔒 {slot.cost.toFixed(1)} 🎵
                  </span>
                )}
              </button>

              {/* Note speed: how often this instrument's notes play */}
              <div className="mb-2 flex rounded-full border border-slate-800 bg-slate-900 p-0.5"
                   role="group" aria-label={`${instrument.name} note speed`}>
                {NOTE_SPEEDS.map((speed) => {
                  const isActive = (noteSpeeds[slot.id] || 1) === speed
                  return (
                    <button
                      key={speed}
                      onClick={() => handleNoteSpeed(slot, speed)}
                      aria-pressed={isActive}
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold transition-colors
                        ${isActive ? 'text-slate-950' : 'text-slate-400 hover:text-slate-100'}`}
                      style={isActive ? { background: slot.color } : undefined}
                    >
                      {speed}x
                    </button>
                  )
                })}
              </div>

              {/* Preview button, only on locked slots */}
              {!isUnlocked && (
                <button
                  onClick={() => (isPreviewing ? stopPreview() : startPreview(slot))}
                  className={`mb-3 px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors
                    ${isPreviewing
                      ? 'border-transparent text-slate-900'
                      : 'border-slate-700 text-slate-300 hover:bg-slate-800'}`}
                  style={isPreviewing ? { background: slot.color } : undefined}
                >
                  {isPreviewing ? '⏹ Previewing…' : '🎧 Preview (5s)'}
                </button>
              )}
            </div>
          )
        })}
      </div>

      {/* ── Message line ── */}
      <p className="mt-3 text-sm text-center text-slate-300 min-h-[1.25rem]">{message}</p>
    </section>
  )
}

export default BeatboxStudio
