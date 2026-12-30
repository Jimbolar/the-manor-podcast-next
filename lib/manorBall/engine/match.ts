import { FORMATIONS, assignPlayers, positionFit } from '../formations'
import type { FormationName, MatchLogEvent, MatchSetup, MatchSummary } from '../types'
import { planSetPiece, runAI } from './ai'
import {
  BAR_H,
  BOX_DEPTH,
  BOX_HALF,
  CX,
  CY,
  DEFAULT_MATCH_CONFIG,
  GAME_SPEED,
  GOAL_DEPTH,
  GOAL_HALF,
  MARGIN,
  PEN_SPOT,
  PITCH_H,
  PITCH_W,
  SIM_DT,
  VIEW_H,
  VIEW_W,
  type MatchConfig,
} from './constants'
import { CHEER_DURATION } from './crowd'
import {
  ACTIONS,
  createBall,
  createTeam,
  type Athlete,
  type Ball,
  type Side,
  type TeamState,
} from './entities'
import { InputController, passPowerFromHold, powerFromHold } from './input'
import { angleDiff, angleTo, clamp, dist, gauss, mulberry32, rotateToward, type Rng } from './math'
import { integrateBall, predictAt, projectToLine } from './physics'
import { TUNING } from './tuning'

export type Phase =
  | 'PRE_MATCH'
  | 'KICK_OFF'
  | 'FIRST_HALF'
  | 'GOAL'
  | 'SET_PIECE'
  | 'INJURY'
  | 'SUBSTITUTION'
  | 'HALF_TIME'
  | 'SECOND_HALF'
  | 'FULL_TIME'
  | 'REPLAY'

export type SfxName =
  | 'kick'
  | 'shoot'
  | 'tackle'
  | 'post'
  | 'whistle'
  | 'goal'
  | 'cheer'
  | 'buildup'
  | 'save'
  | 'card'
  | 'bounce'
  | 'ui'

export type PieceType = 'throw' | 'goalkick' | 'corner' | 'freekick' | 'penalty'

export interface SetPiece {
  type: PieceType
  side: Side
  x: number
  y: number
  taker: Athlete
  t: number
  delay: number
  human: boolean
  wall: Athlete[]
}

export interface Incoming {
  /** The side defending the goal the ball is heading for. */
  side: Side
  result: 'goal' | 'save' | 'parry'
  gkY: number
  react: number
  t: number
}

export interface Banner {
  text: string
  sub?: string
  color: string
  t: number
  dur: number
}

export interface Toast {
  text: string
  t: number
}

interface Restart {
  type: PieceType
  side: Side
  x: number
  y: number
  delay: number
}

type ReplayNext = 'kickoff' | 'fulltime' | 'return'

const REC_MAX = 150
const PICKUP_R = 11
const KEEPER_R = 16
const SLIDE_TIME = 0.55
const MAX_TOASTS = 3
const WOODWORK_SHAKE = 0.22
const AFTERTOUCH_TIME = 0.32
const AFTERTOUCH_TURN = 1.7
const goalFor = (attackDir: 1 | -1) => (attackDir === 1 ? PITCH_W : 0)

export class Match {
  readonly config: MatchConfig
  readonly teams: [TeamState, TeamState]
  readonly ball: Ball
  readonly input = new InputController()
  readonly rng: Rng
  readonly humanSide: Side
  readonly allAthletes: Athlete[]

  /** Everyone controlled by the AI (headless testing). */
  autoplay = false
  paused = false
  onChange: (() => void) | null = null

  /** Subscribe to structural changes (phase, log, roster). Returns an unsubscribe function. */
  subscribe(cb: () => void): () => void {
    this.onChange = cb
    return () => {
      if (this.onChange === cb) this.onChange = null
    }
  }

  phase: Phase = 'PRE_MATCH'
  phaseT = 0
  half: 1 | 2 = 1
  time = 0
  halfT = 0
  addedMin = 0
  private addedDecided = false
  private stopCount = 0
  private resumePhase: Phase = 'FIRST_HALF'
  private acc = 0

  controlled: Athlete | null = null
  poss: Side | null = null
  chasers: Array<[Athlete | null, Athlete | null]> = [
    [null, null],
    [null, null],
  ]
  pressers: Array<[Athlete | null, Athlete | null]> = [
    [null, null],
    [null, null],
  ]
  pitchList: Athlete[] = []

  piece: SetPiece | null = null
  incoming: Incoming | null = null
  kickoffSide: Side = 0
  private kickTaker: Athlete | null = null
  private kickMate: Athlete | null = null
  private pendingRestart: Restart | null = null
  private injuredPlayer: Athlete | null = null
  goalScorer: Athlete | null = null
  /** Set when a goal is scored so the scoring side's supporters celebrate. */
  cheer: { side: Side; t: number } | null = null
  private celebratePoint = { x: CX, y: CY }
  private switchT = 0

  /** Fixed for the whole match: the human side attacks screen-up in the first half and screen-down in the second. */
  private readonly orientation: 1 | -1

  /** Camera origin along the pitch length (the screen shows VIEW_H of it). */
  camX = CX - VIEW_H / 2
  /** Camera origin across the pitch width (the screen shows VIEW_W of it). */
  camY = CY - VIEW_W / 2
  /** Short-lived camera offset used for woodwork shake. */
  shakeX = 0
  shakeY = 0
  private shakeT = 0
  /** Aftertouch: who may still bend the ball and for how long. */
  private curveBy: Athlete | null = null
  private curveT = 0
  private curveShot = false
  private curveUsed = false
  private buildUpT = 0
  private inFinalThird = false
  banner: Banner | null = null
  toasts: Toast[] = []
  log: MatchLogEvent[] = []
  private sfxQueue: SfxName[] = []

  // Replay
  private recent: Float32Array[] = []
  private recCounter = 0
  lastGoalFrames: Float32Array[] | null = null
  private replayFrames: Float32Array[] = []
  private replayIdx = 0
  private replayNext: ReplayNext = 'kickoff'
  private replaySkip = false
  private snapshot: number[] | null = null

  constructor(setup: MatchSetup, config: MatchConfig = DEFAULT_MATCH_CONFIG, seed: number = Date.now()) {
    this.config = config
    this.rng = mulberry32(seed)
    this.humanSide = setup.controlledSide
    this.teams = [createTeam(setup.home, 0, 1), createTeam(setup.away, 1, -1)]
    this.orientation = this.teams[this.humanSide].attackDir
    this.ball = createBall()
    this.allAthletes = [...this.teams[0].athletes, ...this.teams[1].athletes]
    this.refreshPitch()
    this.layoutKickoff(0)
    this.camX = clamp(CX - VIEW_H / 2, -MARGIN, PITCH_W + MARGIN - VIEW_H)
    this.camY = clamp(CY - VIEW_W / 2, -MARGIN, PITCH_H + MARGIN - VIEW_W)
  }

  // ── Public helpers ──────────────────────────────────────────────────────────

  get dead() {
    return this.phase === 'SET_PIECE' || this.phase === 'KICK_OFF'
  }

  get live() {
    return this.phase === 'FIRST_HALF' || this.phase === 'SECOND_HALF'
  }

  goalX(side: Side) {
    return goalFor(this.teams[side].attackDir)
  }

  /** Orients the view: screen-up is the direction the human side attacks in the first half. The teams swap ends at half-time. */
  get viewDir(): 1 | -1 {
    return this.orientation
  }

  /** Screen-space input (right / down are positive) converted to a pitch-space movement vector. */
  private humanMove(): { x: number; y: number } {
    const d = this.viewDir
    return { x: -d * this.input.axisY, y: d * this.input.axisX }
  }

  ownGoalX(side: Side) {
    return goalFor((this.teams[side].attackDir * -1) as 1 | -1)
  }

  keeperOf(side: Side): Athlete | null {
    return this.teams[side].athletes.find((a) => a.onPitch && a.isKeeper) ?? null
  }

  predict(t: number) {
    return predictAt(this.ball, t)
  }

  drainSfx(): SfxName[] {
    if (this.sfxQueue.length === 0) return this.sfxQueue
    const q = this.sfxQueue
    this.sfxQueue = []
    return q
  }

  private sfx(name: SfxName) {
    if (this.sfxQueue.length < 24) this.sfxQueue.push(name)
  }

  private notify() {
    this.onChange?.()
  }

  private setPhase(p: Phase) {
    this.phase = p
    this.phaseT = 0
    this.notify()
  }

  private toast(text: string) {
    this.toasts.push({ text, t: 0 })
    if (this.toasts.length > MAX_TOASTS) this.toasts.shift()
  }

  private showBanner(text: string, color = '#F6D000', sub?: string, dur = 2.2) {
    this.banner = { text, sub, color, t: 0, dur }
  }

  isHuman(a: Athlete) {
    return !this.autoplay && a === this.controlled
  }

  setPaused(p: boolean) {
    if (this.paused === p) return
    this.paused = p
    if (p) this.input.reset()
    this.notify()
  }

  // ── Clock ───────────────────────────────────────────────────────────────────

  private halfLimit() {
    const added = this.addedDecided ? this.addedMin : 0
    return (this.config.halfSeconds * (45 + added)) / 45
  }

  /** Minute label such as `37'`, `45+2'` or `90+3'`. */
  clockLabel(): string {
    const sec = (this.halfT * 2700) / this.config.halfSeconds
    const offset = (this.half - 1) * 45
    if (sec <= 2700) return `${Math.min(45, Math.floor(sec / 60) + 1) + offset}'`
    return `${45 + offset}+${Math.floor((sec - 2700) / 60) + 1}'`
  }

  private tickClock(dt: number) {
    // The simulation runs at GAME_SPEED, but each half still lasts halfSeconds of real time.
    this.halfT += dt / GAME_SPEED
    if (!this.addedDecided && this.halfT >= this.config.halfSeconds) {
      this.addedDecided = true
      this.addedMin = clamp(Math.round(1 + this.stopCount), 1, 6)
      this.toast(`${this.addedMin} MINUTE${this.addedMin === 1 ? '' : 'S'} ADDED`)
    }
  }

  private checkHalfEnd() {
    if (!this.addedDecided || this.halfT < this.halfLimit()) return
    const b = this.ball
    const nearGoal = b.x < BOX_DEPTH || b.x > PITCH_W - BOX_DEPTH
    const danger = nearGoal && Math.abs(b.y - CY) < BOX_HALF && (b.owner !== null || Math.hypot(b.vx, b.vy) > 90)
    if (!danger || this.halfT > this.halfLimit() + 6) this.endHalf()
  }

  private endHalf() {
    this.sfx('whistle')
    this.piece = null
    this.incoming = null
    for (const a of this.pitchList) {
      a.cx = a.cy = 0
      a.sprinting = false
    }
    if (this.half === 1) {
      this.setPhase('HALF_TIME')
      this.showBanner('HALF TIME', '#F6D000', undefined, 3)
      this.aiSubstitutions()
    } else {
      this.setPhase('FULL_TIME')
      this.showBanner('FULL TIME', '#F6D000', undefined, 4)
    }
  }

  // ── Lifecycle (called by the UI) ────────────────────────────────────────────

  begin() {
    if (this.phase !== 'PRE_MATCH') return
    this.kickoffSide = 0
    this.beginKickoff()
    this.sfx('whistle')
  }

  startSecondHalf() {
    if (this.phase !== 'HALF_TIME') return
    this.half = 2
    this.halfT = 0
    this.addedDecided = false
    this.addedMin = 0
    this.stopCount = 0
    this.recent = []
    for (const t of this.teams) t.attackDir = (t.attackDir * -1) as 1 | -1
    this.kickoffSide = 1
    this.beginKickoff()
    this.sfx('whistle')
  }

  openSubs(): boolean {
    if (!this.live && this.phase !== 'SET_PIECE' && this.phase !== 'KICK_OFF') return false
    this.resumePhase = this.phase
    this.input.reset()
    this.setPhase('SUBSTITUTION')
    return true
  }

  closeSubs() {
    if (this.phase !== 'SUBSTITUTION') return
    this.phase = this.resumePhase
    this.input.flush()
    this.notify()
  }

  skipReplay() {
    this.replaySkip = true
  }

  watchReplay(): boolean {
    if (this.phase !== 'FULL_TIME' && this.phase !== 'HALF_TIME') return false
    if (!this.lastGoalFrames || this.lastGoalFrames.length < 10) return false
    this.replayNext = 'return'
    this.resumePhase = this.phase
    this.startReplay(this.lastGoalFrames)
    return true
  }

  hasReplay() {
    return !!this.lastGoalFrames && this.lastGoalFrames.length >= 10
  }

  // ── Main loop ───────────────────────────────────────────────────────────────

  update(dt: number) {
    if (this.paused) return
    this.acc += Math.min(dt, 0.1) * GAME_SPEED
    let guard = 0
    while (this.acc >= SIM_DT && guard++ < 10) {
      this.step(SIM_DT)
      this.acc -= SIM_DT
    }
  }

  private step(dt: number) {
    this.time += dt
    this.phaseT += dt
    this.updateOverlays(dt)

    switch (this.phase) {
      case 'KICK_OFF':
        this.stepKickoff(dt)
        break
      case 'FIRST_HALF':
      case 'SECOND_HALF':
        this.stepLive(dt)
        break
      case 'SET_PIECE':
        this.stepSetPiece(dt)
        break
      case 'GOAL':
        this.stepGoal(dt)
        break
      case 'INJURY':
        this.stepInjury(dt)
        break
      case 'REPLAY':
        this.stepReplay(dt)
        break
      default:
        this.stepIdle(dt)
    }
    this.updateCamera(dt)
  }

  private updateOverlays(dt: number) {
    if (this.banner) {
      this.banner.t += dt
      if (this.banner.t > this.banner.dur) this.banner = null
    }
    for (const t of this.toasts) t.t += dt
    if (this.cheer) {
      this.cheer.t += dt
      if (this.cheer.t > CHEER_DURATION) this.cheer = null
    }
    if (this.toasts.length && this.toasts[0].t > 2.6) this.toasts.shift()
  }

  private stepIdle(dt: number) {
    for (const a of this.pitchList) {
      a.cx = a.cy = 0
      this.moveAthlete(a, dt)
    }
    this.stepBall(dt)
  }

  // ── Live play ───────────────────────────────────────────────────────────────

  private stepLive(dt: number) {
    if (!this.autoplay) this.input.tick(dt)
    this.tickClock(dt)
    this.record()

    if (!this.autoplay && this.input.consume('switch')) this.switchPlayer()

    this.assignRoles()
    for (const a of this.pitchList) {
      if (this.isHuman(a)) this.humanCommand(a)
      else runAI(this, a, dt)
    }
    for (const a of this.pitchList) this.moveAthlete(a, dt)
    this.separate()

    this.stepBall(dt)
    this.resolveContacts(dt)
    if (this.phase !== 'FIRST_HALF' && this.phase !== 'SECOND_HALF') return
    this.checkBounds()
    if (this.phase !== 'FIRST_HALF' && this.phase !== 'SECOND_HALF') return

    if (this.poss !== null) this.teams[this.poss].stats.possession += dt
    this.trackBuildUp(dt)
    this.autoSwitch(dt)
    this.checkHalfEnd()
  }

  /** Swells the crowd once each time a side carries the ball into the final third. */
  private trackBuildUp(dt: number) {
    if (!TUNING.crowdBuildUp) return
    this.buildUpT = Math.max(0, this.buildUpT - dt)
    const b = this.ball
    const side = b.owner ? b.owner.side : this.poss
    if (side === null) return
    const dir = this.teams[side].attackDir
    const frac = dir === 1 ? b.x / PITCH_W : 1 - b.x / PITCH_W
    const inside = frac > 0.72 && Math.abs(b.y - CY) < BOX_HALF + 90
    if (inside && !this.inFinalThird && this.buildUpT <= 0) {
      this.sfx('buildup')
      this.buildUpT = 6
    }
    this.inFinalThird = inside
  }

  private assignRoles() {
    const b = this.ball
    this.poss = b.owner ? b.owner.side : b.lastTouch ? b.lastTouch.side : this.poss

    for (const side of [0, 1] as Side[]) {
      const ch = this.chasers[side]
      const pr = this.pressers[side]
      ch[0] = ch[1] = pr[0] = pr[1] = null

      const owner = b.owner
      if (owner && owner.side === side) continue
      const tx = owner ? owner.x : b.x
      const ty = owner ? owner.y : b.y
      let first: Athlete | null = null
      let second: Athlete | null = null
      let fd = 1e9
      let sd = 1e9
      for (const a of this.teams[side].athletes) {
        if (!a.onPitch || a.isKeeper || a.frozen || a.action !== 'idle' || this.isHuman(a)) continue
        const d = dist(a.x, a.y, tx, ty) / a.maxSpeed
        if (d < fd) {
          second = first
          sd = fd
          first = a
          fd = d
        } else if (d < sd) {
          second = a
          sd = d
        }
      }
      const target = owner ? pr : ch
      target[0] = first
      target[1] = second && sd < 2.4 ? second : null
    }
  }

  private humanCommand(a: Athlete) {
    const input = this.input
    const mv = this.humanMove()
    a.cx = mv.x
    a.cy = mv.y
    a.sprinting = input.sprint

    const tackle = input.consume('tackle')
    const pass = input.consumeRelease('pass')
    const shoot = input.consumeRelease('shoot')
    if (this.dead || (a.action !== 'idle' && a.action !== 'kick')) return

    if (tackle) this.startSlide(a)
    if (this.ball.owner === a) {
      if (shoot !== null) this.doShoot(a, a.facing, powerFromHold(shoot))
      else if (pass !== null) this.doPass(a, a.facing, passPowerFromHold(pass))
    }
  }

  private switchPlayer() {
    const team = this.teams[this.humanSide]
    const b = this.ball
    const mates = team.athletes
      .filter((a) => a.onPitch && !a.isKeeper && a.action !== 'injured')
      .sort((p, q) => dist(p.x, p.y, b.x, b.y) - dist(q.x, q.y, b.x, b.y))
    if (mates.length === 0) return
    this.controlled = mates[0] !== this.controlled ? mates[0] : (mates[1] ?? mates[0])
    this.switchT = 0
  }

  private autoSwitch(dt: number) {
    if (this.autoplay) return
    const team = this.teams[this.humanSide]
    const b = this.ball
    const c = this.controlled
    const nearest = () => {
      let best: Athlete | null = null
      let bd = 1e9
      for (const a of team.athletes) {
        if (!a.onPitch || a.isKeeper) continue
        const d = dist(a.x, a.y, b.x, b.y)
        if (d < bd) {
          bd = d
          best = a
        }
      }
      return best
    }

    if (!c || !c.onPitch || c.injured) {
      this.controlled = nearest()
      return
    }
    if (this.input.isCharging()) return

    if (b.owner && b.owner.side === this.humanSide) {
      if (b.owner !== c && !b.owner.isKeeper) this.controlled = b.owner
      this.switchT = 0
      return
    }
    if (c.action !== 'idle') return
    const n = nearest()
    if (n && n !== c && dist(n.x, n.y, b.x, b.y) + 26 < dist(c.x, c.y, b.x, b.y)) {
      this.switchT += dt
      if (this.switchT > 0.25) {
        this.controlled = n
        this.switchT = 0
      }
    } else {
      this.switchT = 0
    }
  }

  // ── Athlete movement ────────────────────────────────────────────────────────

  private moveAthlete(a: Athlete, dt: number) {
    a.tackleCd = Math.max(0, a.tackleCd - dt)
    a.noBall = Math.max(0, a.noBall - dt)

    switch (a.action) {
      case 'slide': {
        a.actionT += dt
        a.vx = Math.cos(a.facing) * a.slideSpeed
        a.vy = Math.sin(a.facing) * a.slideSpeed
        a.slideSpeed *= Math.max(0, 1 - 2.2 * dt)
        a.x += a.vx * dt
        a.y += a.vy * dt
        if (a.actionT > SLIDE_TIME) {
          a.action = 'fallen'
          a.actionT = 0
          a.actionDur = TUNING.tackleRecovery ? (a.slideHit ? 0.42 : 0.9) : a.slideHit ? 0.3 : 0.55
          a.vx = a.vy = 0
        }
        this.clampAthlete(a)
        return
      }
      case 'dive': {
        a.actionT += dt
        a.y += (a.diveTarget - a.y) * Math.min(1, dt * 10)
        if (a.diveX !== null) a.x += (a.diveX - a.x) * Math.min(1, dt * 10)
        a.vx = a.vy = 0
        if (a.actionT > 0.65) {
          a.action = 'fallen'
          a.actionT = 0
          a.actionDur = 0.5
        }
        return
      }
      case 'fallen':
      case 'celebrate': {
        a.actionT += dt
        a.vx *= 0.8
        a.vy *= 0.8
        a.x += a.vx * dt
        a.y += a.vy * dt
        if (a.action === 'fallen' && a.actionT > a.actionDur) {
          a.action = 'idle'
          a.actionT = 0
        }
        return
      }
      case 'injured':
        a.vx = a.vy = 0
        return
      case 'kick':
        a.actionT += dt
        if (a.actionT > 0.16) {
          a.action = 'idle'
          a.actionT = 0
        }
        break
      default:
        break
    }

    const mag = Math.hypot(a.cx, a.cy)
    let tx = 0
    let ty = 0
    if (!a.frozen && mag > 0.01) {
      const sp = a.maxSpeed * (a.sprinting ? 1.28 : 1) * (this.ball.owner === a ? 0.94 : 1) * Math.min(1, mag)
      tx = (a.cx / mag) * sp
      ty = (a.cy / mag) * sp
    }
    const accel = 720 * dt
    const dvx = tx - a.vx
    const dvy = ty - a.vy
    const dm = Math.hypot(dvx, dvy)
    if (dm > accel) {
      a.vx += (dvx / dm) * accel
      a.vy += (dvy / dm) * accel
    } else {
      a.vx = tx
      a.vy = ty
    }

    const speed = Math.hypot(a.vx, a.vy)
    if (!a.frozen) {
      if (mag > 0.25) a.facing = rotateToward(a.facing, Math.atan2(a.cy, a.cx), 18 * dt)
      else if (speed > 20) a.facing = rotateToward(a.facing, Math.atan2(a.vy, a.vx), 12 * dt)
    }
    a.x += a.vx * dt
    a.y += a.vy * dt
    a.anim += speed * dt * 0.1
    this.clampAthlete(a)
  }

  private clampAthlete(a: Athlete) {
    a.x = clamp(a.x, 2, PITCH_W - 2)
    a.y = clamp(a.y, -16, PITCH_H + 16)
  }

  private separate() {
    const L = this.pitchList
    for (let i = 0; i < L.length; i++) {
      const a = L[i]
      if (a.action === 'slide' || a.action === 'fallen' || a.action === 'dive') continue
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j]
        if (b.action === 'slide' || b.action === 'fallen' || b.action === 'dive') continue
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.hypot(dx, dy)
        if (d > 0.01 && d < 7) {
          const push = (7 - d) * 0.25
          const nx = dx / d
          const ny = dy / d
          a.x -= nx * push
          a.y -= ny * push
          b.x += nx * push
          b.y += ny * push
        }
      }
    }
  }

  // ── Ball ────────────────────────────────────────────────────────────────────

  private stepBall(dt: number) {
    const b = this.ball
    b.px = b.x
    b.py = b.y
    b.shotT += dt

    const o = b.owner
    if (o) {
      this.curveT = 0
      let off = 7 + Math.sin(o.anim * 0.9) * 1.2
      let k = Math.min(1, dt * 22)
      if (TUNING.dribbleNudge) {
        // Push the ball ahead of a runner and let it trail on turns, so it is never glued to the feet.
        off += Math.min(Math.hypot(o.vx, o.vy), 200) * 0.107
        k = Math.min(1, dt * 13)
      }
      const tx = o.x + Math.cos(o.facing) * off
      const ty = o.y + Math.sin(o.facing) * off
      b.x += (tx - b.x) * k
      b.y += (ty - b.y) * k
      b.z = 0
      b.vx = o.vx
      b.vy = o.vy
      b.vz = 0
      b.g = 1
      return
    }

    if (this.curveT > 0) this.applyAftertouch(dt)
    const impact = integrateBall(b, dt)
    if (impact > 120) this.sfx('bounce')
  }

  /** Lets the player who just kicked bend the ball with left or right on the stick for a moment. */
  private startCurve(a: Athlete, shot: boolean) {
    if (!TUNING.aftertouch || !this.isHuman(a)) return
    this.curveBy = a
    this.curveT = AFTERTOUCH_TIME
    this.curveShot = shot
    this.curveUsed = false
  }

  private applyAftertouch(dt: number) {
    const b = this.ball
    const by = this.curveBy
    this.curveT -= dt
    if (!by || b.lastTouch !== by || b.owner) {
      this.curveT = 0
      return
    }
    const speed = Math.hypot(b.vx, b.vy)
    if (speed > 60) {
      const mv = this.humanMove()
      let lat = clamp((b.vx * mv.y - b.vy * mv.x) / speed, -1, 1)
      if (Math.abs(lat) < 0.2) lat = 0
      if (lat !== 0) {
        this.curveUsed = true
        const ang = lat * AFTERTOUCH_TURN * dt
        const c = Math.cos(ang)
        const s = Math.sin(ang)
        const vx = b.vx
        b.vx = vx * c - b.vy * s
        b.vy = vx * s + b.vy * c
      }
    }
    if (this.curveT <= 0 && this.curveShot && this.curveUsed) {
      // The flight path changed, so the keeper has to react to the new one.
      this.incoming = null
      this.planKeeper(by, false, false)
    }
  }

  kickBall(a: Athlete, ang: number, v: number, vz: number, sfx: SfxName, z = 0, g = 1) {
    const b = this.ball
    b.owner = null
    b.x = a.x + Math.cos(ang) * 6
    b.y = a.y + Math.sin(ang) * 6
    b.px = b.x
    b.py = b.y
    b.z = z
    b.vx = Math.cos(ang) * v
    b.vy = Math.sin(ang) * v
    b.vz = vz
    b.g = g
    b.lastTouch = a
    b.shotT = 0
    a.noBall = 0.28
    a.action = 'kick'
    a.actionT = 0
    this.incoming = null
    this.sfx(sfx)
  }

  private nearestOppDist(a: Athlete) {
    let d = 1e9
    for (const o of this.teams[1 - a.side].athletes) if (o.onPitch) d = Math.min(d, dist(a.x, a.y, o.x, o.y))
    return d
  }

  doPass(a: Athlete, ang: number, power: number, lob: boolean = power > 0.74) {
    const press = this.nearestOppDist(a) < 22 ? 0.02 : 0
    let sigma = 0.03 + (10 - a.passing) * 0.011 + power * 0.025 + (a.sprinting ? 0.015 : 0) + press
    // Occasional scuffed pass: passing is never perfectly safe.
    if (this.rng() < 0.06 + (10 - a.passing) * 0.012 + (lob ? 0.05 : 0)) sigma += 0.34
    const angle = ang + gauss(this.rng) * sigma
    const v0 = 150 + 330 * power
    this.kickBall(a, angle, v0, lob ? 120 + 90 * power : 0, 'kick', lob ? 2 : 0)
    this.startCurve(a, false)
  }

  doThrow(a: Athlete, ang: number, power: number) {
    // The taker stands beyond the touchline, so the throw has to head into the pitch and release the ball
    // inside it. Otherwise the ball is still out of play next frame and the throw is given to the other side.
    const inward = a.y < CY ? 1 : -1
    const dy = Math.max(inward * Math.sin(ang), 0.2) * inward
    const angle = Math.atan2(dy, Math.cos(ang)) + gauss(this.rng) * (0.04 + (10 - a.passing) * 0.006)
    this.kickBall(a, angle, 100 + 190 * power, 80 + 60 * power, 'kick', 14)
    const b = this.ball
    b.y = b.py = inward === 1 ? Math.max(b.y, 1.5) : Math.min(b.y, PITCH_H - 1.5)
    b.vy = inward * Math.max(inward * b.vy, 12)
  }

  doShoot(a: Athlete, ang: number, power: number, opts: { penalty?: boolean } = {}) {
    const gx = this.goalX(a.side)
    let angle = ang
    const toGoal = angleTo(a.x, a.y, gx, CY)
    const dGoal = dist(a.x, a.y, gx, CY)
    if (this.isHuman(a) && Math.abs(angleDiff(ang, toGoal)) < 0.25 && dGoal < 520) {
      angle = ang + angleDiff(ang, toGoal) * 0.25
    }

    const press = this.nearestOppDist(a) < 24 ? 0.04 : 0
    let sigma = (0.3 - 0.02 * a.shooting) * (0.4 + 0.6 * Math.pow(power, 1.3)) + (a.sprinting ? 0.025 : 0) + press
    if (opts.penalty) sigma *= 0.5
    angle += gauss(this.rng) * sigma

    const v = (200 + 260 * power) * (0.88 + 0.025 * a.shooting)
    const g = 0.35
    const tFlight = clamp(dGoal / (v * 0.85), 0.1, 1.6)
    let zT = 3 + this.rng() * (10 + (10 - a.shooting) * 1.5)
    if (this.rng() < 0.03 + (10 - a.shooting) * 0.018 + (power > 0.9 ? 0.03 : 0)) zT = 34 + this.rng() * 30
    const vz = clamp((zT + 0.5 * 520 * g * tFlight * tFlight) / tFlight, 15, 300)

    this.kickBall(a, angle, v, vz, 'shoot', 0, g)
    this.teams[a.side].stats.shots++
    this.planKeeper(a, opts.penalty === true)
    this.startCurve(a, true)  }

  /** Projects a shot to the goal line and pre-rolls how the keeper copes. */
  private planKeeper(shooter: Athlete, penalty: boolean, count = true) {
    const b = this.ball
    const gx = this.goalX(shooter.side)
    const proj = projectToLine(b, gx)
    if (!proj) return
    if (Math.abs(proj.y - CY) >= GOAL_HALF - 1 || proj.z >= BAR_H) return

    if (count) this.teams[shooter.side].stats.onTarget++
    const defSide = (1 - shooter.side) as Side
    const gk = this.keeperOf(defSide)
    if (!gk) {
      this.incoming = { side: defSide, result: 'goal', gkY: CY, react: 0.1, t: proj.t }
      return
    }

    const k = (gk.overall * 0.55 + gk.tackling * 0.45) / 10
    const speed = Math.hypot(b.vx, b.vy)
    const sp = clamp((speed - 220) / 320, 0, 1)
    const central = 1 - clamp(Math.abs(proj.y - CY) / GOAL_HALF, 0, 1)
    let p = 0.3 + 0.62 * k - 0.3 * sp + 0.16 * central - (proj.z > 18 ? 0.08 : 0) - (penalty ? 0.12 : 0)
    if (proj.t < 0.18) p -= 0.25
    if (TUNING.keeperAngles) {
      // A keeper who has come well off his line can be chipped; a low drive in the corner beats a late one.
      const off = Math.abs(gk.x - gx)
      if (proj.z > 14 && off > 26) p -= clamp((off - 26) / 60, 0, 0.4)
      if (proj.z < 10 && Math.abs(proj.y - CY) > GOAL_HALF * 0.6) p -= 0.08
    }
    p = clamp(p, 0.06, 0.93)

    let result: Incoming['result'] = 'goal'
    if (this.rng() < p) result = speed < 250 && this.rng() < 0.75 ? 'save' : 'parry'

    let gkY = clamp(proj.y, CY - GOAL_HALF - 6, CY + GOAL_HALF + 6)
    if (result === 'goal') {
      const off = proj.y - gk.y
      gkY = Math.abs(off) > 24 ? gk.y + off * 0.55 : gk.y - Math.sign(off || 1) * (18 + this.rng() * 10)
    }
    this.incoming = { side: defSide, result, gkY, react: 0.1 + (10 - k * 10) * 0.012, t: proj.t }
  }

  keeperDive(a: Athlete) {
    const inc = this.incoming
    if (!inc) return
    a.cx = a.cy = 0
    if (a.action === 'dive') return
    if (this.ball.shotT < inc.react) return
    a.action = 'dive'
    a.actionT = 0
    a.diveX = null
    a.diveTarget = inc.gkY
    a.facing = Math.sin(inc.gkY - a.y) >= 0 ? Math.PI / 2 : -Math.PI / 2
  }

  /** The keeper throws himself at the ball at a carrier's feet. */
  keeperSmother(a: Athlete) {
    const b = this.ball
    a.action = 'dive'
    a.actionT = 0
    a.diveHit = false
    a.diveX = b.x
    a.diveTarget = b.y
    a.tackleCd = 2.5
    a.facing = angleTo(a.x, a.y, b.x, b.y)
  }

  private smotherContacts(gk: Athlete) {
    const b = this.ball
    const owner = b.owner
    if (!owner || owner.side === gk.side || gk.actionT < 0.04) return
    if (dist(gk.x, gk.y, b.x, b.y) > 17 && dist(gk.x, gk.y, owner.x, owner.y) > 17) return
    gk.diveHit = true
    const skill = (gk.tackling * 0.6 + gk.overall * 0.4) / 10
    const pWin = clamp(0.5 + 0.35 * skill - (owner.pace + owner.passing) / 60, 0.3, 0.85)
    if (this.rng() < pWin) {
      this.giveBall(gk)
      this.sfx('save')
      this.toast('KEEPER CLAIMS!')
      gk.action = 'fallen'
      gk.actionT = 0
      gk.actionDur = 0.3
      gk.diveX = null
      owner.noBall = 0.5
      return
    }
    // Beaten: the keeper is left on the floor and the attacker carries on.
  }

  private resolveSave(gk: Athlete) {
    const inc = this.incoming
    if (!inc) return
    const b = this.ball
    this.incoming = null
    this.sfx('save')
    if (inc.result === 'save') {
      this.giveBall(gk)
      this.toast('SAVE!')
      return
    }
    const away = this.teams[gk.side].attackDir
    const side = b.y < CY ? -1 : 1
    b.owner = null
    b.lastTouch = gk
    gk.noBall = 0.5
    if (this.rng() < 0.45) {
      // Tipped round the post.
      b.x = this.ownGoalX(gk.side) + away * 4
      b.y = CY + side * (GOAL_HALF + 8)
      b.vx = -away * 70
      b.vy = side * 50
      b.vz = 40
      b.g = 1
      this.toast('TIPPED WIDE!')
      return
    }
    b.vx = away * (50 + this.rng() * 90)
    b.vy = side * (90 + this.rng() * 110)
    b.vz = 60 + this.rng() * 40
    b.g = 1
    this.toast('SAVED!')
  }

  // ── Possession ──────────────────────────────────────────────────────────────

  private canTouch(a: Athlete) {
    if (!a.onPitch || a.frozen || a.noBall > 0 || a.injured) return false
    if (a.action !== 'idle' && a.action !== 'kick') return false
    if (a.isKeeper && this.incoming && this.incoming.side === a.side && this.incoming.result === 'goal') return false
    return true
  }

  giveBall(a: Athlete) {
    const b = this.ball
    b.owner = a
    b.lastTouch = a
    b.g = 1
    this.incoming = null
    a.holdT = 0
    a.think = this.rng() * 0.3
    if (!this.autoplay && a.side === this.humanSide && !a.isKeeper && this.controlled !== a) this.controlled = a
  }

  private dropBall(o: Athlete, vx = 0, vy = 0) {
    const b = this.ball
    if (b.owner === o) b.owner = null
    b.vx = vx
    b.vy = vy
    b.vz = 0
  }

  private resolveContacts(dt: number) {
    const b = this.ball

    // Ball pick-ups and deflections.
    if (!b.owner) {
      let cand: Athlete | null = null
      let cd = 1e9
      for (const a of this.pitchList) {
        if (!this.canTouch(a)) continue
        const reach = a.isKeeper ? KEEPER_R : PICKUP_R
        if (b.z > (a.isKeeper ? 30 : 12)) continue
        const d = dist(a.x, a.y, b.x, b.y)
        if (d < reach && d < cd) {
          cd = d
          cand = a
        }
      }
      if (cand) {
        const speed = Math.hypot(b.vx, b.vy)
        const control = (cand.passing + cand.overall) / 20
        let p = clamp(1.15 - speed / 380 + control * 0.45, 0, 1)
        if (b.lastTouch && b.lastTouch.side === cand.side && speed < 320) p = Math.min(1, p + 0.15)
        if (cand.isKeeper) p = Math.min(1, p + 0.3)
        if (this.rng() < p) {
          this.giveBall(cand)
        } else {
          b.vx = -b.vx * 0.3 + (this.rng() - 0.5) * 90
          b.vy = -b.vy * 0.3 + (this.rng() - 0.5) * 90
          b.vz = 20 + this.rng() * 30
          b.lastTouch = cand
          b.g = 1
          cand.noBall = 0.35
          this.incoming = null
        }
      }
    }

    // Pressure steals while the ball is being carried.
    const owner = b.owner
    if (owner) {
      // A ball that has run away from the carrier's feet is easier to nick.
      const exposed = TUNING.dribbleNudge ? clamp((dist(b.x, b.y, owner.x, owner.y) - 9) / 5, 0, 1) : 0
      const reach = TUNING.dribbleNudge ? 10 : 9
      for (const o of this.teams[1 - owner.side].athletes) {
        if (!o.onPitch || o.noBall > 0 || (o.action !== 'idle' && o.action !== 'kick')) continue
        const dOwner = dist(o.x, o.y, owner.x, owner.y)
        const dBall = TUNING.dribbleNudge ? dist(o.x, o.y, b.x, b.y) : 1e9
        if (Math.min(dOwner, dBall) > reach) continue
        const ratio = clamp(o.tackling / Math.max(1, (owner.pace + owner.passing) / 2), 0.5, 1.5)
        if (this.rng() < 0.55 * ratio * (1 + exposed * 1.5) * dt) {
          const ang = angleTo(owner.x, owner.y, o.x, o.y)
          this.dropBall(owner, Math.cos(ang) * 80, Math.sin(ang) * 80)
          owner.noBall = 0.4
          b.lastTouch = o
          this.sfx('tackle')
          break
        }
      }
    }

    for (const a of this.pitchList) if (a.action === 'slide' && !a.slideHit) this.slideContacts(a)
    for (const a of this.pitchList) if (a.action === 'dive' && a.diveX !== null && !a.diveHit) this.smotherContacts(a)
    if (this.phase !== 'FIRST_HALF' && this.phase !== 'SECOND_HALF') return

    if (this.incoming && this.incoming.result !== 'goal') {
      const gk = this.keeperOf(this.incoming.side)
      if (gk && dist(gk.x, gk.y, b.x, b.y) < 15 && b.z < 34) this.resolveSave(gk)
    }
  }

  // ── Tackling ────────────────────────────────────────────────────────────────

  startSlide(a: Athlete) {
    if (a.tackleCd > 0 || (a.action !== 'idle' && a.action !== 'kick')) return
    if (this.ball.owner === a) return
    a.action = 'slide'
    a.actionT = 0
    a.slideHit = false
    const speed = Math.hypot(a.vx, a.vy)
    a.slideSpeed = Math.max(150, speed * 1.1 + 60) * (a.sprinting ? 1.12 : 1)
    a.tackleCd = TUNING.tackleRecovery ? 2 : 1.6
    this.sfx('bounce')
  }

  private slideContacts(a: Athlete) {
    if (a.actionT < 0.04) return
    const b = this.ball

    if (!b.owner && dist(a.x, a.y, b.x, b.y) < 13 && b.z < 8) {
      a.slideHit = true
      const ang = a.facing + (this.rng() - 0.5) * 0.9
      const v = 170 + this.rng() * 90
      b.vx = Math.cos(ang) * v
      b.vy = Math.sin(ang) * v
      b.vz = 0
      b.g = 1
      b.lastTouch = a
      a.noBall = 0.3
      this.incoming = null
      this.sfx('tackle')
      return
    }

    for (const o of this.teams[1 - a.side].athletes) {
      if (!o.onPitch || o.action === 'fallen' || o.action === 'slide' || o.action === 'injured') continue
      if (dist(a.x, a.y, o.x, o.y) > 12) continue
      a.slideHit = true
      if (b.owner === o) this.tackleCarrier(a, o)
      else if (this.rng() < 0.8) this.callFoul(a, o)
      return
    }
  }

  private tackleCarrier(a: Athlete, o: Athlete) {
    const behind = Math.abs(angleDiff(a.facing, o.facing)) < 1
    const pFoul = clamp(0.13 + (10 - a.tackling) * 0.012 + (behind ? 0.22 : 0), 0, 0.7)
    const pWin = clamp(0.5 + 0.055 * (a.tackling - (o.pace + o.passing) / 2) - (behind ? 0.08 : 0), 0.12, 0.88)

    if (this.rng() < pFoul) {
      this.callFoul(a, o)
      return
    }
    if (this.rng() < pWin) {
      const b = this.ball
      const ang = a.facing + gauss(this.rng) * 0.5
      const v = 130 + this.rng() * 80
      this.dropBall(o, Math.cos(ang) * v, Math.sin(ang) * v)
      b.lastTouch = a
      b.g = 1
      o.action = 'fallen'
      o.actionT = 0
      o.actionDur = 0.55
      o.noBall = 0.5
      a.noBall = 0
      this.sfx('tackle')
      if (this.rng() < this.config.injuryChance * 0.6) this.injure(o, null)
    } else {
      a.actionDur = 0.75
    }
  }

  private callFoul(offender: Athlete, victim: Athlete) {
    const stats = this.teams[offender.side].stats
    stats.fouls++
    this.stopCount += 0.15
    this.sfx('whistle')
    const spotX = clamp(victim.x, 12, PITCH_W - 12)
    const spotY = clamp(victim.y, 12, PITCH_H - 12)

    victim.action = 'fallen'
    victim.actionT = 0
    victim.actionDur = 0.9
    victim.vx = victim.vy = 0
    if (this.ball.owner === victim) this.dropBall(victim)

    // Is it inside the offender's penalty area?
    const ownGx = this.ownGoalX(offender.side)
    const inward = this.teams[offender.side].attackDir
    const rel = inward * (spotX - ownGx)
    const penalty = rel < BOX_DEPTH && Math.abs(spotY - CY) < BOX_HALF

    const behind = Math.abs(angleDiff(offender.facing, victim.facing)) < 1
    const yellowP = 0.1 + (10 - offender.tackling) * 0.014 + (behind ? 0.1 : 0)
    const redP = 0.007 + (behind ? 0.01 : 0) + (penalty ? 0.005 : 0)
    const roll = this.rng()
    if (roll < redP) this.giveCard(offender, 'red')
    else if (roll < redP + yellowP) this.giveCard(offender, 'yellow')
    else this.showBanner('FOUL', '#e5e7eb', offender.name, 1.4)

    if (penalty) {
      this.toast('PENALTY!')
      this.queueRestart('penalty', victim.side, this.penaltySpotX(victim.side), CY, 2.2)
    } else {
      this.queueRestart('freekick', victim.side, spotX, spotY, 1.6)
    }

    if (this.rng() < this.config.injuryChance * 2.2 && this.phase !== 'INJURY') this.injure(victim, this.pendingRestart)
    else this.flushRestart()
  }

  private penaltySpotX(attackingSide: Side) {
    const gx = this.goalX(attackingSide)
    return gx - this.teams[attackingSide].attackDir * PEN_SPOT
  }

  private queueRestart(type: PieceType, side: Side, x: number, y: number, delay: number) {
    this.pendingRestart = { type, side, x, y, delay }
  }

  private flushRestart() {
    const r = this.pendingRestart
    if (!r) return
    this.pendingRestart = null
    this.startSetPiece(r.type, r.side, r.x, r.y, r.delay)
  }

  private giveCard(a: Athlete, kind: 'yellow' | 'red') {
    const team = this.teams[a.side]
    this.stopCount += 0.3
    this.sfx('card')
    if (kind === 'yellow') {
      a.yellow++
      team.stats.yellows++
      if (a.yellow >= 2) {
        this.logEvent('yellow', a.side, a.name, '2nd yellow')
        this.showBanner('SECOND YELLOW', '#ef4444', `${a.name} IS SENT OFF`, 2.8)
        this.sendOff(a)
        return
      }
      this.logEvent('yellow', a.side, a.name)
      this.showBanner('YELLOW CARD', '#F6D000', a.name, 2.2)
      return
    }
    this.logEvent('red', a.side, a.name)
    this.showBanner('RED CARD', '#ef4444', `${a.name} IS SENT OFF`, 2.8)
    this.sendOff(a)
  }

  private sendOff(a: Athlete) {
    const team = this.teams[a.side]
    a.red = true
    team.stats.reds++
    const wasKeeper = a.isKeeper
    a.onPitch = false
    a.visible = false
    a.isKeeper = false
    if (this.ball.owner === a) this.dropBall(a)
    if (this.controlled === a) this.controlled = null
    if (wasKeeper) this.promoteKeeper(team, a)
    this.refreshPitch()
  }

  /** Nobody on the bench plays in goal, so the best outfield tackler volunteers. */
  private promoteKeeper(team: TeamState, leaving: Athlete) {
    let best: Athlete | null = null
    for (const a of team.athletes) {
      if (!a.onPitch || a === leaving) continue
      if (!best || a.tackling + a.overall > best.tackling + best.overall) best = a
    }
    if (!best) return
    const oldSlot = best.slot
    best.slot = 0
    best.isKeeper = true
    leaving.slot = oldSlot
    this.toast(`${best.name} GOES IN GOAL`)
  }

  private injure(victim: Athlete, restart: Restart | null) {
    this.stopCount += 1
    this.teams[victim.side].stats.injuries++
    victim.injured = true
    victim.action = 'injured'
    victim.actionT = 0
    this.injuredPlayer = victim
    this.pendingRestart =
      restart ?? { type: 'freekick', side: victim.side, x: clamp(victim.x, 12, PITCH_W - 12), y: clamp(victim.y, 12, PITCH_H - 12), delay: 1.2 }
    const b = this.ball
    if (b.owner) this.dropBall(b.owner)
    b.vx = b.vy = 0
    this.incoming = null
    this.sfx('whistle')
    this.logEvent('injury', victim.side, victim.name)
    this.showBanner('INJURY', '#f97316', victim.name, 2.6)
    this.setPhase('INJURY')
  }

  private stepInjury(dt: number) {
    for (const a of this.pitchList) {
      a.cx = a.cy = 0
      this.moveAthlete(a, dt)
    }
    this.stepBall(dt)
    if (this.phaseT < 3) return

    const v = this.injuredPlayer
    this.injuredPlayer = null
    if (v) this.replaceInjured(v)
    this.flushRestart()
  }

  private replaceInjured(victim: Athlete) {
    const team = this.teams[victim.side]
    if (victim.isKeeper) {
      const bench = team.athletes.find((a) => !a.onPitch && !a.usedOut && !a.red && !a.injured && a.position === 'GK')
      if (bench) {
        this.swapIn(team, victim, bench)
        this.toast(`${victim.name} OFF, ${bench.name} ON`)
        return
      }
      this.promoteKeeper(team, victim)
    }

    const slotKind = FORMATIONS[team.formation].slots[victim.slot]
    let best: Athlete | null = null
    let bestScore = -1
    for (const a of team.athletes) {
      if (a.onPitch || a.usedOut || a.red || a.injured || a.position === 'GK') continue
      const score = (slotKind ? positionFit(a.data, slotKind.pos) : 1) * a.overall
      if (score > bestScore) {
        bestScore = score
        best = a
      }
    }
    if (best) {
      this.swapIn(team, victim, best)
      team.stats.subs++
      this.logEvent('sub', victim.side, best.name, `for ${victim.name} (injury)`)
      this.toast(`${victim.name} OFF, ${best.name} ON`)
    } else {
      victim.onPitch = false
      victim.visible = false
      victim.usedOut = true
      if (this.controlled === victim) this.controlled = null
      this.refreshPitch()
      this.toast(`${team.data.shortName} PLAY ON WITH ${this.pitchList.filter((a) => a.side === victim.side).length}`)
    }
  }

  // ── Substitutions & tactics ─────────────────────────────────────────────────

  subsLeft(side: Side) {
    return this.config.maxSubs - this.teams[side].subsUsed
  }

  private swapIn(_team: TeamState, out: Athlete, inn: Athlete) {
    inn.slot = out.slot
    inn.onPitch = true
    inn.visible = true
    inn.isKeeper = out.isKeeper
    inn.x = out.x
    inn.y = out.y
    inn.facing = out.facing
    inn.vx = inn.vy = 0
    inn.action = 'idle'
    inn.frozen = false
    out.onPitch = false
    out.visible = false
    out.usedOut = true
    out.isKeeper = false
    out.slot = -1
    if (this.controlled === out) this.controlled = inn
    if (this.ball.owner === out) this.dropBall(out)
    this.refreshPitch()
  }

  /** Voluntary substitution. Returns an error message or null on success. */
  substitute(side: Side, outId: string, inId: string): string | null {
    if (this.phase !== 'SUBSTITUTION' && this.phase !== 'HALF_TIME') return 'Substitutions are only allowed when play is stopped.'
    const team = this.teams[side]
    const out = team.athletes.find((a) => a.id === outId && a.onPitch)
    const inn = team.athletes.find((a) => a.id === inId && !a.onPitch && !a.usedOut && !a.red && !a.injured)
    if (!out || !inn) return 'That substitution is not available.'
    if (this.subsLeft(side) <= 0) return 'No substitutions left.'
    if (out.isKeeper && inn.position !== 'GK') return 'Only a goalkeeper can replace the goalkeeper.'
    if (!out.isKeeper && inn.position === 'GK') return 'A goalkeeper can only replace the goalkeeper.'

    this.swapIn(team, out, inn)
    team.subsUsed++
    team.stats.subs++
    this.stopCount += 0.4
    this.logEvent('sub', side, inn.name, `for ${out.name}`)
    this.sfx('ui')
    this.notify()
    return null
  }

  setFormation(side: Side, name: FormationName) {
    const team = this.teams[side]
    const formation = FORMATIONS[name]
    const keeper = team.athletes.find((a) => a.onPitch && a.isKeeper)
    const outfield = team.athletes.filter((a) => a.onPitch && !a.isKeeper).sort((p, q) => p.slot - q.slot)
    const sub = { name, slots: formation.slots.slice(1) }
    const placed = assignPlayers(sub, outfield.map((a) => a.data))
    team.formation = name
    if (keeper) keeper.slot = 0
    placed.forEach((p, i) => {
      if (!p) return
      const a = outfield.find((x) => x.id === p.id)
      if (a) a.slot = i + 1
    })
    this.notify()
  }

  swapSlots(side: Side, idA: string, idB: string) {
    const team = this.teams[side]
    const a = team.athletes.find((x) => x.id === idA && x.onPitch)
    const b = team.athletes.find((x) => x.id === idB && x.onPitch)
    if (!a || !b || a === b || a.isKeeper || b.isKeeper) return
    ;[a.slot, b.slot] = [b.slot, a.slot]
    this.notify()
  }

  private aiSubstitutions() {
    for (const side of [0, 1] as Side[]) {
      if (!this.autoplay && side === this.humanSide) continue
      const team = this.teams[side]
      let made = 0
      while (made < 3 && this.subsLeft(side) > 0) {
        const starters = team.athletes
          .filter((a) => a.onPitch && !a.isKeeper)
          .sort((p, q) => p.overall - q.overall)
        let done = false
        for (const s of starters) {
          const repl = team.athletes
            .filter((a) => !a.onPitch && !a.usedOut && !a.red && !a.injured && a.position === s.position)
            .sort((p, q) => q.overall - p.overall)[0]
          if (repl && repl.overall >= s.overall - 0.6 && this.rng() < 0.6) {
            this.swapIn(team, s, repl)
            team.subsUsed++
            team.stats.subs++
            this.logEvent('sub', side, repl.name, `for ${s.name}`)
            made++
            done = true
            break
          }
        }
        if (!done) break
      }
    }
  }

  // ── Bounds, goals & set pieces ──────────────────────────────────────────────

  private defSideOfGoal(left: boolean): Side {
    const leftDefender: Side = this.teams[0].attackDir === 1 ? 0 : 1
    return left ? leftDefender : ((1 - leftDefender) as Side)
  }

  private checkBounds() {
    const b = this.ball
    if ((b.px >= 0 && b.x < 0) || (b.px <= PITCH_W && b.x > PITCH_W)) {
      const left = b.x < 0
      const gx = left ? 0 : PITCH_W
      const f = (gx - b.px) / (b.x - b.px || 1)
      const cy = b.py + (b.y - b.py) * f
      if (cy > 0 && cy < PITCH_H) {
        const z = b.z
        const dyPost = Math.min(Math.abs(cy - (CY - GOAL_HALF)), Math.abs(cy - (CY + GOAL_HALF)))
        const inward = left ? 1 : -1
        if (!b.owner && dyPost < 3.2 && z < BAR_H + 2) {
          b.x = gx + inward * 3
          b.vx = -b.vx * 0.5
          b.vy = b.vy * 0.5 + (cy < CY ? -1 : 1) * 50
          this.incoming = null
          this.sfx('post')
          this.shakeT = TUNING.woodworkShake ? WOODWORK_SHAKE : 0
          this.toast('OFF THE POST!')
          return
        }
        if (Math.abs(cy - CY) < GOAL_HALF) {
          if (z > BAR_H + 2.5) {
            this.goalLineOut(left, cy)
            return
          }
          if (!b.owner && z > BAR_H - 2.5) {
            b.x = gx + inward * 3
            b.vx = -b.vx * 0.45
            b.vz = -Math.abs(b.vz) * 0.5 - 20
            this.incoming = null
            this.sfx('post')
            this.shakeT = TUNING.woodworkShake ? WOODWORK_SHAKE : 0
            this.toast('OFF THE BAR!')
            return
          }
          if (this.incoming && this.incoming.result !== 'goal') {
            const gk = this.keeperOf(this.incoming.side)
            if (gk) {
              this.resolveSave(gk)
              b.x = gx + inward * 6
              return
            }
          }
          this.scoreGoal((1 - this.defSideOfGoal(left)) as Side)
          return
        }
      }
      this.goalLineOut(left, cy)
      return
    }

    if (b.y < 0 || b.y > PITCH_H) {
      const last = b.lastTouch
      const side: Side = last ? ((1 - last.side) as Side) : 0
      const y = b.y < 0 ? 0 : PITCH_H
      this.startSetPiece('throw', side, clamp(b.x, 30, PITCH_W - 30), y, 0.9)
    }
  }

  private goalLineOut(left: boolean, crossY: number) {
    const defSide = this.defSideOfGoal(left)
    const last = this.ball.lastTouch
    this.incoming = null
    if (last && last.side !== defSide) {
      this.startSetPiece('goalkick', defSide, left ? 36 : PITCH_W - 36, CY, 1.0)
    } else {
      const atk = (1 - defSide) as Side
      this.teams[atk].stats.corners++
      this.startSetPiece('corner', atk, left ? 5 : PITCH_W - 5, crossY < CY ? 5 : PITCH_H - 5, 1.2)
    }
  }

  private scoreGoal(side: Side) {
    const b = this.ball
    const scorer = b.lastTouch
    const own = scorer !== null && scorer.side !== side
    const team = this.teams[side]
    team.stats.goals++
    this.stopCount += 1
    this.incoming = null

    const name = scorer ? scorer.name : team.data.shortName
    this.logEvent('goal', side, name, own ? 'og' : undefined)
    this.goalScorer = own ? null : scorer
    this.kickoffSide = (1 - side) as Side
    this.sfx('goal')
    this.sfx('cheer')
    this.cheer = { side, t: 0 }
    this.showBanner('GOAL!', '#F6D000', own ? `${name} (OWN GOAL)` : name, 3)

    // Where the scorer runs to celebrate: the nearest corner flag.
    const gx = this.goalX(side)
    const inward = this.teams[side].attackDir
    this.celebratePoint = { x: gx - inward * 50, y: (scorer?.y ?? CY) < CY ? 36 : PITCH_H - 36 }
    this.setPhase('GOAL')
  }

  private netClamp() {
    const b = this.ball
    if (b.x < -GOAL_DEPTH) {
      b.x = -GOAL_DEPTH
      b.vx *= -0.2
    } else if (b.x > PITCH_W + GOAL_DEPTH) {
      b.x = PITCH_W + GOAL_DEPTH
      b.vx *= -0.2
    }
    const lim = GOAL_HALF - 2
    if (b.x < 0 || b.x > PITCH_W) {
      if (b.y < CY - lim) {
        b.y = CY - lim
        b.vy *= -0.3
      } else if (b.y > CY + lim) {
        b.y = CY + lim
        b.vy *= -0.3
      }
      if (b.z > BAR_H) b.z = BAR_H
    }
    b.vx *= 0.97
  }

  private stepGoal(dt: number) {
    if (this.phaseT < 1.35) this.record()
    this.stepBall(dt)
    this.netClamp()

    const scorer = this.goalScorer
    const scoring = this.kickoffSide === 0 ? 1 : 0
    for (const a of this.pitchList) {
      a.cx = a.cy = 0
      a.sprinting = false
      if (a.action !== 'idle' && a.action !== 'celebrate' && a.action !== 'kick') continue
      if (a.side !== scoring || a.isKeeper) continue
      if (scorer && a === scorer) {
        if (this.phaseT > 0.4 && dist(a.x, a.y, this.celebratePoint.x, this.celebratePoint.y) > 14 && this.phaseT < 1.6) {
          const ang = angleTo(a.x, a.y, this.celebratePoint.x, this.celebratePoint.y)
          a.cx = Math.cos(ang)
          a.cy = Math.sin(ang)
          a.sprinting = true
        } else if (this.phaseT >= 1.2 && a.action !== 'celebrate') {
          a.action = 'celebrate'
          a.actionT = 0
        }
      } else if (scorer && this.phaseT > 0.7 && dist(a.x, a.y, scorer.x, scorer.y) > 22) {
        const ang = angleTo(a.x, a.y, scorer.x, scorer.y)
        a.cx = Math.cos(ang) * 0.9
        a.cy = Math.sin(ang) * 0.9
      }
    }
    for (const a of this.pitchList) this.moveAthlete(a, dt)
    this.separate()

    if (this.phaseT > 3) this.afterGoal()
  }

  private afterGoal() {
    const frames = this.recent.slice()
    this.recent = []
    if (frames.length >= 10) this.lastGoalFrames = frames
    if (frames.length >= 10 && !this.autoplay) {
      this.replayNext = 'kickoff'
      this.startReplay(frames)
    } else {
      this.resumeAfterGoal()
    }
  }

  private resumeAfterGoal() {
    this.goalScorer = null
    if (this.addedDecided && this.halfT >= this.halfLimit()) {
      this.endHalf()
      return
    }
    this.beginKickoff()
  }

  // Set pieces

  private pickTaker(type: PieceType, side: Side, x: number, y: number): Athlete | null {
    const team = this.teams[side]
    const gx = this.goalX(side)
    const dGoal = dist(x, y, gx, CY)
    let best: Athlete | null = null
    let bs = -1e9
    for (const a of team.athletes) {
      if (!a.onPitch) continue
      if (type === 'goalkick') {
        if (a.isKeeper) return a
        continue
      }
      if (a.isKeeper) continue
      const d = dist(a.x, a.y, x, y)
      let score = 0
      if (type === 'penalty') score = a.shooting * 10 + a.overall
      else if (type === 'corner') score = a.passing * 10 - d * 0.15
      else if (type === 'freekick') score = (dGoal < 340 ? a.shooting : a.passing) * 10 - d * 0.12
      else score = -d
      if (score > bs) {
        bs = score
        best = a
      }
    }
    return best ?? this.pitchList.find((a) => a.side === side) ?? null
  }

  startSetPiece(type: PieceType, side: Side, x: number, y: number, delay: number) {
    const taker = this.pickTaker(type, side, x, y)
    if (!taker) return
    const b = this.ball

    b.owner = null
    b.x = b.px = x
    b.y = b.py = y
    b.z = 0
    b.vx = b.vy = b.vz = 0
    b.g = 1
    this.incoming = null
    this.input.flush()
    for (const a of this.pitchList) {
      a.frozen = false
      if (a.action === 'slide') {
        a.action = 'idle'
        a.vx = a.vy = 0
      }
    }

    const dir = this.teams[side].attackDir
    const gx = this.goalX(side)
    let aim: number
    switch (type) {
      case 'penalty':
      case 'freekick':
        aim = angleTo(x, y, gx, CY)
        break
      case 'corner':
        aim = angleTo(x, y, gx - dir * PEN_SPOT, CY)
        break
      case 'throw':
        aim = y < CY ? Math.PI / 2 : -Math.PI / 2
        break
      default:
        aim = angleTo(x, y, CX, CY)
    }

    if (type === 'throw') {
      taker.x = x
      taker.y = y < CY ? -7 : PITCH_H + 7
      b.z = 12
    } else {
      taker.x = clamp(x - Math.cos(aim) * 9, 2, PITCH_W - 2)
      taker.y = clamp(y - Math.sin(aim) * 9, 2, PITCH_H - 2)
    }
    taker.vx = taker.vy = 0
    taker.cx = taker.cy = 0
    taker.facing = aim
    taker.action = 'idle'
    taker.frozen = true
    taker.noBall = 0

    const human = !this.autoplay && side === this.humanSide
    if (human) this.controlled = taker

    const wall: Athlete[] = []
    if (type === 'freekick' && dist(x, y, gx, CY) < 360) {
      const defenders = this.teams[(1 - side) as Side].athletes
        .filter((a) => a.onPitch && !a.isKeeper)
        .sort((p, q) => dist(p.x, p.y, x, y) - dist(q.x, q.y, x, y))
        .slice(0, 3)
      const ux = Math.cos(aim)
      const uy = Math.sin(aim)
      defenders.forEach((d, i) => {
        d.x = clamp(x + ux * 112 - uy * (i - 1) * 11, 4, PITCH_W - 4)
        d.y = clamp(y + uy * 112 + ux * (i - 1) * 11, 4, PITCH_H - 4)
        d.facing = aim + Math.PI
        d.frozen = true
        d.vx = d.vy = 0
        wall.push(d)
      })
    }

    this.piece = { type, side, x, y, taker, t: 0, delay, human, wall }
    this.setPhase('SET_PIECE')

    if (type === 'penalty') this.showBanner('PENALTY', '#F6D000', taker.name, 2)
  }

  private stepSetPiece(dt: number) {
    const p = this.piece
    if (!p) {
      this.phase = this.half === 1 ? 'FIRST_HALF' : 'SECOND_HALF'
      return
    }
    p.t += dt
    if (!this.autoplay) this.input.tick(dt)
    this.tickClock(dt)
    this.record()
    this.poss = p.side

    const humanTaking = p.human && !this.autoplay
    const taker = p.taker
    for (const a of this.pitchList) {
      if (a === taker) {
        a.cx = a.cy = 0
        if (humanTaking && Math.hypot(this.input.axisX, this.input.axisY) > 0.3) {
          const mv = this.humanMove()
          a.facing = rotateToward(a.facing, Math.atan2(mv.y, mv.x), 12 * dt)
        }
        continue
      }
      if (a.frozen) {
        a.cx = a.cy = 0
        continue
      }
      if (this.isHuman(a)) this.humanCommand(a)
      else runAI(this, a, dt)
    }
    for (const a of this.pitchList) this.moveAthlete(a, dt)
    this.separate()
    this.enforceZones(p)

    const b = this.ball
    b.x = p.x
    b.y = p.y
    b.vx = b.vy = 0
    b.z = p.type === 'throw' ? 12 : 0

    if (humanTaking) {
      const pr = this.input.consumeRelease('pass')
      const sr = this.input.consumeRelease('shoot')
      if (pr !== null || sr !== null) {
        const hold = (sr ?? pr) as number
        const shot = p.type === 'penalty' || (p.type === 'freekick' && sr !== null)
        const kind = p.type === 'throw' ? 'throw' : shot ? 'shoot' : 'pass'
        const power = kind === 'pass' ? passPowerFromHold(hold) : powerFromHold(hold)
        const lob = p.type === 'corner' || p.type === 'goalkick' ? true : power > 0.74
        this.execPiece(kind, taker.facing, power, lob)
        return
      }
      if (p.t <= 12) return
    } else if (p.t < p.delay) {
      return
    }

    const plan = planSetPiece(this, p)
    this.execPiece(plan.kind, plan.angle, plan.power, plan.lob)
  }

  private execPiece(kind: 'pass' | 'shoot' | 'throw', angle: number, power: number, lob: boolean) {
    const p = this.piece
    if (!p) return
    const t = p.taker
    this.piece = null
    t.frozen = false
    for (const w of p.wall) w.frozen = false
    this.phase = this.half === 1 ? 'FIRST_HALF' : 'SECOND_HALF'
    this.phaseT = 0
    const b = this.ball
    b.z = 0
    b.x = t.x + Math.cos(angle) * 6
    b.y = t.y + Math.sin(angle) * 6
    if (kind === 'shoot') this.doShoot(t, angle, power, { penalty: p.type === 'penalty' })
    else if (kind === 'throw') this.doThrow(t, angle, power)
    else this.doPass(t, angle, power, lob)
    t.noBall = 0.45
    this.notify()
  }

  private enforceZones(p: SetPiece) {
    const b = this.ball
    const push = (a: Athlete, r: number) => {
      const dx = a.x - b.x
      const dy = a.y - b.y
      const d = Math.hypot(dx, dy)
      if (d < r) {
        const nx = d > 0.01 ? dx / d : 1
        const ny = d > 0.01 ? dy / d : 0
        a.x = clamp(b.x + nx * r, 2, PITCH_W - 2)
        a.y = clamp(b.y + ny * r, -16, PITCH_H + 16)
      }
    }
    const atkDir = this.teams[p.side].attackDir

    for (const a of this.pitchList) {
      if (a === p.taker) continue
      const opp = a.side !== p.side
      switch (p.type) {
        case 'throw':
          if (opp) push(a, 52)
          break
        case 'corner':
          if (opp) push(a, 90)
          break
        case 'freekick':
          if (opp && !a.isKeeper && !a.frozen) push(a, 100)
          break
        case 'goalkick': {
          if (!opp || a.isKeeper) break
          const gx = this.ownGoalX(p.side)
          const rel = atkDir * (a.x - gx)
          if (Math.abs(a.y - CY) < BOX_HALF + 4 && rel < BOX_DEPTH + 6) a.x = gx + atkDir * (BOX_DEPTH + 6)
          break
        }
        case 'penalty': {
          if (a.isKeeper) break
          const gx = this.goalX(p.side)
          const rel = -atkDir * (a.x - gx)
          if (Math.abs(a.y - CY) < BOX_HALF + 4 && rel < BOX_DEPTH + 8) a.x = gx - atkDir * (BOX_DEPTH + 8)
          break
        }
      }
    }
  }

  // ── Kick-off ────────────────────────────────────────────────────────────────

  private resetAthlete(a: Athlete) {
    a.vx = a.vy = 0
    a.cx = a.cy = 0
    a.sprinting = false
    a.action = 'idle'
    a.actionT = 0
    a.frozen = false
    a.noBall = 0
    a.tackleCd = 0
  }

  private layoutKickoff(side: Side) {
    for (const team of this.teams) {
      const slots = FORMATIONS[team.formation].slots
      const cap = team.side === side ? 0.47 : 0.42
      const dir = team.attackDir
      for (const a of team.athletes) {
        if (!a.onPitch) continue
        const s = slots[a.slot]
        if (!s) continue
        const fx = Math.min(s.x, cap)
        a.x = dir === 1 ? fx * PITCH_W : (1 - fx) * PITCH_W
        a.y = dir === 1 ? s.y * PITCH_H : (1 - s.y) * PITCH_H
        a.facing = dir === 1 ? 0 : Math.PI
        this.resetAthlete(a)
      }
    }

    const team = this.teams[side]
    const dir = team.attackDir
    const slots = FORMATIONS[team.formation].slots
    const fwd = team.athletes
      .filter((a) => a.onPitch && !a.isKeeper)
      .sort((p, q) => (slots[q.slot]?.x ?? 0) - (slots[p.slot]?.x ?? 0))
    const taker = fwd[0] ?? null
    const mate = fwd[1] ?? fwd[2] ?? null
    if (taker) {
      taker.x = CX - dir * 8
      taker.y = CY
      taker.facing = dir === 1 ? 0 : Math.PI
    }
    if (mate) {
      mate.x = CX - dir * 30
      mate.y = CY + 26
    }
    this.kickTaker = taker
    this.kickMate = mate

    const b = this.ball
    b.owner = null
    b.x = b.px = CX
    b.y = b.py = CY
    b.z = 0
    b.vx = b.vy = b.vz = 0
    b.g = 1
    b.lastTouch = null
  }

  private beginKickoff() {
    this.layoutKickoff(this.kickoffSide)
    this.input.flush()
    this.incoming = null
    this.piece = null
    this.poss = this.kickoffSide
    this.recent = []

    if (!this.autoplay) {
      const team = this.teams[this.humanSide]
      if (this.kickTaker && this.kickTaker.side === this.humanSide) {
        this.controlled = this.kickTaker
      } else {
        this.controlled =
          team.athletes
            .filter((a) => a.onPitch && !a.isKeeper)
            .sort((p, q) => dist(p.x, p.y, CX, CY) - dist(q.x, q.y, CX, CY))[0] ?? null
      }
    }
    this.setPhase('KICK_OFF')
    this.showBanner('KICK OFF', '#F6D000', this.kickTaker && this.kickTaker.side === this.humanSide && !this.autoplay ? 'PRESS PASS' : undefined, 1.8)
  }

  private stepKickoff(dt: number) {
    const taker = this.kickTaker
    if (!this.autoplay) this.input.tick(dt)
    for (const a of this.pitchList) {
      a.cx = a.cy = 0
      this.moveAthlete(a, dt)
    }
    const b = this.ball
    b.x = CX
    b.y = CY
    b.vx = b.vy = 0
    if (!taker) {
      this.setPhase(this.half === 1 ? 'FIRST_HALF' : 'SECOND_HALF')
      return
    }

    const humanTaking = !this.autoplay && this.controlled === taker
    if (humanTaking && Math.hypot(this.input.axisX, this.input.axisY) > 0.3) {
      const mv = this.humanMove()
      taker.facing = rotateToward(taker.facing, Math.atan2(mv.y, mv.x), 12 * dt)
    }

    let go = false
    let power = 0.2
    let angle = this.kickMate ? angleTo(taker.x, taker.y, this.kickMate.x, this.kickMate.y) : taker.facing
    if (humanTaking) {
      const pr = this.input.consumeRelease('pass')
      const sr = this.input.consumeRelease('shoot')
      const r = pr ?? sr
      if (r !== null) {
        go = true
        power = passPowerFromHold(r)
        angle = taker.facing
      } else if (this.phaseT > 8) {
        go = true
      }
    } else if (this.phaseT > 1.6) {
      go = true
    }

    if (go) {
      this.setPhase(this.half === 1 ? 'FIRST_HALF' : 'SECOND_HALF')
      this.doPass(taker, angle, power, false)
      taker.noBall = 0.4
    }
  }

  // ── Replay ──────────────────────────────────────────────────────────────────

  private record() {
    this.recCounter++
    if (this.recCounter % 2 !== 0) return
    const all = this.allAthletes
    const f = new Float32Array(3 + all.length * 6 + 2)
    const b = this.ball
    f[0] = b.x
    f[1] = b.y
    f[2] = b.z
    let i = 3
    for (const a of all) {
      f[i++] = a.x
      f[i++] = a.y
      f[i++] = a.facing
      f[i++] = ACTIONS.indexOf(a.action)
      f[i++] = a.anim
      f[i++] = a.onPitch ? 1 : 0
    }
    f[i++] = this.cheer ? this.cheer.side : -1
    f[i] = this.cheer ? this.cheer.t : 0
    this.recent.push(f)
    if (this.recent.length > REC_MAX) this.recent.shift()
  }

  private saveSnapshot() {
    const s: number[] = []
    for (const a of this.allAthletes) s.push(a.x, a.y, a.facing, ACTIONS.indexOf(a.action), a.anim, a.actionT, a.visible ? 1 : 0)
    const b = this.ball
    s.push(b.x, b.y, b.z)
    this.snapshot = s
  }

  private restoreSnapshot() {
    const s = this.snapshot
    if (!s) return
    let i = 0
    for (const a of this.allAthletes) {
      a.x = s[i++]
      a.y = s[i++]
      a.facing = s[i++]
      a.action = ACTIONS[s[i++]] ?? 'idle'
      a.anim = s[i++]
      a.actionT = s[i++]
      a.visible = s[i++] === 1
    }
    this.ball.x = s[i++]
    this.ball.y = s[i++]
    this.ball.z = s[i++]
    this.snapshot = null
  }

  private startReplay(frames: Float32Array[]) {
    this.replayFrames = frames
    this.replayIdx = 0
    this.replaySkip = false
    this.saveSnapshot()
    this.banner = null
    this.setPhase('REPLAY')
  }

  private stepReplay(dt: number) {
    const frames = this.replayFrames
    this.replayIdx += dt * 20
    const f = frames[Math.min(frames.length - 1, Math.floor(this.replayIdx))]
    const b = this.ball
    b.owner = null
    b.x = f[0]
    b.y = f[1]
    b.z = f[2]
    let i = 3
    for (const a of this.allAthletes) {
      a.x = f[i++]
      a.y = f[i++]
      a.facing = f[i++]
      a.action = ACTIONS[Math.round(f[i++])] ?? 'idle'
      a.anim = f[i++]
      a.visible = f[i++] === 1
    }
    const cheerSide = f[i++]
    this.cheer = cheerSide >= 0 ? { side: cheerSide as Side, t: f[i] } : null
    if (this.replaySkip || this.replayIdx >= frames.length) this.endReplay()
  }

  private endReplay() {
    this.restoreSnapshot()
    this.cheer = null
    for (const a of this.allAthletes) a.visible = a.onPitch
    this.replaySkip = false
    this.input.flush()
    if (this.replayNext === 'return') {
      this.setPhase(this.resumePhase)
    } else if (this.replayNext === 'fulltime') {
      this.setPhase('FULL_TIME')
    } else {
      this.resumeAfterGoal()
    }
  }

  // ── Roster / camera / summary ───────────────────────────────────────────────

  private refreshPitch() {
    this.pitchList = this.allAthletes.filter((a) => a.onPitch)
    for (const a of this.allAthletes) a.visible = a.onPitch
  }

  private updateCamera(dt: number) {
    this.shakeT = Math.max(0, this.shakeT - dt)
    if (this.shakeT > 0) {
      const amp = (this.shakeT / WOODWORK_SHAKE) * 3
      this.shakeX = Math.sin(this.time * 131) * amp
      this.shakeY = Math.cos(this.time * 107) * amp
    } else {
      this.shakeX = this.shakeY = 0
    }
    const b = this.ball
    let tx = b.x
    let ty = b.y
    if (this.phase === 'GOAL' && this.goalScorer) {
      tx = this.goalScorer.x
      ty = this.goalScorer.y
    } else if (this.live) {
      tx += b.vx * 0.2
      ty += b.vy * 0.2
      const c = this.controlled
      if (c && !this.autoplay) {
        tx = tx * 0.82 + c.x * 0.18
        ty = ty * 0.82 + c.y * 0.18
      }
    }
    const wantX = clamp(tx - VIEW_H / 2, -MARGIN, PITCH_W + MARGIN - VIEW_H)
    const wantY = clamp(ty - VIEW_W / 2, -MARGIN, PITCH_H + MARGIN - VIEW_W)
    const k = Math.min(1, dt * (this.dead || this.phase === 'GOAL' ? 3 : 4.5))
    this.camX += (wantX - this.camX) * k
    this.camY += (wantY - this.camY) * k
  }

  private logEvent(type: MatchLogEvent['type'], side: Side, playerName: string, detail?: string) {
    this.log.push({ type, side, minute: this.clockLabel(), playerName, detail })
    this.notify()
  }

  summary(): MatchSummary {
    return {
      homeName: this.teams[0].data.shortName,
      awayName: this.teams[1].data.shortName,
      homeGoals: this.teams[0].stats.goals,
      awayGoals: this.teams[1].stats.goals,
      stats: [{ ...this.teams[0].stats }, { ...this.teams[1].stats }],
      log: [...this.log],
    }
  }

  possessionPct(side: Side): number {
    const a = this.teams[0].stats.possession
    const b = this.teams[1].stats.possession
    const total = a + b
    if (total <= 0) return 50
    return Math.round(((side === 0 ? a : b) / total) * 100)
  }
}
