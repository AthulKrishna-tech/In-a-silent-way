// lofi.js — "Lo-Fi Chill" theme: a relaxed, half-time boom-bap groove.
// Chords loop every 4 bars:  Fmaj7 | Em7 | Dm7 | Cmaj7   (key of C major)
//
// "Half-time" means the snare lands on beat 3 instead of 2 and 4, so the
// 120 BPM clock feels like a laid-back 60 BPM hip-hop beat.

import * as Tone from 'tone'
import { hits, notes, track } from '../patterns'
import { grandEncore, masterEvolution } from '../evolutions'

const lofi = {
  id: 'lofi',
  name: 'Lo-Fi Chill',
  emoji: '🌙',
  color: '#2dd4bf',
  slots: {
    // 1. A soft, rounded kick with the top end filtered off
    kick: {
      name: 'Dusty Kick',
      emoji: '🥁',
      build(out) {
        const filter = new Tone.Filter(900, 'lowpass').connect(out)
        const kick = new Tone.MembraneSynth({
          pitchDecay: 0.04,
          octaves: 4,
          envelope: { attack: 0.002, decay: 0.45, sustain: 0, release: 0.1 },
        }).connect(filter)
        kick.volume.value = -2

        return track({
          events: hits('X.....x...X.....'),
          length: '1m',
          play: (time, ev) => kick.triggerAttackRelease('D1', '8n', time, ev.velocity),
          nodes: [kick, filter],
        })
      },
    },

    // 2. Half-time snare, lazy swung hi-hats, and a little vinyl crackle
    //    In the grids: 's' = snare, 'x' = hi-hat, 'c' = crackle
    hihat: {
      name: 'Vinyl Snare & Hats',
      emoji: '📻',
      build(out) {
        const snareFilter = new Tone.Filter(1800, 'bandpass').connect(out)
        snareFilter.Q.value = 0.8
        const snare = new Tone.NoiseSynth({
          noise: { type: 'pink' },
          envelope: { attack: 0.002, decay: 0.22, sustain: 0 },
        }).connect(snareFilter)
        snare.volume.value = -4

        const hatFilter = new Tone.Filter(7000, 'highpass').connect(out)
        const hat = new Tone.NoiseSynth({
          envelope: { attack: 0.001, decay: 0.03, sustain: 0 },
        }).connect(hatFilter)
        hat.volume.value = -22

        const crackleFilter = new Tone.Filter(3000, 'highpass').connect(out)
        const crackle = new Tone.NoiseSynth({
          envelope: { attack: 0.001, decay: 0.006, sustain: 0 },
        }).connect(crackleFilter)
        crackle.volume.value = -26

        const events = [
          ...hits('........S......s'),
          ...hits('x.x.x.x.x.x.x.x.', { swing: true }),
          ...hits('.c.....c.c...c..'),
        ]

        return track({
          events,
          length: '1m',
          play: (time, ev) => {
            if (ev.stroke === 's') snare.triggerAttackRelease('8n', time, ev.velocity)
            else if (ev.stroke === 'x') hat.triggerAttackRelease('32n', time, ev.velocity)
            else crackle.triggerAttackRelease('64n', time, ev.velocity)
          },
          nodes: [snare, snareFilter, hat, hatFilter, crackle, crackleFilter],
        })
      },
    },

    // 3. A deep, clean sine sub-bass that locks in with the kick
    bass: {
      name: 'Deep Sub',
      emoji: '🔊',
      build(out) {
        const bass = new Tone.Synth({
          oscillator: { type: 'sine' },
          envelope: { attack: 0.01, decay: 0.3, sustain: 0.7, release: 0.3 },
        }).connect(out)
        bass.volume.value = -3

        const roots = ['F2', 'E2', 'D2', 'C2']
        const rows = []
        roots.forEach((root, bar) => {
          rows.push([`${bar}:0`, root, '4n.'])
          rows.push([`${bar}:1:2`, root, '8n', 0.7])
          rows.push([`${bar}:2:2`, root, '4n', 0.85])
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => bass.triggerAttackRelease(ev.note, ev.length, time, ev.velocity),
          nodes: [bass],
        })
      },
    },

    // 4. Warm FM Rhodes chords with a gentle "tape wobble"
    echo: {
      name: 'Rhodes Chords',
      emoji: '🎹',
      build(out) {
        const filter = new Tone.Filter(2200, 'lowpass').connect(out)
        const wobble = new Tone.Vibrato(4, 0.03).connect(filter)
        const rhodes = new Tone.PolySynth(Tone.FMSynth, {
          harmonicity: 1,
          modulationIndex: 2.5,
          envelope: { attack: 0.01, decay: 1.5, sustain: 0.3, release: 1 },
          modulationEnvelope: { attack: 0.01, decay: 0.5, sustain: 0.1, release: 0.5 },
        }).connect(wobble)
        rhodes.volume.value = -14

        const voicings = [
          ['A3', 'C4', 'E4', 'G4'],  // Fmaj9
          ['G3', 'B3', 'D4', 'E4'],  // Em7
          ['F3', 'A3', 'C4', 'E4'],  // Dm9
          ['E3', 'G3', 'B3', 'D4'],  // Cmaj9
        ]
        const rows = []
        voicings.forEach((chord, bar) => {
          rows.push([`${bar}:0`, chord, '2n'])
          rows.push([`${bar}:2:2`, chord, '4n', 0.6]) // a soft re-hit
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => rhodes.triggerAttackRelease(ev.note, ev.length, time, ev.velocity),
          nodes: [rhodes, wobble, filter],
          silence: (time) => rhodes.releaseAll(time),
        })
      },
    },

    // 5. A soft music-box bell climbing through each chord
    arp: {
      name: 'Music Box Arp',
      emoji: '🎐',
      build(out) {
        const delay = new Tone.FeedbackDelay('8n.', 0.3).connect(out)
        delay.wet.value = 0.3
        const bell = new Tone.FMSynth({
          harmonicity: 5,
          modulationIndex: 1.5,
          envelope: { attack: 0.002, decay: 0.6, sustain: 0, release: 0.4 },
          modulationEnvelope: { attack: 0.002, decay: 0.2, sustain: 0, release: 0.2 },
        }).connect(delay)
        bell.volume.value = -22

        const chordTones = [
          ['F4', 'A4', 'C5', 'E5', 'G5', 'E5', 'C5', 'A4'],
          ['E4', 'G4', 'B4', 'D5', 'E5', 'D5', 'B4', 'G4'],
          ['D4', 'F4', 'A4', 'C5', 'E5', 'C5', 'A4', 'F4'],
          ['C4', 'E4', 'G4', 'B4', 'D5', 'B4', 'G4', 'E4'],
        ]
        const rows = []
        chordTones.forEach((tones, bar) => {
          tones.forEach((note, i) => {
            rows.push([`${bar}:${Math.floor(i / 2)}:${(i % 2) * 2}`, note, '8n'])
          })
        })

        return track({
          events: notes(rows),
          length: '4m',
          play: (time, ev) => bell.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [bell, delay],
        })
      },
    },

    // 6. A clean plucked lead, inspired by the Veena (bars 1–2)
    lead: {
      name: 'Veena Pluck Lead',
      emoji: '🪕',
      build(out) {
        const delay = new Tone.FeedbackDelay('4n', 0.25).connect(out)
        delay.wet.value = 0.25
        const pluck = new Tone.PluckSynth({
          attackNoise: 1.2,
          dampening: 4000,
          resonance: 0.95,
        }).connect(delay)
        pluck.volume.value = -2

        return track({
          events: notes([
            ['0:0', 'E5'], ['0:0:2', 'G5'], ['0:1:2', 'A5', '4n'], ['0:3', 'G5'],
            ['1:0', 'E5', '4n'], ['1:1:2', 'D5'], ['1:2', 'B4', '4n'], ['1:3:2', 'G4'],
          ]),
          length: '4m',
          play: (time, ev) => pluck.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [pluck, delay],
        })
      },
    },

    // 7. A dreamy, slow pad that wobbles like old tape
    pad: {
      name: 'Tape Pad',
      emoji: '📼',
      build(out) {
        const filter = new Tone.Filter(900, 'lowpass').connect(out)
        const wobble = new Tone.Vibrato(3, 0.06).connect(filter)
        const pad = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle' },
          envelope: { attack: 1.2, decay: 0.3, sustain: 0.8, release: 2 },
        }).connect(wobble)
        pad.volume.value = -18

        return track({
          events: notes([
            ['0:0', ['F3', 'A3', 'E4'], '1m'],
            ['1:0', ['E3', 'G3', 'D4'], '1m'],
            ['2:0', ['D3', 'F3', 'C4'], '1m'],
            ['3:0', ['C3', 'E3', 'B3'], '1m'],
          ]),
          length: '4m',
          play: (time, ev) => pad.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [pad, wobble, filter],
          silence: (time) => pad.releaseAll(time),
        })
      },
    },

    // 8. A breathy flute answering the pluck lead (bars 3–4)
    choir: {
      name: 'Night Flute Reply',
      emoji: '🎑',
      build(out) {
        const delay = new Tone.FeedbackDelay('8n.', 0.3).connect(out)
        delay.wet.value = 0.3
        const vibrato = new Tone.Vibrato(5, 0.08).connect(delay)
        const flute = new Tone.Synth({
          oscillator: { type: 'sine' },
          envelope: { attack: 0.08, decay: 0.2, sustain: 0.7, release: 0.5 },
          portamento: 0.03,
        }).connect(vibrato)
        flute.volume.value = -12

        return track({
          events: notes([
            ['2:0', 'E5', '4n.'], ['2:1:2', 'D5'], ['2:2', 'C5', '4n'], ['2:3', 'A4', '4n'],
            ['3:0', 'G4', '2n'], ['3:2', 'E5', '4n'], ['3:3', 'D5', '4n'],
          ]),
          length: '4m',
          play: (time, ev) => flute.triggerAttackRelease(ev.note, ev.length, time),
          nodes: [flute, vibrato, delay],
        })
      },
    },

    // 9. Master Evolution: the plucked melody, octave-doubled, with a soft sweep
    master: masterEvolution({
      name: 'Master: Midnight Pluck',
      emoji: '🌟',
      oscillator: 'triangle',
      sweepFrom: 400,
      sweepTo: 2500,
      swing: true,
      tomNote: 'F2',
      volume: -14,
      riff: [
        ['0:0', 'E5'], ['0:0:2', 'G5'], ['0:1:2', 'A5', '4n'], ['0:3', 'G5'], ['0:3:2', 'E5', '16n'],
        ['1:0', 'D5', '4n'], ['1:1:2', 'E5'], ['1:2', 'B4', '4n'], ['1:3:2', 'D5'],
        ['2:0', 'C5'], ['2:0:2', 'D5'], ['2:1', 'E5', '4n'], ['2:2:2', 'A5'], ['2:3', 'G5', '4n'],
        ['3:0', 'E5', '4n.'], ['3:1:2', 'D5'], ['3:2', 'B4', '4n'], ['3:3', 'G4', '4n'],
      ],
      fillGrid: '................ ..............x. ................ ........x.x.h.hh',
    }),

    // 10. Grand Encore: shimmering arpeggios, warm chords and a full beat
    encore: grandEncore({
      name: 'Grand Encore: City Lights',
      emoji: '👑',
      arpOscillator: 'sine',
      chordOscillator: 'triangle',
      kickNote: 'D1',
      swing: true,
      volume: -16,
      chords: [['A3', 'C4', 'E4', 'G4'], ['G3', 'B3', 'D4', 'E4'], ['F3', 'A3', 'C4', 'E4'], ['E3', 'G3', 'B3', 'D4']],
    }),
  },
}

export default lofi
