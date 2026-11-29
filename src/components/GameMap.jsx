// GameMap.jsx — the interactive Leaflet map for "In a Silent Way"
//
// What this file does:
//   1. Shows a dark-mode map centered on the player's GPS location
//      (falls back to London if GPS is blocked or unavailable).
//   2. Draws 3 red "Ghost Rival" territory squares near the start point.
//   3. Demo Mode (controlled by App.jsx):
//        ON  → clicking the map moves the player (max 250 m per click)
//              and drops trail points.
//        OFF → Real GPS Mode: your real walk is recorded as the trail.
//   4. "Claim Loop" turns the trail into a purple territory and tells App
//      how many tokens it earned. Tokens are scarce and uncapped:
//        Demo Mode : 0.01 tokens per meter (250 m = 2.5 tokens)
//        Real GPS  : 0.02 tokens per meter (250 m = 5.0 tokens),
//                    ×1.5 if the loop is over 500 m, ×2.0 if over 1,000 m
//      Overlapping a red Ghost Rival zone multiplies the reward by 2.5.
//
// App.jsx owns the tokens and territories (so Real progress and the Demo
// sandbox stay separate). This component only draws and measures.

import { useEffect, useRef, useState } from 'react'
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Polygon,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import L from 'leaflet'
import * as turf from '@turf/turf'

// Leaflet's CSS must be imported — without it tiles render as broken grey squares.
import 'leaflet/dist/leaflet.css'

// ─── Player marker icon ────────────────────────────────────────────────────
// We use L.divIcon (a plain HTML div) instead of L.icon (PNG files).
// L.icon breaks in Vite because the bundler moves the PNG assets.
const playerIcon = L.divIcon({
  html: `<div style="
    width: 20px; height: 20px;
    background: #a855f7;
    border: 3px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 8px #a855f7;
  "></div>`,
  iconAnchor: [10, 10],
  className: '', // remove Leaflet's default white square background
})

// ─── Helper: build a small square polygon around a centre point ─────────────
// Returns [lat, lng] corner pairs — the format Leaflet's <Polygon> expects.
// 0.002° ≈ 220 m, small enough to see at zoom 16.
function makeSquare(lat, lng, size = 0.002) {
  const half = size / 2
  return [
    [lat - half, lng - half], // SW
    [lat - half, lng + half], // SE
    [lat + half, lng + half], // NE
    [lat + half, lng - half], // NW
  ]
}

// ─── Helper: convert a Leaflet [lat, lng] ring → Turf GeoJSON polygon ───────
// Turf / GeoJSON uses [lng, lat] order — the OPPOSITE of Leaflet.
// A valid GeoJSON ring needs ≥ 4 positions with the first = last.
// Returns null (instead of throwing) if the ring is too short or Turf rejects it.
function leafletRingToTurf(ring) {
  try {
    if (!ring || ring.length < 3) return null
    const coords = ring.map(([lat, lng]) => [lng, lat]) // flip to [lng, lat]
    coords.push([coords[0][0], coords[0][1]])           // close the ring
    return turf.polygon([coords])
  } catch (err) {
    console.warn('leafletRingToTurf failed:', err)
    return null
  }
}

// ─── Reward settings ────────────────────────────────────────────────────────
// Change these numbers to rebalance the game.
// There is NO maximum: a longer loop always earns more tokens.
const DEMO_TOKENS_PER_METER = 0.01   // Demo Mode: 100 m = 1.0 token
const GPS_TOKENS_PER_METER = 0.02    // Real GPS Mode: 100 m = 2.0 tokens

// Real GPS Mode distance bonuses (only the highest one applies)
const GPS_BONUS_OVER_500M = 1.5      // loops longer than 500 m
const GPS_BONUS_OVER_1000M = 2.0     // loops longer than 1,000 m

const STEAL_MULTIPLIER = 2.5         // overlapping a red Ghost Rival zone

// Walking limit (Demo Mode)
const MAX_STEP_METERS = 250          // farthest a single click can move the player

// Real GPS recording
const MIN_GPS_STEP_METERS = 10       // ignore GPS jitter smaller than this
const MAX_GPS_ACCURACY_METERS = 50   // ignore fixes less accurate than this

// ─── Helper: distance in meters between two [lat, lng] points ───────────────
function metersBetween(a, b) {
  return turf.distance([a[1], a[0]], [b[1], b[0]], { units: 'meters' })
}

// ─── Helper: total length of the loop in meters ─────────────────────────────
// Builds a Turf lineString from the trail (in [lng, lat] order) and measures it.
// We add the first point to the end so the closing edge is counted too.
// Returns 0 if there are fewer than 2 points or Turf throws.
function getLoopDistanceMeters(trail) {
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

// ─── Helper: does the trail's area touch any Ghost Rival zone? ──────────────
function overlapsAnyRival(trail, ghostZones) {
  try {
    const claimedTurf = leafletRingToTurf(trail)
    if (!claimedTurf) return false
    return ghostZones.some((ghostRing) => {
      const ghostTurf = leafletRingToTurf(ghostRing)
      return ghostTurf && turf.booleanIntersects(claimedTurf, ghostTurf)
    })
  } catch (err) {
    console.warn('overlapsAnyRival failed:', err)
    return false
  }
}

// ─── Helper: turn distance + mode + steal flag into a token reward ──────────
// The result is rounded to 1 decimal place (e.g. 2.5) and has no cap.
function calculateReward(distanceMeters, isDemoMode, stealsTerritory) {
  let reward

  if (isDemoMode) {
    reward = distanceMeters * DEMO_TOKENS_PER_METER
  } else {
    reward = distanceMeters * GPS_TOKENS_PER_METER
    if (distanceMeters > 1000) reward *= GPS_BONUS_OVER_1000M
    else if (distanceMeters > 500) reward *= GPS_BONUS_OVER_500M
  }

  if (stealsTerritory) reward *= STEAL_MULTIPLIER

  return Math.round(reward * 10) / 10 // keep 1 decimal place
}

// ─── Helper: limit a click to MAX_STEP_METERS from the player ───────────────
// If the click is too far away, we keep the same direction but stop at 250 m.
// Returns { point: [lat, lng], clamped: true/false }.
function clampStep(from, to) {
  try {
    const fromPoint = [from[1], from[0]] // Turf wants [lng, lat]
    const toPoint = [to[1], to[0]]
    const meters = turf.distance(fromPoint, toPoint, { units: 'meters' })
    if (meters <= MAX_STEP_METERS) return { point: to, clamped: false }

    const bearing = turf.bearing(fromPoint, toPoint)
    const limited = turf.destination(fromPoint, MAX_STEP_METERS, bearing, { units: 'meters' })
    const [lng, lat] = limited.geometry.coordinates
    return { point: [lat, lng], clamped: true }
  } catch (err) {
    console.warn('clampStep failed:', err)
    return { point: to, clamped: false }
  }
}

// ─── Sub-component: re-centres the map when playerPos changes ───────────────
// Leaflet ignores changes to MapContainer's `center` prop after the first
// mount, so this child calls map.setView() instead (no re-mounting).
function MapViewUpdater({ position }) {
  const map = useMap()
  useEffect(() => {
    if (position) {
      map.setView(position)
    }
  }, [position, map])
  return null
}

// ─── Sub-component: captures map click events ───────────────────────────────
// useMapEvents must be called inside <MapContainer>, so it lives in a child.
function ClickHandler({ demoMode, onMapClick }) {
  useMapEvents({
    click(e) {
      if (demoMode) {
        onMapClick([e.latlng.lat, e.latlng.lng])
      }
    },
  })
  return null
}

// ─── Fallback start location (London) ──────────────────────────────────────
const DEFAULT_LOCATION = [51.505, -0.09]

// ─── Main GameMap component ─────────────────────────────────────────────────
// Props:
//   demoMode           — true while the Demo Sandbox is active
//   onToggleDemo()     — asks App to switch Demo Mode on/off
//   territories        — the owned zones to draw (Real or Demo, chosen by App)
//   onClaim(zone, reward) — tells App the player claimed a loop
function GameMap({ demoMode, onToggleDemo, territories, onClaim }) {
  // The player's current position as [lat, lng]
  const [playerPos, setPlayerPos] = useState(null)

  // The last REAL GPS position. Demo clicks move the marker around, so we
  // remember where the player really is to return there when Demo turns off.
  const realPosRef = useRef(null)

  // true once the Ghost Rival zones have been created (they spawn only once)
  const ghostsSpawnedRef = useRef(false)

  // Array of [lat, lng] points making up the current unfinished trail
  const [trail, setTrail] = useState([])

  // The 3 red Ghost Rival zones
  const [ghostZones, setGhostZones] = useState([])

  // Toast notification text (null = no toast visible)
  const [toast, setToast] = useState(null)

  // ── A real GPS position arrived (or we are using the fallback) ────────────
  // Remembers it, and spawns the Ghost Rivals around it the first time.
  function handleRealFix(point) {
    realPosRef.current = point

    if (!ghostsSpawnedRef.current) {
      ghostsSpawnedRef.current = true
      setPlayerPos(point)

      const [lat, lng] = point
      // Keep all 3 squares within ~200 m so they are visible at zoom 16.
      setGhostZones([
        makeSquare(lat + 0.0015, lng + 0.002),   // NE — upper right
        makeSquare(lat - 0.002,  lng + 0.0015),  // SE — lower right
        makeSquare(lat + 0.001,  lng - 0.002),   // NW — upper left
      ])
    }
  }

  // ── Get GPS location once on mount ────────────────────────────────────────
  useEffect(() => {
    if (!navigator.geolocation) {
      handleRealFix(DEFAULT_LOCATION)
      return
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => handleRealFix([pos.coords.latitude, pos.coords.longitude]),
      () => {
        // GPS blocked or failed → use the default, unless a fix already arrived
        if (!realPosRef.current) handleRealFix(DEFAULT_LOCATION)
      }
    )
  }, []) // empty array = run once when the component first appears

  // ── When the mode switches, drop the unfinished trail ─────────────────────
  // A demo trail must never be claimed as a real one (and the other way round).
  // Going back to Real Mode also puts the marker back on the real position.
  useEffect(() => {
    setTrail([])
    if (!demoMode && realPosRef.current) {
      setPlayerPos(realPosRef.current)
    }
  }, [demoMode])

  // ── Real GPS Mode: record the player's walk as the trail ──────────────────
  useEffect(() => {
    if (demoMode || !navigator.geolocation) return

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        // Skip blurry fixes (e.g. desktop Wi-Fi location) — they jump around
        if (pos.coords.accuracy > MAX_GPS_ACCURACY_METERS) return

        const point = [pos.coords.latitude, pos.coords.longitude]
        handleRealFix(point)
        setPlayerPos(point)

        // Add a trail point only after the player has really moved
        setTrail((prev) => {
          if (prev.length === 0) return [point]
          if (metersBetween(prev[prev.length - 1], point) < MIN_GPS_STEP_METERS) return prev
          return [...prev, point]
        })
      },
      (err) => console.warn('GPS watch error:', err.message),
      { enableHighAccuracy: true }
    )

    // Stop listening when Demo Mode turns on or the map goes away
    return () => navigator.geolocation.clearWatch(watchId)
  }, [demoMode])

  // ── Live reward preview, recalculated on every render ─────────────────────
  // Shown next to the Claim button and reused when the player claims,
  // so the preview and the actual reward always match.
  const distanceMeters = getLoopDistanceMeters(trail)
  const stealsTerritory = trail.length >= 3 && overlapsAnyRival(trail, ghostZones)
  const preview = {
    distanceMeters,
    stealsTerritory,
    reward: calculateReward(distanceMeters, demoMode, stealsTerritory),
  }

  // ── Handle a click on the map (Demo Mode only) ────────────────────────────
  function handleMapClick(latlng) {
    // Limit the step to 250 m from where the player is standing
    const { point, clamped } = clampStep(playerPos, latlng)

    if (clamped) {
      showToast(`Max ${MAX_STEP_METERS}m per step in Demo Mode`)
    }

    setPlayerPos(point)                // move the player marker
    setTrail((prev) => [...prev, point]) // add point to the trail
  }

  // ── Claim Loop ────────────────────────────────────────────────────────────
  function handleClaimLoop() {
    if (trail.length < 3) {
      showToast('Drop at least 3 trail points first!')
      return
    }

    // Wrap all Turf work in try/catch so a bad polygon never crashes React
    try {
      if (!leafletRingToTurf(trail)) {
        showToast('Could not create polygon — try more points')
        return
      }

      // Same numbers the player saw in the live preview
      const { distanceMeters, stealsTerritory, reward } = preview

      // Tell App: it saves the zone and adds the tokens to the right profile
      onClaim(trail, reward)

      if (stealsTerritory) {
        showToast(`🔥 TERRITORY STOLEN! +${reward.toFixed(1)} Tokens (${Math.round(distanceMeters)}m)`)
      } else {
        showToast(`✅ Territory Claimed! +${reward.toFixed(1)} Tokens (${Math.round(distanceMeters)}m)`)
      }

      setTrail([])
    } catch (err) {
      console.error('Claim loop error:', err)
      showToast('Something went wrong — try again')
    }
  }

  // ── Toast helper ──────────────────────────────────────────────────────────
  function showToast(message) {
    setToast(message)
    setTimeout(() => setToast(null), 3000)
  }

  // ── Loading state: GPS not resolved yet ───────────────────────────────────
  if (!playerPos) {
    return (
      <div style={{ height: '450px' }}
           className="rounded-2xl bg-gray-900 flex items-center justify-center">
        <p className="text-gray-400 animate-pulse">📡 Finding your location…</p>
      </div>
    )
  }

  // ── Main render ───────────────────────────────────────────────────────────
  return (
    // An explicit pixel height is required: Leaflet reads the container's
    // height when it mounts, and a percentage height can measure as 0.
    <div className="rounded-2xl overflow-hidden relative" style={{ height: '450px' }}>

      {/* ── Toast banner ─────────────────────────────────────────────────── */}
      {toast && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[1000]
                        bg-purple-700 text-white font-bold px-6 py-3 rounded-full
                        shadow-lg text-sm text-center whitespace-nowrap animate-bounce">
          {toast}
        </div>
      )}

      {/* ── Overlay buttons (top-right, above Leaflet's UI layer) ────────── */}
      <div className="absolute top-3 right-3 z-[999] flex flex-col gap-2 items-end">

        {/* Demo Mode toggle — yellow when ON so the state is obvious */}
        <button
          onClick={onToggleDemo}
          className={`px-4 py-2 rounded-full text-sm font-semibold shadow-lg transition-colors
            ${demoMode
              ? 'bg-yellow-400 text-gray-900'
              : 'bg-gray-900 text-gray-200 border border-gray-600 hover:bg-gray-700'
            }`}
        >
          {demoMode ? '🚶 Demo ON — Click to Walk' : '🖱️ Judge Demo Mode (Click to Walk)'}
        </button>

        {/* Live preview: distance and the tokens the player would get */}
        {trail.length >= 2 && (
          <div className="bg-gray-900 bg-opacity-90 border border-gray-600 rounded-xl
                          px-3 py-2 text-xs text-right shadow-lg">
            <div className="text-gray-300">
              📏 Distance: <span className="font-bold text-white">{Math.round(preview.distanceMeters)}m</span>
              <span className="text-gray-500"> · {demoMode ? 'Demo' : 'GPS'} rate</span>
            </div>
            <div className="text-yellow-300 font-bold">
              🎵 +{preview.reward.toFixed(1)} Tokens
            </div>
            {preview.stealsTerritory && (
              <div className="text-red-400 font-bold">
                🔥 Steals rival turf: ×{STEAL_MULTIPLIER} bonus
              </div>
            )}
          </div>
        )}

        {/* Claim Loop — appears once 3+ trail points exist */}
        {trail.length >= 3 && (
          <button
            onClick={handleClaimLoop}
            className="px-5 py-2 rounded-full text-sm font-bold shadow-lg
                       bg-purple-600 hover:bg-purple-400 text-white
                       border-2 border-purple-300 transition-colors animate-pulse"
          >
            🔷 Claim Loop ({trail.length} pts) +{preview.reward.toFixed(1)}
          </button>
        )}

        {/* Hint shown when fewer than 3 points have been dropped */}
        {demoMode && trail.length > 0 && trail.length < 3 && (
          <span className="text-xs text-yellow-300 bg-gray-900 bg-opacity-80 px-3 py-1 rounded-full">
            {3 - trail.length} more point{3 - trail.length !== 1 ? 's' : ''} to claim
          </span>
        )}

      </div>

      {/* ── Leaflet MapContainer ──────────────────────────────────────────
           `center` and `zoom` are INITIAL values only. MapViewUpdater
           moves the view later without re-mounting the map.              */}
      <MapContainer
        center={playerPos}
        zoom={16}
        minZoom={2}
        maxZoom={19}
        maxBounds={[[-85, -180], [85, 180]]}
        maxBoundsViscosity={1.0}
        style={{ height: '100%', width: '100%' }}
        scrollWheelZoom={true}
      >
        {/* OpenStreetMap tiles — free, no API key. The dark look comes from
             the CSS filter on .leaflet-tile-pane in index.css. */}
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
          maxZoom={19}
          noWrap={true}
        />

        <MapViewUpdater position={playerPos} />
        <ClickHandler demoMode={demoMode} onMapClick={handleMapClick} />

        {/* Player marker */}
        <Marker position={playerPos} icon={playerIcon} />

        {/* Active trail — thick bright dashed line */}
        {trail.length > 1 && (
          <Polyline
            positions={trail}
            pathOptions={{ color: '#d946ef', weight: 5, dashArray: '8 5' }}
          />
        )}

        {/* Owned zones (solid purple) — Real or Demo, whichever App sends */}
        {territories.map((zone, i) => (
          <Polygon
            key={`owned-${i}`}
            positions={zone}
            pathOptions={{
              color: '#7c3aed',
              fillColor: '#7c3aed',
              fillOpacity: 0.35,
              weight: 2,
            }}
          />
        ))}

        {/* Ghost Rival zones (red) */}
        {ghostZones.map((zone, i) => (
          <Polygon
            key={`ghost-${i}`}
            positions={zone}
            pathOptions={{
              color: '#ef4444',
              fillColor: '#ef4444',
              fillOpacity: 0.3,
              weight: 2,
            }}
          />
        ))}

      </MapContainer>
    </div>
  )
}

export default GameMap
