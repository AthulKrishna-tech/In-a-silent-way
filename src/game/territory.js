// territory.js — merging, cutting and measuring territory.
//
// A "territory" is ONE GeoJSON Feature (a Polygon, or a MultiPolygon when it
// is made of separate pieces), or null when there is no territory at all.
// GeoJSON stores points as [lng, lat]. A trail drawn on the Leaflet map is a
// list of [lat, lng] points, so we flip them when turning a trail into a shape.
//
// Every function here catches its own errors. If the geometry math fails
// (for example on a strange, self-crossing loop), it logs a warning and
// returns something safe instead of crashing the app.
//
// IMPORTANT: every union and difference goes through safeUnion() /
// safeDifference(), which CLEAN the shapes first (see cleanTerritory).
// Without cleaning, merges slowly leave behind zero-area "sliver" rings whose
// points differ by a trillionth of a degree. Feeding those back into the
// geometry library can make it loop forever and freeze the page — something
// try/catch can't stop, because nothing is ever thrown.

import * as turf from '@turf/turf'
import { metersBetween } from './geo'

// How wide the strip along a capture trail is when it's merged into turf
const TRAIL_STRIP_METERS = 2

// Coordinates are snapped to 7 decimal places (about 1 cm)
const PRECISION = 1e7

// Rings smaller than this (in square meters) are slivers and get dropped
const MIN_RING_SQ_METERS = 1

// ─── Clean one ring of [lng, lat] points ────────────────────────────────────
// Snaps every point to ~1 cm, removes repeated points, closes the ring, and
// returns null if what's left isn't a real shape (too few points, or a
// sliver with almost no area).
function cleanRing(ring) {
  if (!Array.isArray(ring)) return null
  const out = []
  for (const point of ring) {
    if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return null
    const snapped = [Math.round(point[0] * PRECISION) / PRECISION, Math.round(point[1] * PRECISION) / PRECISION]
    const last = out[out.length - 1]
    if (!last || last[0] !== snapped[0] || last[1] !== snapped[1]) out.push(snapped)
  }
  const first = out[0]
  const last = out[out.length - 1]
  if (first && (first[0] !== last[0] || first[1] !== last[1])) out.push([first[0], first[1]])
  if (out.length < 4) return null
  try {
    if (turf.area(turf.polygon([out])) < MIN_RING_SQ_METERS) return null
  } catch {
    return null
  }
  return out
}

// ─── Clean a whole territory (Polygon or MultiPolygon), or return null ──────
// A piece whose outline is a sliver is dropped; sliver holes are dropped too.
export function cleanTerritory(territory) {
  try {
    if (!territory || !territory.geometry) return null
    const { type, coordinates } = territory.geometry
    const polygons = type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' ? coordinates : []
    const cleaned = polygons
      .map((rings) => {
        const outline = cleanRing(rings[0])
        if (!outline) return null
        return [outline, ...rings.slice(1).map(cleanRing).filter(Boolean)]
      })
      .filter(Boolean)
    if (cleaned.length === 0) return null
    return cleaned.length === 1 ? turf.polygon(cleaned[0]) : turf.multiPolygon(cleaned)
  } catch (err) {
    console.warn('cleanTerritory failed:', err)
    return null
  }
}

// ─── Union of two shapes, cleaned before and after ──────────────────────────
// Returns the merged shape, or null if the math fails.
function safeUnion(a, b) {
  const cleanA = cleanTerritory(a)
  const cleanB = cleanTerritory(b)
  if (!cleanA) return cleanB
  if (!cleanB) return cleanA
  return cleanTerritory(turf.union(turf.featureCollection([cleanA, cleanB])))
}

// ─── `a` minus `b`, cleaned before and after (null = nothing left) ──────────
function safeDifference(a, b) {
  const cleanA = cleanTerritory(a)
  const cleanB = cleanTerritory(b)
  if (!cleanA) return null
  if (!cleanB) return cleanA
  return cleanTerritory(turf.difference(turf.featureCollection([cleanA, cleanB])))
}

// ─── A Leaflet trail ([lat, lng] points) → a Turf Polygon, or null ──────────
export function ringToPolygon(ring) {
  try {
    if (!ring || ring.length < 3) return null
    const coords = ring.map(([lat, lng]) => [lng, lat]) // flip to [lng, lat]
    coords.push([coords[0][0], coords[0][1]])           // close the ring
    return cleanTerritory(turf.polygon([coords]))
  } catch (err) {
    console.warn('ringToPolygon failed:', err)
    return null
  }
}

// ─── Smooth away tiny zig-zags (about 1 m) so shapes stay light ─────────────
// Every merge adds corners; without this, territories slowly collect
// thousands of points and the map gets sluggish. Simplifying can itself
// leave slivers, so the result is cleaned again.
function simplifyShape(shape) {
  try {
    return cleanTerritory(turf.simplify(shape, { tolerance: 0.00001, highQuality: false })) || shape
  } catch (err) {
    return shape // keep the detailed shape if simplifying fails
  }
}

// ─── Add a claimed trail to a territory (turf.union) ────────────────────────
// Overlapping or touching pieces melt into one shape. Returns the new
// territory, or the old one unchanged if the math fails.
export function mergeTerritory(territory, ring) {
  try {
    const piece = ringToPolygon(ring)
    if (!piece) return territory
    if (!territory) return piece
    const merged = safeUnion(territory, piece)
    return merged ? simplifyShape(merged) : territory
  } catch (err) {
    console.warn('mergeTerritory failed:', err)
    return territory
  }
}

// ─── Fill every hole in a territory ─────────────────────────────────────────
// Like Paper.io: any area completely surrounded by your turf becomes yours.
// (A polygon's first ring is its outline; any other rings are holes.)
export function fillHoles(territory) {
  try {
    if (!territory) return territory
    const { type, coordinates } = territory.geometry
    if (type === 'Polygon') return cleanTerritory(turf.polygon([coordinates[0]])) || territory
    if (type === 'MultiPolygon') {
      return cleanTerritory(turf.multiPolygon(coordinates.map((poly) => [poly[0]]))) || territory
    }
    return territory
  } catch (err) {
    console.warn('fillHoles failed:', err)
    return territory
  }
}

// ─── Claim a closed loop of the player's trail ──────────────────────────────
// Used for the first loop, or when the trail crosses itself.
// The loop is merged into the territory and any enclosed holes are filled.
export function claimLoopTerritory(territory, ring) {
  try {
    const piece = ringToPolygon(ring)
    if (!piece) return territory
    if (!territory) return piece
    const merged = safeUnion(territory, piece)
    return merged ? fillHoles(merged) : territory
  } catch (err) {
    console.warn('claimLoopTerritory failed:', err)
    return territory
  }
}

// ─── Claim a trail that left the territory and came back ────────────────────
// `path` runs from the exit point on the boundary, around the outside, to
// the re-entry point. We turn the path into a thin strip and merge it into
// the territory: the area between the strip and the old boundary is then a
// hole, and filling the holes claims exactly that enclosed area.
export function claimAlongBoundary(territory, path) {
  try {
    if (!territory || !path || path.length < 2) return territory
    const line = turf.lineString(path.map(([lat, lng]) => [lng, lat]))
    const strip = turf.buffer(line, TRAIL_STRIP_METERS, { units: 'meters' })
    const merged = safeUnion(territory, strip)
    return merged ? fillHoles(merged) : territory
  } catch (err) {
    console.warn('claimAlongBoundary failed:', err)
    return territory
  }
}

// ─── Where does a step from `from` to `to` cross the territory's edge? ──────
// Returns the [lat, lng] crossing point closest to `from`, or null.
export function boundaryCrossing(territory, from, to) {
  try {
    if (!territory || !from || !to) return null
    const step = turf.lineString([[from[1], from[0]], [to[1], to[0]]])
    const crossings = turf.lineIntersect(step, territory).features
    let best = null
    let bestDistance = Infinity
    crossings.forEach((crossing) => {
      const [lng, lat] = crossing.geometry.coordinates
      const distance = metersBetween(from, [lat, lng])
      if (distance < bestDistance) {
        best = [lat, lng]
        bestDistance = distance
      }
    })
    return best
  } catch (err) {
    console.warn('boundaryCrossing failed:', err)
    return null
  }
}

// ─── A round starting base: a circle of `radius` meters around a point ──────
// Every player gets the same size base, so all runs start fairly.
export function startingBase(center, radius) {
  try {
    return cleanTerritory(turf.circle([center[1], center[0]], radius, { units: 'meters', steps: 32 }))
  } catch (err) {
    console.warn('startingBase failed:', err)
    return null
  }
}

// ─── The closest point on a territory's outer edge to a [lat, lng] point ────
// Returns { point: [lat, lng], distance: meters }, or null.
export function nearestBoundaryPoint(territory, from) {
  try {
    if (!territory || !from) return null
    const { type, coordinates } = territory.geometry
    const outlines = type === 'Polygon' ? [coordinates[0]] : coordinates.map((poly) => poly[0])
    const edge = turf.multiLineString(outlines)
    const nearest = turf.nearestPointOnLine(edge, turf.point([from[1], from[0]]), { units: 'meters' })
    const [lng, lat] = nearest.geometry.coordinates
    return { point: [lat, lng], distance: nearest.properties.dist }
  } catch (err) {
    console.warn('nearestBoundaryPoint failed:', err)
    return null
  }
}

// ─── Is a [lat, lng] point inside a territory? ──────────────────────────────
export function containsPoint(territory, point) {
  try {
    if (!territory || !point) return false
    return turf.booleanPointInPolygon(turf.point([point[1], point[0]]), territory)
  } catch (err) {
    console.warn('containsPoint failed:', err)
    return false
  }
}

// ─── Cut a shape out of a territory (turf.difference) ───────────────────────
// Returns what is left, or null if nothing is left.
// If the math fails, the territory is returned unchanged.
export function subtractTerritory(territory, shape) {
  try {
    if (!territory || !shape) return territory
    return safeDifference(territory, shape)
  } catch (err) {
    console.warn('subtractTerritory failed:', err)
    return territory
  }
}

// ─── Do two shapes overlap or touch? ────────────────────────────────────────
export function shapesTouch(a, b) {
  try {
    if (!a || !b) return false
    return turf.booleanIntersects(a, b)
  } catch (err) {
    console.warn('shapesTouch failed:', err)
    return false
  }
}

// ─── Area of a territory in square meters (0 if there is none) ──────────────
export function territoryArea(territory) {
  try {
    return territory ? turf.area(territory) : 0
  } catch (err) {
    console.warn('territoryArea failed:', err)
    return 0
  }
}

// ─── The middle of a shape, as a Leaflet [lat, lng] point (or null) ─────────
export function centerOf(shape) {
  try {
    if (!shape) return null
    const [lng, lat] = turf.centroid(shape).geometry.coordinates
    return [lat, lng]
  } catch (err) {
    console.warn('centerOf failed:', err)
    return null
  }
}

// ─── A territory → the nested [lat, lng] lists Leaflet's <Polygon> draws ────
//   Polygon      → [outline, hole, hole, ...]
//   MultiPolygon → [[outline, holes...], [outline, holes...], ...]
// Holes appear when a rival's turf is stolen from the middle.
export function territoryToLatLngs(territory) {
  try {
    if (!territory) return []
    const flip = (ring) => ring.map(([lng, lat]) => [lat, lng])
    const { type, coordinates } = territory.geometry
    if (type === 'Polygon') return coordinates.map(flip)
    if (type === 'MultiPolygon') return coordinates.map((poly) => poly.map(flip))
    return []
  } catch (err) {
    console.warn('territoryToLatLngs failed:', err)
    return []
  }
}

// ─── Is this value a territory we can use? (checks saved data) ──────────────
export function isTerritory(value) {
  return Boolean(
    value &&
    value.type === 'Feature' &&
    value.geometry &&
    (value.geometry.type === 'Polygon' || value.geometry.type === 'MultiPolygon') &&
    Array.isArray(value.geometry.coordinates)
  )
}
