import { FORMATIONS } from '../formations'
import type { SlotKind } from '../types'
import { BOX_DEPTH, BOX_HALF, CX, CY, GOAL_HALF, PEN_SPOT, PITCH_H, PITCH_W } from './constants'
import type { Athlete, Side } from './entities'
import { angleTo, clamp, dist, distToSegment } from './math'
import type { Match, SetPiece } from './match'
import { powerForDistance } from './physics'
import { TUNING } from './tuning'

const PULL: Record<SlotKind, number> = {
  GK: 0, CB: 0.22, FB: 0.26, WB: 0.3, DM: 0.3, CM: 0.36, AM: 0.4, WM: 0.4, W: 0.42, ST: 0.45,
}
const PUSH: Record<SlotKind, number> = {
  GK: 0, CB: 0.5, FB: 0.7, WB: 0.9, DM: 0.8, CM: 1, AM: 1.1, WM: 1.1, W: 1.2, ST: 1.3,
}
const SQUEEZE: Record<SlotKind, number> = {
  GK: 0, CB: 0.14, FB: 0.1, WB: 0.08, DM: 0.2, CM: 0.22, AM: 0.2, WM: 0.1, W: 0.1, ST: 0.14,
}

export interface Point {
  x: number
  y: number
}

export function moveTo(a: Athlete, x: number, y: number, speed = 1) {
  const dx = x - a.x
  const dy = y - a.y
  const d = Math.hypot(dx, dy)
  if (d < 3) {
    a.cx = 0
    a.cy = 0
    return
  }
  const s = Math.min(1, d / 22) * speed
  a.cx = (dx / d) * s
  a.cy = (dy / d) * s
}

/** Where a player wants to stand given the formation, the ball and who has possession. */
export function anchorFor(m: Match, a: Athlete): Point {
  const team = m.teams[a.side]
  const opp = m.teams[1 - a.side]
  const slot = FORMATIONS[team.formation].slots[a.slot]
  if (!slot) return { x: a.x, y: a.y }

  const dir = team.attackDir
  const ball = m.ball
  const bf = dir === 1 ? ball.x / PITCH_W : 1 - ball.x / PITCH_W
  const inPoss = m.dead ? m.piece?.side === a.side : m.poss === a.side
  const edge = clamp((team.ratings.attack - opp.ratings.defence) / 100, -0.15, 0.15)
  const push = (inPoss ? 0.085 : -0.045) + edge * 0.3

  let fx = slot.x + (bf - slot.x) * PULL[slot.kind] + push * PUSH[slot.kind]
  const maxFx = slot.kind === 'CB' || slot.kind === 'FB' ? 0.6 : 0.94
  fx = clamp(fx, 0.06, maxFx)

  let y = dir === 1 ? slot.y * PITCH_H : (1 - slot.y) * PITCH_H
  y += (ball.y - y) * SQUEEZE[slot.kind]

  return { x: dir === 1 ? fx * PITCH_W : (1 - fx) * PITCH_W, y: clamp(y, 14, PITCH_H - 14) }
}

function nearestOpponent(m: Match, a: Athlete, x = a.x, y = a.y): { o: Athlete | null; d: number } {
  let best: Athlete | null = null
  let bd = 1e9
  for (const o of m.teams[1 - a.side].athletes) {
    if (!o.onPitch) continue
    const d = dist(o.x, o.y, x, y)
    if (d < bd) {
      bd = d
      best = o
    }
  }
  return { o: best, d: bd }
}

export interface PassPlan {
  target: Athlete
  angle: number
  power: number
  lob: boolean
}

export const lobPower = (d: number) => clamp((d / 1.35 - 150) / 330, 0.3, 1)

/** Picks a reasonable pass for an AI ball carrier, or null if nothing looks good. */
export function choosePass(m: Match, a: Athlete, allowBack = true, minScore = -60): PassPlan | null {
  const team = m.teams[a.side]
  const dir = team.attackDir
  const opps = m.teams[1 - a.side].athletes.filter((o) => o.onPitch)
  let best: PassPlan | null = null
  let bestScore = -1e9

  for (const t of team.athletes) {
    if (t === a || !t.onPitch || t.isKeeper) continue
    const d = dist(a.x, a.y, t.x, t.y)
    if (d < 45 || d > 540) continue
    const lead = clamp(d / 300, 0, 0.8)
    const lx = clamp(t.x + t.vx * lead, 8, PITCH_W - 8)
    const ly = clamp(t.y + t.vy * lead, 8, PITCH_H - 8)
    const prog = dir * (lx - a.x)
    if (!allowBack && prog < -20) continue

    let open = 90
    let block = 0
    for (const o of opps) {
      open = Math.min(open, dist(o.x, o.y, lx, ly))
      if (dist(o.x, o.y, a.x, a.y) > 14 && distToSegment(o.x, o.y, a.x, a.y, lx, ly) < 16) block++
    }

    const score = prog * 0.55 + open * 1.1 - d * 0.12 - block * 140 + m.rng() * 35
    if (score > bestScore) {
      bestScore = score
      const lob = d > 300 || (block > 0 && d > 160)
      best = {
        target: t,
        angle: angleTo(a.x, a.y, lx, ly),
        power: lob ? lobPower(d) : powerForDistance(d + 55),
        lob,
      }
    }
  }
  return bestScore > minScore ? best : null
}

function shootAt(m: Match, a: Athlete, power = 0.65 + m.rng() * 0.35) {
  const gx = m.goalX(a.side)
  const gk = m.keeperOf((1 - a.side) as Side)
  const away = gk ? (gk.y > CY ? -1 : 1) : m.rng() < 0.5 ? -1 : 1
  const aimY = CY + away * (GOAL_HALF - 12) * (0.45 + m.rng() * 0.55)
  m.doShoot(a, angleTo(a.x, a.y, gx, aimY), power)
}

function ownerAI(m: Match, a: Athlete, dt: number) {
  const gx = m.goalX(a.side)
  a.holdT += dt
  a.think -= dt

  const { o: nearOpp, d: nd } = nearestOpponent(m, a)

  // Dribble towards goal, drifting to the middle and sidestepping defenders.
  const dGoal = dist(a.x, a.y, gx, CY)
  const tx = gx
  const ty = dGoal > 340 ? a.y + (CY - a.y) * 0.4 : CY
  let dx = tx - a.x
  let dy = ty - a.y
  const dl = Math.hypot(dx, dy) || 1
  dx /= dl
  dy /= dl
  for (const o of m.teams[1 - a.side].athletes) {
    if (!o.onPitch) continue
    const d = dist(o.x, o.y, a.x, a.y)
    if (d < 55 && d > 0.1) {
      const ahead = (o.x - a.x) * dx + (o.y - a.y) * dy
      if (ahead > -8) {
        const k = ((55 - d) / 55) * 1.6
        dx -= ((o.x - a.x) / d) * k
        dy -= ((o.y - a.y) / d) * k
      }
    }
  }
  if (a.y < 36) dy += 0.8
  if (a.y > PITCH_H - 36) dy -= 0.8
  const dm = Math.hypot(dx, dy) || 1
  a.cx = dx / dm
  a.cy = dy / dm
  a.sprinting = nd > 50

  if (a.think > 0) return
  a.think = 0.16 + m.rng() * 0.14

  const range = 270 + 15 * a.shooting
  if (a.holdT > 0.15 && dGoal < range && Math.abs(a.y - CY) < 330) {
    let blockers = 0
    for (const o of m.teams[1 - a.side].athletes) {
      if (o.onPitch && !o.isKeeper && distToSegment(o.x, o.y, a.x, a.y, gx, CY) < 14) blockers++
    }
    const chance = 0.5 + 0.04 * a.shooting + (dGoal < 170 ? 0.25 : 0) - blockers * 0.3
    if (m.rng() < chance) {
      shootAt(m, a)
      return
    }
  }

  const pressured = nearOpp !== null && nd < 30
  const wantPass =
    (pressured && a.holdT > 0.3) || a.holdT > 1.3 + m.rng() * 0.8 || (a.holdT > 0.5 && m.rng() < 0.1)
  if (wantPass) {
    const plan = choosePass(m, a, true)
    if (plan) {
      m.doPass(a, plan.angle, plan.power, plan.lob)
      return
    }
    if (a.holdT > 2.2) {
      // Nothing on: hoof it upfield.
      m.doPass(a, angleTo(a.x, a.y, gx, CY + (m.rng() - 0.5) * 300), 0.9, true)
    }
  }
}

const SMOTHER_RANGE = 46

function keeperAI(m: Match, a: Athlete, dt: number) {
  const team = m.teams[a.side]
  const b = m.ball
  const inward = team.attackDir
  const gx = m.ownGoalX(a.side)

  if (b.owner === a) {
    a.holdT += dt
    a.cx = 0
    a.cy = 0
    if (a.holdT > 0.9 + a.think) {
      const plan = choosePass(m, a, false, -120)
      if (plan) m.doPass(a, plan.angle, plan.power, plan.lob || plan.power > 0.7)
      else m.doPass(a, angleTo(a.x, a.y, CX, CY + (m.rng() - 0.5) * 400), 0.9, true)
    }
    return
  }

  if (m.incoming && m.incoming.side === a.side) {
    m.keeperDive(a)
    return
  }

  if (m.dead && m.piece?.type === 'penalty') {
    moveTo(a, gx + inward * 4, CY, 0.8)
    return
  }

  if (TUNING.keeperSmother && !m.dead && b.owner && b.owner.side !== a.side) {
    const o = b.owner
    const oRel = inward * (o.x - gx)
    const inBox = Math.abs(o.y - CY) < BOX_HALF && oRel < BOX_DEPTH && oRel > -4
    const gap = dist(a.x, a.y, b.x, b.y)
    if (inBox && gap < SMOTHER_RANGE) {
      if (a.action === 'idle' && a.tackleCd <= 0 && m.rng() < 8 * dt) {
        m.keeperSmother(a)
        return
      }
      // Close enough to go in: stay tight rather than backing off the line.
      moveTo(a, b.x, b.y, 1)
      a.sprinting = true
      return
    }
  }

  const rel = inward * (b.x - gx)
  const inBox = Math.abs(b.y - CY) < BOX_HALF && rel < BOX_DEPTH && rel > -4
  if (inBox && !b.owner && !m.dead && Math.hypot(b.vx, b.vy) < 230) {
    const mine = dist(a.x, a.y, b.x, b.y)
    const { d: od } = nearestOpponent(m, a, b.x, b.y)
    let mateD = 1e9
    for (const t of team.athletes) if (t.onPitch && t !== a) mateD = Math.min(mateD, dist(t.x, t.y, b.x, b.y))
    if (mine < od + 6 && mine < mateD + 10) {
      moveTo(a, b.x, b.y, 1)
      a.sprinting = true
      return
    }
  }

  const bd = dist(b.x, b.y, gx, CY)
  if (TUNING.keeperAngles) {
    // Stand on the line from goal centre to the ball, and close down a lone attacker.
    const rel2 = inward * (b.x - gx)
    const ul = bd || 1
    let depth = 12 + clamp((420 - bd) * 0.025, 0, 10)
    const carrier = b.owner && b.owner.side !== a.side ? b.owner : null
    if (carrier && bd < 240) {
      const covered = team.athletes.some(
        (t) =>
          t !== a &&
          t.onPitch &&
          !t.isKeeper &&
          dist(t.x, t.y, gx, CY) < bd - 8 &&
          dist(t.x, t.y, carrier.x, carrier.y) < 70,
      )
      if (!covered) depth = clamp(bd * 0.32, 26, 62)
    }
    const tx = gx + inward * Math.max(4, (rel2 / ul) * depth)
    const ty2 = CY + clamp(((b.y - CY) / ul) * depth, -GOAL_HALF + 8, GOAL_HALF - 8)
    moveTo(a, tx, ty2, depth > 30 ? 1 : 0.9)
    return
  }
  const depth = 12 + clamp((420 - bd) * 0.025, 0, 10)
  const ty = CY + clamp((b.y - CY) * 0.28, -GOAL_HALF + 10, GOAL_HALF - 10)
  moveTo(a, gx + inward * depth, ty, 0.9)
}

function chasePoint(m: Match, a: Athlete): Point {
  const d = dist(a.x, a.y, m.ball.x, m.ball.y)
  const t = Math.min(1.2, d / (a.maxSpeed * 1.1))
  return m.predict(t)
}

function deadBallAI(m: Match, a: Athlete) {
  const piece = m.piece
  const team = m.teams[a.side]
  let p = anchorFor(m, a)

  if (piece && piece.type === 'corner') {
    const goalSide: Side = (1 - piece.side) as Side
    const gx = m.ownGoalX(goalSide)
    const inward = m.teams[goalSide].attackDir
    const n = a.slot % 5
    const slotKind = FORMATIONS[team.formation].slots[a.slot]?.kind
    const attacking = a.side === piece.side
    const involved = slotKind !== 'GK' && (attacking ? slotKind !== 'FB' && slotKind !== 'WB' : true)
    if (involved) {
      const tx = gx + inward * (70 + (a.slot % 2) * 36 - (attacking ? 0 : 16))
      const ty = CY + (n - 2) * 38 + (attacking ? 0 : 8)
      p = { x: tx, y: ty }
    }
  }
  moveTo(a, p.x, p.y, 0.9)
}

/** The first on-pitch striker and the first wide or attacking midfielder act as the side's runners. */
function isRunner(m: Match, a: Athlete): boolean {
  const team = m.teams[a.side]
  const slots = FORMATIONS[team.formation].slots
  const kind = slots[a.slot]?.kind
  if (kind !== 'ST' && kind !== 'W' && kind !== 'WM' && kind !== 'AM') return false
  const group = (k: SlotKind) => (kind === 'ST' ? k === 'ST' : k === 'W' || k === 'WM' || k === 'AM')
  for (const t of team.athletes) {
    if (!t.onPitch || t.slot < 0 || t.isKeeper) continue
    const k = slots[t.slot]?.kind
    if (k && group(k)) return t === a
  }
  return false
}

/** A diagonal run in behind the last defender, or null when the run is not on. */
function runBehind(m: Match, a: Athlete): Point | null {
  const owner = m.ball.owner
  if (!owner || owner.side !== a.side || owner === a || owner.isKeeper || !isRunner(m, a)) return null
  const dir = m.teams[a.side].attackDir
  const progress = dir === 1 ? owner.x / PITCH_W : 1 - owner.x / PITCH_W
  if (progress > 0.78 || progress < 0.2) return null
  let line = dir === 1 ? 0 : PITCH_W
  let deepest = -1e9
  for (const o of m.teams[1 - a.side].athletes) {
    if (!o.onPitch || o.isKeeper) continue
    const v = dir * o.x
    if (v > deepest) {
      deepest = v
      line = o.x
    }
  }
  const tx = clamp(Math.max(line + dir * 30, a.x), 60, PITCH_W - 60)
  const central = Math.abs(a.y - CY) < 130
  const ty = central ? a.y + (owner.y < CY ? 1 : -1) * 130 : a.y + (CY - a.y) * 0.55
  return { x: tx, y: clamp(ty, 40, PITCH_H - 40) }
}

export function runAI(m: Match, a: Athlete, dt: number): void {
  a.cx = 0
  a.cy = 0
  a.sprinting = false
  if (a.frozen) return
  if (a.action !== 'idle' && a.action !== 'kick') return
  if (a.isKeeper) {
    keeperAI(m, a, dt)
    return
  }
  if (m.dead) {
    deadBallAI(m, a)
    return
  }
  if (m.ball.owner === a) {
    ownerAI(m, a, dt)
    return
  }

  a.think -= dt
  const b = m.ball
  const team = m.teams[a.side]

  if (!b.owner) {
    const chase = m.chasers[a.side]
    if (chase[0] === a || (chase[1] === a && Math.hypot(b.vx, b.vy) > 140)) {
      const p = chasePoint(m, a)
      moveTo(a, p.x, p.y, 1)
      a.sprinting = true
      return
    }
  } else if (b.owner.side !== a.side) {
    const press = m.pressers[a.side]
    if (press[0] === a || press[1] === a) {
      const o = b.owner
      const first = press[0] === a
      const tx = o.x + o.vx * 0.25
      const ty = o.y + o.vy * 0.25
      const d = dist(a.x, a.y, o.x, o.y)
      moveTo(a, tx, ty, first ? 0.94 : 0.8)
      a.sprinting = first || d > 60
      if (first && d < 36 && a.tackleCd <= 0 && a.think <= 0) {
        a.think = 0.25 + m.rng() * 0.25
        const aggression = 0.05 + a.tackling * 0.014
        if (m.rng() < aggression) {
          a.facing = angleTo(a.x, a.y, o.x + o.vx * 0.15, o.y + o.vy * 0.15)
          m.startSlide(a)
        }
      }
      return
    }
  }

  const anchor = anchorFor(m, a)
  const slot = FORMATIONS[team.formation].slots[a.slot]
  const inPoss = m.poss === a.side
  let tx = anchor.x
  let ty = anchor.y

  if (inPoss) {
    const run = TUNING.offBallRuns ? runBehind(m, a) : null
    if (run) {
      moveTo(a, run.x, run.y, 1)
      a.sprinting = true
      return
    }
    if (slot && (slot.kind === 'ST' || slot.kind === 'W' || slot.kind === 'AM' || slot.kind === 'WM')) {
      tx += team.attackDir * (26 + 30 * Math.sin(m.time * 0.6 + a.slot))
      ty += Math.sin(m.time * 0.9 + a.slot * 2) * 28
    } else {
      ty += Math.sin(m.time * 0.7 + a.slot) * 14
    }
  } else if (slot && slot.kind !== 'ST' && slot.kind !== 'W') {
    // Mark the nearest opponent inside our patch, staying goal-side.
    const { o, d } = nearestOpponent(m, a, anchor.x, anchor.y)
    if (o && d < 75 && !o.isKeeper) {
      const gx = m.ownGoalX(a.side)
      const gdx = gx - o.x
      const gdy = CY - o.y
      const gl = Math.hypot(gdx, gdy) || 1
      tx = o.x + (gdx / gl) * 16
      ty = o.y + (gdy / gl) * 16
    }
  }

  moveTo(a, clamp(tx, 10, PITCH_W - 10), clamp(ty, 10, PITCH_H - 10), 0.92)
}

export interface PiecePlan {
  kind: 'pass' | 'shoot' | 'throw'
  angle: number
  power: number
  lob: boolean
}

/** What an AI taker does with a dead ball. */
export function planSetPiece(m: Match, piece: SetPiece): PiecePlan {
  const a = piece.taker
  const gx = m.goalX(a.side)
  const dGoal = dist(a.x, a.y, gx, CY)

  switch (piece.type) {
    case 'penalty': {
      const gk = m.keeperOf((1 - a.side) as Side)
      const away = gk && gk.y !== CY ? (gk.y > CY ? -1 : 1) : m.rng() < 0.5 ? -1 : 1
      const side = m.rng() < 0.7 ? away : -away
      const aimY = CY + side * (GOAL_HALF - 14)
      return { kind: 'shoot', angle: angleTo(a.x, a.y, gx, aimY), power: 0.85, lob: false }
    }
    case 'corner': {
      const goalSide = m.teams[a.side].attackDir
      const tx = gx - goalSide * (PEN_SPOT * 0.9 + m.rng() * 30)
      const ty = CY + (m.rng() - 0.5) * 120
      const d = dist(a.x, a.y, tx, ty)
      return { kind: 'pass', angle: angleTo(a.x, a.y, tx, ty), power: lobPower(d), lob: true }
    }
    case 'freekick': {
      if (dGoal < 340 && m.rng() < 0.35 + a.shooting * 0.04) {
        return { kind: 'shoot', angle: angleTo(a.x, a.y, gx, CY + (m.rng() - 0.5) * GOAL_HALF), power: 0.9, lob: false }
      }
      const plan = choosePass(m, a, true, -150)
      if (plan) return { kind: 'pass', angle: plan.angle, power: plan.power, lob: plan.lob }
      return { kind: 'pass', angle: angleTo(a.x, a.y, gx, CY), power: 0.8, lob: true }
    }
    case 'goalkick': {
      const plan = choosePass(m, a, false, -200)
      if (plan) return { kind: 'pass', angle: plan.angle, power: Math.max(plan.power, 0.7), lob: true }
      return { kind: 'pass', angle: angleTo(a.x, a.y, CX, CY + (m.rng() - 0.5) * 300), power: 0.95, lob: true }
    }
    case 'throw':
    default: {
      const plan = choosePass(m, a, true, -250)
      if (plan) {
        const d = dist(a.x, a.y, plan.target.x, plan.target.y)
        return { kind: 'throw', angle: plan.angle, power: clamp(d / 300, 0.2, 1), lob: true }
      }
      return { kind: 'throw', angle: angleTo(a.x, a.y, CX, CY), power: 0.5, lob: true }
    }
  }
}

