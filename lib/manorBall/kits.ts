import type { Kit, TeamKits } from './types'

/** Perceptual distance (CIE76 ΔE) below which two colours are treated as a clash. */
export const CLASH_THRESHOLD = 40

const GK_FALLBACKS = ['#22C55E', '#F97316', '#3B82F6', '#EC4899', '#A855F7', '#111827', '#FACC15', '#06B6D4']

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  const n = parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const toLinear = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function hexToLab(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map(toLinear)
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))]
}

export function colourDistance(a: string, b: string): number {
  const [l1, a1, b1] = hexToLab(a)
  const [l2, a2, b2] = hexToLab(b)
  return Math.sqrt((l1 - l2) ** 2 + (a1 - a2) ** 2 + (b1 - b2) ** 2)
}

export function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex).map((c) => Math.max(0, Math.min(255, Math.round(c + amount))))
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

const minDistance = (colour: string, others: string[]) =>
  Math.min(...others.map((o) => colourDistance(colour, o)))

function pickGoalkeeper(preferred: string, avoid: string[]): string {
  if (minDistance(preferred, avoid) >= CLASH_THRESHOLD) return preferred
  let best = preferred
  let bestScore = minDistance(preferred, avoid)
  for (const candidate of GK_FALLBACKS) {
    const score = minDistance(candidate, avoid)
    if (score > bestScore) {
      best = candidate
      bestScore = score
    }
  }
  return best
}

export interface MatchKits {
  home: Kit
  away: Kit
  homeGk: string
  awayGk: string
}

/**
 * Home wears their home kit. Away wears their away kit unless it clashes, in
 * which case their third (or home) kit is used if it contrasts better.
 * Goalkeepers are kept distinct from every outfield shirt and each other.
 */
export function selectMatchKits(home: TeamKits, away: TeamKits): MatchKits {
  const homeKit = home.home
  const options = [away.away, away.third, away.home]

  let chosen = options[0]
  if (colourDistance(homeKit.shirt, chosen.shirt) < CLASH_THRESHOLD) {
    for (const option of options.slice(1)) {
      if (colourDistance(homeKit.shirt, option.shirt) > colourDistance(homeKit.shirt, chosen.shirt)) {
        chosen = option
      }
    }
  }

  const outfield = [homeKit.shirt, chosen.shirt]
  const homeGk = pickGoalkeeper(home.gk, outfield)
  const awayGk = pickGoalkeeper(away.gk, [...outfield, homeGk])
  return { home: homeKit, away: chosen, homeGk, awayGk }
}
