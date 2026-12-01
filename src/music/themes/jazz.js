// jazz.js — "Jazz" theme: a swung, late-night groove.
// Chords loop every 4 bars:  Dm7 | G7 | Cmaj7 | A7   (a classic ii–V–I)
// Swung off-beats sit at 2.67 sixteenths (2/3 of the beat), e.g. '0:1:2.67'.

import * as Tone from 'tone'
import { hits, notes, track } from '../patterns'
import { grandEncore, masterEvolution } from '../evolutions'

const jazz = {
  id: 'jazz',
  name: 'Jazz',
  emoji: '🎷',
  color: '#f59e0b',
  slots: {
    // 1. "ding, ding-ga, ding, ding-ga" on a shimmering ride cymbal
    kick: {
      name: 'Swing Ride',
      emoji: '🛎️',
      build(out) {
        const ride = new Tone.MetalSynth({
          envelope: { attack: 0.001, decay: 0.5, release: 0.2 },
          harmonicity: 5.1,
          modulationIndex: 16,
          resonance: 5000,
          octaves: 1,
        }).connect(out)
        ride.volume.value = -26

        return track({
          events: hits('X...x.x.X...x.x.', { swing: true }),
          length: '1m',
          play: (time, ev) => ride.triggerAttackRelease(320, '8n', time, ev.velocity),
          nodes: [ride],
        })
      },
    },

    // 2. Soft brush swishes, with a stronger hit on beats 2 and 4
    hihat: {
      name: 'Brush Snare',
      emoji: '🧹',
      build(out) {
        const filter = new Tone.Filter(2800, 'bandpass').connect(out)
        const brush = new Tone.NoiseSynth({
          noise: { type: 'pink' },
          envelope: { attack: 0.01, decay: 0.15, sustain: 0 },
        }).connect(filter)
        brush.volume.value = -10

        return track({
          events: hits('..x.X.x...x.X.x.', { swing: true }),
          length: '1m',
          play: (time, ev) => brush.triggerAttackRelease('16n', time, ev.velocity),
          nodes: [brush, filter],
        })
      },
    },

    // 3. Upright bass "walking" one note per beat through the chords
    bass: {
      name: 'Walking Bass',
      emoji: '🎻',
      build(out) {
        const filter = new Tone.Filter(700, 'lowpass').connect(out)
        const bass = new Tone.Synth({
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.01, decay: 0.3, sustain: 0.3, release: 0.2 },
        }).connect(filter)
        bass.volume.value = -2

        return track({
          events: notes([
            ['0:0', 'D2', '4n'], ['0:1', 'F2', '4n'], ['0:2', 'A2', '4n'], ['0:3', 'C3', '4n'],   // Dm7
            ['1:0', 'G2', '4n'], ['1:1', 'F2', '4n'], ['1:2', 'D2', '4n'], ['1:3', 'B1', '4n'],   // G7
            ['2:0', 'C2', '4n'], ['2:1', 'E2', '4n'], ['2:2', 'G2', '4n'], ['2:3', 'B2', '4n'],   // Cmaj7
            ['3:0', 'A2', '4n'], ['3:1', 'G2', '4n'], ['3:2', 'E2', '4n'], ['3:3', 'C#2', '4n'],  // A7
          ]),
          length: '4m',
          play: (time, ev) => bass.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [bass, filter],
        })
      },
    },

    // 4. Warm FM electric piano "comping" (short chord jabs)
    echo: {
      name: 'Rhodes Chords',
      emoji: '🎹',
      build(out) {
        const rhodes = new Tone.PolySynth(Tone.FMSynth, {
          harmonicity: 1,
          modulationIndex: 3,
          envelope: { attack: 0.005, decay: 1.2, sustain: 0.2, release: 0.8 },
          modulationEnvelope: { attack: 0.005, decay: 0.4, sustain: 0.1, release: 0.5 },
        }).connect(out)
        rhodes.volume.value = -16

        // Each bar: a chord on beat 1, then a short jab on the swung "and" of beat 2
        const voicings = [
          ['F3', 'A3', 'C4', 'E4'],  // Dm9
          ['F3', 'B3', 'E4'],        // G13
          ['E3', 'G3', 'B3', 'D4'],  // Cmaj9
          ['G3', 'C#4', 'E4'],       // A7
        ]
        const rows = []
        voicings.forEach((chord, bar) => {
          rows.push([`${bar}:0`, chord, '4n'])
          rows.push([`${bar}:1:2.67`, chord, '8n', 0.7])
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => rhodes.triggerAttackRelease(ev.note, ev.length, time, ev.velocity),
          nodes: [rhodes],
          silence: (time) => rhodes.releaseAll(time),
        })
      },
    },

    // 5. Vibraphone rolling through the chord tones in swung 8ths
    arp: {
      name: 'Vibraphone',
      emoji: '🔔',
      build(out) {
        const vibes = new Tone.FMSynth({
          harmonicity: 3.01,
          modulationIndex: 2,
          envelope: { attack: 0.002, decay: 0.8, sustain: 0, release: 0.6 },
          modulationEnvelope: { attack: 0.002, decay: 0.2, sustain: 0, release: 0.2 },
        }).connect(out)
        vibes.volume.value = -18

        const chordTones = [
          ['D4', 'F4', 'A4', 'C5', 'E5', 'C5', 'A4', 'F4'],
          ['G4', 'B4', 'D5', 'F5', 'D5', 'B4', 'G4', 'F4'],
          ['C4', 'E4', 'G4', 'B4', 'D5', 'B4', 'G4', 'E4'],
          ['A4', 'C#5', 'E5', 'G5', 'E5', 'C#5', 'A4', 'G4'],
        ]
        const rows = []
        chordTones.forEach((tones, bar) => {
          tones.forEach((note, i) => {
            const beat = Math.floor(i / 2)
            const sixteenth = i % 2 === 0 ? 0 : 2.67 // swung off-beat
            rows.push([`${bar}:${beat}:${sixteenth}`, note, '8n'])
          })
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => vibes.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [vibes],
        })
      },
    },

    // 6. Muted trumpet melody (bars 1–2), Miles Davis style
    lead: {
      name: 'Muted Trumpet',
      emoji: '🎺',
      build(out) {
        // A narrow band-pass filter gives the "harmon mute" nasal tone
        const mute = new Tone.Filter(1400, 'bandpass').connect(out)
        mute.Q.value = 2
        const trumpet = new Tone.Synth({
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.04, decay: 0.2, sustain: 0.6, release: 0.3 },
          portamento: 0.03,
        }).connect(mute)
        trumpet.volume.value = -6

        return track({
          events: notes([
            ['0:0', 'D5'], ['0:0:2.67', 'C5'], ['0:1', 'A4', '4n'],
            ['0:2:2.67', 'F4'], ['0:3', 'A4', '4n'],
            ['1:0', 'B4', '4n.'], ['1:1:2.67', 'D5'], ['1:2', 'F5', '4n'], ['1:3', 'E5', '4n'],
          ]),
          length: '4m',
          play: (time, ev) => trumpet.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [trumpet, mute],
        })
      },
    },

    // 7. Smoky, slow horn-section pad holding each chord
    pad: {
      name: 'Smoky Horn Pad',
      emoji: '🌫️',
      build(out) {
        const filter = new Tone.Filter(900, 'lowpass').connect(out)
        const horns = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.8, decay: 0.3, sustain: 0.7, release: 1.2 },
        }).connect(filter)
        horns.volume.value = -22

        return track({
          events: notes([
            ['0:0', ['D3', 'F3', 'A3', 'C4'], '1m'],
            ['1:0', ['D3', 'F3', 'G3', 'B3'], '1m'],
            ['2:0', ['C3', 'E3', 'G3', 'B3'], '1m'],
            ['3:0', ['C#3', 'E3', 'G3', 'A3'], '1m'],
          ]),
          length: '4m',
          play: (time, ev) => horns.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [horns, filter],
          silence: (time) => horns.releaseAll(time),
        })
      },
    },

    // 8. Tenor sax answers the trumpet (bars 3–4)
    choir: {
      name: 'Tenor Sax Reply',
      emoji: '🎶',
      build(out) {
        const filter = new Tone.Filter(1800, 'lowpass').connect(out)
        const sax = new Tone.Synth({
          oscillator: { type: 'fatsquare', count: 2, spread: 12 },
          envelope: { attack: 0.05, decay: 0.2, sustain: 0.6, release: 0.3 },
          portamento: 0.04,
        }).connect(filter)
        sax.volume.value = -16

        return track({
          events: notes([
            ['2:0', 'E4'], ['2:0:2.67', 'G4'], ['2:1', 'B4', '4n'],
            ['2:2:2.67', 'D5'], ['2:3', 'B4', '4n'],
            ['3:0', 'C#5', '4n.'], ['3:1:2.67', 'A4'], ['3:2', 'G4', '4n'], ['3:3', 'E4', '4n'],
          ]),
          length: '4m',
          play: (time, ev) => sax.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [sax, filter],
        })
      },
    },

    // 9. Master Evolution: a swung horn line, octave-doubled, with a filter sweep
    master: masterEvolution({
      name: 'Master: Blue Horns',
      emoji: '🌟',
      oscillator: 'triangle',
      sweepFrom: 600,
      sweepTo: 3500,
      swing: true,
      tomNote: 'D3',
      volume: -14,
      riff: [
        ['0:0', 'A4'], ['0:0:2.67', 'C5'], ['0:1', 'D5'], ['0:1:2.67', 'F5'], ['0:2', 'E5', '4n'], ['0:3:2.67', 'D5'],
        ['1:0', 'B4'], ['1:0:2.67', 'D5'], ['1:1', 'F5', '4n'], ['1:2:2.67', 'E5'], ['1:3', 'D5'],
        ['2:0', 'E5'], ['2:0:2.67', 'G5'], ['2:1', 'B5', '4n'], ['2:2', 'A5'], ['2:2:2.67', 'G5'], ['2:3', 'E5', '4n'],
        ['3:0', 'C#5'], ['3:0:2.67', 'E5'], ['3:1', 'G5', '4n'], ['3:2', 'F5'], ['3:2:2.67', 'E5'], ['3:3', 'C#5', '4n'],
      ],
      fillGrid: '................ ..........x.h.x. ................ x.h.x.h.xhxhhhhh',
    }),

    // 10. Grand Encore: swung arpeggios, rich chords and a big-band drum finish
    encore: grandEncore({
      name: 'Grand Encore: Big Band',
      emoji: '👑',
      arpOscillator: 'triangle',
      chordOscillator: 'triangle',
      kickNote: 'D1',
      swing: true,
      volume: -16,
      chords: [['D4', 'F4', 'A4', 'C5'], ['G3', 'B3', 'D4', 'F4'], ['C4', 'E4', 'G4', 'B4'], ['A3', 'C#4', 'E4', 'G4']],
    }),
  },
}

export default jazz
