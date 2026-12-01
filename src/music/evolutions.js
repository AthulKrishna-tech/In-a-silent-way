// evolutions.js — builders for each theme's two premium pads.
//
//   Pad 9  "Master Evolution"   (150 tokens): the theme's main riff, made
//          bigger: every note doubled an octave up, a filter that sweeps
//          open over 2 bars, and syncopated tom fills.
//   Pad 10 "Grand Encore"       (300 tokens): a full climax in one pad —
//          rapid two-octave arpeggios, harmonized chord stabs, a bass line,
//          a driving kick and snare, and a big drum fill on the last bar.
//
// Each theme passes in its own riff, chords and sounds, so the two pads
// always fit that theme's key and style. Both loops are 4 bars long.

import * as Tone from 'tone'
import { hits, notes, track } from './patterns'

// ─── Move a note up or down by whole octaves: ('C4', 1) → 'C5' ──────────────
function shiftOctave(note, octaves) {
  return Tone.Frequency(note).transpose(12 * octaves).toNote()
}

// ─── The same note name, moved into octave 2 (good bass range): 'Ab3' → 'Ab2'
function bassNote(note) {
  const pitchClass = Tone.Frequency(note).toMidi() % 12
  return Tone.Frequency(36 + pitchClass, 'midi').toNote() // MIDI 36 = C2
}

// ─── Optional distortion between a synth and its output ─────────────────────
// Returns the node the synth should connect to, and adds it to `nodes`.
function withDrive(output, amount, nodes) {
  if (!amount) return output
  const drive = new Tone.Distortion({ distortion: amount, oversample: '4x' }).connect(output)
  nodes.push(drive)
  return drive
}

// ─── Pad 9: Master Evolution ────────────────────────────────────────────────
// Options:
//   riff       — [time, note, length] rows over 4 bars (the theme's core melody)
//   fillGrid   — a 64-step hits() grid for the tom fills ('x' low, 'h' high)
//   oscillator — the lead's wave shape (e.g. 'sawtooth', 'triangle')
//   drive      — distortion amount (0 = clean)
//   sweepFrom / sweepTo — the filter sweep range in Hz
//   swing      — swing the fills (for jazzy themes)
//   tomNote    — the low tom's pitch
//   volume     — the lead's volume in dB
export function masterEvolution({
  name, emoji, riff, fillGrid,
  oscillator = 'sawtooth', drive = 0, sweepFrom = 500, sweepTo = 5000,
  swing = false, tomNote = 'G2', volume = -18,
}) {
  return {
    name,
    emoji,
    // Kept so the theme's Mythic pads can reuse the same riff and sound
    riff,
    oscillator,
    drive,
    build(out) {
      const nodes = []
      const delay = new Tone.FeedbackDelay('8n', 0.25).connect(out)
      delay.wet.value = 0.25
      const filter = new Tone.Filter(sweepFrom, 'lowpass').connect(delay)
      filter.Q.value = 4 // a little resonance makes the sweep "sing"
      nodes.push(delay, filter)

      const lead = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: oscillator },
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.5, release: 0.3 },
      }).connect(withDrive(filter, drive, nodes))
      lead.volume.value = volume

      const tom = new Tone.MembraneSynth({
        pitchDecay: 0.03,
        octaves: 3,
        envelope: { attack: 0.001, decay: 0.25, sustain: 0, release: 0.05 },
      }).connect(out)
      tom.volume.value = -10
      nodes.push(lead, tom)

      const sweepSeconds = Tone.Time('2m').toSeconds()
      const events = [
        ...notes(riff).map((ev) => ({ ...ev, kind: 'note' })),
        ...hits(fillGrid, { swing }).map((ev) => ({ ...ev, kind: 'fill' })),
        { time: '0:0', kind: 'sweep' },
        { time: '2:0', kind: 'sweep' },
      ]

      return track({
        events,
        length: '4m',
        play: (time, ev) => {
          if (ev.kind === 'sweep') {
            // Open the filter from dark to bright over 2 bars
            filter.frequency.cancelScheduledValues(time)
            filter.frequency.setValueAtTime(sweepFrom, time)
            filter.frequency.exponentialRampToValueAtTime(sweepTo, time + sweepSeconds)
          } else if (ev.kind === 'fill') {
            const pitch = ev.stroke === 'h' ? shiftOctave(tomNote, 1) : tomNote
            tom.triggerAttackRelease(pitch, '16n', time, ev.velocity)
          } else {
            // Every riff note, doubled an octave higher
            lead.triggerAttackRelease([ev.note, shiftOctave(ev.note, 1)], ev.length, time, ev.velocity)
          }
        },
        nodes,
        silence: (time) => lead.releaseAll(time),
      })
    },
  }
}

// ─── Pads 11 & 12: Mythic arrangements (750 and 1,500 tokens) ───────────────
// A huge, cinematic version of the theme, built from its own riff and chords:
//   level 1 — a wide harmonic pad that slowly opens up, the riff soaring an
//             octave higher, a shimmering arpeggio and a deep sub bass,
//             all washed in reverb.
//   level 2 — everything in level 1, plus the riff harmonized in fifths,
//             double-speed sparkle, full drums with a snare roll, a crash
//             on the downbeat, and a noise riser leading back to the top.
export function mythicPad({
  name, emoji, level, riff, chords,
  oscillator = 'sawtooth', drive = 0, kickNote = 'C1', swing = false,
}) {
  const epic = level >= 2
  return {
    name,
    emoji,
    build(out) {
      const nodes = []
      const reverb = new Tone.Freeverb(0.85, 2500).connect(out)
      reverb.wet.value = 0.35
      nodes.push(reverb)

      // 1. Wide harmonic pad behind a filter that opens over 4 bars
      const padFilter = new Tone.Filter(300, 'lowpass').connect(reverb)
      const pad = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'fatsawtooth', count: 3, spread: 30 },
        envelope: { attack: 0.8, decay: 0.3, sustain: 0.8, release: 1.5 },
      }).connect(padFilter)
      pad.volume.value = -26

      // 2. The riff, soaring an octave up through vibrato and echo
      const echo = new Tone.FeedbackDelay('8n.', 0.3).connect(reverb)
      echo.wet.value = 0.3
      const vibrato = new Tone.Vibrato(5, 0.08).connect(echo)
      const lead = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: oscillator },
        envelope: { attack: 0.03, decay: 0.2, sustain: 0.6, release: 0.6 },
      }).connect(withDrive(vibrato, drive, nodes))
      lead.volume.value = epic ? -23 : -20

      // 3. A shimmering arpeggio two octaves above the chords
      const sparkle = new Tone.Synth({
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.002, decay: 0.3, sustain: 0, release: 0.2 },
      }).connect(reverb)
      sparkle.volume.value = -24

      // 4. A deep sub bass on each chord's root
      const sub = new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.02, decay: 0.3, sustain: 0.8, release: 0.4 },
      }).connect(out)
      sub.volume.value = -8
      nodes.push(padFilter, pad, echo, vibrato, lead, sparkle, sub)

      // 5. Level 2 only: full drums, a crash and a riser
      let drums = null
      if (epic) {
        const kick = new Tone.MembraneSynth({
          pitchDecay: 0.05, octaves: 6,
          envelope: { attack: 0.001, decay: 0.4, sustain: 0, release: 0.1 },
        }).connect(out)
        kick.volume.value = -4
        const snareFilter = new Tone.Filter(1800, 'bandpass').connect(out)
        const snare = new Tone.NoiseSynth({ envelope: { attack: 0.001, decay: 0.18, sustain: 0 } }).connect(snareFilter)
        snare.volume.value = -8
        const hatFilter = new Tone.Filter(8000, 'highpass').connect(out)
        const hat = new Tone.NoiseSynth({ envelope: { attack: 0.001, decay: 0.03, sustain: 0 } }).connect(hatFilter)
        hat.volume.value = -22
        const crashFilter = new Tone.Filter(6000, 'highpass').connect(reverb)
        const crash = new Tone.NoiseSynth({ envelope: { attack: 0.001, decay: 1.2, sustain: 0 } }).connect(crashFilter)
        crash.volume.value = -16
        const riserFilter = new Tone.Filter(300, 'bandpass').connect(reverb)
        const riser = new Tone.NoiseSynth({ envelope: { attack: 1.8, decay: 0.01, sustain: 1, release: 0.1 } }).connect(riserFilter)
        riser.volume.value = -22
        drums = { kick, snare, hat, crash, riser, riserFilter }
        nodes.push(kick, snareFilter, snare, hatFilter, hat, crashFilter, crash, riserFilter, riser)
      }

      const bar = Tone.Time('1m').toSeconds()
      const events = [{ time: '0:0', kind: 'sweep' }]

      chords.forEach((chord, b) => {
        events.push({ time: `${b}:0`, kind: 'pad', note: [...chord, shiftOctave(chord[0], 1)], length: '1m' })
        events.push({ time: `${b}:0`, kind: 'sub', note: bassNote(chord[0]), length: '2n' })
        events.push({ time: `${b}:2`, kind: 'sub', note: bassNote(chord[0]), length: '2n' })

        const tones = chord.map((note) => shiftOctave(note, 2))
        const steps = epic ? 16 : 8
        for (let i = 0; i < steps; i++) {
          const time = epic
            ? `${b}:${Math.floor(i / 4)}:${i % 4}`
            : `${b}:${Math.floor(i / 2)}:${i % 2 === 0 ? 0 : swing ? 2.67 : 2}`
          events.push({ time, kind: 'sparkle', note: tones[i % tones.length] })
        }
      })

      notes(riff).forEach((ev) => events.push({ ...ev, kind: 'lead' }))

      if (epic) {
        hits('X...X...X...X...'.repeat(4)).forEach((ev) => events.push({ ...ev, kind: 'kick' }))
        hits('....S.......S...'.repeat(3) + 'SsSsSsSsSSSSSSSS').forEach((ev) => events.push({ ...ev, kind: 'snare' }))
        hits('x.x.x.x.x.x.x.x.'.repeat(4), { swing }).forEach((ev) => events.push({ ...ev, kind: 'hat' }))
        events.push({ time: '0:0', kind: 'crash' })
        events.push({ time: '3:0', kind: 'riser' })
      }

      return track({
        events,
        length: '4m',
        play: (time, ev) => {
          switch (ev.kind) {
            case 'sweep':
              padFilter.frequency.cancelScheduledValues(time)
              padFilter.frequency.setValueAtTime(300, time)
              padFilter.frequency.exponentialRampToValueAtTime(3500, time + bar * 4)
              break
            case 'pad':
              pad.triggerAttackRelease(ev.note, ev.length, time)
              break
            case 'sub':
              sub.triggerAttackRelease(ev.note, ev.length, time)
              break
            case 'sparkle':
              sparkle.triggerAttackRelease(ev.note, '16n', time)
              break
            case 'lead': {
              // Level 1: an octave up. Level 2: add a fifth above that too.
              const up = shiftOctave(ev.note, 1)
              const voices = epic ? [ev.note, up, Tone.Frequency(up).transpose(7).toNote()] : [up]
              lead.triggerAttackRelease(voices, ev.length, time, ev.velocity)
              break
            }
            case 'kick':
              drums.kick.triggerAttackRelease(kickNote, '8n', time, ev.velocity)
              break
            case 'snare':
              drums.snare.triggerAttackRelease('16n', time, ev.velocity)
              break
            case 'hat':
              drums.hat.triggerAttackRelease('32n', time, ev.velocity)
              break
            case 'crash':
              drums.crash.triggerAttackRelease('2n', time)
              break
            case 'riser':
              // White noise that swells and rises over the last bar
              drums.riserFilter.frequency.setValueAtTime(300, time)
              drums.riserFilter.frequency.exponentialRampToValueAtTime(9000, time + bar)
              drums.riser.triggerAttackRelease(bar, time)
              break
            default:
              break
          }
        },
        nodes,
        silence: (time) => {
          pad.releaseAll(time)
          lead.releaseAll(time)
        },
      })
    },
  }
}

// ─── Pad 10: Grand Encore ───────────────────────────────────────────────────
// Options:
//   chords         — 4 chords (one per bar), e.g. [['C4','Eb4','G4'], ...]
//   arpOscillator  — wave shape for the fast arpeggio
//   chordOscillator — wave shape for the chord stabs
//   drive          — distortion on the chords (0 = clean)
//   kickNote       — the kick drum's pitch
//   swing          — swung 8th-note arpeggios instead of straight 16ths
//   volume         — overall level in dB
export function grandEncore({
  name, emoji, chords,
  arpOscillator = 'square', chordOscillator = 'sawtooth', drive = 0,
  kickNote = 'C1', swing = false, volume = -20,
}) {
  return {
    name,
    emoji,
    // Kept so the theme's Mythic pads can reuse the same chords and drums
    chords,
    kickNote,
    swing,
    build(out) {
      const nodes = []
      const bus = new Tone.Filter(6000, 'lowpass').connect(out) // tame the very top end
      nodes.push(bus)

      const arp = new Tone.Synth({
        oscillator: { type: arpOscillator },
        envelope: { attack: 0.002, decay: 0.12, sustain: 0, release: 0.05 },
      }).connect(bus)
      arp.volume.value = volume - 2

      const stabs = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: chordOscillator },
        envelope: { attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.3 },
      }).connect(withDrive(bus, drive, nodes))
      stabs.volume.value = volume - 4

      const bass = new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.005, decay: 0.2, sustain: 0.6, release: 0.1 },
      }).connect(out)
      bass.volume.value = -6

      const kick = new Tone.MembraneSynth({
        pitchDecay: 0.05,
        octaves: 6,
        envelope: { attack: 0.001, decay: 0.4, sustain: 0, release: 0.1 },
      }).connect(out)
      kick.volume.value = -4

      const snareFilter = new Tone.Filter(1800, 'bandpass').connect(out)
      const snare = new Tone.NoiseSynth({
        envelope: { attack: 0.001, decay: 0.18, sustain: 0 },
      }).connect(snareFilter)
      snare.volume.value = -8
      nodes.push(arp, stabs, bass, kick, snareFilter, snare)

      const events = []
      chords.forEach((chord, bar) => {
        // Rapid arpeggio over two octaves of the chord
        const tones = [...chord, ...chord.map((note) => shiftOctave(note, 1))]
        if (swing) {
          for (let i = 0; i < 8; i++) {
            const sixteenth = i % 2 === 0 ? 0 : 2.67
            events.push({ time: `${bar}:${Math.floor(i / 2)}:${sixteenth}`, kind: 'arp', note: tones[i % tones.length] })
          }
        } else {
          for (let i = 0; i < 16; i++) {
            events.push({ time: `${bar}:${Math.floor(i / 4)}:${i % 4}`, kind: 'arp', note: tones[i % tones.length] })
          }
        }

        // Harmonized chord stabs (with the root doubled an octave up)
        const voicing = [...chord, shiftOctave(chord[0], 1)]
        events.push({ time: `${bar}:0`, kind: 'chord', note: voicing, length: '4n' })
        events.push({ time: `${bar}:1:2`, kind: 'chord', note: voicing, length: '8n' })
        events.push({ time: `${bar}:2:2`, kind: 'chord', note: voicing, length: '8n' })
        events.push({ time: `${bar}:3`, kind: 'chord', note: voicing, length: '8n' })

        // Bass on every beat, playing the chord's root low down
        for (let beat = 0; beat < 4; beat++) {
          events.push({ time: `${bar}:${beat}`, kind: 'bass', note: bassNote(chord[0]) })
        }
      })

      // Driving drums, with a heavy snare fill on the last bar
      const kickGrid = 'X...X...X...X...'.repeat(4)
      const snareGrid = '....S.......S...'.repeat(3) + 'S.s.SsS.ssssSSSS'
      hits(kickGrid).forEach((ev) => events.push({ ...ev, kind: 'kick' }))
      hits(snareGrid).forEach((ev) => events.push({ ...ev, kind: 'snare' }))

      return track({
        events,
        length: '4m',
        play: (time, ev) => {
          if (ev.kind === 'arp') arp.triggerAttackRelease(ev.note, '16n', time)
          else if (ev.kind === 'chord') stabs.triggerAttackRelease(ev.note, ev.length, time)
          else if (ev.kind === 'bass') bass.triggerAttackRelease(ev.note, '8n', time)
          else if (ev.kind === 'kick') kick.triggerAttackRelease(kickNote, '8n', time, ev.velocity)
          else snare.triggerAttackRelease('16n', time, ev.velocity)
        },
        nodes,
        silence: (time) => stabs.releaseAll(time),
      })
    },
  }
}
