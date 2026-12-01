// geo.js — small map-math helpers.
//
// The app stores every point in Leaflet order: [lat, lng].
// Turf (the geometry library) wants the opposite order: [lng, lat].
// These helpers do the flipping so the rest of the code doesn't have to.

import * as turf from '@turf/turf'

// Distance in meters between two [lat, lng] points
export function metersBetween(a, b) {
  return turf.distance([a[1], a[0]], [b[1], b[0]], { units: 'meters' })
}

// Compass direction from a to b, in degrees (0 = north, 90 = east)
export function bearingBetween(a, b) {
  return turf.bearing([a[1], a[0]], [b[1], b[0]])
}

// The closest point ON a path (not just its corners) to `from`.
// Returns { point: [lat, lng], distance: meters }, or null.
export function nearestPointOnPath(from, path) {
  try {
    if (!from || !path || path.length < 2) return null
    const line = turf.lineString(path.map(([lat, lng]) => [lng, lat]))
    const nearest = turf.nearestPointOnLine(line, turf.point([from[1], from[0]]), { units: 'meters' })
    const [lng, lat] = nearest.geometry.coordinates
    return { point: [lat, lng], distance: nearest.properties.dist }
  } catch (err) {
    console.warn('nearestPointOnPath failed:', err)
    return null
  }
}

// The point a fraction of the way along a path (0.5 = the middle), or null
export function pointAlongPath(path, fraction) {
  try {
    if (!path || path.length < 2) return null
    const line = turf.lineString(path.map(([lat, lng]) => [lng, lat]))
    const length = turf.length(line, { units: 'meters' })
    const [lng, lat] = turf.along(line, length * fraction, { units: 'meters' }).geometry.coordinates
    return [lat, lng]
  } catch (err) {
    console.warn('pointAlongPath failed:', err)
    return null
  }
}

// The point you reach by walking `meters` from `from` in direction `bearing`
export function movePoint(from, meters, bearing) {
  const moved = turf.destination([from[1], from[0]], meters, bearing, { units: 'meters' })
  const [lng, lat] = moved.geometry.coordinates
  return [lat, lng]
}
