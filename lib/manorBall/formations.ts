import type {
  Formation,
  FormationName,
  FormationSlot,
  Lineup,
  PlayerData,
  Position,
  SideSetup,
  SlotKind,
  TeamData,
  UnitRatings,
} from './types'
import { selectMatchKits } from './kits'

// Slot coordinates are fractions of the pitch from the team's own goal line
// (x: 0 → 1) and from its own left touchline (y: 0 → 1). The match engine uses
// them as AI anchors, so they shape real gameplay as well as the tactics board.

const slot = (label: string, kind: SlotKind, pos: Position, x: number, y: number): FormationSlot => ({
  label,
  kind,
  pos,
  x,
  y,
})

const GK = slot('GK', 'GK', 'GK', 0.04, 0.5)

export const FORMATIONS: Record<FormationName, Formation> = {
  '4-2-3-1': {
    name: '4-2-3-1',
    slots: [
      GK,
      slot('LB', 'FB', 'DEF', 0.2, 0.12),
      slot('CB', 'CB', 'DEF', 0.17, 0.37),
      slot('CB', 'CB', 'DEF', 0.17, 0.63),
      slot('RB', 'FB', 'DEF', 0.2, 0.88),
      slot('CDM', 'DM', 'MID', 0.34, 0.38),
      slot('CDM', 'DM', 'MID', 0.34, 0.62),
      slot('LAM', 'AM', 'MID', 0.5, 0.14),
      slot('CAM', 'AM', 'MID', 0.48, 0.5),
      slot('RAM', 'AM', 'MID', 0.5, 0.86),
      slot('ST', 'ST', 'FWD', 0.64, 0.5),
    ],
  },
  '4-3-3': {
    name: '4-3-3',
    slots: [
      GK,
      slot('LB', 'FB', 'DEF', 0.2, 0.12),
      slot('CB', 'CB', 'DEF', 0.17, 0.37),
      slot('CB', 'CB', 'DEF', 0.17, 0.63),
      slot('RB', 'FB', 'DEF', 0.2, 0.88),
      slot('CM', 'CM', 'MID', 0.42, 0.27),
      slot('CDM', 'DM', 'MID', 0.34, 0.5),
      slot('CM', 'CM', 'MID', 0.42, 0.73),
      slot('LW', 'W', 'FWD', 0.6, 0.12),
      slot('ST', 'ST', 'FWD', 0.66, 0.5),
      slot('RW', 'W', 'FWD', 0.6, 0.88),
    ],
  },
  '4-4-2': {
    name: '4-4-2',
    slots: [
      GK,
      slot('LB', 'FB', 'DEF', 0.2, 0.12),
      slot('CB', 'CB', 'DEF', 0.17, 0.37),
      slot('CB', 'CB', 'DEF', 0.17, 0.63),
      slot('RB', 'FB', 'DEF', 0.2, 0.88),
      slot('LM', 'WM', 'MID', 0.44, 0.1),
      slot('CM', 'CM', 'MID', 0.4, 0.37),
      slot('CM', 'CM', 'MID', 0.4, 0.63),
      slot('RM', 'WM', 'MID', 0.44, 0.9),
      slot('ST', 'ST', 'FWD', 0.64, 0.38),
      slot('ST', 'ST', 'FWD', 0.64, 0.62),
    ],
  },
  '3-5-2': {
    name: '3-5-2',
    slots: [
      GK,
      slot('CB', 'CB', 'DEF', 0.19, 0.25),
      slot('CB', 'CB', 'DEF', 0.16, 0.5),
      slot('CB', 'CB', 'DEF', 0.19, 0.75),
      slot('LWB', 'WB', 'DEF', 0.4, 0.06),
      slot('CM', 'CM', 'MID', 0.42, 0.3),
      slot('CDM', 'DM', 'MID', 0.34, 0.5),
      slot('CM', 'CM', 'MID', 0.42, 0.7),
      slot('RWB', 'WB', 'DEF', 0.4, 0.94),
      slot('ST', 'ST', 'FWD', 0.64, 0.38),
      slot('ST', 'ST', 'FWD', 0.64, 0.62),
    ],
  },
}

export const FORMATION_NAMES = Object.keys(FORMATIONS) as FormationName[]
export const DEFAULT_FORMATION: FormationName = '4-2-3-1'

// ── Positional fit ───────────────────────────────────────────────────────────

const FIT: Record<Position, Record<Position, number>> = {
  GK: { GK: 1, DEF: 0.25, MID: 0.25, FWD: 0.25 },
  DEF: { GK: 0.2, DEF: 1, MID: 0.85, FWD: 0.65 },
  MID: { GK: 0.2, DEF: 0.85, MID: 1, FWD: 0.88 },
  FWD: { GK: 0.2, DEF: 0.65, MID: 0.88, FWD: 1 },
}

export const positionFit = (player: PlayerData, slotPos: Position) => FIT[player.position][slotPos]

/**
 * Places players into formation slots: natural position first (input order
 * preserved), then fills any gap with the best-fitting leftover player.
 * Slots with nobody to fill them are `null`.
 */
export function assignPlayers(formation: Formation, players: PlayerData[]): Array<PlayerData | null> {
  const queues: Record<Position, PlayerData[]> = { GK: [], DEF: [], MID: [], FWD: [] }
  for (const p of players) queues[p.position].push(p)

  const result: Array<PlayerData | null> = formation.slots.map((s) => queues[s.pos].shift() ?? null)
  const leftovers = (Object.values(queues) as PlayerData[][]).flat()

  result.forEach((player, i) => {
    if (player || leftovers.length === 0) return
    const target = formation.slots[i]
    let bestIdx = 0
    let bestScore = -1
    leftovers.forEach((candidate, idx) => {
      const score = positionFit(candidate, target.pos) * candidate.stats.overall
      if (score > bestScore) {
        bestScore = score
        bestIdx = idx
      }
    })
    result[i] = leftovers.splice(bestIdx, 1)[0]
  })

  return result
}

/** Most natural named formation for a starting XI (by DEF/MID/FWD counts). */
export function inferFormation(starters: PlayerData[]): FormationName {
  const count = (pos: Position) => starters.filter((p) => p.position === pos).length
  const def = count('DEF')
  const mid = count('MID')
  const fwd = count('FWD')
  if (def === 3) return '3-5-2'
  if (mid >= 5) return '4-2-3-1'
  if (fwd >= 3) return '4-3-3'
  return fwd === 2 ? '4-4-2' : '4-3-3'
}

// ── Lineup management ────────────────────────────────────────────────────────

export function buildLineup(team: TeamData, formation: FormationName = DEFAULT_FORMATION): Lineup {
  const placed = assignPlayers(FORMATIONS[formation], team.startingXI).filter((p): p is PlayerData => p !== null)
  return {
    formation,
    slotIds: placed.map((p) => p.id),
    benchIds: team.substitutes.map((p) => p.id),
  }
}

export function playerIndex(team: TeamData): Record<string, PlayerData> {
  const index: Record<string, PlayerData> = {}
  for (const p of [...team.startingXI, ...team.substitutes]) index[p.id] = p
  return index
}

export function changeFormation(
  lineup: Lineup,
  formation: FormationName,
  players: Record<string, PlayerData>,
): Lineup {
  const current = lineup.slotIds.map((id) => players[id])
  const placed = assignPlayers(FORMATIONS[formation], current).filter((p): p is PlayerData => p !== null)
  return { ...lineup, formation, slotIds: placed.map((p) => p.id) }
}

/** Swap two players wherever they are (pitch slot or bench). */
export function swapPlayers(lineup: Lineup, idA: string, idB: string): Lineup {
  if (idA === idB) return lineup
  const slotIds = [...lineup.slotIds]
  const benchIds = [...lineup.benchIds]

  const locate = (id: string): [string[], number] | null => {
    const s = slotIds.indexOf(id)
    if (s >= 0) return [slotIds, s]
    const b = benchIds.indexOf(id)
    if (b >= 0) return [benchIds, b]
    return null
  }

  const a = locate(idA)
  const b = locate(idB)
  if (!a || !b) return lineup
  ;[a[0][a[1]], b[0][b[1]]] = [idB, idA]
  return { ...lineup, slotIds, benchIds }
}

/** Returns an error message, or null when the lineup is valid. */
export function validateLineup(lineup: Lineup, players: Record<string, PlayerData>): string | null {
  const ids = [...lineup.slotIds, ...lineup.benchIds]
  if (ids.some((id) => !players[id])) return 'The squad contains an unknown player.'
  if (new Set(ids).size !== ids.length) return 'A player appears more than once in the squad.'
  if (lineup.slotIds.length !== 11) return 'A starting XI needs exactly 11 players.'

  const starters = lineup.slotIds.map((id) => players[id])
  const keepers = starters.filter((p) => p.position === 'GK')
  if (keepers.length === 0) return 'Your XI has no goalkeeper. Swap one into the team before kick-off.'
  if (keepers.length > 1) return 'Your XI has more than one goalkeeper. Only one is allowed.'
  if (starters[0].position !== 'GK') return 'The goalkeeper must stay in the goalkeeper slot.'
  return null
}

// ── Team ratings for the tactics board / AI ──────────────────────────────────

type Unit = 'att' | 'mid' | 'def'

const KIND_WEIGHTS: Record<SlotKind, Record<Unit, number>> = {
  GK: { att: 0, mid: 0, def: 1.2 },
  CB: { att: 0, mid: 0.1, def: 1 },
  FB: { att: 0.2, mid: 0.2, def: 0.9 },
  WB: { att: 0.4, mid: 0.4, def: 0.6 },
  DM: { att: 0.05, mid: 0.9, def: 0.6 },
  CM: { att: 0.3, mid: 1, def: 0.3 },
  AM: { att: 0.8, mid: 0.7, def: 0.05 },
  WM: { att: 0.5, mid: 0.8, def: 0.2 },
  W: { att: 1, mid: 0.3, def: 0.05 },
  ST: { att: 1.2, mid: 0.2, def: 0 },
}

function unitMetric(player: PlayerData, unit: Unit): number {
  const { pace, shooting, passing, tackling } = player.stats
  if (unit === 'att') return 0.4 * shooting + 0.3 * pace + 0.3 * passing
  if (unit === 'mid') return 0.45 * passing + 0.25 * tackling + 0.15 * shooting + 0.15 * pace
  return player.position === 'GK'
    ? 0.6 * tackling + 0.25 * passing + 0.15 * pace
    : 0.5 * tackling + 0.25 * pace + 0.25 * passing
}

export function computeRatings(formation: FormationName, starters: PlayerData[]): UnitRatings {
  const slots = FORMATIONS[formation].slots
  const out: Record<Unit, number> = { att: 0, mid: 0, def: 0 }
  for (const unit of ['att', 'mid', 'def'] as Unit[]) {
    let num = 0
    let den = 0
    slots.forEach((s, i) => {
      const player = starters[i]
      if (!player) return
      const w = KIND_WEIGHTS[s.kind][unit]
      num += w * unitMetric(player, unit) * positionFit(player, s.pos)
      den += w
    })
    out[unit] = den === 0 ? 0 : (num / den) * 10
  }
  return {
    attack: out.att,
    midfield: out.mid,
    defence: out.def,
    overall: 0.3 * out.att + 0.35 * out.mid + 0.35 * out.def,
  }
}

const clampRating = (n: number) => Math.max(1, Math.min(99, Math.round(n)))

/**
 * The dataset ratings describe each club's default XI. For an edited lineup
 * they move by however much the computed ratings shifted from that default.
 */
export function adjustRatings(base: UnitRatings, current: UnitRatings, baseline: UnitRatings): UnitRatings {
  return {
    attack: clampRating(base.attack + current.attack - baseline.attack),
    midfield: clampRating(base.midfield + current.midfield - baseline.midfield),
    defence: clampRating(base.defence + current.defence - baseline.defence),
    overall: clampRating(base.overall + current.overall - baseline.overall),
  }
}

// ── Setup builders ───────────────────────────────────────────────────────────

/** Default (dataset) setup for a club: its XI in its natural formation. */
export function defaultSide(team: TeamData, kit: SideSetup['kit'], gkColour: string): SideSetup {
  const formation = team.slug === 'oxford-united' ? DEFAULT_FORMATION : inferFormation(team.startingXI)
  const placed = assignPlayers(FORMATIONS[formation], team.startingXI).filter((p): p is PlayerData => p !== null)
  return {
    team,
    formation,
    lineup: placed,
    bench: team.substitutes,
    kit,
    gkColour,
    ratings: team.ratings,
  }
}

/** Builds both sides of a fixture, applying kit-clash avoidance. */
export function buildMatchSides(
  home: TeamData,
  away: TeamData,
  homeOverride?: { lineup: Lineup },
  awayOverride?: { lineup: Lineup },
): { home: SideSetup; away: SideSetup } {
  const kits = selectMatchKits(home.kits, away.kits)
  const apply = (team: TeamData, kit: SideSetup['kit'], gk: string, override?: { lineup: Lineup }): SideSetup => {
    const base = defaultSide(team, kit, gk)
    if (!override) return base
    const index = playerIndex(team)
    const lineup = override.lineup.slotIds.map((id) => index[id])
    const bench = override.lineup.benchIds.map((id) => index[id])
    const baseline = computeRatings(base.formation, base.lineup)
    const current = computeRatings(override.lineup.formation, lineup)
    return {
      ...base,
      formation: override.lineup.formation,
      lineup,
      bench,
      ratings: adjustRatings(team.ratings, current, baseline),
    }
  }
  return {
    home: apply(home, kits.home, kits.homeGk, homeOverride),
    away: apply(away, kits.away, kits.awayGk, awayOverride),
  }
}
