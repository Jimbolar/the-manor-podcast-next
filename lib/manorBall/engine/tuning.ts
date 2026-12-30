// Sensible Soccer style gameplay experiments. Each switch is independent.
// Set a flag to false to restore the original behaviour of that feature, or set
// ALL to false to restore every original mechanic at once.

const ALL = true

export const TUNING = {
  /** Wider goals and a wider, shallower penalty area and six-yard box (SWOS proportions). */
  pitchProportions: ALL,
  /** The ball is nudged ahead of a runner and can be nicked, instead of being glued to the feet. */
  dribbleNudge: ALL,
  /** Hold left or right just after kicking to bend the ball (human player only). */
  aftertouch: ALL,
  /** Slide tackles leave the tackler on the floor for longer, and more so when they miss. */
  tackleRecovery: ALL,
  /** Keepers stand on the line between ball and goal and come out for one-on-ones; chips punish them. */
  keeperAngles: ALL,
  /** A keeper dives at the feet of an attacker who carries the ball into the box, instead of letting him walk it in. */
  keeperSmother: ALL,
  /** Two forwards make diagonal runs in behind the defence when their side has the ball. */
  offBallRuns: ALL,
  /** The camera shakes briefly when the ball hits the post or bar. */
  woodworkShake: ALL,
  /** The crowd swells as the ball enters the final third. */
  crowdBuildUp: ALL,
  /** A slightly bouncier ball. */
  bouncyBall: ALL,
  /** Players are drawn from public/images/manor-ball/players-atlas.png instead of in code. */
  spriteSheet: ALL,
}
