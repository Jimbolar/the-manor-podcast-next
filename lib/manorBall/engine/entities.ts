import type { FormationName, HairColour, Kit, PlayerData, Position, SideSetup, SkinTone, TeamData, TeamStats, UnitRatings } from '../types'
import { hashString } from './math'

export type Side = 0 | 1
export type Action = 'idle' | 'slide' | 'dive' | 'kick' | 'fallen' | 'celebrate' | 'injured'

/** Order matters: replays store the index of the action. */
export const ACTIONS: Action[] = ['idle', 'slide', 'dive', 'kick', 'fallen', 'celebrate', 'injured']

export interface Athlete {
  id: string
  side: Side
  data: PlayerData
  name: string
  number: number
  position: Position
  pace: number
  shooting: number
  passing: number
  tackling: number
  overall: number
  maxSpeed: number

  /** Formation slot while on the pitch, -1 on the bench. */
  slot: number
  onPitch: boolean
  /** Drawn this frame (differs from onPitch only during replays). */
  visible: boolean
  isKeeper: boolean
  /** Has been substituted off: cannot return. */
  usedOut: boolean

  x: number
  y: number
  vx: number
  vy: number
  facing: number
  /** Movement command for this tick, in -1..1 (set by input or AI). */
  cx: number
  cy: number
  sprinting: boolean

  action: Action
  actionT: number
  /** How long a timed action (fallen, dive recovery) lasts. */
  actionDur: number
  anim: number
  tackleCd: number
  /** Cannot take possession while > 0. */
  noBall: number
  frozen: boolean
  slideSpeed: number
  slideHit: boolean
  wipeout: boolean

  yellow: number
  red: boolean
  injured: boolean

  // AI
  think: number
  holdT: number
  markId: string | null
  diveTarget: number
  /** Set when a keeper dives at a carrier's feet; null for a shot-stopping dive. */
  diveX: number | null
  diveHit: boolean

  hair: string
  skin: string
}

export interface TeamState {
  side: Side
  data: TeamData
  formation: FormationName
  athletes: Athlete[]
  kit: Kit
  gkColour: string
  /** +1 attacks towards x = PITCH_W, -1 towards x = 0. */
  attackDir: 1 | -1
  ratings: UnitRatings
  stats: TeamStats
  subsUsed: number
}

export interface Ball {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  px: number
  py: number
  owner: Athlete | null
  lastTouch: Athlete | null
  /** Seconds since the ball was last kicked (keepers use it as reaction time). */
  shotT: number
  /** Gravity multiplier: driven shots fly flatter than lobs. */
  g: number
}

const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac']
const HAIR = ['#2b1b0e', '#5a3825', '#caa24a', '#111111', '#8a8a8a', '#b5651d']
const SKIN_TONES: Record<SkinTone, string> = { light: '#f1c27d', medium: '#c68642', dark: '#8d5524' }
/** A bald head is drawn by giving the hair the colour of the skin. */
const HAIR_COLOURS: Record<Exclude<HairColour, 'bald'>, string> = { brown: '#5a3825', black: '#111111', blonde: '#caa24a' }

export function emptyStats(): TeamStats {
  return {
    goals: 0,
    shots: 0,
    onTarget: 0,
    fouls: 0,
    corners: 0,
    yellows: 0,
    reds: 0,
    subs: 0,
    injuries: 0,
    possession: 0,
  }
}

export function createAthlete(data: PlayerData, side: Side, slot: number, onPitch: boolean): Athlete {
  const h = hashString(data.id)
  const skin = (data.skin && SKIN_TONES[data.skin]) || SKIN[(h >>> 4) % SKIN.length]
  const hair = data.hair === 'bald' ? skin : (data.hair && HAIR_COLOURS[data.hair]) || HAIR[h % HAIR.length]
  return {
    id: data.id,
    side,
    data,
    name: data.name,
    number: data.number,
    position: data.position,
    pace: data.stats.pace,
    shooting: data.stats.shooting,
    passing: data.stats.passing,
    tackling: data.stats.tackling,
    overall: data.stats.overall,
    maxSpeed: 64 + data.stats.pace * 7,
    slot,
    onPitch,
    visible: onPitch,
    isKeeper: data.position === 'GK' && onPitch,
    usedOut: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facing: 0,
    cx: 0,
    cy: 0,
    sprinting: false,
    action: 'idle',
    actionT: 0,
    actionDur: 0,
    anim: 0,
    tackleCd: 0,
    noBall: 0,
    frozen: false,
    slideSpeed: 0,
    slideHit: false,
    wipeout: false,
    yellow: 0,
    red: false,
    injured: false,
    think: (h % 100) / 400,
    holdT: 0,
    markId: null,
    diveTarget: 0,
    diveX: null,
    diveHit: false,
    hair,
    skin,
  }
}

export function createTeam(setup: SideSetup, side: Side, attackDir: 1 | -1): TeamState {
  const athletes: Athlete[] = [
    ...setup.lineup.map((p, i) => createAthlete(p, side, i, true)),
    ...setup.bench.map((p) => createAthlete(p, side, -1, false)),
  ]
  // The player in slot 0 is the goalkeeper regardless of listed position.
  const first = athletes[0]
  if (first) first.isKeeper = true
  return {
    side,
    data: setup.team,
    formation: setup.formation,
    athletes,
    kit: setup.kit,
    gkColour: setup.gkColour,
    attackDir,
    ratings: setup.ratings,
    stats: emptyStats(),
    subsUsed: 0,
  }
}

export function createBall(): Ball {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, px: 0, py: 0, owner: null, lastTouch: null, shotT: 99, g: 1 }
}
