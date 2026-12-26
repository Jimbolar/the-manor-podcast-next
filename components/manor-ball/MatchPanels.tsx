'use client'

import { useState, type ReactNode } from 'react'
import type { Athlete } from '@/lib/manorBall/engine/entities'
import type { Match } from '@/lib/manorBall/engine/match'
import type { FormationName, MatchLogEvent } from '@/lib/manorBall/types'
import TacticsBoard, { type BoardPlayer } from './TacticsBoard'
import { ArcadeButton } from './ui'

export function Modal({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain bg-black/80 p-3 sm:p-6 [@media(max-height:520px)]:p-2"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`my-auto w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} border-2 border-yellow-400 bg-[#002147] p-5 shadow-[8px_8px_0_0_#000] [@media(max-height:520px)]:max-w-3xl [@media(max-height:520px)]:p-3`}
      >
        <h2 className="mb-3 text-4xl leading-none text-yellow-400 [@media(max-height:520px)]:mb-2 [@media(max-height:520px)]:text-2xl">{title}</h2>
        {children}
      </div>
    </div>
  )
}

const pct = (m: Match, side: 0 | 1) => `${m.possessionPct(side)}%`

export function StatsTable({ match }: { match: Match }) {
  const [h, a] = match.teams
  const rows: Array<[string, string | number, string | number]> = [
    ['Shots', h.stats.shots, a.stats.shots],
    ['On target', h.stats.onTarget, a.stats.onTarget],
    ['Possession', pct(match, 0), pct(match, 1)],
    ['Corners', h.stats.corners, a.stats.corners],
    ['Fouls', h.stats.fouls, a.stats.fouls],
    ['Yellow cards', h.stats.yellows, a.stats.yellows],
    ['Red cards', h.stats.reds, a.stats.reds],
    ['Injuries', h.stats.injuries, a.stats.injuries],
  ]
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Match statistics</caption>
      <thead>
        <tr className="text-yellow-400">
          <th scope="col" className="w-1/3 py-1 text-left font-bold">{h.data.shortName}</th>
          <th scope="col" className="w-1/3 py-1 text-center font-bold"><span className="sr-only">Stat</span></th>
          <th scope="col" className="w-1/3 py-1 text-right font-bold">{a.data.shortName}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, hv, av]) => (
          <tr key={label} className="border-t border-white/10">
            <td className="py-1 text-left tabular-nums text-white">{hv}</td>
            <th scope="row" className="py-1 text-center text-xs font-normal uppercase tracking-widest text-gray-300">{label}</th>
            <td className="py-1 text-right tabular-nums text-white">{av}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function scorers(log: MatchLogEvent[], side: 0 | 1): string[] {
  return log.filter((e) => e.type === 'goal' && e.side === side).map((e) => `${e.playerName} ${e.minute}${e.detail ? ` (${e.detail})` : ''}`)
}

function ScoreLine({ match }: { match: Match }) {
  const [h, a] = match.teams
  return (
    <div className="mb-4 text-center [@media(max-height:520px)]:mb-2">
      <p className="text-5xl leading-none text-white sm:text-6xl [@media(max-height:520px)]:text-3xl" style={{ fontFamily: 'var(--font-bebas), sans-serif' }}>
        {h.data.shortName} <span className="text-yellow-400">{h.stats.goals}</span> - <span className="text-yellow-400">{a.stats.goals}</span> {a.data.shortName}
      </p>
    </div>
  )
}

function Scorers({ match }: { match: Match }) {
  const hs = scorers(match.log, 0)
  const as = scorers(match.log, 1)
  if (hs.length === 0 && as.length === 0) return <p className="mb-4 text-center text-sm text-gray-300">No goals.</p>
  return (
    <div className="mb-4 grid grid-cols-2 gap-4 text-sm text-white">
      <ul>{hs.map((s, i) => <li key={i}>{s}</li>)}</ul>
      <ul className="text-right">{as.map((s, i) => <li key={i}>{s}</li>)}</ul>
    </div>
  )
}

export function ReadyPanel({
  match,
  controls,
  onStart,
  onBack,
}: {
  match: Match
  controls: string[]
  onStart: () => void
  onBack: () => void
}) {
  const [h, a] = match.teams
  return (
    <Modal title="Ready?">
      <p className="mb-1 text-center text-3xl text-white" style={{ fontFamily: 'var(--font-bebas), sans-serif' }}>
        {h.data.name} v {a.data.name}
      </p>
      <p className="mb-4 text-center text-sm text-gray-300">You are {match.teams[match.humanSide].data.name}.</p>
      <ul className="mb-5 grid grid-cols-1 gap-1 text-sm text-gray-100 sm:grid-cols-2">
        {controls.map((c) => (
          <li key={c} className="border border-white/10 bg-black/30 px-2 py-1">{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <ArcadeButton onClick={onStart} autoFocus>Kick off</ArcadeButton>
        <ArcadeButton variant="ghost" onClick={onBack}>Back</ArcadeButton>
      </div>
    </Modal>
  )
}

export function PausePanel({
  muted,
  onResume,
  onMute,
  onQuit,
}: {
  muted: boolean
  onResume: () => void
  onMute: () => void
  onQuit: () => void
}) {
  return (
    <Modal title="Paused">
      <div className="flex flex-wrap gap-3">
        <ArcadeButton onClick={onResume} autoFocus>Resume</ArcadeButton>
        <ArcadeButton variant="ghost" onClick={onMute} aria-pressed={muted}>{muted ? 'Unmute' : 'Mute'}</ArcadeButton>
        <ArcadeButton variant="danger" onClick={onQuit}>Quit match</ArcadeButton>
      </div>
    </Modal>
  )
}

export function MatchTacticsPanel({
  match,
  initialTab,
  closeLabel,
  onClose,
}: {
  match: Match
  initialTab: 'tactics' | 'subs'
  closeLabel: string
  onClose: () => void
}) {
  const side = match.humanSide
  const team = match.teams[side]
  const [tab, setTab] = useState<'tactics' | 'subs'>(initialTab)
  const [msg, setMsg] = useState<string | null>(null)

  const toBoard = (a: Athlete): BoardPlayer => ({
    id: a.id,
    name: a.name,
    number: a.number,
    position: a.position,
    stats: a.data.stats,
    yellow: a.yellow > 0,
    unavailable: a.injured ? 'injured' : a.red ? 'sent off' : a.usedOut ? 'subbed off' : undefined,
  })

  const slots: Array<BoardPlayer | null> = Array.from({ length: 11 }, () => null)
  for (const a of team.athletes) if (a.onPitch && a.slot >= 0 && a.slot < 11) slots[a.slot] = toBoard(a)
  const bench = team.athletes
    .filter((a) => !a.onPitch)
    .map(toBoard)
    .sort((p, q) => Number(!!p.unavailable) - Number(!!q.unavailable))

  const onSwap = (idA: string, idB: string) => {
    const a = team.athletes.find((x) => x.id === idA)
    const b = team.athletes.find((x) => x.id === idB)
    if (!a || !b) return
    if (tab === 'tactics') {
      if (a.isKeeper || b.isKeeper) {
        setMsg('The goalkeeper stays in goal.')
        return
      }
      match.swapSlots(side, idA, idB)
      setMsg(null)
    } else {
      const out = a.onPitch ? a : b
      const inn = a.onPitch ? b : a
      setMsg(match.substitute(side, out.id, inn.id))
    }
  }

  const left = match.subsLeft(side)
  const tabClass = (t: 'tactics' | 'subs') =>
    `min-h-11 border-2 px-4 text-sm font-bold uppercase tracking-widest focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white ${
      tab === t ? 'border-black bg-yellow-400 text-[#002147]' : 'border-yellow-400 text-yellow-400 hover:bg-[#0a2f5c]'
    }`

  return (
    <Modal title="Team talk" wide>
      <div className="mb-4 flex flex-wrap items-center gap-2" role="tablist" aria-label="Tactics or substitutions">
        <button role="tab" aria-selected={tab === 'tactics'} className={tabClass('tactics')} onClick={() => { setTab('tactics'); setMsg(null) }}>
          Tactics
        </button>
        <button role="tab" aria-selected={tab === 'subs'} className={tabClass('subs')} onClick={() => { setTab('subs'); setMsg(null) }}>
          Substitutions ({left} left)
        </button>
        <span className="flex-1" />
        <ArcadeButton onClick={onClose} autoFocus>{closeLabel}</ArcadeButton>
      </div>
      <TacticsBoard
        key={tab}
        mode={tab}
        formation={team.formation}
        slots={slots}
        bench={bench}
        kit={team.kit}
        gkColour={team.gkColour}
        message={msg}
        subsLeft={left}
        onFormation={(name: FormationName) => match.setFormation(side, name)}
        onSwap={onSwap}
      />
    </Modal>
  )
}

export function HalfTimePanel({
  match,
  onTactics,
  onSubs,
  onSecondHalf,
  onReplay,
}: {
  match: Match
  onTactics: () => void
  onSubs: () => void
  onSecondHalf: () => void
  onReplay: () => void
}) {
  return (
    <Modal title="Half time">
      <ScoreLine match={match} />
      <Scorers match={match} />
      <div className="mb-5"><StatsTable match={match} /></div>
      <div className="flex flex-wrap gap-3">
        <ArcadeButton variant="ghost" onClick={onTactics}>Tactics</ArcadeButton>
        <ArcadeButton variant="ghost" onClick={onSubs}>Substitutions</ArcadeButton>
        {match.hasReplay() && <ArcadeButton variant="ghost" onClick={onReplay}>Watch replay</ArcadeButton>}
        <ArcadeButton onClick={onSecondHalf} autoFocus>Second half</ArcadeButton>
      </div>
    </Modal>
  )
}

export function FullTimePanel({
  match,
  showStats,
  onToggleStats,
  onReplay,
  onBack,
}: {
  match: Match
  showStats: boolean
  onToggleStats: () => void
  onReplay: () => void
  onBack: () => void
}) {
  const me = match.humanSide
  const mine = match.teams[me].stats.goals
  const theirs = match.teams[1 - me].stats.goals
  const verdict = mine > theirs ? 'Win' : mine < theirs ? 'Defeat' : 'Draw'
  return (
    <Modal title={`Full time: ${verdict}`}>
      <ScoreLine match={match} />
      <Scorers match={match} />
      {showStats && <div className="mb-5"><StatsTable match={match} /></div>}
      <div className="flex flex-wrap gap-3">
        <ArcadeButton variant="ghost" onClick={onToggleStats} aria-expanded={showStats}>
          {showStats ? 'Hide stats' : 'Match stats'}
        </ArcadeButton>
        {match.hasReplay() && <ArcadeButton variant="ghost" onClick={onReplay}>Watch replay</ArcadeButton>}
        <ArcadeButton onClick={onBack} autoFocus>Back to Manor Ball</ArcadeButton>
      </div>
    </Modal>
  )
}
