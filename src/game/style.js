// style.js — the player's territory colors and unlockable trail effects.

// Colors for the player's territory and capture trail
export const PLAYER_COLORS = [
  { id: 'violet',  name: 'Electric Violet', color: '#8b5cf6' },
  { id: 'cyan',    name: 'Neon Cyan',       color: '#22d3ee' },
  { id: 'gold',    name: 'Solar Gold',      color: '#facc15' },
  { id: 'emerald', name: 'Emerald Pulse',   color: '#10b981' },
  { id: 'magenta', name: 'Hot Magenta',     color: '#ec4899' },
  { id: 'crimson', name: 'Crimson Blaze',   color: '#ef4444' },
]
export const DEFAULT_COLOR_ID = 'violet'

export function getPlayerColor(id) {
  return PLAYER_COLORS.find((c) => c.id === id) || PLAYER_COLORS[0]
}

// Trail effects, bought with Music Tokens (the standard trail is free)
export const TRAIL_EFFECTS = [
  { id: 'standard', name: 'Standard Trail',  emoji: '〰️', cost: 0 },
  { id: 'neon',     name: 'Neon Pulse',      emoji: '💫', cost: 250.0 },
  { id: 'fire',     name: 'Fire Path',       emoji: '🔥', cost: 1000.0 },
  { id: 'thunder',  name: 'Thunder Trail',   emoji: '⚡', cost: 2000.0 },
]
export const DEFAULT_TRAIL_ID = 'standard'
export const PAID_TRAIL_IDS = TRAIL_EFFECTS.filter((t) => t.cost > 0).map((t) => t.id)

export function getTrailEffect(id) {
  return TRAIL_EFFECTS.find((t) => t.id === id) || TRAIL_EFFECTS[0]
}
