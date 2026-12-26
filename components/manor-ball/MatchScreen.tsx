'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { GameAudio } from '@/lib/manorBall/engine/audio'
import { VIEW_H, VIEW_W, type MatchConfig } from '@/lib/manorBall/engine/constants'
import { Match } from '@/lib/manorBall/engine/match'
import { createPitchCanvas } from '@/lib/manorBall/engine/pitchArt'
import { Crowd } from '@/lib/manorBall/engine/crowd'
import { render } from '@/lib/manorBall/engine/render'
import { saveMuted, saveResult, type ControlScheme } from '@/lib/manorBall/storage'
import type { Fixture, MatchSetup } from '@/lib/manorBall/types'
import { FullTimePanel, HalfTimePanel, MatchTacticsPanel, PausePanel, ReadyPanel } from './MatchPanels'
import TouchControls from './TouchControls'
import { ArcadeButton } from './ui'

const PLAYING = new Set(['KICK_OFF', 'FIRST_HALF', 'SECOND_HALF', 'GOAL', 'SET_PIECE', 'INJURY', 'REPLAY'])

const KEYS: Record<ControlScheme, { pass: string; shoot: string; list: string[] }> = {
  arrows: {
    pass: 'A',
    shoot: 'S',
    list: ['Arrow keys: move', 'A: pass (hold to charge)', 'S: shoot (hold to charge)', 'D: slide tackle', 'Shift: sprint', 'Space: switch player', 'P or Esc: pause'],
  },
  wasd: {
    pass: 'J',
    shoot: 'K',
    list: ['WASD or arrows: move', 'J: pass (hold to charge)', 'K: shoot (hold to charge)', 'L: slide tackle', 'Shift: sprint', 'Space: switch player', 'P or Esc: pause'],
  },
}

interface Props {
  fixture: Fixture
  setup: MatchSetup
  config: MatchConfig
  scheme: ControlScheme
  initialMuted: boolean
  onExit: () => void
}

type View = 'summary' | 'tactics' | 'subs'

export default function MatchScreen({ fixture, setup, config, scheme, initialMuted, onExit }: Props) {
  const [match] = useState(() => {
    const m = new Match(setup, config)
    m.input.setScheme(scheme)
    return m
  })
  const [audio] = useState(() => new GameAudio(initialMuted))
  const [muted, setMuted] = useState(initialMuted)
  const [touch, setTouch] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches)
  const [view, setView] = useState<View>('summary')
  const [showStats, setShowStats] = useState(false)
  const versionRef = useRef(0)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const savedRef = useRef(false)

  // Re-render React whenever the engine reports a structural change (phase, log, roster...).
  useSyncExternalStore(
    (cb) =>
      match.subscribe(() => {
        versionRef.current++
        cb()
      }),
    () => versionRef.current,
    () => 0,
  )

  const phase = match.phase
  const playing = PLAYING.has(phase)
  const keys = KEYS[scheme]

  // Keyboard capture only while the pitch is the thing being controlled.
  useEffect(() => {
    if (!playing) return
    match.input.attach()
    return () => match.input.detach()
  }, [playing, match])

  // Pause when the tab is hidden.
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && (match.live || match.dead)) match.setPaused(true)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [match])

  useEffect(() => () => audio.dispose(), [audio])

  useEffect(() => {
    wrapRef.current?.scrollIntoView({ block: 'start' })
  }, [])

  // The game loop. Nothing here touches React state.
  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const pitch = createPitchCanvas()
    const crowd = new Crowd(match.teams[0].data.kits, match.teams[1].data.kits, `${match.teams[0].data.slug}-${match.teams[1].data.slug}`)
    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const pause = match.input.consume('pause')
      const skip = match.input.consume('skip')
      if (pause && (match.live || match.dead || match.paused)) match.setPaused(!match.paused)
      if (skip && match.phase === 'REPLAY') match.skipReplay()
      match.update(dt)
      for (const s of match.drainSfx()) audio.play(s)
      render(ctx, match, { pitch, crowd, passKey: KEYS[match.input.scheme].pass, shootKey: KEYS[match.input.scheme].shoot })
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [match, audio])

  useEffect(() => {
    if (phase === 'FULL_TIME' && !savedRef.current) {
      savedRef.current = true
      saveResult(fixture.id, match.summary())
    }
  }, [phase, fixture.id, match])

  const click = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    // Mouse clicks hand focus back to the game; keyboard activation keeps it.
    if (e.detail > 0) e.currentTarget.blur()
    audio.unlock()
    fn()
  }

  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    audio.setMuted(next)
    saveMuted(next)
  }

  const start = () => {
    audio.unlock()
    audio.startCrowd()
    match.begin()
  }

  const exit = () => {
    onExit()
  }

  const [home, away] = match.teams
  const last = match.log[match.log.length - 1]
  const liveText = `${home.data.shortName} ${home.stats.goals}, ${away.data.shortName} ${away.stats.goals}. ${
    last ? `${last.type} ${last.playerName} ${last.minute}.` : ''
  }`

  return (
    <div className="mx-auto w-full max-w-[1200px] px-2 py-4 sm:px-4" ref={wrapRef}>
      <div
        className={`mx-auto w-full ${
          touch
            ? 'max-w-[min(100%,calc(100svh_-_5rem))] portrait:max-w-[min(100%,calc(100svh_-_15rem))]'
            : 'max-w-[min(100%,calc(100svh_-_5rem))]'
        }`}
      >
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <ArcadeButton
            variant="ghost"
            className="!min-h-10 !px-3 !text-xs"
            disabled={!(match.live || match.dead || match.paused)}
            onClick={click(() => match.setPaused(!match.paused))}
          >
            {match.paused ? 'Resume' : 'Pause'}
          </ArcadeButton>
          <ArcadeButton
            variant="ghost"
            className="!min-h-10 !px-3 !text-xs"
            disabled={!(match.live || match.phase === 'SET_PIECE' || match.phase === 'KICK_OFF') || match.paused || match.subsLeft(match.humanSide) <= 0}
            onClick={click(() => {
              match.openSubs()
              setView('subs')
            })}
          >
            Subs ({match.subsLeft(match.humanSide)})
          </ArcadeButton>
          <ArcadeButton variant="ghost" className="!min-h-10 !px-3 !text-xs" aria-pressed={muted} onClick={click(toggleMute)}>
            {muted ? 'Sound off' : 'Sound on'}
          </ArcadeButton>
          <ArcadeButton variant="ghost" className="!min-h-10 !px-3 !text-xs" aria-pressed={touch} onClick={click(() => setTouch(!touch))}>
            Touch controls: {touch ? 'on' : 'off'}
          </ArcadeButton>
          <span className="flex-1" />
          <ArcadeButton variant="danger" className="!min-h-10 !px-3 !text-xs" onClick={click(() => match.setPaused(true))} disabled={match.paused || !playing || phase === 'REPLAY'}>
            Quit
          </ArcadeButton>
        </div>

        <div className="relative border-2 border-yellow-400 bg-black shadow-[6px_6px_0_0_#000]">
          <canvas
            ref={canvasRef}
            width={VIEW_W}
            height={VIEW_H}
            className="block w-full touch-none select-none [image-rendering:pixelated]"
            style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}
            role="img"
            aria-label={`Manor Ball match: ${home.data.name} v ${away.data.name}`}
            onPointerDown={() => {
              audio.unlock()
              if (match.phase === 'REPLAY') match.skipReplay()
            }}
            onContextMenu={(e) => e.preventDefault()}
          />
          {touch && <TouchControls input={match.input} />}
        </div>

        <p className="mt-2 text-xs text-gray-400">{keys.list.join('  ·  ')}</p>
        <p className="sr-only" aria-live="polite">{liveText}</p>
      </div>

      {phase === 'PRE_MATCH' && <ReadyPanel match={match} controls={keys.list} onStart={start} onBack={exit} />}

      {match.paused && playing && (
        <PausePanel
          muted={muted}
          onResume={() => match.setPaused(false)}
          onMute={toggleMute}
          onQuit={exit}
        />
      )}

      {phase === 'SUBSTITUTION' && (
        <MatchTacticsPanel match={match} initialTab="subs" closeLabel="Back to the match" onClose={() => match.closeSubs()} />
      )}

      {phase === 'HALF_TIME' && view === 'summary' && (
        <HalfTimePanel
          match={match}
          onTactics={() => setView('tactics')}
          onSubs={() => setView('subs')}
          onSecondHalf={() => match.startSecondHalf()}
          onReplay={() => match.watchReplay()}
        />
      )}
      {phase === 'HALF_TIME' && view !== 'summary' && (
        <MatchTacticsPanel key={view} match={match} initialTab={view} closeLabel="Done" onClose={() => setView('summary')} />
      )}

      {phase === 'FULL_TIME' && (
        <FullTimePanel
          match={match}
          showStats={showStats}
          onToggleStats={() => setShowStats((s) => !s)}
          onReplay={() => match.watchReplay()}
          onBack={exit}
        />
      )}

      {phase === 'REPLAY' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center">
          <ArcadeButton className="pointer-events-auto" onClick={() => match.skipReplay()}>
            Skip replay
          </ArcadeButton>
        </div>
      )}
    </div>
  )
}
