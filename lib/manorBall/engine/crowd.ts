import { shade } from '../kits'
import type { TeamKits } from '../types'
import { CY, MARGIN, PITCH_H, PITCH_W, VIEW_H, VIEW_W } from './constants'
import { hashString, mulberry32 } from './math'

/** Gap between the touchline and the first row of the stands, matching the ad boards in pitchArt. */
const BOARD_GAP = 38

/** Half-width (pitch units) of the away block behind the goal at x = PITCH_W. */
const AWAY_HALF = 380
/** Share of the whole crowd that supports the visiting team. */
const AWAY_SHARE = 0.25

const SKIN = ['#e9c9a4', '#d9a679', '#b57a4f', '#8a5a3a', '#f1d4b8']
const HAIR = ['#1a1410', '#4a2f1a', '#8b5a2b', '#c9a24a', '#9a9a9a', '#2a2a2a']

export interface Slot {
  /** Position on the pre-rendered pitch canvas. */
  cx: number
  cy: number
}

/** Every seat in the stands: the ring around the ad boards. Shared by the baked seating and the fans. */
export function crowdSlots(): Slot[] {
  const W = PITCH_W + MARGIN * 2
  const H = PITCH_H + MARGIN * 2
  const lo = MARGIN - BOARD_GAP
  const slots: Slot[] = []
  for (let y = 0; y < H; y += 5) {
    for (let x = 0; x < W; x += 4) {
      const inField = x > lo && x < MARGIN + PITCH_W + BOARD_GAP && y > lo && y < MARGIN + PITCH_H + BOARD_GAP
      if (inField) continue
      slots.push({ cx: x + (y % 10 === 0 ? 0 : 2) + 1, cy: y + 1 })
    }
  }
  return slots
}

export interface Spectator {
  /** Pitch coordinates. */
  x: number
  y: number
  /** 0 supports the home side, 1 the away side. */
  side: 0 | 1
  shirt: string
  skin: string
  hair: string
  phase: number
  rate: number
}

export interface Cheer {
  side: 0 | 1
  /** Seconds since the goal. */
  t: number
}

export const CHEER_DURATION = 8

/** Back rows at the far ends of the canvas are drawn darker, which gives the stands some depth. */
function dim(cy: number): number {
  const H = PITCH_H + MARGIN * 2
  const t = cy / H
  const edge = Math.min(t, 1 - t)
  return edge < 0.18 ? Math.round((1 - edge / 0.18) * 70) : 0
}

export class Crowd {
  readonly fans: Spectator[] = []
  readonly counts = { home: 0, away: 0 }

  constructor(home: TeamKits, away: TeamKits, seed: string) {
    const rng = mulberry32(hashString(`crowd:${seed}`))
    const slots = crowdSlots()
    const isAway = (s: Slot) => s.cx - MARGIN > PITCH_W && Math.abs(s.cy - MARGIN - CY) <= AWAY_HALF
    const awaySlots = slots.filter(isAway)
    const homeSlots = slots.filter((s) => !isAway(s))

    // Away fans fill their block; home fans fill the rest at whatever density gives the 75/25 split.
    const homeTarget = (awaySlots.length * (1 - AWAY_SHARE)) / AWAY_SHARE
    const homeDensity = Math.min(1, homeTarget / homeSlots.length)

    const add = (s: Slot, side: 0 | 1, shirt: string) => {
      const d = dim(s.cy)
      const skin = SKIN[Math.floor(rng() * SKIN.length)]
      this.fans.push({
        x: s.cx - MARGIN,
        y: s.cy - MARGIN,
        side,
        shirt: d ? shade(shirt, -d) : shirt,
        skin: d ? shade(skin, -d) : skin,
        hair: HAIR[Math.floor(rng() * HAIR.length)],
        phase: rng() * Math.PI * 2,
        rate: 7 + rng() * 3,
      })
      if (side === 0) this.counts.home++
      else this.counts.away++
    }

    for (const s of homeSlots) {
      if (rng() >= homeDensity) continue
      add(s, 0, rng() < 0.78 ? home.home.shirt : home.away.shirt)
    }
    for (const s of awaySlots) {
      add(s, 1, rng() < 0.6 ? away.home.shirt : away.away.shirt)
    }
  }
}

interface Mapper {
  sx: (y: number) => number
  sy: (x: number) => number
}

/** Draws the fans upright in screen space. Only the supporters of the scoring side jump. */
export function drawCrowd(ctx: CanvasRenderingContext2D, crowd: Crowd, proj: Mapper, time: number, cheer: Cheer | null) {
  let ramp = 0
  if (cheer) {
    const fadeOut = Math.min(1, (CHEER_DURATION - cheer.t) / 1.5)
    ramp = Math.max(0, Math.min(1, cheer.t / 0.35, fadeOut))
  }
  for (const f of crowd.fans) {
    const x = Math.round(proj.sx(f.y))
    const y = Math.round(proj.sy(f.x))
    if (x < -6 || x > VIEW_W + 6 || y < -10 || y > VIEW_H + 10) continue
    const cheering = ramp > 0 && cheer !== null && cheer.side === f.side
    let oy = y
    if (cheering) {
      oy = y - Math.round(Math.abs(Math.sin(time * f.rate + f.phase)) * 4 * ramp)
      // Arms up.
      ctx.fillStyle = f.shirt
      ctx.fillRect(x - 2, oy - 4, 1, 3)
      ctx.fillRect(x + 2, oy - 4, 1, 3)
    }
    ctx.fillStyle = f.shirt
    ctx.fillRect(x - 1, oy - 1, 3, 2)
    ctx.fillStyle = f.skin
    ctx.fillRect(x - 1, oy - 3, 2, 2)
    ctx.fillStyle = f.hair
    ctx.fillRect(x - 1, oy - 3, 2, 1)
  }
}
