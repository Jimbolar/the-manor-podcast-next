import type { MatchSummary, StoredResult } from './types'

const KEY = 'manorBall.results.v1'
const MUTE_KEY = 'manorBall.muted'
const SCHEME_KEY = 'manorBall.scheme'

type ResultsMap = Record<string, StoredResult>

function read(): ResultsMap {
  try {
    const raw = window.localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as ResultsMap) : {}
  } catch {
    return {}
  }
}

/**
 * Results are display-only. Nothing in here is ever consulted when deciding
 * which fixture is playable; that is decided purely by the fixture JSON and
 * the real-world clock.
 */
export function loadResults(): ResultsMap {
  if (typeof window === 'undefined') return {}
  return read()
}

export function saveResult(fixtureId: string, summary: MatchSummary): void {
  if (typeof window === 'undefined') return
  try {
    const all = read()
    all[fixtureId] = { ...summary, fixtureId, playedAt: new Date().toISOString() }
    window.localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    /* storage unavailable: results simply are not persisted */
  }
}

export function loadMuted(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export function saveMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
  } catch {
    /* ignore */
  }
}

export type ControlScheme = 'arrows' | 'wasd'

export function loadScheme(): ControlScheme {
  if (typeof window === 'undefined') return 'arrows'
  try {
    return window.localStorage.getItem(SCHEME_KEY) === 'wasd' ? 'wasd' : 'arrows'
  } catch {
    return 'arrows'
  }
}

export function saveScheme(scheme: ControlScheme): void {
  try {
    window.localStorage.setItem(SCHEME_KEY, scheme)
  } catch {
    /* ignore */
  }
}
