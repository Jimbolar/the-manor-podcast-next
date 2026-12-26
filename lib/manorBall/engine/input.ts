import type { ControlScheme } from '../storage'

export type HoldButton = 'pass' | 'shoot'
export type PressButton = 'tackle' | 'switch' | 'pause' | 'skip'
export type ButtonName = HoldButton | PressButton | 'sprint'

/** Seconds a button must be held for a full-power kick. */
export const FULL_CHARGE = 0.65

const MOVE_KEYS: Record<ControlScheme, Record<string, [number, number]>> = {
  arrows: {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  },
  wasd: {
    KeyW: [0, -1],
    KeyS: [0, 1],
    KeyA: [-1, 0],
    KeyD: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  },
}

const ACTION_KEYS: Record<ControlScheme, Record<string, ButtonName>> = {
  arrows: {
    KeyA: 'pass',
    KeyS: 'shoot',
    KeyD: 'tackle',
    Space: 'switch',
    ShiftLeft: 'sprint',
    ShiftRight: 'sprint',
    KeyP: 'pause',
    Escape: 'pause',
    Enter: 'skip',
  },
  wasd: {
    KeyJ: 'pass',
    KeyK: 'shoot',
    KeyL: 'tackle',
    Space: 'switch',
    ShiftLeft: 'sprint',
    ShiftRight: 'sprint',
    KeyP: 'pause',
    Escape: 'pause',
    Enter: 'skip',
  },
}

/**
 * Turns keyboard and touch events into abstract game actions. Keyboard and
 * touch controls both write to the same state, so the engine has a single
 * code path for input.
 */
export class InputController {
  scheme: ControlScheme = 'arrows'

  axisX = 0
  axisY = 0
  sprint = false

  private keys = new Set<string>()
  private joyX = 0
  private joyY = 0
  private held: Record<HoldButton, boolean> = { pass: false, shoot: false }
  /** Seconds each hold button has been held. */
  readonly hold: Record<HoldButton, number> = { pass: 0, shoot: 0 }
  private released: Record<HoldButton, number | null> = { pass: null, shoot: null }
  private pressed: Record<PressButton, boolean> = { tackle: false, switch: false, pause: false, skip: false }
  private sprintTouch = false
  private sprintKey = false
  private attached = false

  setScheme(scheme: ControlScheme) {
    this.scheme = scheme
    this.keys.clear()
  }

  attach() {
    if (this.attached || typeof window === 'undefined') return
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.reset)
    this.attached = true
  }

  detach() {
    if (!this.attached || typeof window === 'undefined') return
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.reset)
    this.attached = false
    this.reset()
  }

  private isGameKey(code: string) {
    return code in MOVE_KEYS[this.scheme] || code in ACTION_KEYS[this.scheme]
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
    // Let Enter / Space keep activating a focused button or link.
    if ((e.code === 'Enter' || e.code === 'Space') && target && /^(BUTTON|A|SUMMARY)$/.test(target.tagName)) return
    if (!this.isGameKey(e.code)) return
    e.preventDefault()
    if (e.repeat) return

    if (e.code in MOVE_KEYS[this.scheme]) {
      this.keys.add(e.code)
      return
    }
    this.setButton(ACTION_KEYS[this.scheme][e.code], true, 'key')
  }

  private onKeyUp = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null
    if ((e.code === 'Enter' || e.code === 'Space') && target && /^(BUTTON|A|SUMMARY)$/.test(target.tagName)) return
    if (!this.isGameKey(e.code)) return
    e.preventDefault()
    if (e.code in MOVE_KEYS[this.scheme]) {
      this.keys.delete(e.code)
      return
    }
    this.setButton(ACTION_KEYS[this.scheme][e.code], false, 'key')
  }

  reset = () => {
    this.keys.clear()
    this.joyX = 0
    this.joyY = 0
    this.held.pass = this.held.shoot = false
    this.hold.pass = this.hold.shoot = 0
    this.released.pass = this.released.shoot = null
    this.sprintKey = this.sprintTouch = false
    this.axisX = this.axisY = 0
    this.sprint = false
  }

  /** Drops any pending releases and presses (used when a new phase starts). */
  flush() {
    this.released.pass = this.released.shoot = null
    this.pressed.tackle = this.pressed.switch = this.pressed.pause = this.pressed.skip = false
  }

  /** Called by touch controls and the keyboard handler alike. */
  setButton(name: ButtonName, down: boolean, source: 'key' | 'touch' = 'touch') {
    if (name === 'pass' || name === 'shoot') {
      if (down && !this.held[name]) {
        this.held[name] = true
        this.hold[name] = 0
      } else if (!down && this.held[name]) {
        this.held[name] = false
        this.released[name] = this.hold[name]
        this.hold[name] = 0
      }
    } else if (name === 'sprint') {
      if (source === 'key') this.sprintKey = down
      else this.sprintTouch = down
    } else if (down) {
      this.pressed[name] = true
    }
  }

  setJoystick(x: number, y: number) {
    this.joyX = x
    this.joyY = y
  }

  /** Advances charge timers and recomputes the movement axis. */
  tick(dt: number) {
    if (this.held.pass) this.hold.pass += dt
    if (this.held.shoot) this.hold.shoot += dt

    let x = 0
    let y = 0
    for (const code of this.keys) {
      const v = MOVE_KEYS[this.scheme][code]
      if (v) {
        x += v[0]
        y += v[1]
      }
    }
    if (Math.hypot(this.joyX, this.joyY) > 0.12) {
      x = this.joyX
      y = this.joyY
    }
    const mag = Math.hypot(x, y)
    if (mag > 1) {
      x /= mag
      y /= mag
    }
    this.axisX = x
    this.axisY = y
    this.sprint = this.sprintKey || this.sprintTouch
  }

  /** Seconds the button was held when it was released, or null if not released. */
  consumeRelease(name: HoldButton): number | null {
    const v = this.released[name]
    this.released[name] = null
    return v
  }

  consume(name: PressButton): boolean {
    const v = this.pressed[name]
    this.pressed[name] = false
    return v
  }

  /** 0..1 charge of whichever kick button is currently held. */
  charge(): number {
    const h = Math.max(this.held.pass ? this.hold.pass : 0, this.held.shoot ? this.hold.shoot : 0)
    return h <= 0 ? 0 : Math.min(1, h / FULL_CHARGE)
  }

  isCharging() {
    return this.held.pass || this.held.shoot
  }
}

/** Converts a hold time to kick power in 0.12..1 (a tap is a short, soft kick). */
export const powerFromHold = (seconds: number) => Math.min(1, 0.12 + (0.88 * seconds) / FULL_CHARGE)

/** Weakest (tapped) pass power. It rolls the ball roughly 210 units, about half of a fully charged pass. */
export const MIN_PASS_POWER = 0.5

/** Converts a hold time to pass power in MIN_PASS_POWER..1, so a plain tap still travels a useful distance. */
export const passPowerFromHold = (seconds: number) =>
  Math.min(1, MIN_PASS_POWER + ((1 - MIN_PASS_POWER) * seconds) / FULL_CHARGE)
