// units.js — show distances and speeds in the player's chosen units.
//
// All game math (rewards, step sizes, speed limits) always uses meters and
// meters per second. These functions only change how numbers are DISPLAYED.

export const UNIT_OPTIONS = [
  { id: 'metric', label: 'Metric' },
  { id: 'imperial', label: 'US' },
]

export const DEFAULT_UNITS = 'metric'

const YARDS_PER_METER = 1.0936
const METERS_PER_MILE = 1609.344
const MPH_PER_KMH = 0.6214

// ─── Distance: e.g. 420 m, 1.25 km, 459 yd, 1.55 mi ─────────────────────────
export function formatDistance(meters, units) {
  const m = Math.max(0, meters || 0)
  if (units === 'imperial') {
    const yards = m * YARDS_PER_METER
    return yards < 1760 ? `${Math.round(yards)} yd` : `${(m / METERS_PER_MILE).toFixed(2)} mi`
  }
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`
}

// ─── Area: e.g. 12,345 m², 1.23 km², 4,500 sq ft, 2.31 acres ────────────────
const SQ_FEET_PER_SQ_METER = 10.7639
const SQ_METERS_PER_ACRE = 4046.86

export function formatArea(sqMeters, units) {
  const m2 = Math.max(0, sqMeters || 0)
  if (units === 'imperial') {
    return m2 < SQ_METERS_PER_ACRE
      ? `${Math.round(m2 * SQ_FEET_PER_SQ_METER).toLocaleString()} sq ft`
      : `${(m2 / SQ_METERS_PER_ACRE).toFixed(2)} acres`
  }
  return m2 < 1000000 ? `${Math.round(m2).toLocaleString()} m²` : `${(m2 / 1000000).toFixed(2)} km²`
}

// ─── Speed (input in meters per second): km/h or mph ────────────────────────
export function formatSpeed(metersPerSecond, units) {
  const kmh = Math.max(0, metersPerSecond || 0) * 3.6
  if (units === 'imperial') return `${(kmh * MPH_PER_KMH).toFixed(1)} mph`
  return `${kmh.toFixed(1)} km/h`
}
