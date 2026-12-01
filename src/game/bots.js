// bots.js — the 8 AI "Phantom Rival" runners.
//
// How a bot works:
//   - It has a "home" spot and runs laps around it, visiting random
//     waypoints. Every tick (1 s) it moves and drops a trail point.
//   - SPEED follows the player: 0.9x the player's current speed normally,
//     1.3x in Frenzy Mode. A standing player gives a gentle patrol speed.
//   - BANKING: once its open trail gets long (or the player gets close to
//     it), the bot heads straight for the nearest edge of its own turf and
//     claims the "pie slice" between its home and the trail it ran.
//   - Each bot has a BEHAVIOR (see BEHAVIORS below) that changes how it moves.
//   - FRENZY: every tick a bot has a 5% chance (50% for 5 seconds after the
//     player steals from it) to go into Frenzy Mode for a few seconds.
//   - If the player takes (almost) all of its territory, it is eliminated
//     for a while (15 s, or 2.5 s for Scary), then respawns near the player.
//
// All functions here are "pure": they take a bot and return a NEW bot
// object instead of changing the old one. React needs this to notice changes.

import { bearingBetween, metersBetween, movePoint, nearestPointOnPath, pointAlongPath } from './geo'
import {
  centerOf,
  containsPoint,
  mergeTerritory,
  nearestBoundaryPoint,
  shapesTouch,
  subtractTerritory,
  territoryArea,
} from './territory'

// ─── Settings ───────────────────────────────────────────────────────────────
export const BOT_TICK_MS = 1000     // how often bots move
export const RESPAWN_MS = 15000     // how long an eliminated bot normally stays away
export const MIN_TERRITORY_SQ_METERS = 50 // less turf than this = eliminated

// Speed: a share of the player's current speed (meters per second)
export const NORMAL_SPEED_RATIO = 0.9
export const FRENZY_SPEED_RATIO = 1.3
export const PATROL_SPEED_MPS = 3     // used when the player is standing still
const MOVING_SPEED_MPS = 0.5          // slower than this counts as standing still

// Where bots live: always 150–600 m from the player, and a bot that ends up
// more than 950 m away is moved back near the player
export const SPAWN_MIN_METERS = 150
export const SPAWN_MAX_METERS = 600
export const RECYCLE_METERS = 950

// Frenzy Mode
export const FRENZY_CHANCE = 0.05          // 5% chance per tick
export const BOOSTED_FRENZY_CHANCE = 0.5   // 50% per tick right after being robbed
export const FRENZY_BOOST_MS = 5000        // how long the boosted chance lasts
export const FRENZY_MS = 6000              // how long a frenzy lasts

const CLAIM_EVERY_TICKS = 8         // claim a slice at least this often
const LAP_WAYPOINTS = 6             // corners in each lap
const RAID_RANGE_METERS = 600       // only raid turf this close to home
const THREAT_METERS = 50            // player this close to a bot's open trail → bank now
const STANDARD_SPAWN_RADIUS = [35, 90] // starting territory radius (meters)

// ─── The 8 behavior profiles ────────────────────────────────────────────────
//   minRadius / maxRadius — how far from home its laps go (meters)
//   homeMove   — how far home can shift after each lap
//   leash      — home stays this close to where the bot spawned
//   raidChance — chance a lap aims straight at someone's turf
//   bankMeters — open trail this long → head home and claim it
export const BEHAVIORS = {
  // Heads for the player's turf (or another rival's) to steal it
  stealer: { label: 'Stealer', minRadius: 60, maxRadius: 120, homeMove: 60, leash: 300, raidChance: 0.8, bankMeters: 300 },
  // Runs away when the player gets close, banking its trail first
  evasive: { label: 'Evasive', minRadius: 60, maxRadius: 110, homeMove: 60, leash: 250, raidChance: 0.1, bankMeters: 180, fleeMeters: 130 },
  // Hunts the middle of the player's open trail to cut it
  cutter: { label: 'Cutter', minRadius: 60, maxRadius: 110, homeMove: 60, leash: 300, raidChance: 0.3, bankMeters: 250, huntMeters: 350 },
  // Tight, overlapping loops that build a dense stronghold
  fortress: { label: 'Fortress', minRadius: 30, maxRadius: 55, homeMove: 15, leash: 100, raidChance: 0.05, bankMeters: 120 },
  // Wide sweeping loops that claim big chunks of open ground
  expander: { label: 'Expander', minRadius: 100, maxRadius: 190, homeMove: 100, leash: 450, raidChance: 0.2, bankMeters: 500 },
  // Straight lunges right through the middle of someone else's turf
  piercer: { label: 'Piercer', minRadius: 70, maxRadius: 130, homeMove: 70, leash: 350, raidChance: 0.9, bankMeters: 350, pierce: true },
  // Comes back almost instantly and makes sharp, erratic turns near the player
  swarm: { label: 'Swarm', minRadius: 50, maxRadius: 100, homeMove: 60, leash: 300, raidChance: 0.5, bankMeters: 220, ambushMeters: 220, respawnMs: 2500 },
  // A giant turf boss with a huge starting base
  colossus: { label: 'Colossus', minRadius: 120, maxRadius: 200, homeMove: 40, leash: 250, raidChance: 0.1, bankMeters: 600, spawnRadius: [120, 160] },
}

// The "Phantom Rivals": name, spectral color and behavior
export const BOT_TYPES = [
  { id: 'mandom', name: 'Mandom', color: '#f43f5e', behavior: 'stealer' },  // crimson
  { id: 'sugar',  name: 'Sugar',  color: '#f59e0b', behavior: 'evasive' },  // amber
  { id: 'wired',  name: 'Wired',  color: '#22d3ee', behavior: 'cutter' },   // cyan
  { id: 'tomb',   name: 'Tomb',   color: '#4ade80', behavior: 'fortress' }, // ectoplasm green
  { id: 'kraft',  name: 'Kraft',  color: '#f472b6', behavior: 'expander' }, // phantom pink
  { id: 'tusk',   name: 'Tusk',   color: '#e2e8f0', behavior: 'piercer' },  // bone white
  { id: 'scary',  name: 'Scary',  color: '#a3e635', behavior: 'swarm' },    // acid lime
  { id: 'big',    name: 'B.I.G',  color: '#60a5fa', behavior: 'colossus' }, // titan blue
]

function randomBetween(min, max) {
  return min + Math.random() * (max - min)
}

// Total length of a path in meters
function pathMeters(path) {
  let total = 0
  for (let i = 1; i < path.length; i++) total += metersBetween(path[i - 1], path[i])
  return total
}

// ─── Plan one lap ───────────────────────────────────────────────────────────
// Returns the waypoints to visit, going once around home and ending back at
// `start` so the lap closes into a loop. A `raid` ({ target, beyond }) swaps
// the middle waypoint for the target (plus a point past it, for lunges).
function planLap(home, start, profile, raid = null) {
  const startAngle = bearingBetween(home, start)
  const waypoints = []
  for (let i = 1; i < LAP_WAYPOINTS; i++) {
    const angle = startAngle + (360 / LAP_WAYPOINTS) * i + randomBetween(-15, 15)
    waypoints.push(movePoint(home, randomBetween(profile.minRadius, profile.maxRadius), angle))
  }
  if (raid) {
    const middle = Math.floor(waypoints.length / 2)
    waypoints.splice(middle, 1, ...(raid.beyond ? [raid.target, raid.beyond] : [raid.target]))
  }
  waypoints.push(start) // finish where we started
  return waypoints
}

// ─── Pick a new home on open ground ─────────────────────────────────────────
// Tries 8 nearby spots and scores each one: further from the other rivals is
// better (they spread out), and the player's turf counts as taken ground.
function findOpenGround(bot, profile, world) {
  const candidates = [bot.home]
  for (let i = 0; i < 8; i++) {
    const spot = movePoint(bot.home, profile.homeMove, i * 45 + randomBetween(-10, 10))
    if (metersBetween(spot, bot.spawnHome) <= profile.leash) candidates.push(spot)
  }

  function score(spot) {
    const nearestRival = world.otherHomes.length > 0
      ? Math.min(...world.otherHomes.map((home) => metersBetween(spot, home)))
      : 500
    const onPlayerTurf = containsPoint(world.playerTerritory, spot) ? 200 : 0
    return Math.min(nearestRival, 500) - onPlayerTurf + randomBetween(0, 60)
  }

  return candidates.reduce((best, spot) => (score(spot) > score(best) ? spot : best))
}

// ─── Maybe raid someone's turf on the next lap ──────────────────────────────
// Returns { target, beyond? } or null.
//   Piercer: lunge through the middle of the nearest turf (player or rival)
//            and out the far side.
//   Others:  aim one waypoint at the player's turf; Stealers with no player
//            turf in range go after another rival's home instead.
function pickRaid(bot, profile, home, world) {
  if (Math.random() > profile.raidChance) return null

  if (profile.pierce) {
    const centers = [world.playerTerritory, ...world.otherTerritories]
      .map(centerOf)
      .filter((center) => center && metersBetween(home, center) <= RAID_RANGE_METERS)
    if (centers.length === 0) return null
    const target = centers.reduce((a, b) => (metersBetween(home, a) <= metersBetween(home, b) ? a : b))
    return { target, beyond: movePoint(target, 60, bearingBetween(home, target)) }
  }

  const playerTarget = centerOf(world.playerTerritory)
  if (playerTarget && metersBetween(home, playerTarget) <= RAID_RANGE_METERS) return { target: playerTarget }
  if (bot.behavior === 'stealer' && world.otherHomes.length > 0) {
    return { target: world.otherHomes[Math.floor(Math.random() * world.otherHomes.length)] }
  }
  return null
}

// ─── Claim the pie slice between home and the trail just run ────────────────
function claimSlice(bot) {
  const slice = [bot.home, ...bot.trail]
  return {
    ...bot,
    territory: mergeTerritory(bot.territory, slice),
    lastClaim: slice,     // GameMap checks this against other turf
    claims: bot.claims + 1,
    trail: [bot.pos],
    ticksSinceClaim: 0,
    banking: false,
  }
}

// ─── Build one bot `distance` meters from `center` ──────────────────────────
// It starts with a roughly round base of a random size: 35–90 m radius, or
// 120–160 m for the Colossus.
function buildBot(type, center, bearing, distance) {
  const profile = BEHAVIORS[type.behavior]
  const home = movePoint(center, distance, bearing)
  const [minRadius, maxRadius] = profile.spawnRadius || STANDARD_SPAWN_RADIUS
  const radius = randomBetween(minRadius, maxRadius)

  // A slightly bumpy 10-corner ring, so bases don't look machine-made.
  // (Corners sit a little outside the radius, because a 10-corner shape
  // covers less area than a true circle of the same radius.)
  const ring = []
  for (let i = 0; i < 10; i++) ring.push(movePoint(home, radius * randomBetween(1.0, 1.1), i * 36))
  const start = ring[0]

  return {
    ...type,
    respawnMs: profile.respawnMs || RESPAWN_MS,
    home,
    spawnHome: home,       // the leash point for wandering
    pos: start,
    waypoints: planLap(home, start, profile),
    waypointIndex: 0,      // which waypoint it is running toward
    trail: [start],        // the run since its last claim
    territory: mergeTerritory(null, ring),
    lastClaim: null,       // the most recent slice it claimed
    claims: 0,             // how many slices it has claimed
    ticksSinceClaim: 0,
    banking: false,        // true while heading home to claim its trail
    eliminatedUntil: null, // a time (ms) while eliminated, otherwise null
    frenzyUntil: null,     // a time (ms) while in Frenzy Mode
    frenzyBoostUntil: null, // a time (ms) while the 50% frenzy chance applies
  }
}

// ─── Would a bot start on (or overlap) the player's turf? ───────────────────
function startsOnPlayerTurf(bot, playerTerritory) {
  if (!playerTerritory) return false
  return containsPoint(playerTerritory, bot.home) ||
    containsPoint(playerTerritory, bot.pos) ||
    shapesTouch(bot.territory, playerTerritory)
}

// ─── Create one bot near `center`, never on the player's turf ───────────────
// It starts 150–600 m away. If it lands on the player's territory, it's
// pushed 150–300 m further out and tried again. As a last resort, any
// overlap is cut away, so a bot can never start inside the player's turf
// (where it couldn't be captured).
const MAX_SPAWN_ATTEMPTS = 20 // up to ~6 km outward, enough for any territory

export function createBot(type, center, bearing, playerTerritory = null) {
  let distance = randomBetween(SPAWN_MIN_METERS, SPAWN_MAX_METERS)
  let bot = buildBot(type, center, bearing, distance)
  for (let attempt = 0; attempt < MAX_SPAWN_ATTEMPTS && startsOnPlayerTurf(bot, playerTerritory); attempt++) {
    distance += randomBetween(150, 300)
    bot = buildBot(type, center, bearing, distance)
  }
  if (startsOnPlayerTurf(bot, playerTerritory)) {
    const outside = subtractTerritory(bot.territory, playerTerritory)
    bot = { ...bot, territory: territoryArea(outside) >= MIN_TERRITORY_SQ_METERS ? outside : null }
  }
  return bot
}

// ─── Create all the bots, spread evenly around the player ───────────────────
export function createBots(center, playerTerritory = null) {
  const slice = 360 / BOT_TYPES.length
  return BOT_TYPES.map((type, i) =>
    createBot(type, center, i * slice + randomBetween(-15, 15), playerTerritory)
  )
}

// ─── Bring a bot back near the player ───────────────────────────────────────
// Used after an elimination, and to recycle a bot left far behind. With a
// `heading` (the direction the player is moving), it appears up ahead.
export function respawnBot(bot, center, playerTerritory = null, heading = null) {
  const type = BOT_TYPES.find((t) => t.id === bot.id)
  const bearing = heading === null ? randomBetween(0, 360) : heading + randomBetween(-60, 60)
  return createBot(type, center, bearing, playerTerritory)
}

// ─── Move a bot one tick ────────────────────────────────────────────────────
// world = {
//   now              — the current time (ms)
//   otherHomes       — [[lat, lng], ...] of the other active rivals
//   otherTerritories — the other active rivals' turf
//   playerTerritory  — the player's turf (Feature or null)
//   playerPos        — the player's position [lat, lng]
//   playerTrail      — the player's unclosed trail ([lat, lng] points)
//   playerSpeed      — the player's current speed in meters per second
// }
export function stepBot(bot, world) {
  if (bot.eliminatedUntil) return bot // eliminated bots wait to respawn
  const profile = BEHAVIORS[bot.behavior]

  // ── Frenzy Mode: maybe start one (5%, or 50% right after being robbed) ──
  let frenzyUntil = bot.frenzyUntil && bot.frenzyUntil > world.now ? bot.frenzyUntil : null
  if (!frenzyUntil) {
    const chance = bot.frenzyBoostUntil && bot.frenzyBoostUntil > world.now
      ? BOOSTED_FRENZY_CHANCE
      : FRENZY_CHANCE
    if (Math.random() < chance) frenzyUntil = world.now + FRENZY_MS
  }

  // ── Speed: 0.9x the player (1.3x in a frenzy), or a patrol pace ──
  const baseSpeed = world.playerSpeed > MOVING_SPEED_MPS ? world.playerSpeed : PATROL_SPEED_MPS
  const ratio = frenzyUntil ? FRENZY_SPEED_RATIO : NORMAL_SPEED_RATIO
  const stepMeters = baseSpeed * ratio * (BOT_TICK_MS / 1000)

  const playerDistance = world.playerPos ? metersBetween(bot.pos, world.playerPos) : Infinity

  // ── Should it head home and bank its trail? (long trail, or player close) ──
  const nearTrail = world.playerPos && bot.trail.length >= 2
    ? nearestPointOnPath(world.playerPos, bot.trail)
    : null
  const threatened = Boolean(nearTrail && nearTrail.distance < THREAT_METERS)
  let banking = Boolean(bot.territory) && bot.trail.length >= 3 &&
    (bot.banking || threatened || pathMeters(bot.trail) >= profile.bankMeters)

  let working = bot
  let pos
  let waypointIndex = bot.waypointIndex
  let arrivedHome = false
  const target = bot.waypoints[bot.waypointIndex]

  // Moves toward the current waypoint (landing on it when close enough).
  // `wobble` adds random degrees, for erratic turns.
  function towardWaypoint(wobble = 0) {
    if (metersBetween(bot.pos, target) <= stepMeters) {
      waypointIndex += 1
      return target
    }
    return movePoint(bot.pos, stepMeters, bearingBetween(bot.pos, target) + wobble)
  }

  const cutterTarget = bot.behavior === 'cutter' && world.playerTrail.length >= 2
    ? pointAlongPath(world.playerTrail, 0.5)
    : null

  if (profile.fleeMeters && playerDistance < profile.fleeMeters) {
    // Evasive: bank the trail right away, then run directly away
    if (bot.trail.length >= 3) working = claimSlice(bot)
    banking = false
    const away = bearingBetween(world.playerPos, bot.pos) + randomBetween(-20, 20)
    pos = movePoint(bot.pos, stepMeters, away)
  } else if (banking) {
    // Head for the nearest edge of its own turf to claim the trail
    const edge = nearestBoundaryPoint(bot.territory, bot.pos)
    if (!edge || containsPoint(bot.territory, bot.pos)) {
      pos = towardWaypoint()
      arrivedHome = true
    } else if (edge.distance <= stepMeters) {
      pos = edge.point
      arrivedHome = true
    } else {
      pos = movePoint(bot.pos, stepMeters, bearingBetween(bot.pos, edge.point))
    }
  } else if (cutterTarget && metersBetween(bot.pos, cutterTarget) < profile.huntMeters) {
    // Cutter: charge the middle of the player's open trail. A full step in
    // that direction carries it right across the line, cutting it.
    pos = movePoint(bot.pos, stepMeters, bearingBetween(bot.pos, cutterTarget))
  } else if (profile.ambushMeters && playerDistance < profile.ambushMeters) {
    // Swarm: sharp, erratic ambush turns near the player
    pos = towardWaypoint(randomBetween(-60, 60))
  } else {
    pos = towardWaypoint()
  }

  let next = {
    ...working,
    pos,
    waypointIndex,
    trail: [...working.trail, pos],
    ticksSinceClaim: working.ticksSinceClaim + 1,
    frenzyUntil,
    banking,
  }

  const lapDone = waypointIndex >= bot.waypoints.length

  // Claim when it banks at home, at the end of a lap, or at least every
  // 8 ticks (so slow players still see rivals grow)
  if (next.trail.length >= 3 && (arrivedHome || lapDone || next.ticksSinceClaim >= CLAIM_EVERY_TICKS)) {
    next = claimSlice(next)
  }

  // Lap finished: move home toward open ground and plan the next lap
  if (lapDone) {
    const home = findOpenGround(next, profile, world)
    next = {
      ...next,
      home,
      waypoints: planLap(home, pos, profile, pickRaid(next, profile, home, world)),
      waypointIndex: 0,
    }
  }

  return next
}
