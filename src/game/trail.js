// trail.js — measuring the player's trail and spotting when it closes a loop.

import * as turf from '@turf/turf'
import { metersBetween } from './geo'

const MIN_TRAIL_POINTS = 4    // a loop needs at least this many points
const CLOSE_LOOP_METERS = 30  // "back near an earlier point" distance

// ─── Total length of a trail as a closed loop, in meters ────────────────────
// We add the first point to the end so the closing edge is counted too.
// Returns 0 if there are fewer than 2 points or Turf throws.
export function getLoopDistanceMeters(trail) {
  try {
    if (!trail || trail.length < 2) return 0
    const coords = trail.map(([lat, lng]) => [lng, lat])
    coords.push([coords[0][0], coords[0][1]])
    return turf.length(turf.lineString(coords), { units: 'meters' })
  } catch (err) {
    console.warn('getLoopDistanceMeters failed:', err)
    return 0
  }
}

// ─── Length of an open path (no closing edge), in meters ────────────────────
export function getPathMeters(path) {
  try {
    if (!path || path.length < 2) return 0
    return turf.length(turf.lineString(path.map(([lat, lng]) => [lng, lat])), { units: 'meters' })
  } catch (err) {
    console.warn('getPathMeters failed:', err)
    return 0
  }
}

// ─── Does a step from `from` to `to` cross a path? ──────────────────────────
// Used to spot a rival running over the player's unclosed trail.
export function stepCrossesPath(from, to, path) {
  try {
    if (!from || !to || !path || path.length < 2) return false
    const step = turf.lineString([[from[1], from[0]], [to[1], to[0]]])
    const line = turf.lineString(path.map(([lat, lng]) => [lng, lat]))
    return turf.lineIntersect(step, line).features.length > 0
  } catch (err) {
    console.warn('stepCrossesPath failed:', err)
    return false
  }
}

// ─── Has the trail met itself? ──────────────────────────────────────────────
// Returns { ring, startIndex } for the closed loop, or null.
//   ring       — the loop's [lat, lng] points
//   startIndex — where the loop starts in the trail (to time the loop)
//
// Two ways a trail can meet itself:
//   1. The newest point is back near an EARLIER point (not one of the last
//      few, which are always close). Faster steps get a bigger catch radius.
//   2. The newest step crosses an older part of the trail. This catches fast
//      steps that jump straight over the path without landing near it.
export function findClosedLoop(trail) {
  try {
    const n = trail.length
    if (n < MIN_TRAIL_POINTS) return null
    const current = trail[n - 1]
    const lastStep = metersBetween(trail[n - 2], current)
    const catchRadius = Math.max(CLOSE_LOOP_METERS, lastStep * 0.75)

    // 1. Back near an earlier point (the earliest one gives the biggest loop)
    for (let i = 0; i <= n - 4; i++) {
      if (metersBetween(trail[i], current) <= catchRadius) {
        return { ring: trail.slice(i), startIndex: i }
      }
    }

    // 2. The newest step crossed an older step
    const toLngLat = ([lat, lng]) => [lng, lat]
    const newest = turf.lineString([toLngLat(trail[n - 2]), toLngLat(current)])
    for (let j = 0; j <= n - 4; j++) {
      const older = turf.lineString([toLngLat(trail[j]), toLngLat(trail[j + 1])])
      const crossing = turf.lineIntersect(newest, older).features[0]
      if (crossing) {
        const [lng, lat] = crossing.geometry.coordinates
        // The loop runs from the crossing point along the trail and back
        return { ring: [[lat, lng], ...trail.slice(j + 1, n - 1)], startIndex: j + 1 }
      }
    }
    return null
  } catch (err) {
    console.warn('findClosedLoop failed:', err)
    return null
  }
}
