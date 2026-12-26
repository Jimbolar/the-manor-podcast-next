// World units are "logical pixels": the canvas renders at VIEW_W x VIEW_H and is
// scaled up with nearest-neighbour filtering, which gives the chunky pixel look.
// Pitch coordinates: (0,0) is the top-left corner of the pitch, x runs between
// the goal lines and y between the touchlines. The simulation always works in
// these coordinates; the renderer rotates the pitch a quarter turn so play runs
// up and down the screen, with the human side always attacking upwards.

export const PITCH_W = 1120
export const PITCH_H = 880
export const CX = PITCH_W / 2
export const CY = PITCH_H / 2
/** Run-off, advertising boards and stands drawn around the pitch. */
export const MARGIN = 84

/** Canvas size in logical pixels (square). It shows VIEW_H of pitch length and VIEW_W of pitch width. */
export const VIEW_W = 420
export const VIEW_H = 420

/** Simulation speed relative to the original tuning. The match clock still runs in real time. */
export const GAME_SPEED = 0.74

export const GOAL_HALF = 46
export const GOAL_DEPTH = 26
export const BAR_H = 26
export const BALL_R = 3

export const BOX_DEPTH = 190
export const BOX_HALF = 210
export const SIX_DEPTH = 62
export const SIX_HALF = 96
export const PEN_SPOT = 124
export const CENTRE_R = 70

export const GRAVITY = 520
export const SIM_DT = 1 / 60

export interface MatchConfig {
  /** Real seconds each half takes (the clock is accelerated to 45 minutes). */
  halfSeconds: number
  /** Normal (non-injury) substitutions each side may make. */
  maxSubs: number
  /** Chance a tackle contact injures the player who was tackled. */
  injuryChance: number
}

export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  halfSeconds: 120,
  maxSubs: 5,
  injuryChance: 0.018,
}
