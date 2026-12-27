'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { GameAudio } from '@/lib/manorBall/engine/audio'
import {
  SQUARE_VIEW,
  VIEW_H,
  VIEW_W,
  WIDE_VIEW_H,
  WIDE_VIEW_MAX_W,
  WIDE_VIEW_MIN_W,
  setViewSize,
  type MatchConfig,
} from '@/lib/manorBall/engine/constants'
import { Match } from '@/lib/manorBall/engine/match'
import { createPitchCanvas } from '@/lib/manorBall/engine/pitchArt'
import { loadSpriteAtlas, type SpriteAtlas } from '@/lib/manorBall/engine/sprites'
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

/** Best effort: fullscreen and a landscape lock where the browser allows it (Android Chrome). Ignored elsewhere. */
function enterLandscapeFullscreen() {
  try {
    const el = document.documentElement
    if (!el.requestFullscreen || document.fullscreenElement) return
    el.requestFullscreen()
      .then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
      .catch(() => {})
  } catch {}
}

function leaveFullscreen() {
  try {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    screen.orientation?.unlock?.()
  } catch {}
}

// Handheld in landscape: the pitch fills the screen and the controls sit on top of it.
const TOUCH_WRAP =
  'portrait:max-w-[min(100%,calc(100svh_-_15rem))] landscape:fixed landscape:inset-0 landscape:z-30 landscape:flex landscape:max-w-none landscape:items-center landscape:justify-center landscape:bg-black'
const TOUCH_BAR = 'landscape:absolute landscape:inset-x-2 landscape:top-2 landscape:z-20 landscape:mb-0 landscape:items-start'
const TOUCH_GROUP = 'landscape:flex-col landscape:items-start'
const TOUCH_BOX = 'landscape:max-w-none landscape:shrink-0 landscape:border-0 landscape:shadow-none'
const SMALL_BTN = '!min-h-10 !px-3 !text-xs landscape:!min-h-8 landscape:!px-2 landscape:!text-[10px]'

export default function MatchScreen({ fixture, setup, config, scheme, initialMuted, onExit }: Props) {
  const [match] = useState(() => {
    const m = new Match(setup, config)
    m.input.setScheme(scheme)
    return m
  })
  const [audio] = useState(() => new GameAudio(initialMuted))
  const [muted, setMuted] = useState(initialMuted)
  const [touch, setTouch] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches)
  const [aspect, setAspect] = useState(() => (typeof window !== 'undefined' ? window.innerWidth / window.innerHeight : 1))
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

  // Handheld in landscape: a wide view that matches the screen shape shows much more of the pitch.
  const wide = touch && aspect > 1
  const viewW = wide ? Math.max(WIDE_VIEW_MIN_W, Math.min(WIDE_VIEW_MAX_W, Math.round((WIDE_VIEW_H * aspect) / 2) * 2)) : SQUARE_VIEW
  const viewH = wide ? WIDE_VIEW_H : SQUARE_VIEW
  const sizeRef = useRef({ w: viewW, h: viewH })

  useEffect(() => {
    sizeRef.current = { w: viewW, h: viewH }
  }, [viewW, viewH])

  useEffect(() => {
    const onResize = () => setAspect(window.innerWidth / window.innerHeight)
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [])

  // Mobile browsers only allow audio after a touch or click, and can suspend it again later.
  useEffect(() => {
    const unlock = () => audio.unlock()
    const events = ['touchend', 'click', 'keydown'] as const
    for (const e of events) window.addEventListener(e, unlock, { passive: true })
    return () => {
      for (const e of events) window.removeEventListener(e, unlock)
    }
  }, [audio])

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
  useEffect(() => leaveFullscreen, [])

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
    // Players use the code-drawn sprites until the sprite atlas has loaded.
    let sprites: SpriteAtlas | null = null
    let disposed = false
    void loadSpriteAtlas().then((atlas) => {
      if (!disposed) sprites = atlas
    })
    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const size = sizeRef.current
      if (VIEW_W !== size.w || VIEW_H !== size.h) setViewSize(size.w, size.h)
      const pause = match.input.consume('pause')
      const skip = match.input.consume('skip')
      if (pause && (match.live || match.dead || match.paused)) match.setPaused(!match.paused)
      if (skip && match.phase === 'REPLAY') match.skipReplay()
      match.update(dt)
      for (const s of match.drainSfx()) audio.play(s)
      render(ctx, match, { pitch, crowd, sprites, passKey: KEYS[match.input.scheme].pass, shootKey: KEYS[match.input.scheme].shoot })
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
    }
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
    if (touch) enterLandscapeFullscreen()
    match.begin()
  }

  const exit = () => {
    leaveFullscreen()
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
        className={`mx-auto w-full max-w-[min(100%,calc(100svh_-_5rem))] ${touch ? TOUCH_WRAP : ''}`}
      >
        {touch && (
          <p className="mb-2 hidden items-center justify-center gap-2 border-2 border-yellow-400 bg-[#002147] px-3 py-2 text-center text-xs font-bold uppercase tracking-wider text-yellow-300 portrait:flex">
            <span aria-hidden>&#8635;</span> Rotate your phone to landscape for the best view
          </p>
        )}
        <div className={`mb-2 flex items-start justify-between gap-2 ${touch ? TOUCH_BAR : ''}`}>
          <div className={`flex flex-wrap items-center gap-2 ${touch ? TOUCH_GROUP : ''}`}>
            <ArcadeButton
              variant="ghost"
              className={SMALL_BTN}
              disabled={!(match.live || match.dead || match.paused)}
              onClick={click(() => match.setPaused(!match.paused))}
            >
              {match.paused ? 'Resume' : 'Pause'}
            </ArcadeButton>
            <ArcadeButton
              variant="ghost"
              className={SMALL_BTN}
              disabled={!(match.live || match.phase === 'SET_PIECE' || match.phase === 'KICK_OFF') || match.paused || match.subsLeft(match.humanSide) <= 0}
              onClick={click(() => {
                match.openSubs()
                setView('subs')
              })}
            >
              Subs ({match.subsLeft(match.humanSide)})
            </ArcadeButton>
            <ArcadeButton variant="ghost" className={SMALL_BTN} aria-pressed={muted} onClick={click(toggleMute)}>
              {muted ? 'Sound off' : 'Sound on'}
            </ArcadeButton>
          </div>
          <div className={`flex flex-wrap items-center justify-end gap-2 ${touch ? 'landscape:flex-col landscape:items-end' : ''}`}>
            <ArcadeButton variant="ghost" className={SMALL_BTN} aria-pressed={touch} onClick={click(() => setTouch(!touch))}>
              Touch controls: {touch ? 'on' : 'off'}
            </ArcadeButton>
            <ArcadeButton variant="danger" className={SMALL_BTN} onClick={click(() => match.setPaused(true))} disabled={match.paused || !playing || phase === 'REPLAY'}>
              Quit
            </ArcadeButton>
          </div>
        </div>

        <div
          className={`relative border-2 border-yellow-400 bg-black shadow-[6px_6px_0_0_#000] ${touch ? TOUCH_BOX : ''}`}
          style={wide ? { width: `min(100vw, calc(100svh * ${viewW / viewH}))` } : undefined}
        >
          <canvas
            ref={canvasRef}
            width={viewW}
            height={viewH}
            className="block w-full touch-none select-none [image-rendering:pixelated]"
            style={{ aspectRatio: `${viewW} / ${viewH}` }}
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

        <p className={`mt-2 text-xs text-gray-400 ${touch ? 'landscape:hidden' : ''}`}>{keys.list.join('  ·  ')}</p>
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
