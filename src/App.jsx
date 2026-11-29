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

import { Component, useEffect, useState } from 'react'
import GameMap from './components/GameMap'
import BeatboxStudio, { STARTER_IDS } from './components/BeatboxStudio'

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
        <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center p-8">
          <h1 className="text-2xl font-bold text-red-400 mb-4">⚠️ Something went wrong</h1>
          <pre className="bg-gray-900 text-red-300 text-sm p-4 rounded-xl max-w-2xl w-full overflow-auto whitespace-pre-wrap">
            {this.state.errorMessage}
          </pre>
          <button
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            className="mt-6 px-6 py-2 bg-purple-600 hover:bg-purple-500 rounded-full text-sm font-semibold"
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
const KEY_TERRITORIES = 'realTerritories'
const KEY_UNLOCKED = 'realUnlockedIds'
const KEY_TUTORIAL_SEEN = 'hasSeenTutorial'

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

// Load the saved Real profile (or a brand-new one on the first visit)
function loadRealProfile() {
  const tokens = readStorage(KEY_TOKENS, REAL_START_TOKENS)
  const territories = readStorage(KEY_TERRITORIES, [])
  const unlocked = readStorage(KEY_UNLOCKED, STARTER_IDS)

  return {
    tokens: typeof tokens === 'number' && Number.isFinite(tokens) ? tokens : REAL_START_TOKENS,
    territories: Array.isArray(territories) ? territories : [],
    // The starter beats are always unlocked, even if the save is damaged
    unlockedIds: Array.from(new Set([...STARTER_IDS, ...(Array.isArray(unlocked) ? unlocked : [])])),
  }
}

// A fresh Demo sandbox: 15.0 tokens, no territories, only starter beats
function createDemoProfile() {
  return { tokens: DEMO_START_TOKENS, territories: [], unlockedIds: [...STARTER_IDS] }
}

// ─── TutorialModal ────────────────────────────────────────────────────────
const TUTORIAL_STEPS = [
  {
    icon: '🗺️',
    title: 'Walk to claim turf',
    body: 'Walk a loop in the real world and your path is drawn in purple. Press "Claim Loop" to turn it into your territory. Red Ghost Rival zones are enemy turf: if your loop overlaps one, you steal it and earn 2.5× tokens.',
  },
  {
    icon: '🖱️',
    title: 'On a laptop? Use Demo Mode',
    body: 'Press "Judge Demo Mode" and click the map to pretend you are walking (max 250 m per click). Demo is a sandbox with 15.0 tokens. It resets when you turn Demo Mode off, and your real progress is never touched.',
  },
  {
    icon: '🎧',
    title: 'Build your beat',
    body: 'Tokens buy new characters in the Beatbox Studio. Click a locked character to unlock it, then click it again to turn its loop on or off. All loops stay in sync at 120 BPM. Use "Stop All" to clear the stage.',
  },
]

function TutorialModal({ onClose }) {
  const [step, setStep] = useState(0)
  const current = TUTORIAL_STEPS[step]
  const isLast = step === TUTORIAL_STEPS.length - 1

  return (
    // The dark backdrop. z-[3000] keeps it above Leaflet's layers.
    <div className="fixed inset-0 z-[3000] flex items-center justify-center bg-black bg-opacity-70 p-4"
         role="dialog" aria-modal="true" aria-label="How to Play">
      <div className="relative w-full max-w-md rounded-2xl border border-purple-500 bg-gray-900 p-6 shadow-2xl">

        {/* Close (X) button */}
        <button
          onClick={onClose}
          aria-label="Close tutorial"
          className="absolute top-3 right-4 text-gray-400 hover:text-white text-xl"
        >
          ✕
        </button>

        <p className="text-xs uppercase tracking-widest text-purple-300 mb-2">
          How to Play · Step {step + 1} of {TUTORIAL_STEPS.length}
        </p>

        <div className="text-5xl mb-3">{current.icon}</div>
        <h2 className="text-xl font-bold mb-2">{current.title}</h2>
        <p className="text-sm text-gray-300 leading-relaxed min-h-[7rem]">{current.body}</p>

        {/* Progress dots */}
        <div className="flex justify-center gap-2 my-4">
          {TUTORIAL_STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-2 w-2 rounded-full ${i === step ? 'bg-purple-400' : 'bg-gray-600'}`}
            />
          ))}
        </div>

        {/* Back / Skip / Next buttons */}
        <div className="flex items-center justify-between">
          {step > 0 ? (
            <button
              onClick={() => setStep(step - 1)}
              className="px-4 py-2 rounded-full text-sm text-gray-300 hover:text-white"
            >
              ← Back
            </button>
          ) : (
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-full text-sm text-gray-400 hover:text-white"
            >
              Skip
            </button>
          )}

          <button
            onClick={isLast ? onClose : () => setStep(step + 1)}
            className="px-5 py-2 rounded-full text-sm font-bold bg-purple-600 hover:bg-purple-500"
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
    writeStorage(KEY_TERRITORIES, realProfile.territories)
    writeStorage(KEY_UNLOCKED, realProfile.unlockedIds)
  }, [realProfile])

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

  // ── The map says the player claimed a loop ────────────────────────────────
  function handleClaim(zone, reward) {
    updateProfile((p) => ({
      ...p,
      tokens: round1(p.tokens + reward),
      territories: [...p.territories, zone],
    }))
  }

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

  // ── Tutorial open / close ─────────────────────────────────────────────────
  function closeTutorial() {
    writeStorage(KEY_TUTORIAL_SEEN, true) // don't show it again automatically
    setShowTutorial(false)
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-gray-950 text-white flex flex-col">

        {/* ── TOP BAR ── */}
        <header className="flex justify-between items-center px-6 py-4 border-b border-gray-800">

          <h1 className="text-2xl font-bold tracking-widest uppercase text-white">
            In a Silent Way
          </h1>

          <div className="flex items-center gap-3">
            {/* Reopen the tutorial any time */}
            <button
              onClick={() => setShowTutorial(true)}
              className="px-3 py-2 rounded-full text-sm font-semibold border border-gray-600
                         text-gray-200 hover:bg-gray-800"
            >
              ? Tutorial
            </button>

            {/* Token counter for the active profile, always 1 decimal place */}
            <div className="bg-gray-800 px-4 py-2 rounded-full text-yellow-400 font-semibold text-sm">
              🎵 Music Tokens: {profile.tokens.toFixed(1)}
            </div>
          </div>

        </header>

        {/* ── Demo Sandbox banner ── */}
        {demoMode && (
          <div className="bg-yellow-400 text-gray-900 text-center text-sm font-bold px-4 py-2">
            Demo Sandbox Active — Progress resets when Demo Mode is turned OFF
          </div>
        )}

        {/* ── MAIN CONTENT ── */}
        <main className="flex-1 flex flex-col gap-4 p-6">

          <GameMap
            demoMode={demoMode}
            onToggleDemo={handleToggleDemo}
            territories={profile.territories}
            onClaim={handleClaim}
          />

          {/* The `key` changes with the mode, so switching modes gives a brand-new
              studio. The old one unmounts, which stops and disposes its audio. */}
          <BeatboxStudio
            key={demoMode ? 'demo' : 'real'}
            tokens={profile.tokens}
            unlockedIds={profile.unlockedIds}
            onUnlock={handleUnlock}
          />

        </main>

        {showTutorial && <TutorialModal onClose={closeTutorial} />}

      </div>
    </ErrorBoundary>
  )
}

export default App
