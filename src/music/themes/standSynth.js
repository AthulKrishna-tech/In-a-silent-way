// standSynth.js — "Stand Synth" theme: punchy electronic beats in C minor.
// Each slot's build(out) creates its instruments, connects them to `out`,
// and returns a track (see ../patterns.js).

import * as Tone from 'tone'
import { hits, notes, track } from '../patterns'
import { grandEncore, masterEvolution } from '../evolutions'

const standSynth = {
  id: 'stand',
  name: 'Stand Synth',
  emoji: '⚡',
  color: '#a855f7',
  slots: {
    // 1. A steady four-on-the-floor thump with a ghost note
    kick: {
      name: 'Sandman Kick',
      emoji: '🥁',
      build(out) {
        const kick = new Tone.MembraneSynth({
          pitchDecay: 0.05,
          octaves: 6,
          envelope: { attack: 0.001, decay: 0.4, sustain: 0, release: 0.1 },
        }).connect(out)
        kick.volume.value = -4

        return track({
          events: hits('X...x...X...x.x.'),
          length: '1m',
          play: (time, ev) => kick.triggerAttackRelease('C1', '8n', time, ev.velocity),
          nodes: [kick],
        })
      },
    },

    // 2. Quick 8th-note ticks, louder on the off-beats
    hihat: {
      name: 'Desert Hi-Hats',
      emoji: '🏜️',
      build(out) {
        const filter = new Tone.Filter(7000, 'highpass').connect(out)
        const hat = new Tone.NoiseSynth({
          noise: { type: 'white' },
          envelope: { attack: 0.001, decay: 0.05, sustain: 0 },
        }).connect(filter)
        hat.volume.value = -14

        return track({
          events: hits('x.X.x.X.x.X.x.X.'),
          length: '1m',
          play: (time, ev) => hat.triggerAttackRelease('32n', time, ev.velocity),
          nodes: [hat, filter],
        })
      },
    },

    // 3. Deep sine notes, two measures long
    bass: {
      name: 'Sub Bassline',
      emoji: '🔊',
      build(out) {
        const bass = new Tone.Synth({
          oscillator: { type: 'sine' },
          envelope: { attack: 0.01, decay: 0.2, sustain: 0.6, release: 0.25 },
        }).connect(out)
        bass.volume.value = -4

        return track({
          events: notes([
            ['0:0', 'C2', '4n.'], ['0:1:2', 'C2'], ['0:2:2', 'Eb2'], ['0:3:2', 'G2'],
            ['1:0', 'Ab1', '4n.'], ['1:1:2', 'Ab1'], ['1:2:2', 'Bb1'], ['1:3:2', 'G1'],
          ]),
          length: '2m',
          play: (time, ev) => bass.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [bass],
        })
      },
    },

    // 4. Sparse notes that bounce back through a delay
    echo: {
      name: 'Silent Echo Synth',
      emoji: '🌌',
      build(out) {
        const delay = new Tone.FeedbackDelay('8n.', 0.5).connect(out)
        delay.wet.value = 0.5
        const synth = new Tone.Synth({
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.01, decay: 0.2, sustain: 0.3, release: 0.5 },
        }).connect(delay)
        synth.volume.value = -12

        return track({
          events: notes([
            ['0:0', 'G4'], ['0:2', 'Bb4'], ['1:0', 'C5'], ['1:1:2', 'Eb5'], ['1:3', 'D5'],
          ]),
          length: '2m',
          play: (time, ev) => synth.triggerAttackRelease(ev.note, '8n', time),
          nodes: [synth, delay],
        })
      },
    },

    // 5. Fast 16th notes that climb and fall
    arp: {
      name: 'Steel Ball Arpeggio',
      emoji: '⚙️',
      build(out) {
        const filter = new Tone.Filter(3200, 'lowpass').connect(out)
        const synth = new Tone.Synth({
          oscillator: { type: 'square' },
          envelope: { attack: 0.005, decay: 0.15, sustain: 0, release: 0.1 },
        }).connect(filter)
        synth.volume.value = -18

        // Bar 1 outlines C minor, bar 2 outlines A-flat major
        const shapes = [
          ['C4', 'Eb4', 'G4', 'Bb4', 'C5', 'Bb4', 'G4', 'Eb4'],
          ['Ab3', 'C4', 'Eb4', 'G4', 'Ab4', 'G4', 'Eb4', 'C4'],
        ]
        const rows = []
        for (let bar = 0; bar < 2; bar++) {
          for (let i = 0; i < 16; i++) {
            rows.push([`${bar}:${Math.floor(i / 4)}:${i % 4}`, shapes[bar][i % 8], '16n'])
          }
        }

        return track({
          events: notes(rows),
          length: '2m',
          play: (time, ev) => synth.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [synth, filter],
        })
      },
    },

    // 6. A bold, bright FM melody
    lead: {
      name: 'Stand Cry Lead',
      emoji: '💥',
      build(out) {
        const synth = new Tone.FMSynth({
          harmonicity: 2,
          modulationIndex: 6,
          envelope: { attack: 0.02, decay: 0.2, sustain: 0.5, release: 0.4 },
          modulationEnvelope: { attack: 0.02, decay: 0.3, sustain: 0.4, release: 0.4 },
        }).connect(out)
        synth.volume.value = -14

        return track({
          events: notes([
            ['0:0', 'G4', '4n.'], ['0:1:2', 'Bb4'], ['0:2', 'C5', '4n'], ['0:3', 'Eb5', '4n'],
            ['1:0', 'D5', '4n.'], ['1:1:2', 'C5'], ['1:2', 'Bb4', '4n'], ['1:3', 'G4', '4n'],
          ]),
          length: '2m',
          play: (time, ev) => synth.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [synth],
        })
      },
    },

    // 7. Slow, warm chords that change every measure
    pad: {
      name: 'Canyon Pad',
      emoji: '🏔️',
      build(out) {
        const filter = new Tone.Filter(1500, 'lowpass').connect(out)
        const pad = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle' },
          envelope: { attack: 1.0, decay: 0.3, sustain: 0.8, release: 1.5 },
        }).connect(filter)
        pad.volume.value = -16

        return track({
          events: notes([
            ['0:0', ['C3', 'Eb3', 'G3'], '1m'],
            ['1:0', ['Ab2', 'C3', 'Eb3'], '1m'],
            ['2:0', ['Eb3', 'G3', 'Bb3'], '1m'],
            ['3:0', ['Bb2', 'D3', 'F3'], '1m'],
          ]),
          length: '4m',
          play: (time, ev) => pad.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [pad, filter],
          silence: (time) => pad.releaseAll(time),
        })
      },
    },

    // 8. A wide, airy chord stack
    choir: {
      name: 'In a Silent Way Choir',
      emoji: '🎼',
      build(out) {
        const filter = new Tone.Filter(1100, 'lowpass').connect(out)
        const vibrato = new Tone.Vibrato(5, 0.12).connect(filter)
        const choir = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fatsawtooth', count: 3, spread: 25 },
          envelope: { attack: 1.2, decay: 0.3, sustain: 0.8, release: 2 },
        }).connect(vibrato)
        choir.volume.value = -20

        return track({
          events: notes([
            ['0:0', ['C4', 'G4', 'Eb5'], '2m'],
            ['2:0', ['Bb3', 'F4', 'D5'], '2m'],
          ]),
          length: '4m',
          play: (time, ev) => choir.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [choir, vibrato, filter],
          silence: (time) => choir.releaseAll(time),
        })
      },
    },

    // 9. Master Evolution: the lead melody, octave-doubled, with a filter sweep
    master: masterEvolution({
      name: 'Master: Stand Cry',
      emoji: '🌟',
      oscillator: 'sawtooth',
      drive: 0.2,
      tomNote: 'C3',
      riff: [
        ['0:0', 'G4'], ['0:0:2', 'G4', '16n'], ['0:1', 'Bb4'], ['0:1:3', 'C5', '16n'], ['0:2', 'Eb5', '4n'], ['0:3:2', 'D5'],
        ['1:0', 'C5'], ['1:0:3', 'Bb4', '16n'], ['1:1:2', 'Ab4'], ['1:2', 'G4', '4n'], ['1:3:2', 'Eb4'],
        ['2:0', 'G4'], ['2:0:2', 'Bb4'], ['2:1', 'C5'], ['2:1:2', 'Eb5'], ['2:2', 'G5', '4n'], ['2:3', 'F5'], ['2:3:2', 'Eb5'],
        ['3:0', 'D5', '4n'], ['3:1', 'C5'], ['3:1:2', 'Bb4'], ['3:2', 'C5', '2n'],
      ],
      fillGrid: '................ ............x.xh ................ ........xxhhxhhh',
    }),

    // 10. Grand Encore: arpeggios, chord stabs, bass and pounding drums together
    encore: grandEncore({
      name: 'Grand Encore: Silent Way',
      emoji: '👑',
      arpOscillator: 'square',
      chordOscillator: 'sawtooth',
      kickNote: 'C1',
      chords: [['C4', 'Eb4', 'G4'], ['Ab3', 'C4', 'Eb4'], ['Eb4', 'G4', 'Bb4'], ['Bb3', 'D4', 'F4']],
    }),
  },
}

export default standSynth
