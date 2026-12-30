'use client'

import type { FixtureBoard } from '@/lib/manorBall/fixtures'
import type { ControlScheme } from '@/lib/manorBall/storage'
import type { Fixture, StoredResult, TeamsBySlug } from '@/lib/manorBall/types'
import { ArcadeButton, Panel, formatKickoff, formatMs } from './ui'

interface Props {
  board: FixtureBoard
  fixtures: Fixture[]
  teams: TeamsBySlug
  results: Record<string, StoredResult>
  scheme: ControlScheme
  onScheme: (s: ControlScheme) => void
  onPlay: (fixture: Fixture) => void
}

const SCHEMES: Array<{ id: ControlScheme; label: string; keys: string }> = [
  { id: 'arrows', label: 'Arrows + A / S / D', keys: 'Arrow keys move. A pass, S shoot, D tackle.' },
  { id: 'wasd', label: 'WASD + J / K / L', keys: 'WASD (or arrows) move. J pass, K shoot, L tackle.' },
]

const name = (teams: TeamsBySlug, slug: string) => teams[slug]?.name ?? slug

export default function LandingScreen({ board, fixtures, teams, results, scheme, onScheme, onPlay }: Props) {
  const { current, next } = board
  const title = (f: Fixture) => `${name(teams, f.home)} vs ${name(teams, f.away)}`

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <section className="mb-10">
        <div className="mb-8 text-center">
          <p className="mb-2 text-sm font-bold uppercase tracking-[0.4em] text-yellow-400">Oxford United arcade football</p>
          <h1 className="leading-none text-yellow-400" style={{ fontSize: 'clamp(3.5rem, 8vw, 6rem)' }}>
            Manor Ball
          </h1>
        </div>

        <div className="grid items-stretch gap-8 lg:grid-cols-2 lg:gap-12">
          {current ? (
            <Panel className="flex flex-col justify-center p-5">
              <p className="mb-1 text-xs font-bold uppercase tracking-[0.3em] text-yellow-400">Next match</p>
              <h2 className="mb-2 text-4xl leading-none text-white sm:text-5xl">{title(current)}</h2>
              <p className="mb-1 text-sm text-gray-200">
                {current.competition}
                {current.matchweek ? `, matchweek ${current.matchweek}` : ''}
              </p>
              <p className="mb-1 text-sm text-gray-200">{formatKickoff(current.kickoff)} at {current.venue}</p>
              {results[current.id] && (
                <p className="mb-1 text-sm text-yellow-300">
                  Last played: {results[current.id].homeName} {results[current.id].homeGoals}-{results[current.id].awayGoals} {results[current.id].awayName}
                </p>
              )}
              <div className="mt-5">
                <ArcadeButton onClick={() => onPlay(current)}>Play match</ArcadeButton>
              </div>
            </Panel>
          ) : (
            <Panel className="flex flex-col justify-center p-5">
              <h2 className="mb-2 text-4xl leading-none text-white">Season complete</h2>
              <p className="text-sm text-gray-200">There are no more fixtures to play. Check back when the next set of fixtures is added.</p>
            </Panel>
          )}

          <video
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            poster="/images/manor-ball/manor-ball-preview.jpeg"
            aria-label="Gameplay footage of Manor Ball, the Oxford United arcade football game"
            className="aspect-square h-auto w-full border-2 border-white/10 object-cover lg:h-full"
          >
            <source src="/images/manor-ball/gameplay-loop.webm" type="video/webm" />
            <source src="/images/manor-ball/gameplay-loop.mp4" type="video/mp4" />
          </video>
        </div>
      </section>

      <section className="mb-10 grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-2 text-3xl text-yellow-400">How it works</h2>
          <p className="mb-3 text-gray-300">
            Manor Ball follows Oxford&apos;s real fixture list. You always play as Oxford United against the next real opponent.
            Only one match is playable at a time, and the one after it unlocks when the real match is over.
          </p>
          <p className="text-gray-300">
            Two minutes a half, a pitch bigger than your screen, and a ball that never quite does what it is told.
            Tap, hold to charge, release. Attempt a slide tackle at your own risk.
          </p>
        </div>

        <fieldset>
          <legend className="mb-2 font-heading text-3xl text-yellow-400">Controls</legend>
          <div className="mb-3 flex flex-col gap-2">
            {SCHEMES.map((s) => (
              <label
                key={s.id}
                className={`flex min-h-11 cursor-pointer items-start gap-3 border-2 p-2 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white ${
                  scheme === s.id ? 'border-yellow-400 bg-[#002147]' : 'border-white/20 bg-black/30'
                }`}
              >
                <input
                  type="radio"
                  name="scheme"
                  className="mt-1 accent-yellow-400"
                  checked={scheme === s.id}
                  onChange={() => onScheme(s.id)}
                />
                <span>
                  <span className="block font-bold uppercase tracking-wider text-white">{s.label}</span>
                  <span className="block text-sm text-gray-300">{s.keys}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="text-sm text-gray-300">
            Shift sprints. Space switches player. P or Esc pauses. Hold pass or shoot to charge, release to kick.
            On a touch screen a joystick and buttons appear in the match.
          </p>
        </fieldset>
      </section>

      <Panel className="mb-10 p-5">
        <p className="mb-1 text-xs font-bold uppercase tracking-[0.3em] text-gray-300">Up next</p>
        {current && next ? (
          <>
            <h2 className="mb-2 text-4xl leading-none text-gray-100 sm:text-5xl">{title(next)}</h2>
            <p className="mb-1 text-sm text-gray-200">{formatKickoff(next.kickoff)} at {next.venue}</p>
            <p className="mt-3 border-2 border-dashed border-yellow-400/60 bg-black/30 p-3 text-sm text-yellow-200">
              <strong className="uppercase tracking-widest">Locked. </strong>
              Unlocks after {title(current)} has concluded in real life
              {board.unlockAtMs ? ` (expected ${formatMs(board.unlockAtMs)}).` : '.'}
            </p>
          </>
        ) : (
          <p className="text-sm text-gray-200">{current ? 'That is the last fixture on the list.' : 'Nothing is locked.'}</p>
        )}
      </Panel>

      <section>
        <h2 className="mb-3 text-3xl text-yellow-400">Season fixtures</h2>
        <ol className="divide-y divide-white/10 border-2 border-white/10">
          {fixtures.map((f) => {
            const status = board.statuses[f.id]
            const r = results[f.id]
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
                <span className="w-24 shrink-0 text-gray-400">{formatKickoff(f.kickoff).split(',')[0]}</span>
                <span className="min-w-0 flex-1 font-bold text-white">{title(f)}</span>
                {r && (
                  <span className="tabular-nums text-yellow-300">
                    {r.homeGoals}-{r.awayGoals}
                  </span>
                )}
                <span
                  className={`w-24 text-right text-xs font-bold uppercase tracking-widest ${
                    status === 'playable' ? 'text-green-400' : status === 'locked' ? 'text-gray-500' : status === 'postponed' ? 'text-orange-400' : 'text-gray-400'
                  }`}
                >
                  {status === 'playable' ? 'Playable' : status === 'locked' ? 'Locked' : status === 'postponed' ? 'Postponed' : 'Concluded'}
                </span>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
