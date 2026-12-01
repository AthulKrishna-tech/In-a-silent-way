// pads.js — the 12 pads every music theme has, and how unlocks are named.
//
// Used by the Beatbox Studio (to draw and buy pads), App.jsx (to save
// unlocks) and the achievements (to count what you've unlocked).

import { THEMES } from './themes'

// The 12 pads.
//   cost  — Music Tokens needed to unlock (0 = free starter)
//   color — glow color while playing
//   tier  — premium pads get a badge: 'master', 'encore' or 'mythic'
export const SLOTS = [
  { id: 'kick',    cost: 0,      color: '#f97316' },
  { id: 'hihat',   cost: 0,      color: '#facc15' },
  { id: 'bass',    cost: 5.0,    color: '#3b82f6' },
  { id: 'echo',    cost: 12.0,   color: '#a855f7' },
  { id: 'arp',     cost: 22.0,   color: '#94a3b8' },
  { id: 'lead',    cost: 35.0,   color: '#f43f5e' },
  { id: 'pad',     cost: 55.0,   color: '#14b8a6' },
  { id: 'choir',   cost: 85.0,   color: '#ec4899' },
  { id: 'master',  cost: 150.0,  color: '#eab308', tier: 'master' },
  { id: 'encore',  cost: 300.0,  color: '#e879f9', tier: 'encore' },
  { id: 'mythic1', cost: 750.0,  color: '#38bdf8', tier: 'mythic' },
  { id: 'mythic2', cost: 1500.0, color: '#fb7185', tier: 'mythic' },
]

// Unlocks are saved PER THEME, as "themeId:padId" (e.g. "jazz:bass"), so
// buying a pad in Jazz leaves Rock's version locked until it's earned too.
export function unlockKey(themeId, slotId) {
  return `${themeId}:${slotId}`
}

// The paid pad ids (free starters never need unlocking)
export const PAID_SLOT_IDS = SLOTS.filter((slot) => slot.cost > 0).map((slot) => slot.id)

// The two ultra-expensive endgame pads
export const MYTHIC_SLOT_IDS = SLOTS.filter((slot) => slot.tier === 'mythic').map((slot) => slot.id)

// Every paid pad in every theme (used by Demo Mode's "Unlock All")
export const ALL_UNLOCK_KEYS = THEMES.flatMap((theme) =>
  PAID_SLOT_IDS.map((slotId) => unlockKey(theme.id, slotId))
)

// Free starters are always unlocked; everything else must be bought per theme
export function isSlotUnlocked(slot, themeId, unlockedIds) {
  return slot.cost === 0 || unlockedIds.includes(unlockKey(themeId, slot.id))
}
