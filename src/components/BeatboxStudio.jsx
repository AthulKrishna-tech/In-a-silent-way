// BeatboxStudio.jsx — the Incredibox-style stage for "In a Silent Way"
//
// What this file does:
//   1. Shows 8 characters. Each one is a looping pattern made with Tone.js
//      (all sounds are synthesized in code, so there are no audio files).
//   2. Locked characters cost Music Tokens. Clicking one spends the tokens.
//   3. Clicking an unlocked character turns its loop on or off.
//      Every loop is scheduled on Tone's Transport at 120 BPM, and new loops
//      start on the next bar so everything stays in sync.
//   4. "Stop All" clears the stage.

import { useEffect, useRef, useState } from 'react'
import * as Tone from 'tone'

// ─── Settings ───────────────────────────────────────────────────────────────
const BPM = 120

// The two free characters every player starts with.
// App.jsx imports this so new players (and the Demo Sandbox) start with them.
export const STARTER_IDS = ['kick', 'hihat']

// ─── Pattern helpers ────────────────────────────────────────────────────────
// A Tone.Part plays a list of events in a loop.
// Each event looks like { time: '0:1:2', ... }. Time is "bar:beat:sixteenth".
// The callback runs at every event, and Tone gives it the exact audio time.
function makeLoop(callback, events, loopLength) {
  const part = new Tone.Part(callback, events)
  part.loop = true
  part.loopEnd = loopLength // e.g. '1m' = 1 measure, '2m' = 2 measures
  return part
}

// ─── The 8 characters ───────────────────────────────────────────────────────
// Each character has a build(out) function. It creates the instrument and the
// looping pattern, and returns:
//   part    — the looping pattern (Tone.Part)
//   nodes   — everything we must dispose of later
//   silence — (optional) cuts off any notes that are still ringing
// "out" is the shared output that all characters connect to.
const CHARACTERS = [
  // 1. Sandman Kick — a steady four-on-the-floor thump
  {
    id: 'kick',
    name: 'Sandman Kick',
    cost: 0,
    emoji: '🥁',
    color: '#f97316',
    build(out) {
      const kick = new Tone.MembraneSynth({
        pitchDecay: 0.05,
        octaves: 6,
        envelope: { attack: 0.001, decay: 0.4, sustain: 0, release: 0.1 },
      }).connect(out)
      kick.volume.value = -4

      const events = [
        { time: '0:0', velocity: 1 },
        { time: '0:1', velocity: 0.8 },
        { time: '0:2', velocity: 0.9 },
        { time: '0:3', velocity: 0.8 },
        { time: '0:3:2', velocity: 0.45 }, // quiet ghost note
      ]
      const part = makeLoop(
        (time, ev) => kick.triggerAttackRelease('C1', '8n', time, ev.velocity),
        events,
        '1m'
      )
      return { part, nodes: [kick] }
    },
  },

  // 2. Desert Hi-Hats — quick eighth-note ticks, louder on the off-beats
  {
    id: 'hihat',
    name: 'Desert Hi-Hats',
    cost: 0,
    emoji: '🏜️',
    color: '#facc15',
    build(out) {
      const filter = new Tone.Filter(7000, 'highpass').connect(out)
      const hat = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: 0.05, sustain: 0 },
      }).connect(filter)
      hat.volume.value = -14

      const events = []
      for (let beat = 0; beat < 4; beat++) {
        events.push({ time: `0:${beat}:0`, velocity: 0.4 })
        events.push({ time: `0:${beat}:2`, velocity: 0.9 })
      }
      const part = makeLoop(
        (time, ev) => hat.triggerAttackRelease('32n', time, ev.velocity),
        events,
        '1m'
      )
      return { part, nodes: [hat, filter] }
    },
  },

  // 3. Sub Bassline — deep sine notes in C minor, two measures long
  {
    id: 'bass',
    name: 'Sub Bassline',
    cost: 5.0,
    emoji: '🔊',
    color: '#3b82f6',
    build(out) {
      const bass = new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.6, release: 0.25 },
      }).connect(out)
      bass.volume.value = -4

      const events = [
        { time: '0:0', note: 'C2', length: '4n.' },
        { time: '0:1:2', note: 'C2', length: '8n' },
        { time: '0:2:2', note: 'Eb2', length: '8n' },
        { time: '0:3:2', note: 'G2', length: '8n' },
        { time: '1:0', note: 'Ab1', length: '4n.' },
        { time: '1:1:2', note: 'Ab1', length: '8n' },
        { time: '1:2:2', note: 'Bb1', length: '8n' },
        { time: '1:3:2', note: 'G1', length: '8n' },
      ]
      const part = makeLoop(
        (time, ev) => bass.triggerAttackRelease(ev.note, ev.length, time),
        events,
        '2m'
      )
      return { part, nodes: [bass] }
    },
  },

  // 4. Silent Echo Synth — sparse notes that bounce back through a delay
  {
    id: 'echo',
    name: 'Silent Echo Synth',
    cost: 10.0,
    emoji: '🌌',
    color: '#a855f7',
    build(out) {
      const delay = new Tone.FeedbackDelay('8n.', 0.5).connect(out)
      delay.wet.value = 0.5
      const synth = new Tone.Synth({
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.3, release: 0.5 },
      }).connect(delay)
      synth.volume.value = -12

      const events = [
        { time: '0:0', note: 'G4' },
        { time: '0:2', note: 'Bb4' },
        { time: '1:0', note: 'C5' },
        { time: '1:1:2', note: 'Eb5' },
        { time: '1:3', note: 'D5' },
      ]
      const part = makeLoop(
        (time, ev) => synth.triggerAttackRelease(ev.note, '8n', time),
        events,
        '2m'
      )
      return { part, nodes: [synth, delay] }
    },
  },

  // 5. Steel Ball Arpeggio — fast sixteenth notes that climb and fall
  {
    id: 'arp',
    name: 'Steel Ball Arpeggio',
    cost: 18.0,
    emoji: '⚙️',
    color: '#94a3b8',
    build(out) {
      const filter = new Tone.Filter(3200, 'lowpass').connect(out)
      const synth = new Tone.Synth({
        oscillator: { type: 'square' },
        envelope: { attack: 0.005, decay: 0.15, sustain: 0, release: 0.1 },
      }).connect(filter)
      synth.volume.value = -18

      // Measure 1 outlines C minor, measure 2 outlines A-flat major.
      const shapes = [
        ['C4', 'Eb4', 'G4', 'Bb4', 'C5', 'Bb4', 'G4', 'Eb4'],
        ['Ab3', 'C4', 'Eb4', 'G4', 'Ab4', 'G4', 'Eb4', 'C4'],
      ]
      const events = []
      for (let bar = 0; bar < 2; bar++) {
        for (let i = 0; i < 16; i++) {
          events.push({
            time: `${bar}:${Math.floor(i / 4)}:${i % 4}`,
            note: shapes[bar][i % 8],
          })
        }
      }
      const part = makeLoop(
        (time, ev) => synth.triggerAttackRelease(ev.note, '16n', time),
        events,
        '2m'
      )
      return { part, nodes: [synth, filter] }
    },
  },

  // 6. Stand Cry Lead — a bold, bright melody
  {
    id: 'lead',
    name: 'Stand Cry Lead',
    cost: 30.0,
    emoji: '⚡',
    color: '#ef4444',
    build(out) {
      const synth = new Tone.FMSynth({
        harmonicity: 2,
        modulationIndex: 6,
        envelope: { attack: 0.02, decay: 0.2, sustain: 0.5, release: 0.4 },
        modulationEnvelope: { attack: 0.02, decay: 0.3, sustain: 0.4, release: 0.4 },
      }).connect(out)
      synth.volume.value = -14

      const events = [
        { time: '0:0', note: 'G4', length: '4n.' },
        { time: '0:1:2', note: 'Bb4', length: '8n' },
        { time: '0:2', note: 'C5', length: '4n' },
        { time: '0:3', note: 'Eb5', length: '4n' },
        { time: '1:0', note: 'D5', length: '4n.' },
        { time: '1:1:2', note: 'C5', length: '8n' },
        { time: '1:2', note: 'Bb4', length: '4n' },
        { time: '1:3', note: 'G4', length: '4n' },
      ]
      const part = makeLoop(
        (time, ev) => synth.triggerAttackRelease(ev.note, ev.length, time),
        events,
        '2m'
      )
      return { part, nodes: [synth] }
    },
  },

  // 7. Canyon Pad — slow, warm chords that change every measure
  {
    id: 'pad',
    name: 'Canyon Pad',
    cost: 50.0,
    emoji: '🏔️',
    color: '#14b8a6',
    build(out) {
      const filter = new Tone.Filter(1500, 'lowpass').connect(out)
      const pad = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: { attack: 1.0, decay: 0.3, sustain: 0.8, release: 1.5 },
      }).connect(filter)
      pad.volume.value = -16

      const events = [
        { time: '0:0', notes: ['C3', 'Eb3', 'G3'] },
        { time: '1:0', notes: ['Ab2', 'C3', 'Eb3'] },
        { time: '2:0', notes: ['Eb3', 'G3', 'Bb3'] },
        { time: '3:0', notes: ['Bb2', 'D3', 'F3'] },
      ]
      const part = makeLoop(
        (time, ev) => pad.triggerAttackRelease(ev.notes, '1m', time),
        events,
        '4m'
      )
      return { part, nodes: [pad, filter], silence: () => pad.releaseAll() }
    },
  },

  // 8. In a Silent Way Choir — a wide, airy chord stack
  {
    id: 'choir',
    name: 'In a Silent Way Choir',
    cost: 80.0,
    emoji: '🎼',
    color: '#ec4899',
    build(out) {
      const filter = new Tone.Filter(1100, 'lowpass').connect(out)
      const vibrato = new Tone.Vibrato(5, 0.12).connect(filter)
      const choir = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'fatsawtooth', count: 3, spread: 25 },
        envelope: { attack: 1.2, decay: 0.3, sustain: 0.8, release: 2 },
      }).connect(vibrato)
      choir.volume.value = -20

      const events = [
        { time: '0:0', notes: ['C4', 'G4', 'Eb5'] },
        { time: '2:0', notes: ['Bb3', 'F4', 'D5'] },
      ]
      const part = makeLoop(
        (time, ev) => choir.triggerAttackRelease(ev.notes, '2m', time),
        events,
        '4m'
      )
      return {
        part,
        nodes: [choir, vibrato, filter],
        silence: () => choir.releaseAll(),
      }
    },
  },
]

// ─── The component ──────────────────────────────────────────────────────────
// Props:
//   tokens         — how many Music Tokens the player has
//   unlockedIds    — list of character ids the player owns
//   onUnlock(id, cost) — asks App to spend tokens; returns true if it worked
function BeatboxStudio({ tokens, unlockedIds, onUnlock }) {
  // Which characters are playing right now (used to draw the glow)
  const [playingIds, setPlayingIds] = useState([])

  // A short message under the stage ("Unlocked!", "Need more tokens", ...)
  const [message, setMessage] = useState('')

  // The same playing list in a ref, so click handlers always see the latest value
  const playingRef = useRef([])

  // Tone.js objects live in refs: they are not shown on screen, so changing
  // them should not re-render the component.
  const masterRef = useRef(null)   // shared output
  const tracksRef = useRef({})     // id → { part, nodes, silence }

  // ── Shared output (created the first time it is needed) ───────────────────
  // A limiter stops many loud loops from clipping the speakers.
  function getMaster() {
    if (!masterRef.current) {
      masterRef.current = new Tone.Limiter(-3).toDestination()
    }
    return masterRef.current
  }

  // ── Build a character's instrument + loop the first time it is played ─────
  function getTrack(character) {
    if (!tracksRef.current[character.id]) {
      tracksRef.current[character.id] = character.build(getMaster())
    }
    return tracksRef.current[character.id]
  }

  // ── Start one loop, synced to the Transport ───────────────────────────────
  function startTrack(character) {
    const transport = Tone.getTransport()
    transport.bpm.value = BPM
    const track = getTrack(character)

    if (transport.state !== 'started') {
      // Nothing is playing yet: start the clock and the loop together.
      track.part.start(0)
      transport.start('+0.1')
    } else {
      // Music is already playing: wait for the next measure so the new
      // loop lines up perfectly with the others.
      const measure = Tone.Time('1m').toSeconds()
      const next = Math.ceil((transport.seconds + 0.05) / measure) * measure
      track.part.start(next)
    }
  }

  // ── Stop one loop ─────────────────────────────────────────────────────────
  function stopTrack(id) {
    const track = tracksRef.current[id]
    if (!track) return
    track.part.stop()
    if (track.silence) track.silence()
  }

  // ── Clear every loop and stop the clock ───────────────────────────────────
  function stopAll() {
    playingRef.current.forEach(stopTrack)
    playingRef.current = []
    setPlayingIds([])
    Tone.getTransport().stop()
  }

  // ── Clean up when the studio leaves the screen ────────────────────────────
  // This also runs when App switches between Real and Demo mode, because App
  // gives the studio a different `key` for each mode. That is how demo audio
  // is stopped when Demo Mode turns off.
  useEffect(() => {
    return () => {
      const transport = Tone.getTransport()
      transport.stop()
      transport.cancel()
      Object.values(tracksRef.current).forEach((track) => {
        if (track.silence) track.silence()
        track.part.dispose()
        track.nodes.forEach((node) => node.dispose())
      })
      tracksRef.current = {}
      playingRef.current = []
      if (masterRef.current) {
        masterRef.current.dispose()
        masterRef.current = null
      }
    }
  }, [])

  // ── Click on a character ──────────────────────────────────────────────────
  async function handleCharacterClick(character) {
    const isUnlocked = unlockedIds.includes(character.id)

    // Locked: try to buy it
    if (!isUnlocked) {
      const bought = onUnlock(character.id, character.cost)
      if (bought) {
        setMessage(`🔓 Unlocked ${character.name}! Click it to play.`)
      } else {
        const missing = (character.cost - tokens).toFixed(1)
        setMessage(`🔒 ${character.name} costs ${character.cost.toFixed(1)} tokens. You need ${missing} more.`)
      }
      return
    }

    // Unlocked: switch the loop on or off
    try {
      // Browsers only allow audio after a click, so we start it here.
      await Tone.start()

      if (playingRef.current.includes(character.id)) {
        stopTrack(character.id)
        playingRef.current = playingRef.current.filter((id) => id !== character.id)
        if (playingRef.current.length === 0) Tone.getTransport().stop()
      } else {
        startTrack(character)
        playingRef.current = [...playingRef.current, character.id]
      }
      setPlayingIds([...playingRef.current])
      setMessage('')
    } catch (err) {
      console.error('Audio error:', err)
      setMessage(`Audio error: ${err.message}`)
    }
  }

  return (
    <div className="rounded-2xl border border-gray-700 bg-gray-900 p-4">

      {/* ── Studio header ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="text-lg font-bold tracking-widest uppercase">🎧 Beatbox Studio</h2>
          <p className="text-xs text-gray-400">{BPM} BPM · {playingIds.length} of {CHARACTERS.length} playing</p>
        </div>
        <button
          onClick={stopAll}
          disabled={playingIds.length === 0}
          className="px-4 py-2 rounded-full text-sm font-semibold border border-gray-600
                     bg-gray-800 hover:bg-red-700 disabled:opacity-40
                     disabled:hover:bg-gray-800 transition-colors"
        >
          ⏹ Stop All / Clear Stage
        </button>
      </div>

      {/* ── The 8 characters ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        {CHARACTERS.map((character) => {
          const isUnlocked = unlockedIds.includes(character.id)
          const isPlaying = playingIds.includes(character.id)
          const canAfford = tokens >= character.cost

          return (
            <button
              key={character.id}
              onClick={() => handleCharacterClick(character)}
              className={`relative flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-4
                          text-center transition-all duration-200 bg-gray-950
                          ${isPlaying ? 'character-playing' : ''}
                          ${!isUnlocked ? 'opacity-70 hover:opacity-100' : ''}`}
              style={{
                borderColor: isUnlocked ? character.color : '#374151',
                // The glow only shows while the loop is playing
                boxShadow: isPlaying
                  ? `0 0 18px 4px ${character.color}, inset 0 0 14px ${character.color}55`
                  : 'none',
              }}
            >
              {/* Menacing JoJo-style sound effect, only while playing */}
              {isPlaying && (
                <span
                  className="absolute -top-2 right-1 text-xs font-black jojo-menacing"
                  style={{ color: character.color }}
                >
                  ゴゴゴ
                </span>
              )}

              <span
                className="text-4xl"
                style={{ filter: isUnlocked ? 'none' : 'grayscale(1)' }}
              >
                {character.emoji}
              </span>

              <span className="text-xs font-bold leading-tight min-h-[2rem] flex items-center">
                {character.name}
              </span>

              {/* Status line: cost, ready, or playing */}
              {isUnlocked ? (
                <span
                  className="text-[11px] font-semibold"
                  style={{ color: isPlaying ? character.color : '#9ca3af' }}
                >
                  {isPlaying ? '▶ Playing' : character.cost === 0 ? 'Free' : 'Ready'}
                </span>
              ) : (
                <span
                  className={`text-[11px] font-bold rounded-full px-2 py-0.5
                              ${canAfford ? 'bg-yellow-400 text-gray-900' : 'bg-gray-800 text-gray-400'}`}
                >
                  🔒 {character.cost.toFixed(1)} 🎵
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* ── Message line ── */}
      <p className="mt-3 text-sm text-center text-gray-300 min-h-[1.25rem]">{message}</p>
    </div>
  )
}

export default BeatboxStudio
