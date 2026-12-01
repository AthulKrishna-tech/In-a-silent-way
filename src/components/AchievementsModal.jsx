// AchievementsModal.jsx — the 🏆 Achievements window.
//
// Shows all 14 achievements with progress bars. Progress always comes from
// the saved Real profile; in Demo Mode a notice explains that nothing counts.

import { ACHIEVEMENTS } from '../game/achievements'
import { formatDistance } from '../game/units'

// Props:
//   profile  — the Real profile (its stats, unlocks and earned achievements)
//   demoMode — true while the Demo Sandbox is active
//   units    — 'metric' or 'imperial' (for distance achievements)
//   onClose()
function AchievementsModal({ profile, demoMode, units, onClose }) {
  const earnedCount = profile.achievements.length

  // "450 / 1,000" or "0.45 km / 1.00 km" for distance achievements
  function progressText(achievement, value) {
    const shown = Math.min(value, achievement.target)
    if (achievement.isDistance) {
      return `${formatDistance(shown, units)} / ${formatDistance(achievement.target, units)}`
    }
    return `${shown} / ${achievement.target}`
  }

  return (
    <div className="fixed inset-0 z-[3000] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
         role="dialog" aria-modal="true" aria-label="Achievements">
      <div className="relative flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-yellow-400/50
                      bg-slate-900 shadow-[0_0_40px_rgba(250,204,21,0.2)]">

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-xl font-bold">🏆 Achievements</h2>
            <p className="text-xs text-slate-400">
              {earnedCount} of {ACHIEVEMENTS.length} earned · bonus Music Tokens are paid automatically
            </p>
          </div>
          <button onClick={onClose} aria-label="Close achievements"
                  className="text-xl text-slate-400 hover:text-white">
            ✕
          </button>
        </div>

        {demoMode && (
          <p className="mx-5 mt-4 rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-sm text-violet-200">
            🎮 Demo Mode is on: achievements are paused. Only Real GPS Mode earns progress and bonus tokens.
          </p>
        )}

        {/* The list (scrolls on small screens) */}
        <ul className="grid gap-2 overflow-y-auto p-5 sm:grid-cols-2">
          {ACHIEVEMENTS.map((achievement) => {
            let value = 0
            try {
              value = achievement.value(profile)
            } catch {
              value = 0 // a damaged save never breaks the window
            }
            const isEarned = profile.achievements.includes(achievement.id)
            const percent = Math.min(100, Math.round((value / achievement.target) * 100))

            return (
              <li
                key={achievement.id}
                className={`rounded-xl border p-3 ${isEarned
                  ? 'border-yellow-400/60 bg-yellow-400/10'
                  : 'border-slate-800 bg-slate-950'}`}
              >
                <div className="flex items-start gap-3">
                  <span className={`text-2xl ${isEarned ? '' : 'grayscale opacity-60'}`}>{achievement.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-slate-100">{achievement.title}</p>
                      <span className={`shrink-0 text-xs font-bold ${isEarned ? 'text-yellow-300' : 'text-slate-400'}`}>
                        {isEarned ? '✓ ' : ''}+{achievement.reward.toFixed(1)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{achievement.description}</p>

                    {/* Progress bar */}
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${isEarned ? 'bg-yellow-400' : 'bg-violet-500'}`}
                        style={{ width: `${isEarned ? 100 : percent}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {isEarned ? 'Earned!' : progressText(achievement, value)}
                    </p>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

export default AchievementsModal
