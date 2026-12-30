// ── Source data (league-one-teams-v2.json) ───────────────────────────────────

export type Position = 'GK' | 'DEF' | 'MID' | 'FWD'

export interface PlayerStats {
  pace: number
  shooting: number
  passing: number
  tackling: number
  overall: number
}

export type SkinTone = 'light' | 'medium' | 'dark'
export type HairColour = 'brown' | 'black' | 'blonde' | 'bald'

export interface PlayerData {
  id: string
  name: string
  /** Optional appearance; players without these get a look derived from their id. */
  skin?: SkinTone
  hair?: HairColour
  position: Position
  number: number
  isStarter: boolean
  stats: PlayerStats
}

export interface Kit {
  shirt: string
  trim: string
  shorts: string
  socks: string
}

export interface TeamKits {
  home: Kit
  away: Kit
  third: Kit
  gk: string
}

export interface UnitRatings {
  overall: number
  attack: number
  midfield: number
  defence: number
}

export interface TeamData {
  slug: string
  name: string
  shortName: string
  kits: TeamKits
  ratings: UnitRatings
  startingXI: PlayerData[]
  substitutes: PlayerData[]
}

export type TeamsBySlug = Record<string, TeamData>

// ── Fixtures ─────────────────────────────────────────────────────────────────

export interface FixtureRecord {
  id: string
  competition: string
  matchweek?: number
  /** Team slugs (keys of league-one-teams-v2.json). */
  home: string
  away: string
  /** ISO 8601 with offset. */
  kickoff: string
  venue: string
  /** Optional ISO 8601 time at which the next fixture unlocks. */
  unlockNextAt?: string
  /** Postponed fixtures are skipped until the JSON gives them a new date. */
  status?: 'scheduled' | 'postponed'
}

export interface FixturesFile {
  fixtures: FixtureRecord[]
}

export interface Fixture extends FixtureRecord {
  kickoffMs: number
  /** When the real-world fixture is considered concluded. */
  endsAtMs: number
}

// ── Tactics ──────────────────────────────────────────────────────────────────

export type FormationName = '4-2-3-1' | '4-3-3' | '4-4-2' | '3-5-2'

export type SlotKind = 'GK' | 'CB' | 'FB' | 'WB' | 'DM' | 'CM' | 'AM' | 'WM' | 'W' | 'ST'

export interface FormationSlot {
  label: string
  kind: SlotKind
  pos: Position
  /** Fraction of pitch length from the team's own goal line (0) to the opposition's (1). */
  x: number
  /** Fraction of pitch width from the team's left touchline (0) to its right (1). */
  y: number
}

export interface Formation {
  name: FormationName
  slots: FormationSlot[]
}

export interface Lineup {
  formation: FormationName
  /** Starter ids, indexed by formation slot. */
  slotIds: string[]
  /** Substitute ids in bench order. */
  benchIds: string[]
}

// ── Match setup / results ────────────────────────────────────────────────────

export interface SideSetup {
  team: TeamData
  formation: FormationName
  /** Starters in formation-slot order. */
  lineup: PlayerData[]
  bench: PlayerData[]
  kit: Kit
  gkColour: string
  ratings: UnitRatings
}

export interface MatchSetup {
  home: SideSetup
  away: SideSetup
  /** The side (0 = home, 1 = away) the human controls. Always Oxford United. */
  controlledSide: 0 | 1
}

export interface MatchLogEvent {
  type: 'goal' | 'yellow' | 'red' | 'sub' | 'injury'
  side: 0 | 1
  minute: string
  playerName: string
  detail?: string
}

export interface TeamStats {
  goals: number
  shots: number
  onTarget: number
  fouls: number
  corners: number
  yellows: number
  reds: number
  subs: number
  injuries: number
  /** Seconds of possession. */
  possession: number
}

export interface MatchSummary {
  homeName: string
  awayName: string
  homeGoals: number
  awayGoals: number
  stats: [TeamStats, TeamStats]
  log: MatchLogEvent[]
}

export interface StoredResult extends MatchSummary {
  fixtureId: string
  playedAt: string
}
