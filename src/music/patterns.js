// patterns.js — small helpers that make Tone.js loops easier to write.
//
// Every instrument in every theme has a build(out) function that returns a
// "track" object:
//   { part, nodes, length, silence }
//     part    — the looping pattern (a Tone.Part)
//     nodes   — every Tone object we created, so we can dispose of them later
//     length  — how long the loop is, e.g. '1m' (1 measure) or '4m'
//     silence — optional: cuts off notes that are still ringing
//
// Times are written as "bar:beat:sixteenth", counting from 0.
//   '0:0'     = the very first beat
//   '1:2:2'   = bar 2, beat 3, halfway through the beat
// Swung jazz off-beats use 2.67 sixteenths (2/3 of a beat), e.g. '0:1:2.67'.

import * as Tone from 'tone'

// ─── hits(): turn a drum "grid" string into events ───────────────────────────
// One character = one 16th note. 16 characters = 1 measure.
// Spaces and | are ignored, so you can group the grid to make it readable.
//   '.'        = rest (silence)
//   UPPERCASE  = loud hit
//   lowercase  = soft hit
// The letter itself is kept as `stroke`, so one grid can play several sounds.
// Example: hits('X...x... X...x...') → loud on beat 1, soft on beat 2, ...
//
// swing: true pushes every off-beat 8th late, for a jazz "triplet" feel.
export function hits(grid, { swing = false } = {}) {
  const steps = grid.replace(/[\s|]/g, '')
  const events = []

  for (let i = 0; i < steps.length; i++) {
    const char = steps[i]
    if (char === '.') continue

    const bar = Math.floor(i / 16)
    const beat = Math.floor((i % 16) / 4)
    let sixteenth = i % 4
    if (swing && sixteenth === 2) sixteenth = 2.67

    events.push({
      time: `${bar}:${beat}:${sixteenth}`,
      stroke: char.toLowerCase(),
      velocity: char === char.toUpperCase() ? 1 : 0.55,
    })
  }
  return events
}

// ─── notes(): turn simple rows into events ───────────────────────────────────
// Each row is [time, note, length, velocity]. Length and velocity are optional.
// `note` can be one note ('C4') or a chord (['C4', 'E4', 'G4']).
export function notes(rows) {
  return rows.map(([time, note, length = '8n', velocity = 1]) => ({
    time,
    note,
    length,
    velocity,
  }))
}

// ─── track(): build the looping Part and package everything together ─────────
//   events — from hits() or notes()
//   length — loop length, e.g. '1m' or '4m'
//   play   — function (time, event) that makes the sound
//   nodes  — all instruments and effects used (for cleanup)
//   silence — optional function (time) that releases held notes
export function track({ events, length, play, nodes, silence }) {
  const part = new Tone.Part(play, events)
  part.loop = true
  part.loopEnd = length
  // events and play are kept so withNoteSpeed() can rebuild the pattern
  return { part, nodes, length, silence, events, play }
}

// ─── withNoteSpeed(): play a track's notes faster or slower ─────────────────
// speed 2   = every note comes twice as often (the loop is half as long)
// speed 0.5 = every note comes half as often (the loop is twice as long)
//
// Every event time is converted to transport "ticks" (Tone's smallest unit
// of musical time) and divided by the speed. Because ticks belong to the
// transport clock, the faster or slower loop still lines up with the beat.
// (Tone.Part has a playbackRate setting, but it doesn't move the start of
// each note inside a Part, so we scale the times ourselves.)
export function withNoteSpeed(track, speed) {
  if (speed === 1) return track

  const scale = (time) => `${Math.round(Tone.Time(time).toTicks() / speed)}i`
  const events = track.events.map((ev) => ({
    ...ev,
    time: scale(ev.time),
    // Notes get shorter (or longer) too, so fast notes don't smear together
    ...(ev.length !== undefined && { length: Tone.Time(ev.length).toSeconds() / speed }),
  }))

  track.part.dispose() // replace the normal-speed pattern
  const length = scale(track.length)
  const part = new Tone.Part(track.play, events)
  part.loop = true
  part.loopEnd = length

  return { ...track, part, length, events }
}
