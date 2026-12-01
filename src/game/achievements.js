// achievements.js — the 18 achievements and how progress is measured.
//
// Achievements only count in Real Mode. App.jsx checks them against the
// saved Real profile and never against the Demo sandbox.
//
// Each achievement has:
//   id, title, description, reward (bonus Music Tokens)
//   target   — the number to reach
//   value(p) — the player's current number, from their Real profile:
//              p.stats       { claims, steals, eliminations, distanceMeters }
//              p.unlockedIds ["jazz:bass", ...]
//              p.trailEffects ["neon", ...]
//   isDistance — true if value/target are meters (shown in the player's units)

import { THEMES } from '../music/themes'
import { ALL_UNLOCK_KEYS, MYTHIC_SLOT_IDS, PAID_SLOT_IDS, SLOTS, unlockKey } from '../music/pads'
import { PAID_TRAIL_IDS } from './style'

// ─── Helpers that count unlocks ─────────────────────────────────────────────
// How many paid pads are unlocked in one theme
function paidPadsIn(themeId, unlockedIds) {
  return PAID_SLOT_IDS.filter((slotId) => unlockedIds.includes(unlockKey(themeId, slotId))).length
}

function totalPaidPads(unlockedIds) {
  return THEMES.reduce((sum, theme) => sum + paidPadsIn(theme.id, unlockedIds), 0)
}

function themesWithAPad(unlockedIds) {
  return THEMES.filter((theme) => paidPadsIn(theme.id, unlockedIds) > 0).length
}

// The most pads (free ones included) unlocked in any single theme
function bestThemePadCount(unlockedIds) {
  const freePads = SLOTS.length - PAID_SLOT_IDS.length
  return freePads + Math.max(0, ...THEMES.map((theme) => paidPadsIn(theme.id, unlockedIds)))
}

function ownsMythicPad(unlockedIds) {
  return THEMES.some((theme) =>
    MYTHIC_SLOT_IDS.some((slotId) => unlockedIds.includes(unlockKey(theme.id, slotId)))
  )
}

// ─── The 18 achievements ────────────────────────────────────────────────────
export const ACHIEVEMENTS = [
  {
    id: 'first-turf', emoji: '🚩', title: 'First Turf', reward: 5,
    description: 'Claim your first territory.',
    target: 1, value: (p) => p.stats.claims,
  },
  {
    id: 'turf-thief', emoji: '🦹', title: 'Turf Thief', reward: 10,
    description: 'Steal territory from a Phantom Rival.',
    target: 1, value: (p) => p.stats.steals,
  },
  {
    id: 'phantom-slayer', emoji: '💀', title: 'Phantom Slayer', reward: 20,
    description: 'Eliminate a Phantom Rival.',
    target: 1, value: (p) => p.stats.eliminations,
  },
  {
    id: 'strider-1k', emoji: '👟', title: '1K Strider', reward: 15,
    description: 'Claim 1,000 m (0.62 mi) of total distance.',
    target: 1000, isDistance: true, value: (p) => p.stats.distanceMeters,
  },
  {
    id: 'marathoner-5k', emoji: '🏅', title: '5K Marathoner', reward: 40,
    description: 'Claim 5,000 m (3.11 mi) of total distance.',
    target: 5000, isDistance: true, value: (p) => p.stats.distanceMeters,
  },
  {
    id: 'ultra-15k', emoji: '🏔️', title: '15K Ultra Runner', reward: 100,
    description: 'Claim 15,000 m (9.32 mi) of total distance.',
    target: 15000, isDistance: true, value: (p) => p.stats.distanceMeters,
  },
  {
    id: 'hauler-25k', emoji: '🚚', title: '25K Long Hauler', reward: 200,
    description: 'Claim 25,000 m (15.53 mi) of total distance.',
    target: 25000, isDistance: true, value: (p) => p.stats.distanceMeters,
  },
  {
    id: 'legend-50k', emoji: '🦅', title: '50K Ultra Legend', reward: 400,
    description: 'Claim 50,000 m (31.07 mi) of total distance.',
    target: 50000, isDistance: true, value: (p) => p.stats.distanceMeters,
  },
  {
    id: 'centurion-100k', emoji: '💯', title: '100K Centurion', reward: 1000,
    description: 'Claim 100,000 m (62.14 mi) of total distance.',
    target: 100000, isDistance: true, value: (p) => p.stats.distanceMeters,
  },
  {
    id: 'rival-menace', emoji: '😈', title: 'Rival Menace', reward: 35,
    description: 'Steal territory 10 times.',
    target: 10, value: (p) => p.stats.steals,
  },
  {
    id: 'exterminator', emoji: '☠️', title: 'Exterminator', reward: 75,
    description: 'Eliminate 5 Phantom Rivals in total.',
    target: 5, value: (p) => p.stats.eliminations,
  },
  {
    id: 'genre-hopper', emoji: '🎚️', title: 'Genre Hopper', reward: 30,
    description: 'Unlock at least 1 pad in all 5 music themes.',
    target: 5, value: (p) => themesWithAPad(p.unlockedIds),
  },
  {
    id: 'sound-architect', emoji: '🏗️', title: 'Sound Architect', reward: 60,
    description: 'Unlock 25 pads in total across all themes.',
    target: 25, value: (p) => totalPaidPads(p.unlockedIds),
  },
  {
    id: 'master-of-genres', emoji: '🎼', title: 'Master of All Genres', reward: 120,
    description: 'Unlock all 12 pads in any single theme.',
    target: SLOTS.length, value: (p) => bestThemePadCount(p.unlockedIds),
  },
  {
    id: 'trailblazer', emoji: '✨', title: 'Trailblazer', reward: 25,
    description: 'Unlock any paid trail effect.',
    target: 1, value: (p) => PAID_TRAIL_IDS.filter((id) => p.trailEffects.includes(id)).length,
  },
  {
    id: 'walking-inferno', emoji: '🔥', title: 'Walking Inferno', reward: 150,
    description: 'Unlock the Fire Path trail.',
    target: 1, value: (p) => (p.trailEffects.includes('fire') ? 1 : 0),
  },
  {
    id: 'mythic-maestro', emoji: '🌌', title: 'Mythic Maestro', reward: 250,
    description: 'Unlock any 750 or 1,500 token Mythic pad.',
    target: 1, value: (p) => (ownsMythicPad(p.unlockedIds) ? 1 : 0),
  },
  {
    id: 'total-collection', emoji: '👑', title: 'Total Collection', reward: 2500,
    description: 'Unlock every pad in every theme and every trail effect.',
    target: ALL_UNLOCK_KEYS.length + PAID_TRAIL_IDS.length,
    value: (p) =>
      ALL_UNLOCK_KEYS.filter((key) => p.unlockedIds.includes(key)).length +
      PAID_TRAIL_IDS.filter((id) => p.trailEffects.includes(id)).length,
  },
]

// ─── Which achievements has this profile just earned? ───────────────────────
// Returns the achievements that are complete but not yet recorded.
export function findNewAchievements(profile) {
  try {
    return ACHIEVEMENTS.filter(
      (a) => !profile.achievements.includes(a.id) && a.value(profile) >= a.target
    )
  } catch (err) {
    console.warn('Achievement check failed:', err)
    return []
  }
}

// ─── Empty stats for a brand-new player ─────────────────────────────────────
export function emptyStats() {
  return { claims: 0, steals: 0, eliminations: 0, distanceMeters: 0 }
}
