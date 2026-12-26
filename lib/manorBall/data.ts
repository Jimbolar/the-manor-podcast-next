import teamsJson from '@/data/manor-ball/league-one-teams-v2.json'
import fixturesJson from '@/data/manor-ball/fixtures.json'
import type { Fixture, FixtureRecord, FixturesFile, TeamsBySlug } from './types'
import { toFixture } from './fixtures'

/**
 * The only module that knows where the Manor Ball JSON lives. Moving or
 * replacing the files later means changing the two imports above.
 */
export const OXFORD_SLUG = 'oxford-united'

export function loadTeams(): TeamsBySlug {
  return teamsJson as unknown as TeamsBySlug
}

export function loadFixtures(teams: TeamsBySlug = loadTeams()): Fixture[] {
  const file = fixturesJson as unknown as FixturesFile
  const fixtures: Fixture[] = []

  for (const record of file.fixtures as FixtureRecord[]) {
    if (!teams[record.home] || !teams[record.away]) {
      console.warn(`[Manor Ball] Skipping fixture "${record.id}": unknown team slug.`)
      continue
    }
    const fixture = toFixture(record)
    if (Number.isNaN(fixture.kickoffMs)) {
      console.warn(`[Manor Ball] Skipping fixture "${record.id}": invalid kickoff.`)
      continue
    }
    fixtures.push(fixture)
  }

  return fixtures.sort((a, b) => a.kickoffMs - b.kickoffMs)
}
