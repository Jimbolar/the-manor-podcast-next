import type { Fixture, FixtureRecord } from './types'

/** Fallback real-world match length (kick-off to the final whistle plus a buffer). */
export const DEFAULT_MATCH_DURATION_MS = 135 * 60 * 1000

export function toFixture(record: FixtureRecord): Fixture {
  const kickoffMs = Date.parse(record.kickoff)
  const explicitEnd = record.unlockNextAt ? Date.parse(record.unlockNextAt) : NaN
  const endsAtMs = Number.isNaN(explicitEnd) ? kickoffMs + DEFAULT_MATCH_DURATION_MS : explicitEnd
  return { ...record, kickoffMs, endsAtMs }
}

export type FixtureStatus = 'concluded' | 'playable' | 'locked' | 'postponed'

export interface FixtureBoard {
  statuses: Record<string, FixtureStatus>
  /** The single fixture that can be played right now. */
  current: Fixture | null
  /** The fixture that unlocks once `current` has concluded in real life. */
  next: Fixture | null
  /** When `next` unlocks (the end of `current`), in epoch ms. */
  unlockAtMs: number | null
  seasonOver: boolean
}

/**
 * Real-world time is the only gate. The playable fixture is the first
 * (non-postponed) fixture that has not yet concluded; everything after it is
 * locked and everything before it is concluded. Local storage plays no part.
 */
export function evaluateFixtures(fixtures: Fixture[], nowMs: number): FixtureBoard {
  const statuses: Record<string, FixtureStatus> = {}
  let current: Fixture | null = null
  let next: Fixture | null = null

  for (const fixture of fixtures) {
    if (fixture.status === 'postponed') {
      statuses[fixture.id] = 'postponed'
      continue
    }
    if (!current) {
      if (fixture.endsAtMs > nowMs) {
        current = fixture
        statuses[fixture.id] = 'playable'
      } else {
        statuses[fixture.id] = 'concluded'
      }
      continue
    }
    statuses[fixture.id] = 'locked'
    if (!next) next = fixture
  }

  return {
    statuses,
    current,
    next,
    unlockAtMs: current ? current.endsAtMs : null,
    seasonOver: current === null,
  }
}
