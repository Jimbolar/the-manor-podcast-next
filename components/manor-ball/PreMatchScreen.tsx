'use client'

import { useMemo, useState } from 'react'
import { DEFAULT_MATCH_CONFIG, type MatchConfig } from '@/lib/manorBall/engine/constants'
import {
  adjustRatings,
  buildLineup,
  changeFormation,
  computeRatings,
  defaultSide,
  playerIndex,
  swapPlayers,
  validateLineup,
} from '@/lib/manorBall/formations'
import { selectMatchKits } from '@/lib/manorBall/kits'
import type { Fixture, FormationName, Lineup, TeamData, UnitRatings } from '@/lib/manorBall/types'
import TacticsBoard, { type BoardPlayer } from './TacticsBoard'
import { ArcadeButton, Panel, StatBar, formatKickoff, kitBarColour } from './ui'

interface Props {
  fixture: Fixture
  ours: TeamData
  theirs: TeamData
  oursIsHome: boolean
  onBack: () => void
  onKickOff: (lineup: Lineup, config: MatchConfig) => void
}

const SUB_OPTIONS = [3, 5, 7]

export default function PreMatchScreen({ fixture, ours, theirs, oursIsHome, onBack, onKickOff }: Props) {
  const players = useMemo(() => playerIndex(ours), [ours])
  const [lineup, setLineup] = useState<Lineup>(() => buildLineup(ours))
  const [maxSubs, setMaxSubs] = useState(DEFAULT_MATCH_CONFIG.maxSubs)

  const error = validateLineup(lineup, players)
  const toBoard = (id: string): BoardPlayer => {
    const p = players[id]
    return { id: p.id, name: p.name, number: p.number, position: p.position, stats: p.stats }
  }

  const kits = useMemo(
    () => (oursIsHome ? selectMatchKits(ours.kits, theirs.kits) : selectMatchKits(theirs.kits, ours.kits)),
    [ours, theirs, oursIsHome],
  )
  const kit = oursIsHome ? kits.home : kits.away
  const gk = oursIsHome ? kits.homeGk : kits.awayGk
  const theirKit = oursIsHome ? kits.away : kits.home
  const ourBar = kitBarColour(kit)
  const theirBar = kitBarColour(theirKit)

  const ratings = useMemo<UnitRatings>(() => {
    if (error) return ours.ratings
    const base = defaultSide(ours, kit, gk)
    return adjustRatings(
      ours.ratings,
      computeRatings(lineup.formation, lineup.slotIds.map((id) => players[id])),
      computeRatings(base.formation, base.lineup),
    )
  }, [lineup, players, ours, kit, gk, error])

  const rows: Array<[string, number, number]> = [
    ['Attack', ratings.attack, theirs.ratings.attack],
    ['Midfield', ratings.midfield, theirs.ratings.midfield],
    ['Defence', ratings.defence, theirs.ratings.defence],
    ['Overall', ratings.overall, theirs.ratings.overall],
  ]

  const homeName = oursIsHome ? ours.name : theirs.name
  const awayName = oursIsHome ? theirs.name : ours.name

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <p className="mb-1 text-xs font-bold uppercase tracking-[0.3em] text-yellow-400">Pre-match</p>
      <h1 className="mb-1 leading-none text-yellow-400" style={{ fontSize: 'clamp(2.5rem, 7vw, 4.5rem)' }}>
        {homeName} vs {awayName}
      </h1>
      <p className="mb-6 text-gray-300">
        {fixture.competition}, {formatKickoff(fixture.kickoff)} at {fixture.venue}
      </p>

      <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel className="p-4">
          <TacticsBoard
            mode="pre"
            formation={lineup.formation}
            slots={lineup.slotIds.map(toBoard)}
            bench={lineup.benchIds.map(toBoard)}
            kit={kit}
            gkColour={gk}
            message={error}
            onFormation={(name: FormationName) => setLineup((l) => changeFormation(l, name, players))}
            onSwap={(a, b) => setLineup((l) => swapPlayers(l, a, b))}
            onReset={() => setLineup(buildLineup(ours))}
          />
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel className="p-4">
            <h2 className="mb-3 text-2xl text-yellow-400">Team ratings</h2>
            <p className="mb-2 flex justify-between text-xs font-bold uppercase tracking-widest text-gray-300">
              <span>{ours.shortName}</span>
              <span>{theirs.shortName}</span>
            </p>
            <div className="flex flex-col gap-3">
              {rows.map(([label, a, b]) => (
                <div key={label} className="grid grid-cols-2 gap-3">
                  <StatBar label={label} value={a / 10} colour={ourBar} />
                  <StatBar label={label} value={b / 10} colour={theirBar} />
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-gray-400">
              Ratings nudge how the AI plays. They never decide a result.
            </p>
          </Panel>

          <Panel className="p-4">
            <label className="flex items-center justify-between gap-3 text-sm uppercase tracking-widest text-white">
              Substitutions allowed
              <select
                value={maxSubs}
                onChange={(e) => setMaxSubs(Number(e.target.value))}
                className="min-h-11 appearance-none border-2 border-yellow-400 bg-black bg-[length:0.75rem] bg-[right_0.75rem_center] bg-no-repeat py-1 pl-3 pr-9 text-yellow-400 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white"
                style={{
                  backgroundImage:
                    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%23facc15' stroke-width='2'/%3E%3C/svg%3E\")",
                }}
              >
                {SUB_OPTIONS.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
          </Panel>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <ArcadeButton variant="ghost" onClick={onBack}>Back</ArcadeButton>
        <ArcadeButton disabled={error !== null} onClick={() => onKickOff(lineup, { ...DEFAULT_MATCH_CONFIG, maxSubs })}>
          Continue to kick-off
        </ArcadeButton>
        {error && <span className="text-sm text-red-300" role="alert">{error}</span>}
      </div>
    </div>
  )
}
