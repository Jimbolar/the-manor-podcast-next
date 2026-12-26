/**
 * Headless Manor Ball engine test / balance simulation.
 *
 *   npm run test:manor-ball            # full test suite + a batch of simulated matches
 *   npm run test:manor-ball -- 40      # simulate 40 matches
 *
 * The engine has no DOM dependencies, so whole matches can run in Node with
 * every player AI-controlled.
 */
import { loadFixtures, loadTeams } from '../lib/manorBall/data'
import { evaluateFixtures } from '../lib/manorBall/fixtures'
import {
  FORMATION_NAMES,
  FORMATIONS,
  buildLineup,
  buildMatchSides,
  changeFormation,
  playerIndex,
  swapPlayers,
  validateLineup,
} from '../lib/manorBall/formations'
import { colourDistance, selectMatchKits } from '../lib/manorBall/kits'
import { Match } from '../lib/manorBall/engine/match'
import { DEFAULT_MATCH_CONFIG, PITCH_H, PITCH_W } from '../lib/manorBall/engine/constants'
import type { MatchSetup } from '../lib/manorBall/types'

let failures = 0
let checks = 0
function check(name: string, ok: boolean, detail = '') {
  checks++
  if (!ok) {
    failures++
    console.log(`  FAIL  ${name}${detail ? ` (${detail})` : ''}`)
  }
}

const teams = loadTeams()
const slugs = Object.keys(teams)
const OXFORD = 'oxford-united'

function makeSetup(homeSlug: string, awaySlug: string): MatchSetup {
  const sides = buildMatchSides(teams[homeSlug], teams[awaySlug])
  return { ...sides, controlledSide: homeSlug === OXFORD ? 0 : 1 }
}

// ── Data ─────────────────────────────────────────────────────────────────────
console.log('Data')
check('24 teams', slugs.length === 24)
for (const t of Object.values(teams)) {
  check(`${t.slug}: 11 starters`, t.startingXI.length === 11)
  check(`${t.slug}: exactly one starting GK`, t.startingXI.filter((p) => p.position === 'GK').length === 1)
}

// ── Fixtures ─────────────────────────────────────────────────────────────────
console.log('Fixtures')
const fixtures = loadFixtures(teams)
check('fixtures load', fixtures.length > 20, String(fixtures.length))
check('fixtures sorted', fixtures.every((f, i) => i === 0 || fixtures[i - 1].kickoffMs <= f.kickoffMs))
check('Oxford in every fixture', fixtures.every((f) => f.home === OXFORD || f.away === OXFORD))
{
  const before = evaluateFixtures(fixtures, fixtures[0].kickoffMs - 86400e3)
  check('before season: first is playable', before.current?.id === fixtures[0].id)
  check('before season: second is locked', before.next?.id === fixtures[1].id && before.statuses[fixtures[1].id] === 'locked')

  const during = evaluateFixtures(fixtures, fixtures[0].kickoffMs + 60 * 60e3)
  check('during match: still playable', during.current?.id === fixtures[0].id)
  check('unlockAt is the real-world end', during.unlockAtMs === fixtures[0].endsAtMs)

  const after = evaluateFixtures(fixtures, fixtures[0].endsAtMs + 1)
  check('after match: concluded', after.statuses[fixtures[0].id] === 'concluded')
  check('after match: next unlocks', after.current?.id === fixtures[1].id)

  const done = evaluateFixtures(fixtures, fixtures[fixtures.length - 1].endsAtMs + 1)
  check('season over', done.seasonOver && done.current === null)

  const postponed = fixtures.map((f, i) => (i === 0 ? { ...f, status: 'postponed' as const } : f))
  const pp = evaluateFixtures(postponed, fixtures[0].kickoffMs - 1)
  check('postponed fixture skipped', pp.current?.id === fixtures[1].id && pp.statuses[fixtures[0].id] === 'postponed')
}

// ── Tactics ──────────────────────────────────────────────────────────────────
console.log('Tactics')
{
  const ox = teams[OXFORD]
  const idx = playerIndex(ox)
  for (const name of FORMATION_NAMES) {
    check(`${name}: 11 slots`, FORMATIONS[name].slots.length === 11)
    check(`${name}: exactly 1 GK slot`, FORMATIONS[name].slots.filter((s) => s.pos === 'GK').length === 1)
    const lineup = buildLineup(ox, name)
    check(`${name}: default Oxford lineup valid`, validateLineup(lineup, idx) === null, String(validateLineup(lineup, idx)))
  }
  const base = buildLineup(ox)
  const swapped = swapPlayers(base, base.slotIds[1], base.benchIds[0])
  check('swap bench player into XI', swapped.slotIds[1] === base.benchIds[0] && swapped.benchIds[0] === base.slotIds[1])
  const changed = changeFormation(base, '4-3-3', idx)
  check('formation change keeps 11 + GK first', changed.slotIds.length === 11 && idx[changed.slotIds[0]].position === 'GK')
  const noGk = swapPlayers(base, base.slotIds[0], base.benchIds[0])
  check('XI without GK is rejected', validateLineup(noGk, idx) !== null)
}

// ── Kits ─────────────────────────────────────────────────────────────────────
console.log('Kits')
for (const slug of slugs) {
  if (slug === OXFORD) continue
  const kits = selectMatchKits(teams[OXFORD].kits, teams[slug].kits)
  check(`Oxford v ${slug}: shirts distinct`, colourDistance(kits.home.shirt, kits.away.shirt) > 18)
  check(`Oxford v ${slug}: keepers distinct`, colourDistance(kits.homeGk, kits.awayGk) > 18)
}

// ── Match mechanics ──────────────────────────────────────────────────────────
function runMatch(homeSlug: string, awaySlug: string, seed: number, fast = true) {
  const m = new Match(makeSetup(homeSlug, awaySlug), { ...DEFAULT_MATCH_CONFIG }, seed)
  m.autoplay = true
  m.begin()
  const phases = new Set<string>()
  const seen = { throw: 0, goalkick: 0, corner: 0, freekick: 0, penalty: 0 }
  let lastPiece: unknown = null
  let steps = 0
  let nan = false
  let oob = false

  while (m.phase !== 'FULL_TIME' && steps < 60 * 60 * 20) {
    if (m.phase === 'HALF_TIME') m.startSecondHalf()
    m.update(1 / 60)
    steps++
    phases.add(m.phase)
    if (m.piece && m.piece !== lastPiece) {
      seen[m.piece.type]++
      lastPiece = m.piece
    }
    if (steps % 30 === 0) {
      const b = m.ball
      if (![b.x, b.y, b.z, b.vx, b.vy].every(Number.isFinite)) nan = true
      for (const a of m.allAthletes) if (![a.x, a.y, a.vx, a.vy, a.facing].every(Number.isFinite)) nan = true
      for (const a of m.pitchList) if (a.x < -1 || a.x > PITCH_W + 1 || a.y < -20 || a.y > PITCH_H + 20) oob = true
    }
  }
  void fast
  return { m, phases, seen, steps, nan, oob }
}

console.log('Match')
const N = Number(process.argv[2]) || 12
const agg = {
  goals: 0, shots: 0, onTarget: 0, fouls: 0, yellows: 0, reds: 0, corners: 0, subs: 0, injuries: 0,
  throw: 0, goalkick: 0, corner: 0, freekick: 0, penalty: 0, poss: 0, draws: 0, homeWins: 0,
  maxGoals: 0, zeroZero: 0, steps: 0,
}
const startedAt = Date.now()
for (let i = 0; i < N; i++) {
  const home = i % 2 === 0 ? OXFORD : slugs[(i * 7 + 3) % slugs.length]
  let away = i % 2 === 0 ? slugs[(i * 5 + 1) % slugs.length] : OXFORD
  if (home === away) away = slugs[(slugs.indexOf(away) + 1) % slugs.length]
  const { m, phases, seen, nan, oob, steps } = runMatch(home, away, 1000 + i)
  const [h, a] = m.teams
  const total = h.stats.goals + a.stats.goals
  agg.goals += total
  agg.maxGoals = Math.max(agg.maxGoals, total)
  if (total === 0) agg.zeroZero++
  if (h.stats.goals === a.stats.goals) agg.draws++
  if (h.stats.goals > a.stats.goals) agg.homeWins++
  agg.shots += h.stats.shots + a.stats.shots
  agg.onTarget += h.stats.onTarget + a.stats.onTarget
  agg.fouls += h.stats.fouls + a.stats.fouls
  agg.yellows += h.stats.yellows + a.stats.yellows
  agg.reds += h.stats.reds + a.stats.reds
  agg.corners += h.stats.corners + a.stats.corners
  agg.subs += h.stats.subs + a.stats.subs
  agg.injuries += h.stats.injuries + a.stats.injuries
  agg.poss += m.possessionPct(0)
  agg.steps += steps
  for (const k of ['throw', 'goalkick', 'corner', 'freekick', 'penalty'] as const) agg[k] += seen[k]

  check(`match ${i}: reaches FULL_TIME`, m.phase === 'FULL_TIME')
  check(`match ${i}: visits both halves`, phases.has('FIRST_HALF') && phases.has('SECOND_HALF') && phases.has('HALF_TIME'))
  check(`match ${i}: no NaN`, !nan)
  check(`match ${i}: players stay on pitch`, !oob)
  check(`match ${i}: 22 or fewer players`, m.pitchList.length <= 22)
  check(`match ${i}: log goals = score`, m.log.filter((e) => e.type === 'goal').length === total)
  if (i < 3) {
    console.log(
      `  ${h.data.shortName} ${h.stats.goals}-${a.stats.goals} ${a.data.shortName}  shots ${h.stats.shots}/${a.stats.shots}  on target ${h.stats.onTarget}/${a.stats.onTarget}  poss ${m.possessionPct(0)}%  fouls ${h.stats.fouls}/${a.stats.fouls}  sim ${(steps / 3600).toFixed(1)} min`,
    )
  }
}
const per = (n: number) => (n / N).toFixed(2)
console.log(`  ${N} matches in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`)
console.log(`  goals/match ${per(agg.goals)}  max ${agg.maxGoals}  0-0s ${agg.zeroZero}  draws ${agg.draws}  home wins ${agg.homeWins}`)
console.log(`  shots/match ${per(agg.shots)}  on target ${per(agg.onTarget)}  corners ${per(agg.corners)}  fouls ${per(agg.fouls)}`)
console.log(`  yellows ${per(agg.yellows)}  reds ${per(agg.reds)}  injuries ${per(agg.injuries)}  subs ${per(agg.subs)}  home poss ${(agg.poss / N).toFixed(0)}%`)
console.log(`  set pieces/match: throws ${per(agg.throw)} goal kicks ${per(agg.goalkick)} corners ${per(agg.corner)} free kicks ${per(agg.freekick)} pens ${per(agg.penalty)}`)

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
