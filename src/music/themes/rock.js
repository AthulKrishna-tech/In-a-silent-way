// rock.js — "Rock" theme: a driving, distorted groove in E minor.
// Chords loop every 4 bars:  Em | C | G | D

import * as Tone from 'tone'
import { hits, notes, track } from '../patterns'
import { grandEncore, masterEvolution } from '../evolutions'

// The root note of each bar, used by the bass, riffs and power chords
const ROOTS = ['E', 'C', 'G', 'D']

const rock = {
  id: 'rock',
  name: 'Rock',
  emoji: '🎸',
  color: '#ef4444',
  slots: {
    // 1. Heavy kick on 1, 3 and the "and" of 3
    kick: {
      name: 'Rock Kick',
      emoji: '🥁',
      build(out) {
        const kick = new Tone.MembraneSynth({
          pitchDecay: 0.03,
          octaves: 5,
          envelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.1 },
        }).connect(out)
        kick.volume.value = -2

        return track({
          events: hits('X.......X.x.....'),
          length: '1m',
          play: (time, ev) => kick.triggerAttackRelease('E1', '8n', time, ev.velocity),
          nodes: [kick],
        })
      },
    },

    // 2. Snare backbeat on 2 and 4, with closed hi-hats on every 8th
    //    In the grid: 's' = snare, 'h' = hi-hat
    hihat: {
      name: 'Backbeat Snare',
      emoji: '🪘',
      build(out) {
        const snareFilter = new Tone.Filter(1800, 'bandpass').connect(out)
        const snare = new Tone.NoiseSynth({
          noise: { type: 'white' },
          envelope: { attack: 0.001, decay: 0.18, sustain: 0 },
        }).connect(snareFilter)
        snare.volume.value = -2

        const hatFilter = new Tone.Filter(8000, 'highpass').connect(out)
        const hat = new Tone.NoiseSynth({
          envelope: { attack: 0.001, decay: 0.04, sustain: 0 },
        }).connect(hatFilter)
        hat.volume.value = -16

        const events = [
          ...hits('....S.......S...'),
          ...hits('h.h.h.h.h.h.h.h.'),
        ]

        return track({
          events,
          length: '1m',
          play: (time, ev) => {
            if (ev.stroke === 's') snare.triggerAttackRelease('8n', time, ev.velocity)
            else hat.triggerAttackRelease('32n', time, ev.velocity)
          },
          nodes: [snare, snareFilter, hat, hatFilter],
        })
      },
    },

    // 3. Gritty overdriven bass chugging 8th notes on each root
    bass: {
      name: 'Overdrive Bass',
      emoji: '🔊',
      build(out) {
        const filter = new Tone.Filter(800, 'lowpass').connect(out)
        const drive = new Tone.Distortion({ distortion: 0.4, oversample: '4x' }).connect(filter)
        const bass = new Tone.Synth({
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.005, decay: 0.1, sustain: 0.5, release: 0.05 },
        }).connect(drive)
        bass.volume.value = -10

        const octave = { E: 'E2', C: 'C2', G: 'G1', D: 'D2' }
        const rows = []
        ROOTS.forEach((root, bar) => {
          for (let i = 0; i < 8; i++) {
            rows.push([`${bar}:${Math.floor(i / 2)}:${(i % 2) * 2}`, octave[root], '16n'])
          }
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => bass.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [bass, drive, filter],
        })
      },
    },

    // 4. Distorted power chords (root + fifth + octave) in a punchy rhythm
    echo: {
      name: 'Power Chords',
      emoji: '🔥',
      build(out) {
        const filter = new Tone.Filter(2600, 'lowpass').connect(out)
        const drive = new Tone.Distortion({ distortion: 0.8, oversample: '4x' }).connect(filter)
        const guitar = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.005, decay: 0.2, sustain: 0.6, release: 0.15 },
        }).connect(drive)
        guitar.volume.value = -20

        const chords = [
          ['E3', 'B3', 'E4'],
          ['C3', 'G3', 'C4'],
          ['G2', 'D3', 'G3'],
          ['D3', 'A3', 'D4'],
        ]
        const rows = []
        chords.forEach((chord, bar) => {
          rows.push([`${bar}:0:0`, chord, '8n.'])
          rows.push([`${bar}:0:3`, chord, '8n'])
          rows.push([`${bar}:1:2`, chord, '8n'])
          rows.push([`${bar}:2:0`, chord, '4n'])
          rows.push([`${bar}:3:0`, chord, '8n'])
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => guitar.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [guitar, drive, filter],
          silence: (time) => guitar.releaseAll(time),
        })
      },
    },

    // 5. A fast pentatonic guitar riff
    arp: {
      name: 'Riff Machine',
      emoji: '⚙️',
      build(out) {
        const filter = new Tone.Filter(3000, 'lowpass').connect(out)
        const drive = new Tone.Distortion({ distortion: 0.3, oversample: '4x' }).connect(filter)
        const riff = new Tone.Synth({
          oscillator: { type: 'square' },
          envelope: { attack: 0.002, decay: 0.12, sustain: 0.1, release: 0.05 },
        }).connect(drive)
        riff.volume.value = -22

        const shapes = {
          E: ['E4', 'G4', 'A4', 'B4', 'D5', 'B4', 'A4', 'G4'],
          C: ['C4', 'E4', 'G4', 'A4', 'G4', 'E4', 'D4', 'E4'],
          G: ['G4', 'B4', 'D5', 'E5', 'D5', 'B4', 'A4', 'B4'],
          D: ['D4', 'F#4', 'A4', 'B4', 'A4', 'F#4', 'E4', 'D4'],
        }
        const rows = []
        ROOTS.forEach((root, bar) => {
          shapes[root].forEach((note, i) => {
            rows.push([`${bar}:${Math.floor(i / 2)}:${(i % 2) * 2}`, note, '16n'])
          })
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => riff.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [riff, drive, filter],
        })
      },
    },

    // 6. A screaming lead melody (bars 1–2) with sliding notes
    lead: {
      name: 'Rock Lead',
      emoji: '⚡',
      build(out) {
        const delay = new Tone.FeedbackDelay('8n', 0.25).connect(out)
        delay.wet.value = 0.25
        const filter = new Tone.Filter(3500, 'lowpass').connect(delay)
        const drive = new Tone.Distortion({ distortion: 0.5, oversample: '4x' }).connect(filter)
        const lead = new Tone.Synth({
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.01, decay: 0.2, sustain: 0.7, release: 0.3 },
          portamento: 0.06,
        }).connect(drive)
        lead.volume.value = -20

        return track({
          events: notes([
            ['0:0', 'B4', '4n.'], ['0:1:2', 'D5'], ['0:2', 'E5', '2n'],
            ['1:0', 'G5', '4n'], ['1:1', 'F#5'], ['1:1:2', 'E5'], ['1:2', 'D5', '4n'], ['1:3', 'B4', '4n'],
          ]),
          length: '4m',
          play: (time, ev) => lead.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [lead, drive, filter, delay],
        })
      },
    },

    // 7. A stadium organ holding the chords
    pad: {
      name: 'Stadium Organ',
      emoji: '🏟️',
      build(out) {
        const organ = new Tone.PolySynth(Tone.Synth, {
          // Several sine "drawbars" stacked together sound like an organ
          oscillator: { type: 'custom', partials: [1, 0.6, 0.4, 0.25, 0.1] },
          envelope: { attack: 0.05, decay: 0.1, sustain: 0.9, release: 0.4 },
        }).connect(out)
        organ.volume.value = -22

        return track({
          events: notes([
            ['0:0', ['E3', 'G3', 'B3'], '1m'],
            ['1:0', ['E3', 'G3', 'C4'], '1m'],
            ['2:0', ['D3', 'G3', 'B3'], '1m'],
            ['3:0', ['D3', 'F#3', 'A3'], '1m'],
          ]),
          length: '4m',
          play: (time, ev) => organ.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [organ],
          silence: (time) => organ.releaseAll(time),
        })
      },
    },

    // 8. A high guitar solo answering the lead (bars 3–4)
    choir: {
      name: 'Guitar Solo Reply',
      emoji: '🤘',
      build(out) {
        const delay = new Tone.FeedbackDelay('8n.', 0.3).connect(out)
        delay.wet.value = 0.3
        const drive = new Tone.Distortion({ distortion: 0.6, oversample: '4x' }).connect(delay)
        const solo = new Tone.Synth({
          oscillator: { type: 'fatsawtooth', count: 2, spread: 15 },
          envelope: { attack: 0.01, decay: 0.2, sustain: 0.6, release: 0.3 },
          portamento: 0.05,
        }).connect(drive)
        solo.volume.value = -24

        return track({
          events: notes([
            ['2:0', 'D5'], ['2:0:2', 'E5'], ['2:1', 'G5', '4n'], ['2:2', 'A5', '4n'], ['2:3', 'B5', '4n'],
            ['3:0', 'A5', '4n.'], ['3:1:2', 'F#5'], ['3:2', 'E5', '4n'], ['3:3', 'D5', '4n'],
          ]),
          length: '4m',
          play: (time, ev) => solo.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [solo, drive, delay],
        })
      },
    },

    // 9. Master Evolution: a screaming octave-doubled riff with a filter sweep
    master: masterEvolution({
      name: 'Master: Arena Riff',
      emoji: '🌟',
      oscillator: 'sawtooth',
      drive: 0.5,
      sweepFrom: 700,
      sweepTo: 4500,
      tomNote: 'E2',
      riff: [
        ['0:0', 'E4'], ['0:0:2', 'G4', '16n'], ['0:0:3', 'A4', '16n'], ['0:1', 'B4', '4n'], ['0:2:2', 'A4'], ['0:3', 'G4'], ['0:3:2', 'E4'],
        ['1:0', 'C4'], ['1:0:2', 'E4'], ['1:1', 'G4', '4n'], ['1:2:2', 'E4'], ['1:3', 'D4'], ['1:3:2', 'C4'],
        ['2:0', 'D4'], ['2:0:2', 'G4'], ['2:1', 'B4', '4n'], ['2:2', 'A4'], ['2:2:2', 'G4'], ['2:3', 'B4', '4n'],
        ['3:0', 'A4'], ['3:0:2', 'F#4'], ['3:1', 'D4', '4n'], ['3:2', 'E4'], ['3:2:2', 'F#4'], ['3:3', 'A4', '4n'],
      ],
      fillGrid: '................ ............xxhh ................ xxhhxxhhxhxhhhhh',
    }),

    // 10. Grand Encore: distorted chords, fast picking and a stadium drum finale
    encore: grandEncore({
      name: 'Grand Encore: Stadium',
      emoji: '👑',
      arpOscillator: 'sawtooth',
      chordOscillator: 'sawtooth',
      drive: 0.6,
      kickNote: 'E1',
      volume: -22,
      chords: [['E3', 'B3', 'E4', 'G4'], ['C3', 'G3', 'C4', 'E4'], ['G2', 'D3', 'G3', 'B3'], ['D3', 'A3', 'D4', 'F#4']],
    }),
  },
}

export default rock
