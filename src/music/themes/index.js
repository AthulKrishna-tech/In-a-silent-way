// index.js — the list of all music themes, in the order shown on screen.
// To add a theme: create a new file like the others and add it here.

import standSynth from './standSynth'
import jazz from './jazz'
import rock from './rock'
import lofi from './lofi'
import darkSynth from './darkSynth'
import { mythicPad } from '../evolutions'

export const THEMES = [standSynth, jazz, rock, lofi, darkSynth]

// ─── The two Mythic pads (750 and 1,500 tokens) for each theme ──────────────
// They are built from that theme's own Master riff and Encore chords, so
// they always match the theme's key and sound.
const MYTHIC_NAMES = {
  stand: ['Mythic: Ascension', 'Mythic: Supernova'],
  jazz: ['Mythic: Midnight Suite', 'Mythic: Grand Finale'],
  rock: ['Mythic: Thunderdome', 'Mythic: Legends Never Die'],
  lofi: ['Mythic: Aurora', 'Mythic: Stargazer'],
  dark: ['Mythic: Eclipse', 'Mythic: Abyss'],
}

THEMES.forEach((theme) => {
  const { master, encore } = theme.slots
  const [firstName, secondName] = MYTHIC_NAMES[theme.id]
  const shared = {
    riff: master.riff,
    oscillator: master.oscillator,
    drive: master.drive,
    chords: encore.chords,
    kickNote: encore.kickNote,
    swing: encore.swing,
  }
  theme.slots.mythic1 = mythicPad({ ...shared, name: firstName, emoji: '🌌', level: 1 })
  theme.slots.mythic2 = mythicPad({ ...shared, name: secondName, emoji: '☄️', level: 2 })
})

export const DEFAULT_THEME_ID = standSynth.id

// Find a theme by its id (falls back to the default theme)
export function getTheme(id) {
  return THEMES.find((theme) => theme.id === id) || standSynth
}
