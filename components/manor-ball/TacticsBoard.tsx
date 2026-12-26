'use client'

import { useState } from 'react'
import { FORMATIONS, FORMATION_NAMES } from '@/lib/manorBall/formations'
import type { FormationName, Kit, PlayerStats, Position } from '@/lib/manorBall/types'
import { ArcadeButton, StatBar, shirtText, surname } from './ui'

export interface BoardPlayer {
  id: string
  name: string
  number: number
  position: Position
  stats: PlayerStats
  /** Why a player cannot be used (shown on the bench). */
  unavailable?: 'injured' | 'sent off' | 'subbed off'
  yellow?: boolean
}

export type BoardMode = 'pre' | 'tactics' | 'subs'

interface Props {
  mode: BoardMode
  formation: FormationName
  /** One entry per formation slot (null while a slot is empty after a red card). */
  slots: Array<BoardPlayer | null>
  bench: BoardPlayer[]
  kit: Kit
  gkColour: string
  message?: string | null
  /** Substitutions remaining (subs mode). */
  subsLeft?: number
  onFormation: (name: FormationName) => void
  onSwap: (idA: string, idB: string) => void
  onReset?: () => void
}

const POS_LABEL: Record<Position, string> = { GK: 'GK', DEF: 'DEF', MID: 'MID', FWD: 'FWD' }

// Formation slots only cover the team's own half plus a little (x runs 0.04 to about 0.66),
// so stretch them over the whole drawn pitch: keeper near the bottom goal, striker near the top.
const SLOT_X_MIN = 0.04
const SLOT_X_MAX = 0.66

export default function TacticsBoard({
  mode,
  formation,
  slots,
  bench,
  kit,
  gkColour,
  message,
  subsLeft,
  onFormation,
  onSwap,
  onReset,
}: Props) {
  const [selected, setSelected] = useState<string | null>(null)
  const [inspected, setInspected] = useState<string | null>(null)

  const onPitch = (id: string) => slots.some((p) => p?.id === id)
  const all = [...slots.filter((p): p is BoardPlayer => p !== null), ...bench]
  const find = (id: string | null) => (id ? all.find((p) => p.id === id) ?? null : null)
  const shown = find(selected) ?? find(inspected) ?? slots.find((p): p is BoardPlayer => p !== null) ?? null

  const canPick = (p: BoardPlayer) => {
    if (p.unavailable) return false
    if (mode === 'tactics' && !onPitch(p.id)) return false
    return true
  }

  const pick = (p: BoardPlayer) => {
    if (!canPick(p)) return
    if (!selected || selected === p.id) {
      setSelected(selected === p.id ? null : p.id)
      return
    }
    const a = onPitch(selected)
    const b = onPitch(p.id)
    const valid = mode === 'pre' ? true : mode === 'tactics' ? a && b : a !== b
    if (valid) {
      onSwap(selected, p.id)
      setSelected(null)
    } else {
      setSelected(p.id)
    }
  }

  const hint =
    mode === 'pre'
      ? 'Select two players to swap them, on the pitch or between the pitch and the bench.'
      : mode === 'tactics'
        ? 'Select two players on the pitch to swap their positions.'
        : `Select a player on the pitch, then a substitute to bring on. ${subsLeft ?? 0} substitution${subsLeft === 1 ? '' : 's'} left.`

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-stretch">
      <div className="flex flex-col">
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Formation">
          {FORMATION_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={formation === name}
              disabled={mode === 'subs'}
              onClick={() => onFormation(name)}
              className={`min-h-11 border-2 px-3 text-sm font-bold tracking-widest focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40 ${
                formation === name
                  ? 'border-black bg-yellow-400 text-[#002147]'
                  : 'border-yellow-400 bg-[#002147] text-yellow-400 hover:bg-[#0a2f5c]'
              }`}
            >
              {name}
            </button>
          ))}
        </div>

        <div
          className="relative mx-auto aspect-[3/4] w-full max-w-lg overflow-hidden border-2 border-yellow-400 lg:mx-0 lg:aspect-auto lg:min-h-[34rem] lg:max-w-none lg:flex-1"
          style={{
            backgroundColor: '#2a8234',
            backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.12) 0 12.5%, transparent 12.5% 25%)',
          }}
        >
          <div className="pointer-events-none absolute inset-[4%] border-2 border-white/60" />
          <div className="pointer-events-none absolute inset-x-[4%] top-1/2 h-0.5 bg-white/60" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 size-[22%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/60" />
          <div className="pointer-events-none absolute bottom-[4%] left-[26%] right-[26%] h-[14%] border-2 border-b-0 border-white/60" />
          <div className="pointer-events-none absolute left-[26%] right-[26%] top-[4%] h-[14%] border-2 border-t-0 border-white/60" />

          {slots.map((p, i) => {
            const slot = FORMATIONS[formation].slots[i]
            if (!slot) return null
            const left = 9 + slot.y * 82
            const along = Math.min(1, Math.max(0, (slot.x - SLOT_X_MIN) / (SLOT_X_MAX - SLOT_X_MIN)))
            const top = 12 + (1 - along) * 76
            const colour = i === 0 ? gkColour : kit.shirt
            return (
              <div
                key={i}
                className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                style={{ left: `${left}%`, top: `${top}%` }}
              >
                {p ? (
                  <button
                    type="button"
                    aria-pressed={selected === p.id}
                    aria-label={`${p.name}, number ${p.number}, ${slot.label}`}
                    onClick={() => pick(p)}
                    onPointerEnter={() => setInspected(p.id)}
                    onFocus={() => setInspected(p.id)}
                    className={`flex size-11 items-center justify-center rounded-full border-2 text-sm font-bold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white ${
                      selected === p.id ? 'scale-110 border-yellow-300 ring-4 ring-yellow-300' : 'border-black'
                    } ${canPick(p) ? '' : 'opacity-60'}`}
                    style={{ backgroundColor: colour, color: shirtText(colour), boxShadow: `inset 0 -4px 0 ${kit.trim}` }}
                  >
                    {p.number}
                  </button>
                ) : (
                  <span className="flex size-11 items-center justify-center rounded-full border-2 border-dashed border-white/60 text-xs text-white/70">
                    -
                  </span>
                )}
                <span className="mt-0.5 max-w-[5.5rem] truncate bg-black/70 px-1 text-[10px] font-bold uppercase leading-tight text-white">
                  {p ? surname(p.name) : slot.label}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <p className="text-sm text-gray-200" aria-live="polite">
          {message ? <strong className="text-red-300">{message}</strong> : hint}
        </p>

        {shown && (
          <section aria-label="Player inspector" className="border-2 border-yellow-400/60 bg-black/30 p-3">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 className="text-2xl leading-none text-yellow-400">
                {shown.number} {shown.name}
              </h3>
              <span className="text-xs font-bold tracking-widest text-gray-300">{POS_LABEL[shown.position]}</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <StatBar label="Pace" value={shown.stats.pace} />
              <StatBar label="Shooting" value={shown.stats.shooting} />
              <StatBar label="Passing" value={shown.stats.passing} />
              <StatBar label="Tackling" value={shown.stats.tackling} />
              <StatBar label="Overall" value={shown.stats.overall} />
            </div>
          </section>
        )}

        <section aria-label="Substitutes">
          <h3 className="mb-2 text-xl text-yellow-400">Bench</h3>
          {bench.length === 0 ? (
            <p className="text-sm text-gray-300">No substitutes.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {bench.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-pressed={selected === p.id}
                    disabled={!canPick(p)}
                    onClick={() => pick(p)}
                    onPointerEnter={() => setInspected(p.id)}
                    onFocus={() => setInspected(p.id)}
                    className={`flex min-h-11 w-full items-center gap-2 border-2 px-2 py-1 text-left text-sm focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40 ${
                      selected === p.id ? 'border-yellow-300 bg-yellow-400/20' : 'border-white/20 bg-black/30 hover:border-yellow-400'
                    }`}
                  >
                    <span
                      className="flex size-7 shrink-0 items-center justify-center rounded-full border border-black text-xs font-bold"
                      style={{ backgroundColor: kit.shirt, color: shirtText(kit.shirt) }}
                    >
                      {p.number}
                    </span>
                    <span className="min-w-0 flex-1 break-words font-bold uppercase leading-tight text-white">{surname(p.name)}</span>
                    <span className="shrink-0 text-xs text-gray-300">
                      {p.unavailable ? p.unavailable.toUpperCase() : `${POS_LABEL[p.position]} ${p.stats.overall.toFixed(1)}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {onReset && (
          <div>
            <ArcadeButton variant="ghost" onClick={() => { setSelected(null); onReset() }}>
              Reset XI
            </ArcadeButton>
          </div>
        )}
      </div>
    </div>
  )
}
