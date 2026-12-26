'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'
import type { MatchConfig } from '@/lib/manorBall/engine/constants'
import { OXFORD_SLUG, loadFixtures, loadTeams } from '@/lib/manorBall/data'
import { evaluateFixtures } from '@/lib/manorBall/fixtures'
import { buildMatchSides } from '@/lib/manorBall/formations'
import { loadMuted, loadResults, loadScheme, saveScheme, type ControlScheme } from '@/lib/manorBall/storage'
import type { Fixture, Lineup, MatchSetup, StoredResult } from '@/lib/manorBall/types'
import LandingScreen from './LandingScreen'
import MatchScreen from './MatchScreen'
import PreMatchScreen from './PreMatchScreen'

const TEAMS = loadTeams()
const FIXTURES = loadFixtures(TEAMS)

// The real-world clock, refreshed every 30 seconds. `null` on the server so
// nothing time-dependent is rendered until the client has hydrated.
let clock = 0
function subscribeClock(cb: () => void) {
  clock = Date.now()
  const id = setInterval(() => {
    clock = Date.now()
    cb()
  }, 30_000)
  return () => clearInterval(id)
}
const getClock = () => {
  if (!clock) clock = Date.now()
  return clock
}
const getServerClock = () => null

type Screen =
  | { kind: 'landing' }
  | { kind: 'prematch'; fixture: Fixture }
  | { kind: 'match'; fixture: Fixture; setup: MatchSetup; config: MatchConfig; key: number }

function Game({ now }: { now: number }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'landing' })
  const [scheme, setScheme] = useState<ControlScheme>(() => loadScheme())
  const [results, setResults] = useState<Record<string, StoredResult>>(() => loadResults())
  const [muted] = useState(() => loadMuted())
  const board = useMemo(() => evaluateFixtures(FIXTURES, now), [now])

  const backToLanding = () => {
    setResults(loadResults())
    setScreen({ kind: 'landing' })
  }

  if (screen.kind === 'prematch') {
    const { fixture } = screen
    const oursIsHome = fixture.home === OXFORD_SLUG
    const ours = TEAMS[OXFORD_SLUG]
    const theirs = TEAMS[oursIsHome ? fixture.away : fixture.home]
    return (
      <PreMatchScreen
        fixture={fixture}
        ours={ours}
        theirs={theirs}
        oursIsHome={oursIsHome}
        onBack={backToLanding}
        onKickOff={(lineup: Lineup, config: MatchConfig) => {
          const sides = buildMatchSides(
            TEAMS[fixture.home],
            TEAMS[fixture.away],
            oursIsHome ? { lineup } : undefined,
            oursIsHome ? undefined : { lineup },
          )
          setScreen({
            kind: 'match',
            fixture,
            config,
            setup: { ...sides, controlledSide: oursIsHome ? 0 : 1 },
            key: Date.now(),
          })
        }}
      />
    )
  }

  if (screen.kind === 'match') {
    return (
      <MatchScreen
        key={screen.key}
        fixture={screen.fixture}
        setup={screen.setup}
        config={screen.config}
        scheme={scheme}
        initialMuted={muted}
        onExit={backToLanding}
      />
    )
  }

  return (
    <LandingScreen
      board={board}
      fixtures={FIXTURES}
      teams={TEAMS}
      results={results}
      scheme={scheme}
      onScheme={(s) => {
        setScheme(s)
        saveScheme(s)
      }}
      onPlay={(fixture) => setScreen({ kind: 'prematch', fixture })}
    />
  )
}

export default function ManorBallApp() {
  const now = useSyncExternalStore(subscribeClock, getClock, getServerClock)
  if (now === null) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10">
        <h1 className="text-yellow-400" style={{ fontSize: 'clamp(3.5rem, 12vw, 8rem)' }}>Manor Ball</h1>
        <p className="text-gray-300">Loading the fixture list...</p>
      </div>
    )
  }
  return <Game now={now} />
}
