// darkSynth.js — "Dark Synth" theme: eerie minor-key synths with a phonk edge.
// Chords loop every 4 bars:  Fm | Db | Eb | C   (F minor)
// The C major chord (instead of C minor) gives the loop its spooky pull back
// to F minor.

import * as Tone from 'tone'
import { hits, notes, track } from '../patterns'
import { grandEncore, masterEvolution } from '../evolutions'

const darkSynth = {
  id: 'dark',
  name: 'Dark Synth',
  emoji: '🦇',
  color: '#818cf8',
  slots: {
    // 1. A heavy, slightly distorted phonk kick
    kick: {
      name: 'Phonk Kick',
      emoji: '🥁',
      build(out) {
        const filter = new Tone.Filter(2500, 'lowpass').connect(out)
        const drive = new Tone.Distortion({ distortion: 0.35, oversample: '4x' }).connect(filter)
        const kick = new Tone.MembraneSynth({
          pitchDecay: 0.06,
          octaves: 6,
          envelope: { attack: 0.001, decay: 0.5, sustain: 0, release: 0.1 },
        }).connect(drive)
        kick.volume.value = -8

        return track({
          events: hits('X......x..X.....'),
          length: '1m',
          play: (time, ev) => kick.triggerAttackRelease('F1', '8n', time, ev.velocity),
          nodes: [kick, drive, filter],
        })
      },
    },

    // 2. A sharp clap on beats 2 and 4, with rattling hi-hat rolls
    //    In the grids: 'c' = clap, 'x' = hi-hat
    hihat: {
      name: 'Clap & Hat Rolls',
      emoji: '👏',
      build(out) {
        const clapFilter = new Tone.Filter(1400, 'bandpass').connect(out)
        const clap = new Tone.NoiseSynth({
          envelope: { attack: 0.002, decay: 0.15, sustain: 0 },
        }).connect(clapFilter)
        clap.volume.value = -4

        const hatFilter = new Tone.Filter(9000, 'highpass').connect(out)
        const hat = new Tone.NoiseSynth({
          envelope: { attack: 0.001, decay: 0.025, sustain: 0 },
        }).connect(hatFilter)
        hat.volume.value = -22

        const events = [
          ...hits('....C.......C...'),
          ...hits('x.x.x.x.x.xxX.x.'),
        ]

        return track({
          events,
          length: '1m',
          play: (time, ev) => {
            if (ev.stroke === 'c') clap.triggerAttackRelease('16n', time, ev.velocity)
            else hat.triggerAttackRelease('32n', time, ev.velocity)
          },
          nodes: [clap, clapFilter, hat, hatFilter],
        })
      },
    },

    // 3. A deep 808 bass that slides up an octave at the end of each bar
    bass: {
      name: '808 Glide',
      emoji: '🔊',
      build(out) {
        const filter = new Tone.Filter(500, 'lowpass').connect(out)
        const drive = new Tone.Distortion({ distortion: 0.25, oversample: '4x' }).connect(filter)
        const bass = new Tone.Synth({
          oscillator: { type: 'sine' },
          envelope: { attack: 0.005, decay: 0.3, sustain: 0.8, release: 0.3 },
          portamento: 0.08, // the "glide" between notes
        }).connect(drive)
        bass.volume.value = -4

        const roots = [['F2', 'F3'], ['Db2', 'Db3'], ['Eb2', 'Eb3'], ['C2', 'C3']]
        const rows = []
        roots.forEach(([low, high], bar) => {
          rows.push([`${bar}:0`, low, '2n'])
          rows.push([`${bar}:2:2`, low, '8n', 0.8])
          rows.push([`${bar}:3`, high, '4n', 0.9])
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => bass.triggerAttackRelease(ev.note, ev.length, time, ev.velocity),
          nodes: [bass, drive, filter],
        })
      },
    },

    // 4. The classic phonk cowbell riff
    echo: {
      name: 'Phonk Cowbell',
      emoji: '🔔',
      build(out) {
        // A band-pass filter on a square wave gives a hollow, metallic "clank"
        const filter = new Tone.Filter(1000, 'bandpass').connect(out)
        filter.Q.value = 2
        const bell = new Tone.Synth({
          oscillator: { type: 'square' },
          envelope: { attack: 0.001, decay: 0.25, sustain: 0, release: 0.1 },
        }).connect(filter)
        bell.volume.value = -8

        return track({
          events: notes([
            ['0:0', 'F5'], ['0:0:3', 'F5'], ['0:1:2', 'Ab5'], ['0:2', 'G5'],
            ['0:2:3', 'F5'], ['0:3:2', 'Eb5'], ['0:3:3', 'C5'],
          ]),
          length: '1m',
          play: (time, ev) => bell.triggerAttackRelease(ev.note, '16n', time),
          nodes: [bell, filter],
        })
      },
    },

    // 5. A haunted 16th-note arpeggio through each chord
    arp: {
      name: 'Haunted Arp',
      emoji: '🕯️',
      build(out) {
        const delay = new Tone.FeedbackDelay('8n', 0.3).connect(out)
        delay.wet.value = 0.3
        const filter = new Tone.Filter(1600, 'lowpass').connect(delay)
        const synth = new Tone.Synth({
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.003, decay: 0.15, sustain: 0, release: 0.1 },
        }).connect(filter)
        synth.volume.value = -22

        const shapes = [
          ['F4', 'Ab4', 'C5', 'Ab4'],
          ['Db4', 'F4', 'Ab4', 'F4'],
          ['Eb4', 'G4', 'Bb4', 'G4'],
          ['C4', 'E4', 'G4', 'E4'],
        ]
        const rows = []
        shapes.forEach((shape, bar) => {
          for (let i = 0; i < 16; i++) {
            rows.push([`${bar}:${Math.floor(i / 4)}:${i % 4}`, shape[i % 4], '16n'])
          }
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => synth.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [synth, filter, delay],
        })
      },
    },

    // 6. A wavering, detuned lead melody (bars 1–2)
    lead: {
      name: 'Eerie Lead',
      emoji: '👁️',
      build(out) {
        const delay = new Tone.FeedbackDelay('4n', 0.3).connect(out)
        delay.wet.value = 0.3
        const filter = new Tone.Filter(2200, 'lowpass').connect(delay)
        const vibrato = new Tone.Vibrato(5, 0.1).connect(filter)
        const lead = new Tone.Synth({
          oscillator: { type: 'fatsawtooth', count: 3, spread: 20 },
          envelope: { attack: 0.02, decay: 0.2, sustain: 0.6, release: 0.4 },
          portamento: 0.04,
        }).connect(vibrato)
        lead.volume.value = -20

        return track({
          events: notes([
            ['0:0', 'C5', '4n.'], ['0:1:2', 'Db5'], ['0:2', 'C5', '4n'], ['0:3', 'Ab4', '4n'],
            ['1:0', 'F4', '2n'], ['1:2', 'Eb4'], ['1:2:2', 'F4'], ['1:3', 'Ab4', '4n'],
          ]),
          length: '4m',
          play: (time, ev) => lead.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [lead, vibrato, filter, delay],
        })
      },
    },

    // 7. A dark, slow pad that sits under everything
    pad: {
      name: 'Crypt Pad',
      emoji: '⚰️',
      build(out) {
        const filter = new Tone.Filter(700, 'lowpass').connect(out)
        const pad = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fatsawtooth', count: 2, spread: 30 },
          envelope: { attack: 1.5, decay: 0.3, sustain: 0.8, release: 2 },
        }).connect(filter)
        pad.volume.value = -22

        return track({
          events: notes([
            ['0:0', ['F3', 'Ab3', 'C4'], '1m'],
            ['1:0', ['Db3', 'F3', 'Ab3'], '1m'],
            ['2:0', ['Eb3', 'G3', 'Bb3'], '1m'],
            ['3:0', ['C3', 'E3', 'G3'], '1m'],
          ]),
          length: '4m',
          play: (time, ev) => pad.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [pad, filter],
          silence: (time) => pad.releaseAll(time),
        })
      },
    },

    // 8. Ghostly high voices drifting through long echoes
    choir: {
      name: 'Phantom Choir',
      emoji: '👻',
      build(out) {
        const delay = new Tone.FeedbackDelay('2n', 0.4).connect(out)
        delay.wet.value = 0.35
        const vibrato = new Tone.Vibrato(4, 0.15).connect(delay)
        const choir = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sine' },
          envelope: { attack: 1.5, decay: 0.3, sustain: 0.8, release: 3 },
        }).connect(vibrato)
        choir.volume.value = -18

        return track({
          events: notes([
            ['0:0', ['Ab4', 'C5', 'F5'], '2m'],
            ['2:0', ['G4', 'Bb4', 'Eb5'], '1m'],
            ['3:0', ['G4', 'C5', 'E5'], '1m'],
          ]),
          length: '4m',
          play: (time, ev) => choir.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [choir, vibrato, delay],
          silence: (time) => choir.releaseAll(time),
        })
      },
    },

    // 9. Master Evolution: the eerie lead, octave-doubled, with a filter sweep
    master: masterEvolution({
      name: 'Master: Nightfall',
      emoji: '🌟',
      oscillator: 'sawtooth',
      drive: 0.3,
      sweepFrom: 400,
      sweepTo: 4000,
      tomNote: 'F2',
      riff: [
        ['0:0', 'C5'], ['0:0:3', 'Db5', '16n'], ['0:1:2', 'C5'], ['0:2', 'Ab4'], ['0:2:2', 'F4'], ['0:3', 'Ab4'], ['0:3:2', 'C5'],
        ['1:0', 'Db5', '4n'], ['1:1:2', 'C5'], ['1:2', 'Ab4'], ['1:2:3', 'F4', '16n'], ['1:3', 'Ab4', '4n'],
        ['2:0', 'Eb5'], ['2:0:3', 'Bb4', '16n'], ['2:1:2', 'G4'], ['2:2', 'Eb5'], ['2:2:2', 'F5'], ['2:3', 'G5', '4n'],
        ['3:0', 'E5', '4n'], ['3:1', 'G5'], ['3:1:2', 'E5'], ['3:2', 'C5', '4n'], ['3:3', 'B4'], ['3:3:2', 'C5'],
      ],
      fillGrid: '................ ............x.xx ................ x..xx.hhxhxhhhhh',
    }),

    // 10. Grand Encore: dark arpeggios, distorted chords and heavy phonk drums
    encore: grandEncore({
      name: 'Grand Encore: Witching Hour',
      emoji: '👑',
      arpOscillator: 'sawtooth',
      chordOscillator: 'sawtooth',
      drive: 0.4,
      kickNote: 'F1',
      volume: -22,
      chords: [['F3', 'Ab3', 'C4'], ['Db3', 'F3', 'Ab3'], ['Eb3', 'G3', 'Bb3'], ['C3', 'E3', 'G3']],
    }),
  },
}

export default darkSynth
