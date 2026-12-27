import { GRAVITY } from './constants'
import { TUNING } from './tuning'

const BOUNCE = TUNING.bouncyBall ? 0.55 : 0.5

export interface BallState {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  /** Gravity multiplier. */
  g: number
}

/** Ground deceleration: v' = -(GROUND_K * v + GROUND_C). */
export const GROUND_K = 0.6
export const GROUND_C = 120
export const AIR_K = 0.12

/**
 * Advances the ball by dt. Pure: also used to predict flight for keepers and AI.
 * Returns the impact speed when the ball bounced this step (0 otherwise).
 */
export function integrateBall(s: BallState, dt: number): number {
  let impact = 0
  s.vz -= GRAVITY * s.g * dt
  s.z += s.vz * dt
  if (s.z <= 0) {
    s.z = 0
    if (s.vz < -55) {
      impact = -s.vz
      s.vz = -s.vz * BOUNCE
    } else {
      s.vz = 0
    }
  }

  const speed = Math.hypot(s.vx, s.vy)
  if (speed > 0) {
    const grounded = s.z <= 0.01
    const next = grounded ? Math.max(0, speed - (GROUND_K * speed + GROUND_C) * dt) : speed * Math.exp(-AIR_K * dt)
    const f = next / speed
    s.vx *= f
    s.vy *= f
    if (grounded && next < 4) {
      s.vx = 0
      s.vy = 0
    }
  }
  s.x += s.vx * dt
  s.y += s.vy * dt
  return impact
}

/** Total ground-roll distance of a ball launched at v0. */
export function rollDistance(v0: number): number {
  if (v0 <= 0) return 0
  const cOverK = GROUND_C / GROUND_K
  const tStop = Math.log(1 + (GROUND_K * v0) / GROUND_C) / GROUND_K
  return ((v0 + cOverK) / GROUND_K) * (1 - Math.exp(-GROUND_K * tStop)) - cOverK * tStop
}

/** Pass launch speed for a given 0..1 power. */
export const passSpeed = (power: number) => 150 + 330 * power

/** Power (0.12..1) needed for a ground pass to roll `distance` pixels. */
export function powerForDistance(distance: number): number {
  let lo = 0.12
  let hi = 1
  if (rollDistance(passSpeed(hi)) <= distance) return 1
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2
    if (rollDistance(passSpeed(mid)) < distance) lo = mid
    else hi = mid
  }
  return hi
}

export interface LineCrossing {
  t: number
  x: number
  y: number
  z: number
}

/** First time the ball reaches the vertical line x = lineX, or null if it never does. */
export function projectToLine(from: BallState, lineX: number, maxT = 2.4): LineCrossing | null {
  const s = { ...from }
  const dt = 1 / 60
  for (let t = 0; t < maxT; t += dt) {
    const px = s.x
    const py = s.y
    integrateBall(s, dt)
    if ((px - lineX) * (s.x - lineX) <= 0 && px !== s.x) {
      const f = (lineX - px) / (s.x - px)
      return { t: t + dt * f, x: lineX, y: py + (s.y - py) * f, z: s.z }
    }
    if (s.vx === 0 && s.vy === 0 && s.z === 0) return null
  }
  return null
}

/** Ball position after t seconds of free flight. */
export function predictAt(from: BallState, t: number): { x: number; y: number } {
  const s = { ...from }
  const dt = 1 / 30
  for (let e = 0; e < t; e += dt) integrateBall(s, Math.min(dt, t - e))
  return { x: s.x, y: s.y }
}
