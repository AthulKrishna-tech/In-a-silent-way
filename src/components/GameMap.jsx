// GameMap.jsx — the interactive Leaflet map for "In a Silent Way"
//
// What this file does:
//   1. Shows a dark-mode map centered on the player's GPS location
//      (falls back to London if GPS is blocked or unavailable).
//   2. Runs 8 "Phantom Rival" bots that roam 150–600 m from the player,
//      move at 0.9x the player's speed (0.7x in Demo Mode), bank their
//      trails, claim turf and
//      sometimes raid the player's territory (logic in src/game/bots.js).
//   3. Demo Mode (controlled by App.jsx):
//        ON  → steer with the on-screen D-pad or W/A/S/D / arrow keys:
//              a 25 m step every 0.4 s, scaled by the pace tier: Jog 1x,
//              Run 1.5x, Sprint 2x, or the Demo-only 3.5x Stress Test.
//              Rivals can CUT your unclosed trail by running across it.
//        OFF → Real GPS Mode: your real walk or run is recorded as the trail.
//   4. AUTO-CLAIM (Paper.io style):
//        - Inside your own turf you're safe and no trail is drawn.
//        - Step outside and a dotted trail starts right at your border.
//        - Step back onto your turf (after 3+ outside points) and the area
//          between your trail and your border is claimed.
//        - Your first loop, or any loop where your trail crosses itself, is
//          claimed when the trail meets itself.
//      Tokens are scarce and uncapped:
//        Demo Mode : 0.01 tokens per meter (250 m = 2.5 tokens)
//        Real GPS  : 0.02 tokens per meter (250 m = 5.0 tokens),
//                    ×1.5 if the loop is over 500 m, ×2.0 if over 1,000 m,
//                    and a Running Bonus of ×1.5 (8+ km/h) or ×2.0 (15+ km/h)
//      Overlapping a rival's turf steals it: ×2.5 tokens, and the stolen
//      area is cut out of the rival's territory. A rival left with
//      (almost) nothing is eliminated for 15 seconds, then respawns.
//   5. ANTI-CHEAT (Real GPS Mode): moving faster than 45 km/h (28 mph) is
//      treated as a vehicle. The trail is cleared and no tokens are earned
//      until the player slows down.
//   6. "ゴゴゴゴ" appears ONLY in turf clashes: when you steal a rival's
//      turf, or when a rival's new claim runs over yours.
//
// Layout (nothing overlaps, even on a phone):
//   toolbar above the map  → Demo Mode, speed buttons, rival legend
//   inside the map         → zoom (top-left), banner (top), D-pad (bottom-left)
//   bar below the map      → trail length, reward estimate, running speed
//
// All territory math lives in src/game/territory.js and never throws.
// All unit conversions live in src/game/units.js (math always uses meters).

import { Fragment, useEffect, useRef, useState } from 'react'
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
import { bearingBetween, metersBetween, movePoint } from '../game/geo'
import {
  BEHAVIORS,
  BOT_TICK_MS,
  BOT_TYPES,
  FRENZY_MS,
  FRENZY_SPEED_RATIO,
  MIN_TERRITORY_SQ_METERS,
  NORMAL_SPEED_RATIO,
  PATROL_SPEED_MPS,
  RECYCLE_METERS,
  createBots,
  respawnBot,
  stepBot,
} from '../game/bots'
import {
  boundaryCrossing,
  centerOf,
  claimAlongBoundary,
  claimLoopTerritory,
  containsPoint,
  ringToPolygon,
  shapesTouch,
  startingBase,
  subtractTerritory,
  territoryArea,
  territoryToLatLngs,
} from '../game/territory'
import { formatArea, formatDistance, formatSpeed } from '../game/units'
import { PLAYER_COLORS, TRAIL_EFFECTS } from '../game/style'
import { findClosedLoop, getLoopDistanceMeters, getPathMeters, stepCrossesPath } from '../game/trail'

// Leaflet's CSS must be imported — without it tiles render as broken grey squares.
import 'leaflet/dist/leaflet.css'

// ─── Player marker icon (one per color, made once and reused) ───────────────
// L.divIcon is a plain HTML div (no PNG files, which break in Vite).
// "glide-player" makes it slide smoothly between steps (see index.css).
const playerIcons = {}
function getPlayerIcon(color) {
  if (!playerIcons[color]) {
    playerIcons[color] = L.divIcon({
      html: `<div style="
        width: 20px; height: 20px;
        background: ${color};
        border: 3px solid #fff;
        border-radius: 50%;
        box-shadow: 0 0 12px ${color}, 0 0 24px ${color}88;
      "></div>`,
      iconAnchor: [10, 10],
      className: 'glide-player',
    })
  }
  return playerIcons[color]
}

// ─── Fire Path: a small flickering flame (see .flame-marker in index.css) ───
const FLAME_ICON = L.divIcon({
  html: '<span class="flame-marker">🔥</span>',
  className: 'map-sfx-marker',
  iconSize: [20, 20],
  iconAnchor: [10, 14],
})
const MAX_TRAIL_FLAMES = 20   // flames along the trail (more would slow the map)
const MAX_BORDER_FLAMES = 24  // flames along the territory border

// ─── Pick up to `max` evenly spaced points from a list ──────────────────────
function samplePoints(points, max) {
  if (points.length <= max) return points
  const every = Math.ceil(points.length / max)
  return points.filter((_, i) => i % every === 0)
}

// ─── The outline points of a territory (for flames along the border) ────────
// territoryToLatLngs gives [outline, holes...] for one piece, or a list of
// those for several pieces; we only want the outlines.
function borderPoints(shape) {
  if (shape.length === 0) return []
  const isMultiPiece = Array.isArray(shape[0][0][0])
  const outlines = isMultiPiece ? shape.map((piece) => piece[0]) : [shape[0]]
  return outlines.flat()
}

// ─── Thunder Trail: a jagged "lightning" copy of the trail ──────────────────
// Every segment gets a zig-zag point pushed a few meters to one side. It is
// re-drawn with new random kinks each time the map updates, so it crackles.
function lightningPath(trail) {
  const path = []
  for (let i = 0; i < trail.length - 1; i++) {
    const a = trail[i]
    const b = trail[i + 1]
    const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    path.push(a, movePoint(middle, (Math.random() - 0.5) * 12, Math.random() * 360))
  }
  if (trail.length > 0) path.push(trail[trail.length - 1])
  return path
}

// ─── Phantom Rival marker icons: a ghostly orb with the name underneath ────
// Made once per bot so Leaflet doesn't rebuild them on every render.
// Each bot has a normal icon and a Frenzy icon with a crackling aura.
function makeBotIcon(bot, frenzy) {
  return L.divIcon({
    html: `<div class="phantom-orb ${frenzy ? 'phantom-frenzy' : ''}" style="background:${bot.color}66;color:${bot.color};box-shadow:0 0 12px ${bot.color}"></div>
           <div class="phantom-label" style="color:${bot.color}">${frenzy ? '⚡' : ''}${bot.name}</div>`,
    className: 'glide-bot',
    iconSize: [90, 36],
    iconAnchor: [45, 9], // the middle of the orb sits on the bot's position
  })
}
const BOT_ICONS = Object.fromEntries(BOT_TYPES.map((bot) => [bot.id, makeBotIcon(bot, false)]))
const BOT_FRENZY_ICONS = Object.fromEntries(BOT_TYPES.map((bot) => [bot.id, makeBotIcon(bot, true)]))

// ─── Floating "ゴゴゴゴ" for turf clashes ───────────────────────────────────
// Created once (not on every render) so Leaflet doesn't restart the
// animation each time the map re-renders. The animation lives in index.css.
function makeSfxIcon(kind) {
  return L.divIcon({
    html: `<div class="map-sfx map-sfx-${kind}">ゴゴゴゴ</div>`,
    className: 'map-sfx-marker',
    iconSize: [220, 56],
    iconAnchor: [110, 28], // centre the text on the zone
  })
}
const SFX_ICONS = {
  steal: makeSfxIcon('steal'),         // the player stole a rival's turf
  challenge: makeSfxIcon('challenge'), // a rival ran over the player's turf
}
const SFX_SECONDS = 2.2 // matches the animation length in index.css

// ─── Banner styles, one per kind of message ─────────────────────────────────
//   info      — hints and small warnings
//   success   — a normal territory claim
//   steal     — the player stole a rival's turf (dramatic, violet)
//   challenge — a rival ran over the player's turf (dramatic, crimson)
//   vehicle   — anti-cheat: moving too fast to be on foot (crimson)
const NOTICE_STYLES = {
  info: 'bg-slate-900/95 border-slate-700 text-slate-100',
  success: 'bg-violet-600/95 border-violet-300/40 text-white shadow-[0_0_20px_rgba(139,92,246,0.45)]',
  steal: 'bg-slate-950/95 border-violet-400/80 text-violet-50 shadow-[0_0_28px_rgba(139,92,246,0.6)]',
  challenge: 'bg-slate-950/95 border-rose-500/80 text-rose-50 shadow-[0_0_28px_rgba(244,63,94,0.55)]',
  vehicle: 'bg-rose-950/95 border-rose-500 text-rose-50 shadow-[0_0_28px_rgba(244,63,94,0.6)]',
  cut: 'bg-rose-950/95 border-orange-400 text-orange-50 shadow-[0_0_28px_rgba(251,146,60,0.55)]',
}
const CLASH_TEXT_COLOR = { steal: 'text-violet-300', challenge: 'text-rose-400' }

// ─── Reward settings ────────────────────────────────────────────────────────
// Change these numbers to rebalance the game.
// There is NO maximum: a longer loop always earns more tokens.
const DEMO_TOKENS_PER_METER = 0.01   // Demo Mode: 100 m = 1.0 token
const GPS_TOKENS_PER_METER = 0.02    // Real GPS Mode: 100 m = 2.0 tokens

// Real GPS Mode distance bonuses (only the highest one applies)
const GPS_BONUS_OVER_500M = 1.5      // loops longer than 500 m
const GPS_BONUS_OVER_1000M = 2.0     // loops longer than 1,000 m

const STEAL_MULTIPLIER = 2.5         // overlapping a rival's territory

// ─── Real GPS Mode: running bonus and anti-cheat ────────────────────────────
// Speeds are in km/h here because that's how people think about running.
const LIGHT_RUN_KMH = 8              // 8+ km/h (5 mph) = light running → ×1.5
const FAST_RUN_KMH = 15              // 15+ km/h (9.3 mph) = fast running → ×2.0
const VEHICLE_KMH = 45               // above 45 km/h (28 mph) = not on foot
const LIGHT_RUN_BONUS = 1.5
const FAST_RUN_BONUS = 2.0
const VEHICLE_READINGS = 2           // fast readings in a row before we flag it
const SPEED_STALE_MS = 8000          // hide the speed if GPS goes quiet

// ─── Demo Mode movement ─────────────────────────────────────────────────────
// A step every 0.4 s keeps steering brisk. Rivals move 16 m per second, so
// even at 1x the player (25 m every 0.4 s) can outrun them easily.
const PLAYER_STEP_METERS = 25
const PLAYER_STEP_MS = 400

// Demo Mode paces. `speed` scales each step; `bonus` mirrors the Real GPS
// Running Bonus so demo rewards feel the same. Stress Test is far faster
// than any human, so it is a Demo-only testing tool with no bonus — in Real
// GPS Mode that speed would trigger the anti-cheat.
const PACES = [
  { id: 'jog',    label: 'Jog',         speed: 1,   bonus: 1,   tag: '1x' },
  { id: 'run',    label: 'Run',         speed: 1.5, bonus: 1.5, tag: '1.5x bonus' },
  { id: 'sprint', label: 'Sprint',      speed: 2,   bonus: 2,   tag: '2.0x bonus' },
  { id: 'stress', label: 'Stress Test', speed: 3.5, bonus: 1,   tag: '3.5x · Demo only', stressTest: true },
]

// Every player's starting base is the same size: a circle of this radius
const STARTING_BASE_METERS = 38

// "Rivals nearby" in the HUD counts active rivals within this distance
const NEARBY_METERS = 600

// Which key moves which way (keys are compared in lowercase)
const KEY_TO_DIRECTION = {
  w: 'up', arrowup: 'up',
  s: 'down', arrowdown: 'down',
  a: 'left', arrowleft: 'left',
  d: 'right', arrowright: 'right',
}
const NO_DIRECTIONS = { up: false, down: false, left: false, right: false }

// ─── Auto-claim ─────────────────────────────────────────────────────────────
// (Spotting a self-crossing loop happens in src/game/trail.js.)
const MIN_LOOP_SQ_METERS = 150       // ignore claims that gain less new ground
const MIN_OUTSIDE_POINTS = 3         // outside points needed before re-entry claims

// Real GPS recording
const MIN_GPS_STEP_METERS = 10       // ignore GPS jitter smaller than this
const MAX_GPS_ACCURACY_METERS = 50   // ignore fixes less accurate than this

// Show the same rival-challenge alert at most this often per rival
const CHALLENGE_COOLDOWN_MS = 15000

// ─── Rival pacing: speed and Frenzy rules ───────────────────────────────────
// Demo Mode rivals are a bit slower, so players can outmaneuver them and
// close loops. (Real GPS Mode keeps bots.js's 0.9x / 1.3x.)
const DEMO_NORMAL_SPEED_RATIO = 0.7  // 70% of the player's speed
const DEMO_FRENZY_SPEED_RATIO = 1.1  // 110% of the player's speed in Frenzy
// Frenzy should feel like a rare event, not the normal state:
const FRENZY_START_CHANCE = 0.025    // 2.5% chance per tick
const FRENZY_BOOSTED_CHANCE = 0.3    // 30% per tick right after you rob that rival...
const FRENZY_BOOST_MS = 3500         // ...for 3.5 seconds
const FRENZY_COOLDOWN_MS = 12000     // a rival rests 12 s after a frenzy ends
const MAX_FRENZIED_BOTS = 2          // never more than 2 rivals in Frenzy at once
const BOT_MOVING_MPS = 0.5           // bots.js treats slower than this as "standing still"

// ─── Decide whether a rival is in Frenzy Mode this tick ─────────────────────
// Returns { frenzyUntil, frenzyCooldownUntil, started }.
//   - A frenzy that is still running keeps going.
//   - A frenzy that has just ended starts a 12-second cooldown.
//   - Otherwise a new frenzy may start (2.5%, or 30% just after being
//     robbed), but only if the rival isn't cooling down and fewer than 2
//     rivals are already in Frenzy (`canStartMore`).
function decideFrenzy(bot, time, canStartMore) {
  if (bot.frenzyUntil && bot.frenzyUntil > time) {
    return { frenzyUntil: bot.frenzyUntil, frenzyCooldownUntil: bot.frenzyCooldownUntil || 0, started: false }
  }

  const cooldownUntil = bot.frenzyUntil ? time + FRENZY_COOLDOWN_MS : bot.frenzyCooldownUntil || 0
  const coolingDown = cooldownUntil > time
  const boosted = bot.frenzyBoostUntil && bot.frenzyBoostUntil > time
  const chance = boosted ? FRENZY_BOOSTED_CHANCE : FRENZY_START_CHANCE

  if (!coolingDown && canStartMore && Math.random() < chance) {
    return { frenzyUntil: time + FRENZY_MS, frenzyCooldownUntil: cooldownUntil, started: true }
  }
  return { frenzyUntil: null, frenzyCooldownUntil: cooldownUntil, started: false }
}

// ─── Move a rival one tick at exactly the speed we choose ───────────────────
// stepBot (in bots.js) normally rolls its own Frenzy chance and moves at
// 0.9x or 1.3x the player. Here GameMap decides instead:
//   1. The bot is handed to stepBot already "in Frenzy" (a far-future
//      frenzyUntil), so stepBot never starts a frenzy of its own and always
//      uses its Frenzy speed ratio (FRENZY_SPEED_RATIO).
//   2. The speed we pass in is scaled so that ratio gives our chosen speed:
//      passed speed × FRENZY_SPEED_RATIO = base speed × the ratio we want.
//   3. Afterwards the bot gets its real Frenzy state back.
// A standing player still gives the usual patrol speed, so rivals keep roaming.
function pacedStep(bot, world, playerSpeed, ratio, frenzy) {
  const baseSpeed = playerSpeed > BOT_MOVING_MPS ? playerSpeed : PATROL_SPEED_MPS
  const passedSpeed = Math.max(BOT_MOVING_MPS + 0.01, (baseSpeed * ratio) / FRENZY_SPEED_RATIO)
  const stepped = stepBot(
    { ...bot, frenzyUntil: world.now + 1e12 },
    { ...world, playerSpeed: passedSpeed }
  )
  return { ...stepped, frenzyUntil: frenzy.frenzyUntil, frenzyCooldownUntil: frenzy.frenzyCooldownUntil }
}

// ─── Helper: which rivals would lose turf if this loop were claimed? ────────
// Returns a list of bot names, e.g. ['Mandom', 'Wired'].
function findRobbedBots(ring, bots) {
  const claimed = ringToPolygon(ring)
  if (!claimed) return []
  return bots
    .filter((bot) => !bot.eliminatedUntil && shapesTouch(claimed, bot.territory))
    .map((bot) => bot.name)
}

// ─── Helper: Running Bonus for an average speed (meters per second) ─────────
function runningBonus(metersPerSecond) {
  const kmh = metersPerSecond * 3.6
  if (kmh > VEHICLE_KMH) return 1 // vehicles never get a bonus
  if (kmh >= FAST_RUN_KMH) return FAST_RUN_BONUS
  if (kmh >= LIGHT_RUN_KMH) return LIGHT_RUN_BONUS
  return 1
}

// ─── Helper: turn a loop into a token reward ────────────────────────────────
// The result is rounded to 1 decimal place (e.g. 2.5) and has no cap.
function calculateReward(distanceMeters, isDemoMode, stealsTerritory, sprintBonus = 1) {
  let reward

  if (isDemoMode) {
    reward = distanceMeters * DEMO_TOKENS_PER_METER
  } else {
    reward = distanceMeters * GPS_TOKENS_PER_METER
    if (distanceMeters > 1000) reward *= GPS_BONUS_OVER_1000M
    else if (distanceMeters > 500) reward *= GPS_BONUS_OVER_500M
  }

  // Running Bonus (Real GPS) or the chosen pace's bonus (Demo Mode)
  reward *= sprintBonus

  if (stealsTerritory) reward *= STEAL_MULTIPLIER

  return Math.round(reward * 10) / 10 // keep 1 decimal place
}

// ─── Sub-component: keeps the map centred on the player ─────────────────────
// Leaflet ignores changes to MapContainer's `center` prop after the first
// mount, so this child moves the map itself.
// In Demo Mode it pans over the same time as the marker glides, so the
// player stays in the middle while the map slides underneath.
function MapViewUpdater({ position, glideSeconds }) {
  const map = useMap()
  useEffect(() => {
    if (!position) return
    if (glideSeconds) {
      map.panTo(position, { animate: true, duration: glideSeconds, easeLinearity: 1 })
    } else {
      map.setView(position)
    }
  }, [position, map, glideSeconds])
  return null
}

// ─── Sub-component: pauses marker gliding while the map zooms ───────────────
// Without this, markers would slowly slide to their new spot after a zoom.
function ZoomGlideGuard() {
  const map = useMap()
  useMapEvents({
    zoomstart() {
      map.getContainer().classList.add('map-zooming')
    },
    zoomend() {
      setTimeout(() => map.getContainer().classList.remove('map-zooming'), 50)
    },
  })
  return null
}

// ─── Fallback start location (London) ──────────────────────────────────────
const DEFAULT_LOCATION = [51.505, -0.09]

// ─── D-pad layout: [direction, arrow, grid position] ───────────────────────
const DPAD_BUTTONS = [
  ['up', '▲', 'col-start-2 row-start-1'],
  ['left', '◀', 'col-start-1 row-start-2'],
  ['right', '▶', 'col-start-3 row-start-2'],
  ['down', '▼', 'col-start-2 row-start-3'],
]

// ─── Turn ['Mandom', 'Wired'] into "MANDOM & WIRED" ─────────────────────────
function joinNames(names) {
  return names.join(' & ').toUpperCase()
}

// ─── Main GameMap component ─────────────────────────────────────────────────
// Props:
//   demoMode              — true while the Demo Sandbox is active
//   onToggleDemo()        — asks App to switch Demo Mode on/off
//   territory             — the player's merged territory (a GeoJSON Feature or null)
//   onClaim(newTerritory, reward) — tells App the player's new territory shape
//                                   and how many tokens the claim earned
//   units                 — 'metric' | 'imperial' | 'halloween' | 'christmas'
//   color, colorId         — the player's chosen territory/trail color
//   onColorChange(id)      — the player picked another color
//   trailEffect            — 'standard' | 'neon' | 'fire' | 'thunder'
//   ownedTrails            — paid trail effects the player owns
//   onTrailEffect(id)      — buy or switch to a trail effect (App decides)
//   tokens                 — the player's Music Tokens (to show what's affordable)
//   onSetBase(territory)   — gives a player with no turf their starting base
//   onDrawingChange(bool)  — true while the player is outside drawing a trail
//                            (the Beatbox Studio adds musical tension then)
function GameMap({
  demoMode, onToggleDemo, territory, onClaim, units,
  color, colorId, onColorChange, trailEffect, ownedTrails, onTrailEffect, tokens,
  onSetBase, onDrawingChange,
}) {
  // Is the 🎨 Style row (colors + trail effects) open?
  const [showStyle, setShowStyle] = useState(false)
  // The player's current position as [lat, lng].
  // The ref copy lets timers and key handlers read the latest position.
  const [playerPos, setPlayerPos] = useState(null)
  const playerPosRef = useRef(null)

  // The last REAL GPS position. Demo steering moves the marker around, so we
  // remember where the player really is to return there when Demo turns off.
  const realPosRef = useRef(null)

  // The active trail: [lat, lng] points, plus the time each one was added
  // (used to work out how fast a real loop was run).
  const [trail, setTrail] = useState([])
  const trailRef = useRef([])
  const trailTimesRef = useRef([])

  // The Phantom Rival bots. The ref copy is what the bot timer reads and updates.
  const [bots, setBots] = useState([])
  const botsRef = useRef([])

  // Ref copies of props, so timers and GPS callbacks always use the latest values
  const territoryRef = useRef(territory)
  const demoModeRef = useRef(demoMode)
  const onClaimRef = useRef(onClaim)
  const unitsRef = useRef(units)
  useEffect(() => {
    territoryRef.current = territory
    demoModeRef.current = demoMode
    onClaimRef.current = onClaim
    onSetBaseRef.current = onSetBase
    unitsRef.current = units
  })
  const onSetBaseRef = useRef(onSetBase)

  // ── Tell App when the player starts or stops drawing a capture trail ──────
  // (The Beatbox Studio adds musical tension while a trail is open.)
  const isDrawing = trail.length > 0
  useEffect(() => {
    try {
      if (onDrawingChange) onDrawingChange(isDrawing)
    } catch (err) {
      console.warn('onDrawingChange failed:', err)
    }
  }, [isDrawing])

  // ── Give a player with no turf the standard starting base ─────────────────
  // Every player starts with the same size circle, so runs start fairly.
  function ensureStartingBase(center) {
    if (territoryRef.current || !center) return
    const base = startingBase(center, STARTING_BASE_METERS)
    if (!base) return
    territoryRef.current = base
    onSetBaseRef.current(base)
  }

  // The current time, refreshed every second while a rival is eliminated,
  // so the "respawning in 12s" countdown ticks down on screen.
  const [now, setNow] = useState(Date.now())

  // Demo Mode pace (Jog, Run, Sprint, Stress Test). The ref copy is read by the step timer.
  const [pace, setPace] = useState(PACES[0])
  const paceRef = useRef(PACES[0])

  // A short "⚡ X ENTERED FRENZY MODE!" alert in the map corner
  const [frenzyAlert, setFrenzyAlert] = useState(null)
  const frenzyTimerRef = useRef(null)

  // Real GPS Mode: the player's current speed (m/s, or null if unknown),
  // and whether the anti-cheat has paused the run.
  const [currentSpeed, setCurrentSpeed] = useState(null)
  const currentSpeedRef = useRef(null)
  const [vehicleActive, setVehicleActive] = useState(false)
  const vehicleRef = useRef(false)
  const lastFixRef = useRef(null)        // { point, time } of the last GPS fix
  const lastRecordedRef = useRef(null)   // the last GPS point used for the trail
  const fastReadingsRef = useRef(0)      // vehicle-speed readings in a row
  const speedTimerRef = useRef(null)

  // Rival id → the last time it triggered a "challenged your turf" alert
  const lastChallengeRef = useRef({})

  // The banner at the top of the map: { id, kind, title, detail } or null
  const [notice, setNotice] = useState(null)
  const noticeTimerRef = useRef(null)

  // Floating "ゴゴゴゴ" effects on the map: [{ id, position, kind }]
  const [sfxList, setSfxList] = useState([])
  const nextSfxIdRef = useRef(0)

  // Demo Mode steering. heldRef = which directions are pressed right now.
  // tappedRef = the last direction pressed, so a quick tap still takes a step.
  const heldRef = useRef({ ...NO_DIRECTIONS })
  const tappedRef = useRef(null)
  const lastStepRef = useRef(0)
  const [pressedDirs, setPressedDirs] = useState(NO_DIRECTIONS) // for D-pad highlight
  const playerHeadingRef = useRef(null) // compass direction of the last move

  // ── Small helpers that keep the state and its ref copy together ───────────
  function movePlayer(point) {
    // Remember which way the player is heading (recycled rivals appear ahead)
    const prev = playerPosRef.current
    if (prev && metersBetween(prev, point) > 1) playerHeadingRef.current = bearingBetween(prev, point)
    playerPosRef.current = point
    setPlayerPos(point)
  }

  // ── The player's current speed in meters per second (rivals follow it) ────
  // Demo Mode: the pace's speed while a direction is held, otherwise 0.
  // Real GPS Mode: the measured GPS speed.
  function currentPlayerSpeed() {
    if (demoModeRef.current) {
      const stepping = Date.now() - lastStepRef.current < PLAYER_STEP_MS * 2
      return stepping ? (PLAYER_STEP_METERS * paceRef.current.speed) / (PLAYER_STEP_MS / 1000) : 0
    }
    return currentSpeedRef.current || 0
  }

  function updateBots(nextBots) {
    botsRef.current = nextBots
    setBots(nextBots)
  }

  function changePace(newPace) {
    paceRef.current = newPace
    setPace(newPace)
  }

  // Show the frenzy alert for a few seconds (a newer one replaces it)
  function showFrenzyAlert(names) {
    clearTimeout(frenzyTimerRef.current)
    setFrenzyAlert({ id: Date.now(), text: `⚡ ${joinNames(names)} ENTERED FRENZY MODE!` })
    frenzyTimerRef.current = setTimeout(() => setFrenzyAlert(null), 2500)
  }

  function setTrailPoints(points, times) {
    trailRef.current = points
    trailTimesRef.current = times
    setTrail(points)
  }

  // ── Show a banner for a few seconds ───────────────────────────────────────
  // A new banner replaces the old one (and gets the full time on screen).
  function showNotice(kind, title, detail = '', seconds = 3) {
    clearTimeout(noticeTimerRef.current)
    setNotice({ id: Date.now(), kind, title, detail })
    noticeTimerRef.current = setTimeout(() => setNotice(null), seconds * 1000)
  }

  // Clean up timers when the map goes away
  useEffect(() => () => {
    clearTimeout(noticeTimerRef.current)
    clearTimeout(speedTimerRef.current)
    clearTimeout(frenzyTimerRef.current)
  }, [])

  // ── A real GPS position arrived (or we are using the fallback) ────────────
  // Remembers it. The very first time, it also places the player and
  // spawns the bots around them.
  function handleRealFix(point) {
    realPosRef.current = point

    if (botsRef.current.length === 0) {
      movePlayer(point)
      if (!demoModeRef.current) ensureStartingBase(point)
      updateBots(createBots(point, territoryRef.current)) // never on the player's turf
    }
  }

  // ── The player moved from `prev` to `point`: update the capture trail ─────
  // This is the Paper.io rule set, used by both Demo steering and real GPS:
  //   - Inside your own turf → you're safe, no trail is drawn.
  //   - Step outside         → a dotted trail starts exactly at the border.
  //   - Step back onto your turf after 3+ outside points → claim everything
  //     the trail encloses against your border.
  //   - No turf yet, or you cross your own trail → claim that closed loop.
  function advancePlayer(prev, point) {
    try {
      const home = territoryRef.current
      const isHome = containsPoint(home, point)
      const trail = trailRef.current

      // Not drawing a trail yet
      if (trail.length === 0) {
        if (isHome) return // safe at home: nothing to draw
        // Start at the exact point where we crossed out of our turf
        const start = home && prev ? boundaryCrossing(home, prev, point) || prev : prev
        setTrailPoints(start ? [start, point] : [point], start ? [Date.now(), Date.now()] : [Date.now()])
        return
      }

      // Back on our own turf: close the trail against the border
      if (isHome) {
        const outsidePoints = trail.length - 1 // the first point sits on the border
        if (outsidePoints >= MIN_OUTSIDE_POINTS) {
          const entry = boundaryCrossing(home, trail[trail.length - 1], point) || point
          claimHomeRun([...trail, entry])
        }
        setTrailPoints([], []) // inside again: no trail
        return
      }

      // Still outside: extend the trail, and check if it crossed itself
      setTrailPoints([...trail, point], [...trailTimesRef.current, Date.now()])
      const loop = findClosedLoop(trailRef.current)
      if (loop && claimSelfLoop(loop)) {
        setTrailPoints([point], [Date.now()]) // keep drawing from here
      }
    } catch (err) {
      console.warn('Trail update failed:', err) // never let geometry crash the game
    }
  }

  // ── Claim a trail that left home and came back ────────────────────────────
  function claimHomeRun(path) {
    const newTerritory = claimAlongBoundary(territoryRef.current, path)
    return applyClaim(newTerritory, getPathMeters(path), 0)
  }

  // ── Claim a loop where the trail met itself (or the very first loop) ──────
  function claimSelfLoop({ ring, startIndex }) {
    const newTerritory = claimLoopTerritory(territoryRef.current, ring)
    return applyClaim(newTerritory, getLoopDistanceMeters(ring), startIndex)
  }

  // ── Turn a new territory shape into a claim: tokens, steals, alerts ───────
  // distanceMeters — how far the player ran for this claim
  // startIndex     — where this run began in the trail (to time it)
  // Returns true if the run was used up (claimed, or voided by anti-cheat),
  // false if it gained too little area to count.
  function applyClaim(newTerritory, distanceMeters, startIndex) {
    try {
      const oldTerritory = territoryRef.current
      // Only the NEW ground counts (for steals and the minimum size)
      const gained = oldTerritory ? subtractTerritory(newTerritory, oldTerritory) : newTerritory
      if (!gained || territoryArea(gained) < MIN_LOOP_SQ_METERS) return false

      const isDemo = demoModeRef.current

      // Demo Mode: the chosen pace's bonus (Run 1.5x, Sprint 2.0x).
      // Real GPS Mode: the Running Bonus comes from the run's AVERAGE speed,
      // so one quick burst can't game it. A run at vehicle speed is void.
      let sprintBonus = isDemo ? paceRef.current.bonus : 1
      if (!isDemo) {
        const times = trailTimesRef.current
        const seconds = (Date.now() - (times[startIndex] || Date.now())) / 1000
        const averageSpeed = seconds > 0 ? distanceMeters / seconds : 0
        if (averageSpeed * 3.6 > VEHICLE_KMH) {
          flagVehicle()
          return true
        }
        sprintBonus = runningBonus(averageSpeed)
      }

      // A STEAL is when the new ground itself takes area from a rival
      const robbed = botsRef.current.filter(
        (bot) => !bot.eliminatedUntil && shapesTouch(gained, bot.territory)
      )
      const stealsTerritory = robbed.length > 0
      const reward = calculateReward(distanceMeters, isDemo, stealsTerritory, sprintBonus)

      let detail = `+${reward.toFixed(1)} Tokens · ${formatDistance(distanceMeters, unitsRef.current)} run`
      if (sprintBonus > 1) detail += ` · 🏃 ${sprintBonus}x ${isDemo ? `${paceRef.current.label} bonus` : 'Running Bonus'}`

      // Use the new shape right away (App will pass it back as a prop too)
      territoryRef.current = newTerritory
      const eliminated = []
      const now = Date.now()

      // Your turf is always yours: cut your WHOLE territory out of every
      // rival (turf.difference), not just the new ground. Rival turf can
      // then never hide inside yours (e.g. from a raid, or from spawning
      // there), where it could never be captured. A rival left with
      // (almost) nothing is eliminated for 15 seconds.
      updateBots(
        botsRef.current.map((bot) => {
          try {
            if (bot.eliminatedUntil || !shapesTouch(newTerritory, bot.territory)) return bot

            const remaining = subtractTerritory(bot.territory, newTerritory)
            const wasRobbed = robbed.includes(bot)
            const boosted = wasRobbed ? { frenzyBoostUntil: now + FRENZY_BOOST_MS } : {}

            if (territoryArea(remaining) < MIN_TERRITORY_SQ_METERS) {
              eliminated.push(`${bot.name} (back in ${bot.respawnMs / 1000}s)`)
              return { ...bot, ...boosted, territory: null, trail: [], frenzyUntil: null, eliminatedUntil: now + bot.respawnMs }
            }
            return { ...bot, ...boosted, territory: remaining }
          } catch (err) {
            console.warn('Could not update a rival after a claim:', err)
            return bot
          }
        })
      )

      if (stealsTerritory) {
        if (eliminated.length > 0) {
          detail += ` · eliminated: ${eliminated.join(', ')}`
        }
        showNotice('steal', `TURF STOLEN FROM ${joinNames(robbed.map((bot) => bot.name))}! (2.5x Bonus)`, detail, 4)
        spawnSfx(gained, 'steal')
      } else {
        if (eliminated.length > 0) detail += ` · wiped out: ${eliminated.join(', ')}`
        showNotice('success', 'Territory claimed!', detail)
      }

      // Tell App: it stores the new shape, adds the tokens, and (in Real
      // Mode only) counts the claim toward achievements
      onClaimRef.current(newTerritory, reward, {
        distanceMeters,
        stole: stealsTerritory,
        eliminated: eliminated.length,
      })
      return true
    } catch (err) {
      console.error('Claim error:', err)
      return false
    }
  }

  // ── Anti-cheat: the player seems to be in a vehicle ───────────────────────
  function flagVehicle() {
    vehicleRef.current = true
    setVehicleActive(true)
    setTrailPoints([], [])
    showNotice(
      'vehicle',
      '🚨 VEHICLE SPEED DETECTED (>45 km/h / 28 mph)! No vehicles allowed—walk or run on foot!',
      'Your trail was cleared. Tokens are paused until you slow down.',
      6
    )
  }

  // ── Real GPS Mode: work out the speed from a new fix ──────────────────────
  // Uses the phone's own speed reading when it has one; otherwise distance
  // divided by time since the previous fix. Returns m/s, or null.
  function measureSpeed(pos, point) {
    const previous = lastFixRef.current
    lastFixRef.current = { point, time: pos.timestamp }

    const reported = pos.coords.speed
    if (typeof reported === 'number' && Number.isFinite(reported) && reported >= 0) return reported
    if (!previous) return null

    const seconds = (pos.timestamp - previous.time) / 1000
    if (seconds < 1) return null // too close together to measure reliably
    return metersBetween(previous.point, point) / seconds
  }

  // ── Real GPS Mode: react to a new speed reading ───────────────────────────
  function handleSpeed(speed) {
    // Smooth the shown speed a little so the number doesn't jump around
    const smooth = currentSpeedRef.current === null ? speed : currentSpeedRef.current * 0.6 + speed * 0.4
    currentSpeedRef.current = smooth
    setCurrentSpeed(smooth)

    // Forget the speed if GPS goes quiet (e.g. the phone is locked)
    clearTimeout(speedTimerRef.current)
    speedTimerRef.current = setTimeout(() => {
      currentSpeedRef.current = null
      setCurrentSpeed(null)
    }, SPEED_STALE_MS)

    // Anti-cheat. One wild reading is often a GPS glitch, so we wait for
    // two in a row above the limit before calling it a vehicle.
    const tooFast = speed * 3.6 > VEHICLE_KMH
    fastReadingsRef.current = tooFast ? fastReadingsRef.current + 1 : 0

    if (!vehicleRef.current && fastReadingsRef.current >= VEHICLE_READINGS) {
      flagVehicle()
    } else if (vehicleRef.current && !tooFast) {
      vehicleRef.current = false
      setVehicleActive(false)
      showNotice('info', 'Back on foot. Your trail is recording again.')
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

  // ── When the mode switches, start fresh ───────────────────────────────────
  // A demo trail must never be claimed as a real one (and the other way round).
  // Going back to Real Mode also puts the marker back on the real position.
  useEffect(() => {
    setTrailPoints([], [])
    lastFixRef.current = null
    lastRecordedRef.current = null
    fastReadingsRef.current = 0
    vehicleRef.current = false
    setVehicleActive(false)
    currentSpeedRef.current = null
    setCurrentSpeed(null)
    if (!demoMode && realPosRef.current) {
      movePlayer(realPosRef.current)
    }
    // A fresh Demo sandbox (or a brand-new Real player) gets a starting base
    ensureStartingBase(playerPosRef.current)
  }, [demoMode])

  // ── Real GPS Mode: record the player's walk or run as the trail ───────────
  useEffect(() => {
    if (demoMode || !navigator.geolocation) return

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        try {
          // Skip blurry fixes (e.g. desktop Wi-Fi location) — they jump around
          if (pos.coords.accuracy > MAX_GPS_ACCURACY_METERS) return

          const point = [pos.coords.latitude, pos.coords.longitude]
          handleRealFix(point)
          movePlayer(point)

          const speed = measureSpeed(pos, point)
          if (speed !== null) handleSpeed(speed)

          // While anti-cheat is active, nothing is recorded
          if (vehicleRef.current) {
            lastRecordedRef.current = null
            return
          }

          // Only count a move once the player has really moved (not GPS jitter)
          const prev = lastRecordedRef.current
          if (prev && metersBetween(prev, point) < MIN_GPS_STEP_METERS) return
          lastRecordedRef.current = point
          advancePlayer(prev, point)
        } catch (err) {
          console.warn('GPS update failed:', err) // never let one bad fix crash the map
        }
      },
      (err) => console.warn('GPS watch error:', err.message),
      { enableHighAccuracy: true }
    )

    // Stop listening when Demo Mode turns on or the map goes away
    return () => navigator.geolocation.clearWatch(watchId)
  }, [demoMode])

  // ── Bots: move every tick ─────────────────────────────────────────────────
  //   - Eliminated rivals wait (15 s, or 2.5 s for Scary), then respawn
  //     near the player (outside the player's turf).
  //   - A rival left more than 950 m behind is recycled up ahead.
  //   - Rivals move at 0.9x the player's speed (1.3x in Frenzy Mode), or
  //     0.7x / 1.1x in Demo Mode. At most 2 rivals are in Frenzy at once,
  //     and each rests 12 s after a frenzy (see decideFrenzy / pacedStep).
  //   - When a rival claims a slice, it carves that ground out of the
  //     OTHER rivals' turf (rivals never erase the player's turf).
  //   - A rival that runs across the player's unclosed trail CUTS it.
  //   - A rival entering Frenzy Mode shows a corner alert.
  //   - When a rival claims a slice that runs over the player's territory,
  //     the player gets a "challenge" alert (at most every 15 s per rival).
  // Each rival is updated on its own, inside its own try/catch, so one
  // rival hitting a geometry error can never freeze the others (or leave
  // an eliminated rival stuck forever: it simply retries next tick).
  const hasBots = bots.length > 0
  useEffect(() => {
    if (!hasBots) return

    const timer = setInterval(() => {
      const before = botsRef.current
      const time = Date.now()
      const challengers = []
      const frenzied = []
      let cutBy = null

      const playerPos = playerPosRef.current
      const playerSpeed = currentPlayerSpeed()
      const heading = playerHeadingRef.current

      // Speed ratios for this mode, and how many rivals are in Frenzy now
      const isDemo = demoModeRef.current
      const normalRatio = isDemo ? DEMO_NORMAL_SPEED_RATIO : NORMAL_SPEED_RATIO
      const frenzyRatio = isDemo ? DEMO_FRENZY_SPEED_RATIO : FRENZY_SPEED_RATIO
      let frenziedCount = before.filter(
        (b) => !b.eliminatedUntil && b.frenzyUntil && b.frenzyUntil > time
      ).length

      let after = before.map((bot) => {
        try {
          if (bot.eliminatedUntil) {
            return time >= bot.eliminatedUntil
              ? respawnBot(bot, playerPos || bot.home, territoryRef.current, heading)
              : bot
          }

          // Left far behind: bring it back into the player's zone, up ahead
          if (playerPos && metersBetween(bot.pos, playerPos) > RECYCLE_METERS) {
            return respawnBot(bot, playerPos, territoryRef.current, heading)
          }

          // What the bot can "see"
          const others = before.filter((b) => b.id !== bot.id && !b.eliminatedUntil)
          const world = {
            now: time,
            otherHomes: others.map((b) => b.home),
            otherTerritories: others.map((b) => b.territory).filter(Boolean),
            playerTerritory: territoryRef.current,
            playerPos,
            playerTrail: trailRef.current,
            playerSpeed,
          }
          // Frenzy this tick? (cooldown + the 2-rival cap are checked here)
          const frenzy = decideFrenzy(bot, time, frenziedCount < MAX_FRENZIED_BOTS)
          if (frenzy.started) {
            frenziedCount += 1
            frenzied.push(bot.name)
          }
          const moved = pacedStep(bot, world, playerSpeed, frenzy.frenzyUntil ? frenzyRatio : normalRatio, frenzy)

          // Did it run across the player's unclosed trail?
          if (!cutBy && stepCrossesPath(bot.pos, moved.pos, trailRef.current)) cutBy = moved.name

          if (moved.claims > bot.claims) {
            const slice = ringToPolygon(moved.lastClaim)
            const lastAlert = lastChallengeRef.current[bot.id] || 0
            if (time - lastAlert > CHALLENGE_COOLDOWN_MS && shapesTouch(slice, territoryRef.current)) {
              lastChallengeRef.current[bot.id] = time
              challengers.push(moved.name)
              spawnSfx(slice, 'challenge')
            }
          }
          return moved
        } catch (err) {
          console.warn(`Rival ${bot.name} skipped a tick:`, err) // it tries again next tick
          return bot
        }
      })

      // Rival vs rival: each new slice is carved out of the other rivals'
      // turf. A rival carved down to (almost) nothing is eliminated.
      after.forEach((claimer, i) => {
        if (claimer.claims <= before[i].claims || claimer.eliminatedUntil) return
        const slice = ringToPolygon(claimer.lastClaim)
        if (!slice) return
        after = after.map((bot) => {
          try {
            if (bot.id === claimer.id || bot.eliminatedUntil || !shapesTouch(slice, bot.territory)) return bot
            const remaining = subtractTerritory(bot.territory, slice)
            if (territoryArea(remaining) < MIN_TERRITORY_SQ_METERS) {
              return { ...bot, territory: null, trail: [], frenzyUntil: null, eliminatedUntil: time + bot.respawnMs }
            }
            return { ...bot, territory: remaining }
          } catch (err) {
            console.warn('Rival carving failed:', err)
            return bot
          }
        })
      })

      updateBots(after)

      // Trail cut: the player's capture trail breaks (most important alert)
      if (cutBy) {
        setTrailPoints([], [])
        showNotice('cut', `💥 TRAIL CUT BY ${cutBy.toUpperCase()}!`, 'Your unclosed trail was broken. Get back to your turf!', 3)
      } else if (challengers.length > 0) {
        showNotice(
          'challenge',
          `${joinNames(challengers)} CHALLENGED YOUR TURF!`,
          'A Phantom Rival is claiming ground over your territory. Steal it back!',
          4
        )
      }

      if (frenzied.length > 0) showFrenzyAlert(frenzied)
    }, BOT_TICK_MS)

    return () => clearInterval(timer)
  }, [hasBots])

  // ── Countdown clock: tick every second while any rival is eliminated ──────
  const anyEliminated = bots.some((bot) => bot.eliminatedUntil)
  useEffect(() => {
    if (!anyEliminated) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [anyEliminated])

  // ── Demo Mode: D-pad / keyboard steering ──────────────────────────────────
  function pressDirection(dir) {
    heldRef.current[dir] = true
    tappedRef.current = dir
    setPressedDirs({ ...heldRef.current })
  }

  function releaseDirection(dir) {
    heldRef.current[dir] = false
    setPressedDirs({ ...heldRef.current })
  }

  function releaseAllDirections() {
    heldRef.current = { ...NO_DIRECTIONS }
    tappedRef.current = null
    setPressedDirs(NO_DIRECTIONS)
  }

  // The compass direction to step in, or null if nothing is pressed.
  // Holding two keys (e.g. W + D) walks diagonally.
  function currentBearing() {
    let held = heldRef.current
    if (!held.up && !held.down && !held.left && !held.right && tappedRef.current) {
      held = { ...NO_DIRECTIONS, [tappedRef.current]: true } // a quick tap
    }
    const north = (held.up ? 1 : 0) - (held.down ? 1 : 0)
    const east = (held.right ? 1 : 0) - (held.left ? 1 : 0)
    if (north === 0 && east === 0) return null
    return (Math.atan2(east, north) * 180) / Math.PI // 0 = north, 90 = east
  }

  // Take one step (25 m × the chosen speed) and add it to the trail
  function stepPlayer(bearing) {
    try {
      const from = playerPosRef.current
      if (!from) return
      const to = movePoint(from, PLAYER_STEP_METERS * paceRef.current.speed, bearing)
      movePlayer(to)
      advancePlayer(from, to)
    } catch (err) {
      console.warn('Step failed:', err)
    }
  }

  // Check often (every 50 ms) so steps feel instant, and take a step every
  // PLAYER_STEP_MS while a direction is held.
  useEffect(() => {
    if (!demoMode) return

    const timer = setInterval(() => {
      const bearing = currentBearing()
      if (bearing === null) return
      if (Date.now() - lastStepRef.current < PLAYER_STEP_MS) return

      lastStepRef.current = Date.now()
      tappedRef.current = null
      stepPlayer(bearing)
    }, 50)

    return () => clearInterval(timer)
  }, [demoMode])

  // Keyboard: W/A/S/D and the arrow keys
  useEffect(() => {
    if (!demoMode) return

    function onKeyDown(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return // leave browser shortcuts alone
      // Only text boxes keep their keys; a focused button never blocks steering
      const tag = e.target && e.target.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      const dir = KEY_TO_DIRECTION[e.key.toLowerCase()]
      if (!dir) return
      e.preventDefault() // stop the arrow keys from scrolling the page
      if (!e.repeat) pressDirection(dir)
    }

    function onKeyUp(e) {
      const dir = KEY_TO_DIRECTION[e.key.toLowerCase()]
      if (dir) releaseDirection(dir)
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', releaseAllDirections) // switching tabs lets go of keys

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', releaseAllDirections)
      releaseAllDirections()
    }
  }, [demoMode])

  // ── Pop up "ゴゴゴゴ" over the middle of a shape ───────────────────────────
  // kind: 'steal' (violet) or 'challenge' (crimson)
  function spawnSfx(shape, kind) {
    const position = centerOf(shape)
    if (!position) return // a missing effect is never worth a crash

    const id = nextSfxIdRef.current++
    setSfxList((prev) => [...prev, { id, position, kind }])

    // Remove it once its animation has finished
    setTimeout(() => {
      setSfxList((prev) => prev.filter((sfx) => sfx.id !== id))
    }, SFX_SECONDS * 1000)
  }

  // ── Live readouts for the bar under the map ───────────────────────────────
  // The estimate is what the trail would earn if it closed right now.
  // With turf, a run is the open path out and back; without, it's a closed loop.
  const trailMeters = territory ? getPathMeters(trail) : getLoopDistanceMeters(trail)
  const atHome = containsPoint(territory, playerPos)
  const crossedBots = findRobbedBots(trail, bots)
  const speedKmh = currentSpeed === null ? 0 : currentSpeed * 3.6
  const liveBonus = demoMode ? pace.bonus : currentSpeed === null ? 1 : runningBonus(currentSpeed)
  const estimate = calculateReward(trailMeters, demoMode, crossedBots.length > 0, liveBonus)
  const isRunning = !demoMode && currentSpeed !== null && speedKmh >= LIGHT_RUN_KMH && speedKmh <= VEHICLE_KMH

  // ── HUD stats: your total claimed area, and active rivals nearby ──────────
  // (The map is an open world with no edges, so there's no "percent of the
  // map" to show; your real area is the meaningful number.)
  const claimedArea = territoryArea(territory)
  const rivalsNearby = bots.filter((bot) => {
    try {
      return !bot.eliminatedUntil && playerPos && metersBetween(bot.pos, playerPos) <= NEARBY_METERS
    } catch {
      return false
    }
  }).length

  // ── Toolbar above the map: Demo Mode, speed, and the rival legend ─────────
  const toolbar = (
    <>
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5 border-b border-slate-800">
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={onToggleDemo}
          aria-pressed={demoMode}
          className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors
            ${demoMode
              ? 'bg-violet-500 text-white shadow-[0_0_16px_rgba(139,92,246,0.55)] hover:bg-violet-400'
              : 'bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700'}`}
        >
          {demoMode ? '🎮 Demo Mode: ON' : '🎮 Demo Mode'}
        </button>

        {/* Opens the color + trail effect row under the toolbar */}
        <button
          onClick={() => setShowStyle(!showStyle)}
          aria-expanded={showStyle}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-semibold border transition-colors
            ${showStyle
              ? 'border-slate-500 bg-slate-700 text-white'
              : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
        >
          <span className="h-3 w-3 rounded-full border border-white/70" style={{ background: color }} />
          🎨 Style
        </button>

        {/* Pace tiers (Demo Mode only). Each shows its speed / bonus. */}
        {demoMode && (
          <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-slate-700 bg-slate-950 p-1"
               role="group" aria-label="Demo pace">
            {PACES.map((option) => {
              const isActive = pace.id === option.id
              return (
                <button
                  key={option.id}
                  onClick={() => changePace(option)}
                  aria-pressed={isActive}
                  title={option.stressTest
                    ? 'Demo-only stress test: faster than any human. This speed is illegal in Real GPS Mode and triggers the anti-cheat.'
                    : `${option.label}: ${option.tag}`}
                  className={`flex flex-col items-center rounded-xl px-2.5 py-1 leading-tight transition-colors
                    ${isActive
                      ? option.stressTest ? 'bg-rose-600 text-white' : 'bg-violet-500 text-white'
                      : option.stressTest ? 'text-rose-300 hover:bg-rose-950' : 'text-slate-300 hover:bg-slate-800'}`}
                >
                  <span className="text-xs font-bold">{option.stressTest ? '⚠️ ' : ''}{option.label}</span>
                  <span className="text-[10px] opacity-80">{option.tag}</span>
                </button>
              )
            })}
            <span className="px-1.5 text-[11px] text-slate-400 whitespace-nowrap">
              {formatDistance(PLAYER_STEP_METERS * pace.speed, units)}/step
            </span>
          </div>
        )}
      </div>

      {/* Stress Test warning: it's a testing tool, not a legal pace */}
      {demoMode && pace.stressTest && (
        <p className="w-full text-[11px] font-semibold text-rose-300">
          ⚠️ Stress Test is Demo-only: far faster than a human can run. In Real GPS Mode this speed is flagged by the anti-cheat. No pace bonus.
        </p>
      )}

      {/* Rival legend. An eliminated rival shows its respawn countdown. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="font-semibold uppercase tracking-wider text-slate-400">👻 Phantom Rivals</span>
        {(bots.length > 0 ? bots : BOT_TYPES).map((bot) => {
          if (bot.eliminatedUntil) {
            const secondsLeft = Math.max(0, Math.ceil((bot.eliminatedUntil - now) / 1000))
            return (
              <span key={bot.id}
                    className="flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 font-semibold text-slate-400">
                💀 <span style={{ color: bot.color }}>{bot.name}</span> respawning in {secondsLeft}s
              </span>
            )
          }
          const inFrenzy = bot.frenzyUntil && bot.frenzyUntil > Date.now()
          return (
            <span key={bot.id} className="flex items-center gap-1.5 font-semibold" style={{ color: bot.color }}
                  title={`${bot.name}: ${BEHAVIORS[bot.behavior].label}`}>
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: bot.color, boxShadow: `0 0 6px ${bot.color}` }}
              />
              {inFrenzy ? '⚡' : ''}{bot.name}
              <span className="font-normal text-slate-500">{BEHAVIORS[bot.behavior].label}</span>
            </span>
          )
        })}
      </div>
    </div>

    {/* ── Style row: territory color + trail effects ───────────────────── */}
    {/* It sits between the toolbar and the map, so it never covers the map. */}
    {showStyle && (
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-3 py-3 border-b border-slate-800 bg-slate-950/50">
        {/* Color swatches */}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Territory color">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Color</span>
          {PLAYER_COLORS.map((option) => (
            <button
              key={option.id}
              onClick={() => onColorChange(option.id)}
              aria-label={option.name}
              aria-pressed={colorId === option.id}
              title={option.name}
              className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-110
                ${colorId === option.id ? 'border-white scale-110' : 'border-transparent'}`}
              style={{ background: option.color, boxShadow: `0 0 10px ${option.color}88` }}
            />
          ))}
        </div>

        {/* Trail effects: click a locked one to buy it, an owned one to use it */}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Trail effect">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Trail</span>
          {TRAIL_EFFECTS.map((effect) => {
            const owned = effect.cost === 0 || ownedTrails.includes(effect.id)
            const isActive = trailEffect === effect.id
            const canAfford = tokens >= effect.cost
            return (
              <button
                key={effect.id}
                onClick={() => onTrailEffect(effect.id)}
                aria-pressed={isActive}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors
                  ${isActive
                    ? 'border-white bg-slate-700 text-white'
                    : owned
                      ? 'border-slate-600 text-slate-200 hover:bg-slate-800'
                      : 'border-slate-800 text-slate-400 hover:bg-slate-900'}`}
              >
                <span>{effect.emoji}</span>
                {effect.name}
                {!owned && (
                  <span className={`rounded-full px-1.5 ${canAfford ? 'bg-yellow-400 text-slate-900' : 'bg-slate-800 text-slate-400'}`}>
                    🔒 {effect.cost.toFixed(1)}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    )}

    {/* ── HUD pill: your total claimed area + active rivals nearby ──────── */}
    <div className="flex justify-end px-3 py-1.5 border-b border-slate-800">
      <div className="flex items-center gap-3 rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs font-semibold"
           role="status" aria-live="polite">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
          <span className="text-slate-400">Your turf</span>
          <span className="text-white">{formatArea(claimedArea, units)}</span>
        </span>
        <span className="h-3 w-px bg-slate-700" aria-hidden="true" />
        <span>
          👻 <span className="text-white">{rivalsNearby}</span>
          <span className="text-slate-400"> rival{rivalsNearby !== 1 ? 's' : ''} nearby</span>
        </span>
      </div>
    </div>
    </>
  )

  // The map card: a rounded panel that holds the toolbar, map and status bar
  const cardClass = 'rounded-2xl border border-slate-800 bg-slate-900/60 shadow-xl shadow-black/40 overflow-hidden'

  // ── Loading state: GPS not resolved yet ───────────────────────────────────
  if (!playerPos) {
    return (
      <section className={cardClass}>
        {toolbar}
        <div className="h-[340px] sm:h-[440px] flex items-center justify-center">
          <p className="text-slate-400 animate-pulse">📡 Finding your location…</p>
        </div>
      </section>
    )
  }

  const isClash = notice && (notice.kind === 'steal' || notice.kind === 'challenge')
  const playerShape = territoryToLatLngs(territory)

  // ── Main render ───────────────────────────────────────────────────────────
  return (
    <section className={cardClass}>
      {toolbar}

      {/* ── The map area ──────────────────────────────────────────────────
           A fixed pixel height is required: Leaflet reads the container's
           height when it mounts, and a percentage height can measure as 0. */}
      <div className="relative h-[340px] sm:h-[440px]">

        {/* Banner (top). It stays clear of the zoom buttons on the left. */}
        {notice && (
          <div className="pointer-events-none absolute top-3 inset-x-14 z-[1000] flex justify-center">
            <div
              key={notice.id}
              role="status"
              aria-live="polite"
              className={`max-w-md rounded-xl border px-4 py-2.5 text-center backdrop-blur
                          ${NOTICE_STYLES[notice.kind]} ${isClash || notice.kind === 'vehicle' ? 'notice-clash' : 'notice'}`}
            >
              <p className="text-sm font-bold leading-snug">
                {isClash && (
                  <span className={`clash-sfx mr-2 text-base ${CLASH_TEXT_COLOR[notice.kind]}`}>
                    ゴゴゴゴ
                  </span>
                )}
                {notice.title}
              </p>
              {notice.detail && <p className="mt-0.5 text-xs opacity-80">{notice.detail}</p>}
            </div>
          </div>
        )}

        {/* Frenzy alert (bottom-right, above the attribution line). It is kept
            narrow so it never reaches the D-pad on the left. */}
        {frenzyAlert && (
          <div
            key={frenzyAlert.id}
            role="status"
            aria-live="polite"
            className="notice pointer-events-none absolute bottom-7 right-3 z-[1000] max-w-[45%] rounded-xl
                       border border-yellow-300/70 bg-slate-950/90 px-3 py-1.5 text-right text-[11px] font-black
                       tracking-wide text-yellow-200 shadow-[0_0_18px_rgba(250,204,21,0.45)]"
          >
            {frenzyAlert.text}
          </div>
        )}

        {/* D-pad (Demo Mode only, bottom-left). It sits above the map, so
            pressing it never drags the map, and above the attribution line. */}
        {demoMode && (
          <div className="absolute bottom-7 left-3 z-[999] flex flex-col items-center gap-1">
            <div
              className="grid grid-cols-3 grid-rows-3 gap-1 p-1.5 rounded-2xl
                         bg-slate-950/80 border border-slate-700 shadow-lg backdrop-blur"
              style={{ touchAction: 'none' }}
            >
              {DPAD_BUTTONS.map(([dir, arrow, position]) => (
                <button
                  key={dir}
                  aria-label={`Move ${dir}`}
                  onPointerDown={(e) => {
                    e.preventDefault()
                    pressDirection(dir)
                  }}
                  onPointerUp={() => releaseDirection(dir)}
                  onPointerLeave={() => releaseDirection(dir)}
                  onPointerCancel={() => releaseDirection(dir)}
                  className={`${position} h-10 w-10 sm:h-11 sm:w-11 rounded-xl text-base font-bold select-none transition-colors
                    ${pressedDirs[dir]
                      ? 'bg-violet-500 text-white shadow-[0_0_12px_rgba(139,92,246,0.7)]'
                      : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
                >
                  {arrow}
                </button>
              ))}
              {/* The middle of the cross */}
              <div className="col-start-2 row-start-2 h-10 w-10 sm:h-11 sm:w-11 rounded-full bg-slate-900 border border-slate-700" />
            </div>
            {/* Keyboard hint, only on bigger screens (phones have no keyboard) */}
            <span className="hidden sm:block text-[11px] text-slate-300 bg-slate-950/80 px-2 py-0.5 rounded-full">
              W A S D / Arrow keys
            </span>
          </div>
        )}

        {/* ── Leaflet MapContainer ────────────────────────────────────────
             `center` and `zoom` are INITIAL values only. MapViewUpdater
             moves the view later without re-mounting the map.            */}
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

          <MapViewUpdater
            position={playerPos}
            glideSeconds={demoMode ? PLAYER_STEP_MS / 1000 : 0}
          />
          <ZoomGlideGuard />

          {/* The player's turf: one merged shape in the chosen color.
              With Fire Path, its border blazes orange instead. The `key`
              rebuilds the shape when the look changes (Leaflet only reads
              className when a shape is first created). */}
          {playerShape.length > 0 && (
            <Polygon
              key={`player-turf-${colorId}-${trailEffect}`}
              positions={playerShape}
              pathOptions={{
                color: trailEffect === 'fire' ? '#f97316' : color,
                fillColor: color,
                fillOpacity: 0.28,
                weight: trailEffect === 'fire' ? 3 : 2,
                className: trailEffect === 'fire' ? 'zone-fire' : `player-zone player-zone-${colorId}`,
              }}
            />
          )}

          {/* Fire Path: flames dancing along the territory border */}
          {trailEffect === 'fire' && samplePoints(borderPoints(playerShape), MAX_BORDER_FLAMES).map((point, i) => (
            <Marker key={`border-flame-${i}`} position={point} icon={FLAME_ICON} interactive={false} keyboard={false} />
          ))}

          {/* Phantom Rivals: ghostly glowing turf, their current run, and the
              runner. Eliminated rivals are hidden until they respawn. */}
          {bots.map((bot) => {
            if (bot.eliminatedUntil) return null
            const shape = territoryToLatLngs(bot.territory)
            return (
              <Fragment key={bot.id}>
                {shape.length > 0 && (
                  <Polygon
                    positions={shape}
                    pathOptions={{
                      color: bot.color,
                      fillColor: bot.color,
                      fillOpacity: 0.12,
                      weight: 2,
                      dashArray: '6 5',
                      className: `phantom-zone phantom-${bot.id}`,
                    }}
                  />
                )}
                {bot.trail.length > 1 && (
                  <Polyline
                    positions={bot.trail}
                    pathOptions={{ color: bot.color, weight: 2, opacity: 0.6, dashArray: '2 6' }}
                  />
                )}
                <Marker
                  position={bot.pos}
                  icon={bot.frenzyUntil && bot.frenzyUntil > Date.now() ? BOT_FRENZY_ICONS[bot.id] : BOT_ICONS[bot.id]}
                  interactive={false}
                  keyboard={false}
                />
              </Fragment>
            )
          })}

          {/* The player's active capture trail, drawn with the chosen effect.
              Each effect stacks a wide soft line under a thin bright one. */}
          {trail.length > 1 && trailEffect === 'standard' && (
            <Polyline positions={trail} pathOptions={{ color, weight: 4, dashArray: '8 5' }} />
          )}

          {/* Neon Pulse: a glowing double line */}
          {trail.length > 1 && trailEffect === 'neon' && (
            <>
              <Polyline key="neon-glow" positions={trail}
                        pathOptions={{ color, weight: 12, opacity: 0.3, className: 'trail-neon' }} />
              <Polyline key="neon-core" positions={trail}
                        pathOptions={{ color: '#f8fafc', weight: 2.5, opacity: 0.95 }} />
            </>
          )}

          {/* Fire Path: a blazing orange line with flames along the route */}
          {trail.length > 1 && trailEffect === 'fire' && (
            <>
              <Polyline key="fire-glow" positions={trail}
                        pathOptions={{ color: '#ef4444', weight: 12, opacity: 0.4, className: 'trail-fire' }} />
              <Polyline key="fire-core" positions={trail}
                        pathOptions={{ color: '#fde047', weight: 3, dashArray: '10 6', className: 'trail-fire' }} />
              {samplePoints(trail, MAX_TRAIL_FLAMES).map((point, i) => (
                <Marker key={`trail-flame-${i}`} position={point} icon={FLAME_ICON} interactive={false} keyboard={false} />
              ))}
            </>
          )}

          {/* Thunder Trail: a gold glow with a crackling white lightning arc */}
          {trail.length > 1 && trailEffect === 'thunder' && (
            <>
              <Polyline key="thunder-glow" positions={trail}
                        pathOptions={{ color: '#facc15', weight: 10, opacity: 0.35, className: 'trail-thunder' }} />
              <Polyline key="thunder-arc" positions={lightningPath(trail)}
                        pathOptions={{ color: '#ffffff', weight: 2, opacity: 0.95, className: 'trail-thunder' }} />
            </>
          )}

          {/* Player marker */}
          <Marker position={playerPos} icon={getPlayerIcon(color)} />

          {/* Floating "ゴゴゴゴ" clash effects (they can't be clicked) */}
          {sfxList.map((sfx) => (
            <Marker
              key={`sfx-${sfx.id}`}
              position={sfx.position}
              icon={SFX_ICONS[sfx.kind]}
              interactive={false}
              keyboard={false}
            />
          ))}
        </MapContainer>
      </div>

      {/* ── Status bar under the map: trail, estimate, running speed ──────── */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5 border-t border-slate-800">
        <div className="min-w-0 text-xs sm:text-sm">
          {trail.length >= 2 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-slate-300">
                📏 Trail <span className="font-bold text-white">{formatDistance(trailMeters, units)}</span>
              </span>
              <span className="font-bold text-yellow-300">≈ +{estimate.toFixed(1)} Tokens</span>
              {crossedBots.length > 0 && (
                <span className="font-bold text-violet-300">
                  ⚔️ Crossing {crossedBots.join(' & ')}'s turf ×{STEAL_MULTIPLIER}
                </span>
              )}
              <span className="text-slate-500">
                {territory
                  ? 'Step back onto your turf (or cross your trail) to claim'
                  : 'Loop back across your trail to claim'}
              </span>
            </div>
          ) : (
            <span className="text-slate-400">
              {atHome
                ? `🏠 Safe inside your turf. ${demoMode ? 'Steer' : 'Walk'} outside to start a capture trail.`
                : territory
                  ? 'Head out, then step back onto your turf to claim everything you circle.'
                  : demoMode
                    ? 'Steer with the D-pad or W A S D and close a loop to claim your first turf.'
                    : 'Walk or run a loop. When your trail meets itself, your first turf is claimed.'}
            </span>
          )}
        </div>

        {/* Real GPS Mode: live speed, Running Bonus, or the anti-cheat warning */}
        {!demoMode && (vehicleActive || currentSpeed !== null) && (
          <span
            className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold whitespace-nowrap
              ${vehicleActive
                ? 'border-rose-500 bg-rose-950 text-rose-200'
                : isRunning
                  ? 'border-yellow-400/60 bg-yellow-400/10 text-yellow-200 shadow-[0_0_12px_rgba(250,204,21,0.35)]'
                  : 'border-slate-700 bg-slate-900 text-slate-300'}`}
          >
            {vehicleActive
              ? '🚨 Vehicle speed · tokens paused'
              : isRunning
                ? `🏃 Running Bonus Active! ${formatSpeed(currentSpeed, units)} · ${liveBonus}x`
                : `🚶 ${formatSpeed(currentSpeed, units)}`}
          </span>
        )}
      </div>
    </section>
  )
}

export default GameMap
