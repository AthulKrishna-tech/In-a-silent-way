// App.jsx — the main screen for "In a Silent Way"
//
// Contains:
//   - ErrorBoundary : shows readable error text instead of a blank page.
//   - TutorialModal : the 3-step "How to Play" popup.
//   - App           : the layout, plus TWO separate player profiles:
//
//       Real profile  (Demo Mode OFF) — saved in localStorage, so refreshing
//                      or reopening the site keeps your progress.
//       Demo sandbox  (Demo Mode ON)  — temporary. It starts fresh every time
//                      and is thrown away when Demo Mode turns OFF.

import { Component, useEffect, useRef, useState } from 'react'
import GameMap from './components/GameMap'
import BeatboxStudio from './components/BeatboxStudio'
import AchievementsModal from './components/AchievementsModal'
import { DEFAULT_THEME_ID, THEMES } from './music/themes'
import { ALL_UNLOCK_KEYS, PAID_SLOT_IDS, unlockKey } from './music/pads'
import { cleanTerritory, isTerritory, mergeTerritory } from './game/territory'
import { DEFAULT_UNITS, UNIT_OPTIONS } from './game/units'
import {
  DEFAULT_COLOR_ID,
  DEFAULT_TRAIL_ID,
  PAID_TRAIL_IDS,
  PLAYER_COLORS,
  TRAIL_EFFECTS,
} from './game/style'
import { ACHIEVEMENTS, emptyStats, findNewAchievements } from './game/achievements'

// The player color as a hex value, e.g. '#8b5cf6'
function colorHex(colorId) {
  return (PLAYER_COLORS.find((c) => c.id === colorId) || PLAYER_COLORS[0]).color
}

// ─── ErrorBoundary ────────────────────────────────────────────────────────
// React requires Error Boundaries to be CLASS components.
// If any child throws while rendering, we show the message instead of a
// blank black page.
class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error.message || String(error) }
  }

  componentDidCatch(error, info) {
    console.error('App crashed:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen app-bg text-white flex flex-col items-center justify-center p-8">
          <h1 className="text-2xl font-bold text-rose-400 mb-4">⚠️ Something went wrong</h1>
          <pre className="bg-slate-900 text-rose-300 text-sm p-4 rounded-xl max-w-2xl w-full overflow-auto whitespace-pre-wrap">
            {this.state.errorMessage}
          </pre>
          <button
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            className="mt-6 px-6 py-2 bg-violet-600 hover:bg-violet-500 rounded-full text-sm font-semibold"
          >
            Try Again
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

// ─── Profile settings ─────────────────────────────────────────────────────
const REAL_START_TOKENS = 10.0   // new real players start with 10.0 tokens
const DEMO_START_TOKENS = 15.0   // the demo sandbox always starts with 15.0

// Keys used to save the Real profile in the browser's localStorage
const KEY_TOKENS = 'realTokens'
const KEY_TERRITORY = 'realTerritory'       // one merged territory shape
const KEY_OLD_TERRITORIES = 'realTerritories' // older saves: a list of loops
const KEY_UNLOCKED = 'realUnlockedIds'
const KEY_TRAILS = 'realTrailEffects'       // trail effects bought
const KEY_SELECTED_TRAIL = 'realSelectedTrail'
const KEY_STATS = 'realStats'               // totals that achievements count
const KEY_ACHIEVEMENTS = 'realAchievements' // achievement ids already earned
const KEY_TUTORIAL_SEEN = 'hasSeenTutorial'
const KEY_UNITS = 'distanceUnits'           // the player's unit choice
const KEY_COLOR = 'playerColor'             // the player's territory color

// Round to 1 decimal place so we never show values like 12.499999
function round1(n) {
  return Math.round(n * 10) / 10
}

// Read a JSON value from localStorage. Returns `fallback` if it is missing,
// broken, or localStorage is blocked (e.g. private browsing).
function readStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked: the game still works, it just won't be saved.
  }
}

// Load the saved territory. Older saves stored a list of separate loops;
// those are merged into one shape the first time they load.
function loadTerritory() {
  const saved = readStorage(KEY_TERRITORY, null)
  // Cleaning removes tiny "sliver" rings an older save may contain, which
  // could otherwise freeze the geometry math on the next claim
  if (isTerritory(saved)) return cleanTerritory(saved)

  const oldLoops = readStorage(KEY_OLD_TERRITORIES, [])
  if (!Array.isArray(oldLoops)) return null
  return oldLoops.reduce((territory, loop) => mergeTerritory(territory, loop), null)
}

// Load the saved unlocks. They are "themeId:padId" keys (e.g. "jazz:bass").
// Older saves stored plain pad ids that counted for every theme; those are
// converted so the player keeps everything they had bought.
function loadUnlocks() {
  const saved = readStorage(KEY_UNLOCKED, [])
  if (!Array.isArray(saved)) return []

  const keys = new Set()
  saved.forEach((id) => {
    if (typeof id !== 'string') return
    if (id.includes(':')) keys.add(id)
    else if (PAID_SLOT_IDS.includes(id)) THEMES.forEach((theme) => keys.add(unlockKey(theme.id, id)))
    // (old starter ids are skipped: free pads are always unlocked)
  })
  return Array.from(keys)
}

// Load the saved Real profile (or a brand-new one on the first visit)
function loadRealProfile() {
  const tokens = readStorage(KEY_TOKENS, REAL_START_TOKENS)

  // Only keep values that make sense, in case the save was edited or damaged
  const trails = readStorage(KEY_TRAILS, [])
  const trailEffects = Array.isArray(trails) ? trails.filter((id) => PAID_TRAIL_IDS.includes(id)) : []
  const selected = readStorage(KEY_SELECTED_TRAIL, DEFAULT_TRAIL_ID)
  const savedStats = readStorage(KEY_STATS, null)
  const stats = { ...emptyStats() }
  Object.keys(stats).forEach((key) => {
    if (savedStats && Number.isFinite(savedStats[key])) stats[key] = savedStats[key]
  })
  const achievements = readStorage(KEY_ACHIEVEMENTS, [])

  return {
    tokens: typeof tokens === 'number' && Number.isFinite(tokens) ? tokens : REAL_START_TOKENS,
    territory: loadTerritory(),
    unlockedIds: loadUnlocks(), // the free starter pads don't need saving
    trailEffects,
    selectedTrail: trailEffects.includes(selected) ? selected : DEFAULT_TRAIL_ID,
    stats,
    achievements: Array.isArray(achievements) ? achievements.filter((id) => typeof id === 'string') : [],
  }
}

// A fresh Demo sandbox: 15.0 tokens, no territory, only the free pads and
// the standard trail. Demo stats and achievements are never used or saved.
function createDemoProfile() {
  return {
    tokens: DEMO_START_TOKENS,
    territory: null,
    unlockedIds: [],
    trailEffects: [],
    selectedTrail: DEFAULT_TRAIL_ID,
    stats: emptyStats(),
    achievements: [],
  }
}

// ─── TutorialModal ────────────────────────────────────────────────────────
const TUTORIAL_STEPS = [
  {
    icon: '🎮',
    title: 'Demo Mode vs. Real GPS Mode',
    body: 'Real GPS Mode uses your phone\'s location. Walk or run outside, and your territory, Music Tokens and unlocked beats are saved permanently on this device. Demo Mode is a practice sandbox for laptops: steer with the on-screen D-pad or the W A S D / arrow keys, and pick a pace: Jog (1x), Run (1.5x bonus) or Sprint (2.0x bonus). Stress Test (3.5x) is a Demo-only testing speed that would be illegal in Real GPS Mode. It starts with 15.0 tokens and resets when you turn it off, so your real progress is never touched.',
  },
  {
    icon: '🔁',
    title: 'Leave Your Turf, Come Back, Claim It',
    body: 'Inside your own territory you are safe and no trail is drawn. Step outside and a dotted trail starts right at your border. Walk around and step back onto your own turf: everything your trail encloses is claimed automatically. Your very first loop (or any time you cross your own trail) is claimed when the trail meets itself. Longer trails earn more Music Tokens.',
  },
  {
    icon: '👻',
    title: 'Phantom Rivals',
    body: 'Eight Phantom Rivals stay within a few hundred meters of you and move at 90% of your speed. Each has a style: Stealer, Evasive, Cutter, Fortress, Expander, Piercer, Swarm (Scary comes back after just 2.5 seconds) and Colossus (B.I.G starts with a huge base). Claim over their turf to steal it for a 2.5x bonus; take all of it and that rival vanishes for 15 seconds. Watch out: a rival crossing your unclosed trail cuts it, and Frenzy Mode makes a rival 130% as fast as you.',
  },
  {
    icon: '🏃',
    title: 'Running Bonus & Anti-Cheat',
    body: 'In Real GPS Mode, running pays more. Light running (8+ km/h / 5 mph) earns 1.5x tokens, and fast running (15+ km/h / 9.3 mph) earns up to 2.0x. Moving faster than a person can sprint (over 45 km/h / 28 mph) counts as a vehicle: the loop is voided and your trail is cleared until you slow down.',
  },
  {
    icon: '🎧',
    title: 'Units & Beatbox Studio',
    body: 'Switch between Metric (m, km, km/h) and US Imperial (yd, mi, mph) in the header; rewards stay the same. Each of the 5 music themes has 12 pads: 2 free starters, 6 standard pads (5 to 85 tokens), Master (150), Grand Encore (300) and two Mythic pads (750 and 1,500). Unlocks are per theme, and Preview (5s) lets you hear any locked pad before you buy it.',
  },
  {
    icon: '🏆',
    title: 'Style & Achievements',
    body: 'Press 🎨 Style above the map to pick your territory color and buy trail effects: Neon Pulse (250), Fire Path (1,000) and Thunder Trail (2,000). 18 achievements award bonus Music Tokens for claiming, stealing, distance (up to 100 km) and collecting everything. Achievements only count in Real GPS Mode; Demo Mode never earns them.',
  },
]

function TutorialModal({ onClose }) {
  const [step, setStep] = useState(0)
  const current = TUTORIAL_STEPS[step]
  const isLast = step === TUTORIAL_STEPS.length - 1

  return (
    // The dark backdrop. z-[3000] keeps it above Leaflet's layers.
    <div className="fixed inset-0 z-[3000] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
         role="dialog" aria-modal="true" aria-label="How to Play">
      <div className="relative w-full max-w-md rounded-2xl border border-violet-500/60 bg-slate-900 p-6
                      shadow-[0_0_40px_rgba(139,92,246,0.35)]">

        {/* Close (X) button */}
        <button
          onClick={onClose}
          aria-label="Close tutorial"
          className="absolute top-3 right-4 text-slate-400 hover:text-white text-xl"
        >
          ✕
        </button>

        <p className="text-xs uppercase tracking-widest text-violet-300 mb-2">
          How to Play · Step {step + 1} of {TUTORIAL_STEPS.length}
        </p>

        <div className="text-5xl mb-3">{current.icon}</div>
        <h2 className="text-xl font-bold mb-2">{current.title}</h2>
        <p className="text-sm text-slate-300 leading-relaxed min-h-[7rem]">{current.body}</p>

        {/* Progress dots */}
        <div className="flex justify-center gap-2 my-4">
          {TUTORIAL_STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-2 w-2 rounded-full ${i === step ? 'bg-violet-400' : 'bg-slate-600'}`}
            />
          ))}
        </div>

        {/* Back / Skip / Next buttons */}
        <div className="flex items-center justify-between">
          {step > 0 ? (
            <button
              onClick={() => setStep(step - 1)}
              className="px-4 py-2 rounded-full text-sm text-slate-300 hover:text-white"
            >
              ← Back
            </button>
          ) : (
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-full text-sm text-slate-400 hover:text-white"
            >
              Skip
            </button>
          )}

          <button
            onClick={isLast ? onClose : () => setStep(step + 1)}
            className="px-5 py-2 rounded-full text-sm font-bold bg-violet-600 hover:bg-violet-500"
          >
            {isLast ? "Let's play!" : 'Next →'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── App ──────────────────────────────────────────────────────────────────
function App() {
  // true = Demo Sandbox, false = Real GPS Mode
  const [demoMode, setDemoMode] = useState(false)

  // The two profiles. Each one is { tokens, territories, unlockedIds }.
  const [realProfile, setRealProfile] = useState(loadRealProfile)
  const [demoProfile, setDemoProfile] = useState(createDemoProfile)

  // The selected music theme. It lives here (not in the studio) so it stays
  // the same when the studio is rebuilt on a Demo Mode switch.
  const [themeId, setThemeId] = useState(DEFAULT_THEME_ID)

  // Distance and speed units, saved so they stay the same next visit
  const [units, setUnits] = useState(() => {
    const saved = readStorage(KEY_UNITS, DEFAULT_UNITS)
    return UNIT_OPTIONS.some((option) => option.id === saved) ? saved : DEFAULT_UNITS
  })

  function handleUnitsChange(newUnits) {
    setUnits(newUnits)
    writeStorage(KEY_UNITS, newUnits)
  }

  // ── Keep the keyboard free for steering ───────────────────────────────────
  // After any button is clicked with the mouse or a finger, take focus off it,
  // so W A S D / arrow keys always go to the game instead of the button.
  // (Keyboard users pressing Enter or Space keep their focus where it is.)
  useEffect(() => {
    function blurClickedButton(e) {
      if (e.detail === 0) return // 0 = the "click" came from the keyboard
      const button = e.target instanceof Element ? e.target.closest('button') : null
      if (button) button.blur()
    }
    window.addEventListener('click', blurClickedButton)
    return () => window.removeEventListener('click', blurClickedButton)
  }, [])

  // The player's territory and trail color, saved on this device
  const [colorId, setColorId] = useState(() => {
    const saved = readStorage(KEY_COLOR, DEFAULT_COLOR_ID)
    return PLAYER_COLORS.some((c) => c.id === saved) ? saved : DEFAULT_COLOR_ID
  })

  // The pop-up message at the bottom of the screen ({ id, title, detail } or null)
  const [toast, setToast] = useState(null)
  const toastTimerRef = useRef(null)

  // Is the Achievements window open?
  const [showAchievements, setShowAchievements] = useState(false)

  // Map → music: is the player outside drawing a capture trail? (the studio
  // adds tension), and a counter that goes up on every claim (the studio
  // plays a soft chime each time it changes)
  const [isDrawingTrail, setIsDrawingTrail] = useState(false)
  const [claimBurstId, setClaimBurstId] = useState(0)

  // The tutorial opens on a first visit, and when "? Tutorial" is pressed.
  const [showTutorial, setShowTutorial] = useState(
    () => readStorage(KEY_TUTORIAL_SEEN, false) !== true
  )

  // Whichever profile is active right now
  const profile = demoMode ? demoProfile : realProfile

  // ── Save the Real profile whenever it changes ─────────────────────────────
  // Only the Real profile is saved. The demo sandbox is never written to disk.
  useEffect(() => {
    writeStorage(KEY_TOKENS, realProfile.tokens)
    writeStorage(KEY_TERRITORY, realProfile.territory)
    writeStorage(KEY_UNLOCKED, realProfile.unlockedIds)
    writeStorage(KEY_TRAILS, realProfile.trailEffects)
    writeStorage(KEY_SELECTED_TRAIL, realProfile.selectedTrail)
    writeStorage(KEY_STATS, realProfile.stats)
    writeStorage(KEY_ACHIEVEMENTS, realProfile.achievements)
  }, [realProfile])

  // ── Achievements (Real Mode ONLY) ─────────────────────────────────────────
  // Whenever the Real profile changes, check for newly completed achievements
  // and pay out their bonus tokens. The Demo sandbox is never checked, and
  // nothing in Demo Mode changes the Real profile, so demo play can't earn them.
  useEffect(() => {
    if (demoMode) return
    const earned = findNewAchievements(realProfile)
    if (earned.length === 0) return

    const bonus = earned.reduce((sum, a) => sum + a.reward, 0)
    setRealProfile((p) => ({
      ...p,
      tokens: round1(p.tokens + bonus),
      achievements: [...p.achievements, ...earned.map((a) => a.id)],
    }))
    showToast(
      `🏆 ${earned.map((a) => a.title).join(', ')}`,
      `Achievement${earned.length > 1 ? 's' : ''} unlocked! +${bonus.toFixed(1)} bonus Tokens`
    )
  }, [realProfile, demoMode])

  // ── Update whichever profile is active ────────────────────────────────────
  function updateProfile(change) {
    if (demoMode) setDemoProfile(change)
    else setRealProfile(change)
  }

  // ── Demo Mode ON / OFF ────────────────────────────────────────────────────
  function handleToggleDemo() {
    // ON : start a brand-new sandbox.
    // OFF: throw the sandbox away and restore the saved Real profile.
    // (The studio is remounted for each mode, which also stops all audio.)
    setDemoProfile(createDemoProfile())
    if (demoMode) setRealProfile(loadRealProfile())
    setDemoMode(!demoMode)
  }

  // ── The map says the player claimed new turf ──────────────────────────────
  // GameMap works out the player's whole new territory shape (it knows the
  // trail and the boundary), so App just stores it and adds the tokens.
  // info = { distanceMeters, stole, eliminated } for achievement stats,
  // which only count in Real Mode.
  function handleClaim(newTerritory, reward, info) {
    setClaimBurstId((id) => id + 1) // the Beatbox Studio plays a soft chime
    if (demoMode) {
      setDemoProfile((p) => ({ ...p, tokens: round1(p.tokens + reward), territory: newTerritory }))
      return
    }
    setRealProfile((p) => ({
      ...p,
      tokens: round1(p.tokens + reward),
      territory: newTerritory,
      stats: {
        claims: p.stats.claims + 1,
        steals: p.stats.steals + (info.stole ? 1 : 0),
        eliminations: p.stats.eliminations + info.eliminated,
        distanceMeters: p.stats.distanceMeters + info.distanceMeters,
      },
    }))
  }

  // ── A player with no turf gets the standard starting base ─────────────────
  // (No tokens and no achievement progress: everyone starts with one.)
  function handleSetBase(baseTerritory) {
    updateProfile((p) => (p.territory ? p : { ...p, territory: baseTerritory }))
  }

  // ── Trail effects: buy one, or switch to one you own ──────────────────────
  function handleTrailEffect(effectId) {
    const effect = TRAIL_EFFECTS.find((t) => t.id === effectId)
    if (!effect) return
    const owned = effect.cost === 0 || profile.trailEffects.includes(effectId)

    if (owned) {
      updateProfile((p) => ({ ...p, selectedTrail: effectId }))
      return
    }
    if (profile.tokens < effect.cost) {
      showToast(
        `🔒 ${effect.name} costs ${effect.cost.toFixed(1)} tokens`,
        `You need ${(effect.cost - profile.tokens).toFixed(1)} more.`
      )
      return
    }
    updateProfile((p) => ({
      ...p,
      tokens: round1(p.tokens - effect.cost),
      trailEffects: [...p.trailEffects, effectId],
      selectedTrail: effectId,
    }))
    showToast(`${effect.emoji} ${effect.name} unlocked!`, 'Your trail now uses it.')
  }

  // ── Territory color (a display preference, saved on this device) ──────────
  function handleColorChange(colorId) {
    setColorId(colorId)
    writeStorage(KEY_COLOR, colorId)
  }

  // ── A small message that pops up at the bottom of the screen ──────────────
  function showToast(title, detail = '') {
    clearTimeout(toastTimerRef.current)
    setToast({ id: Date.now(), title, detail })
    toastTimerRef.current = setTimeout(() => setToast(null), 4500)
  }
  useEffect(() => () => clearTimeout(toastTimerRef.current), [])

  // ── The studio asks to unlock a character ─────────────────────────────────
  // Returns true if the player could afford it.
  function handleUnlock(id, cost) {
    if (profile.tokens < cost || profile.unlockedIds.includes(id)) return false
    updateProfile((p) => ({
      ...p,
      tokens: round1(p.tokens - cost),
      unlockedIds: [...p.unlockedIds, id],
    }))
    return true
  }

  // ── Demo Mode only: unlock every pad and trail effect for free ────────────
  // This only touches the Demo Sandbox, never the saved Real profile, and it
  // is all thrown away when Demo Mode turns off.
  function handleUnlockAll() {
    setDemoProfile((p) => ({
      ...p,
      unlockedIds: [...ALL_UNLOCK_KEYS],
      trailEffects: [...PAID_TRAIL_IDS],
    }))
  }

  // ── Tutorial open / close ─────────────────────────────────────────────────
  function closeTutorial() {
    writeStorage(KEY_TUTORIAL_SEEN, true) // don't show it again automatically
    setShowTutorial(false)
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen app-bg text-white flex flex-col">

        {/* ── TOP BAR ── */}
        {/* On phones the title and the buttons wrap onto two rows */}
        <header className="flex flex-wrap justify-between items-center gap-3 px-4 sm:px-6 py-3 sm:py-4
                           border-b border-slate-800/80 bg-slate-950/60 backdrop-blur">

          <div>
            <h1 className="text-lg sm:text-2xl font-bold tracking-widest uppercase text-white
                           drop-shadow-[0_0_12px_rgba(139,92,246,0.6)]">
              In a Silent Way
            </h1>
            <p className="text-[11px] sm:text-xs tracking-wider text-slate-400">
              👻 Phantom turf wars after dark
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* Reopen the tutorial any time */}
            <button
              onClick={() => setShowTutorial(true)}
              className="px-3 py-2 rounded-full text-sm font-semibold border border-slate-700
                         text-slate-200 hover:bg-slate-800 transition-colors"
            >
              ? Tutorial
            </button>

            {/* Achievements: earned count out of 14 (Real Mode progress) */}
            <button
              onClick={() => setShowAchievements(true)}
              className="px-3 py-2 rounded-full text-sm font-semibold border border-slate-700
                         text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              🏆 {realProfile.achievements.length}/{ACHIEVEMENTS.length}
            </button>

            {/* Distance & speed units (only changes what is displayed) */}
            <div className="flex rounded-full border border-slate-700 bg-slate-900 p-0.5"
                 role="group" aria-label="Distance and speed units">
              {UNIT_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  onClick={(e) => {
                    handleUnitsChange(option.id)
                    e.currentTarget.blur() // give the keyboard back to the game
                  }}
                  aria-pressed={units === option.id}
                  className={`px-3 py-1.5 rounded-full text-sm font-semibold transition-colors
                    ${units === option.id ? 'bg-violet-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            {/* Token counter for the active profile, always 1 decimal place */}
            <div className="px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap
                            bg-slate-900 border border-slate-700 text-yellow-300">
              🎵 <span className="hidden sm:inline">Music Tokens: </span>{profile.tokens.toFixed(1)}
            </div>
          </div>

        </header>

        {/* ── Demo Sandbox banner ── */}
        {demoMode && (
          <div className="bg-violet-500/15 border-b border-violet-500/30 text-violet-200
                          text-center text-xs sm:text-sm font-semibold px-4 py-2">
            Demo Sandbox Active — Progress resets when Demo Mode is turned OFF
          </div>
        )}

        {/* ── MAIN CONTENT ── */}
        <main className="flex-1 flex flex-col gap-4 sm:gap-6 p-3 sm:p-6 w-full max-w-6xl mx-auto">

          <GameMap
            demoMode={demoMode}
            onToggleDemo={handleToggleDemo}
            territory={profile.territory}
            units={units}
            onClaim={handleClaim}
            color={colorHex(colorId)}
            colorId={colorId}
            onColorChange={handleColorChange}
            trailEffect={profile.selectedTrail}
            ownedTrails={profile.trailEffects}
            onTrailEffect={handleTrailEffect}
            tokens={profile.tokens}
            onSetBase={handleSetBase}
            onDrawingChange={setIsDrawingTrail}
          />

          {/* The `key` changes with the mode, so switching modes gives a brand-new
              studio. The old one unmounts, which stops and disposes its audio. */}
          <BeatboxStudio
            key={demoMode ? 'demo' : 'real'}
            tokens={profile.tokens}
            unlockedIds={profile.unlockedIds}
            onUnlock={handleUnlock}
            onUnlockAll={demoMode ? handleUnlockAll : undefined}
            themeId={themeId}
            onThemeChange={setThemeId}
            accentColor={colorHex(colorId)}
            tension={isDrawingTrail}
            claimBurstId={claimBurstId}
          />

        </main>

        {showTutorial && <TutorialModal onClose={closeTutorial} />}

        {showAchievements && (
          <AchievementsModal
            profile={realProfile}
            demoMode={demoMode}
            units={units}
            onClose={() => setShowAchievements(false)}
          />
        )}

        {/* Pop-up message (achievements, purchases). It sits above everything
            at the bottom of the screen and can't be clicked. */}
        {toast && (
          <div className="pointer-events-none fixed inset-x-3 bottom-4 z-[2500] flex justify-center">
            <div
              key={toast.id}
              role="status"
              aria-live="polite"
              className="notice max-w-md rounded-xl border border-yellow-400/60 bg-slate-950/95 px-4 py-3
                         text-center shadow-[0_0_24px_rgba(250,204,21,0.35)] backdrop-blur"
            >
              <p className="text-sm font-bold text-yellow-200">{toast.title}</p>
              {toast.detail && <p className="mt-0.5 text-xs text-slate-300">{toast.detail}</p>}
            </div>
          </div>
        )}

      </div>
    </ErrorBoundary>
  )
}

export default App
