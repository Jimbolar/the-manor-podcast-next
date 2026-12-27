import { shade } from '../kits'
import { BALL_R, MARGIN, PITCH_H, PITCH_W, VIEW_H, VIEW_W } from './constants'
import { drawCrowd, type Crowd } from './crowd'
import type { Athlete, TeamState } from './entities'
import { drawText, textWidth } from './font'
import type { Match } from './match'
import { IDLE_FRAME, ROW, RUN_FRAMES, drawCell, type SpriteAtlas } from './sprites'

export interface RenderOptions {
  pitch: HTMLCanvasElement
  crowd: Crowd
  /** Player sprites; null or missing draws the code-drawn players instead. */
  sprites?: SpriteAtlas | null
  /** Key labels shown in set-piece hints, e.g. `A` and `S`. */
  passKey: string
  shootKey: string
}

const abbr = (name: string) => name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()
const px = (v: number) => Math.round(v)

type Dir = 'down' | 'up' | 'side'

/** Maps pitch coordinates to the screen. The human side always attacks towards the top. */
interface Projection {
  dir: 1 | -1
  camX: number
  camY: number
  /** Screen x for a pitch y. */
  sx: (y: number) => number
  /** Screen y for a pitch x. */
  sy: (x: number) => number
}

function projection(m: Match): Projection {
  const dir = m.viewDir
  const camX = Math.round(m.camX + m.shakeX)
  const camY = Math.round(m.camY + m.shakeY)
  if (dir === 1) {
    return { dir, camX, camY, sx: (y) => y - camY, sy: (x) => camX + VIEW_H - x }
  }
  return { dir, camX, camY, sx: (y) => camY + VIEW_W - y, sy: (x) => x - camX }
}

/** A pitch-space facing angle expressed as a screen-space angle. */
function screenFacing(facing: number, dir: 1 | -1): number {
  const c = Math.cos(facing)
  const s = Math.sin(facing)
  return dir === 1 ? Math.atan2(-c, s) : Math.atan2(c, -s)
}

function dirOf(facing: number): { dir: Dir; flip: boolean } {
  const dx = Math.cos(facing)
  const dy = Math.sin(facing)
  if (dy > 0.6) return { dir: 'down', flip: false }
  if (dy < -0.6) return { dir: 'up', flip: false }
  return { dir: 'side', flip: dx < 0 }
}

interface Palette {
  shirt: string
  trim: string
  shorts: string
  socks: string
  skin: string
  hair: string
}

function paletteFor(a: Athlete, team: TeamState): Palette {
  if (a.isKeeper) {
    return {
      shirt: team.gkColour,
      trim: shade(team.gkColour, -45),
      shorts: '#15151d',
      socks: shade(team.gkColour, -30),
      skin: a.skin,
      hair: a.hair,
    }
  }
  const k = team.kit
  return { shirt: k.shirt, trim: k.trim, shorts: k.shorts, socks: k.socks, skin: a.skin, hair: a.hair }
}

function rect(ctx: CanvasRenderingContext2D, c: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = c
  ctx.fillRect(x, y, w, h)
}

function standing(ctx: CanvasRenderingContext2D, a: Athlete, p: Palette, x: number, y: number, time: number, facing: number) {
  const { dir, flip } = dirOf(facing)
  const moving = Math.hypot(a.vx, a.vy) > 12
  const frame = moving ? Math.floor(a.anim / 1.1) % 4 : 0
  const celebrate = a.action === 'celebrate'
  const hop = celebrate ? Math.round(Math.abs(Math.sin(time * 9 + a.slot)) * 3) : 0
  const by = y - hop
  const kicking = a.action === 'kick'

  if (dir === 'side') {
    const f = flip ? -1 : 1
    const sx = (ox: number, w: number) => (flip ? x - ox - w : x + ox)
    // Legs.
    const swing = frame === 1 ? 1 : frame === 3 ? -1 : 0
    rect(ctx, p.socks, sx(-1 + swing * f, 2), by - 3, 2, 3)
    rect(ctx, p.socks, sx(-1 - swing * f, 2), by - 3, 2, frame % 2 === 0 ? 3 : 2)
    if (kicking) rect(ctx, p.socks, sx(1, 4), by - 3, 4, 2)
    // Shorts, torso, arms, head.
    rect(ctx, p.shorts, sx(-3, 6), by - 5, 6, 2)
    rect(ctx, p.shirt, sx(-3, 6), by - 10, 6, 5)
    rect(ctx, p.trim, sx(-3, 6), by - 10, 6, 1)
    rect(ctx, p.shirt, sx(-1 + swing, 2), by - 9, 2, 3)
    rect(ctx, p.skin, sx(-2, 5), by - 14, 5, 4)
    rect(ctx, p.hair, sx(-2, 5), by - 14, 5, 2)
    rect(ctx, p.hair, sx(-2, 2), by - 12, 2, 2)
    rect(ctx, '#1a1a1a', sx(2, 1), by - 12, 1, 1)
  } else {
    const lift = frame === 1 ? 1 : 0
    const lift2 = frame === 3 ? 1 : 0
    rect(ctx, p.socks, x - 3, by - 3, 2, 3 - lift)
    rect(ctx, p.socks, x + 1, by - 3, 2, 3 - lift2)
    rect(ctx, p.shorts, x - 3, by - 5, 6, 2)
    rect(ctx, p.shirt, x - 3, by - 10, 6, 5)
    rect(ctx, p.trim, x - 3, by - 10, 6, 1)
    if (dir === 'down') {
      rect(ctx, p.skin, x - 2, by - 14, 5, 4)
      rect(ctx, p.hair, x - 2, by - 14, 5, 1)
      rect(ctx, '#1a1a1a', x - 1, by - 12, 1, 1)
      rect(ctx, '#1a1a1a', x + 1, by - 12, 1, 1)
      rect(ctx, p.shirt, x - 4, by - 9, 1, 3)
      rect(ctx, p.shirt, x + 3, by - 9, 1, 3)
    } else {
      rect(ctx, p.hair, x - 2, by - 14, 5, 4)
      rect(ctx, p.skin, x - 2, by - 11, 5, 1)
      rect(ctx, p.shirt, x - 4, by - 9, 1, 3)
      rect(ctx, p.shirt, x + 3, by - 9, 1, 3)
    }
  }

  if (celebrate) {
    rect(ctx, p.skin, x - 5, by - 14, 1, 3)
    rect(ctx, p.skin, x + 4, by - 14, 1, 3)
    rect(ctx, p.shirt, x - 5, by - 11, 2, 2)
    rect(ctx, p.shirt, x + 3, by - 11, 2, 2)
  }
}

/** Slides, dives and falls: the sprite lies along its facing axis. */
function lying(ctx: CanvasRenderingContext2D, a: Athlete, p: Palette, x: number, y: number, airborne: boolean, facing: number) {
  const dx = Math.cos(facing)
  const dy = Math.sin(facing)
  const horizontal = Math.abs(dx) >= Math.abs(dy) * 0.7
  const s = horizontal ? (dx >= 0 ? 1 : -1) : dy >= 0 ? 1 : -1
  const lift = airborne ? 3 : 0
  const gloves = a.isKeeper && airborne
  if (horizontal) {
    const at = (o: number, w: number) => (s > 0 ? x + o : x - o - w)
    const by = y - 4 - lift
    // Head leads the way for a dive; feet lead for a slide.
    const headFirst = airborne || a.action === 'fallen' || a.action === 'injured'
    const hx = headFirst ? 3 : -8
    const lx = headFirst ? -10 : 2
    rect(ctx, p.socks, at(lx, 5), by + 1, 5, 2)
    rect(ctx, p.shorts, at(headFirst ? -5 : -3, 3), by, 3, 3)
    rect(ctx, p.shirt, at(headFirst ? -2 : -7, 6), by - 1, 6, 4)
    rect(ctx, p.trim, at(headFirst ? -2 : -7, 6), by - 1, 6, 1)
    rect(ctx, p.skin, at(hx + (headFirst ? 3 : -2), 4), by - 1, 4, 4)
    rect(ctx, p.hair, at(hx + (headFirst ? 3 : -2), 4), by - 1, 4, 1)
    if (gloves) rect(ctx, '#ffffff', at(hx + 7, 2), by, 2, 2)
  } else {
    const by = y - lift
    const dir = s
    const top = dir > 0 ? by - 14 : by - 1
    rect(ctx, p.skin, x - 2, dir > 0 ? by - 3 : top, 5, 4)
    rect(ctx, p.shirt, x - 3, dir > 0 ? by - 8 : top + 3, 6, 5)
    rect(ctx, p.shorts, x - 3, dir > 0 ? by - 11 : top + 8, 6, 3)
    rect(ctx, p.socks, x - 3, dir > 0 ? by - 14 : top + 11, 6, 3)
  }
}

function drawAthlete(
  ctx: CanvasRenderingContext2D,
  a: Athlete,
  team: TeamState,
  x: number,
  y: number,
  time: number,
  facing: number,
  sprites: SpriteAtlas | null,
) {
  const p = paletteFor(a, team)
  const lyingDown = a.action === 'slide' || a.action === 'fallen' || a.action === 'injured' || a.action === 'dive'
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.3)'
  if (lyingDown) ctx.fillRect(x - 8, y - 1, 16, 3)
  else ctx.fillRect(x - 4, y - 1, 8, 2)

  if (sprites) drawSpriteAthlete(ctx, sprites, a, p, x, y, time, facing, lyingDown)
  else if (lyingDown) lying(ctx, a, p, x, y, a.action === 'dive', facing)
  else standing(ctx, a, p, x, y, time, facing)
}

/** Draws a player from the sprite atlas. Poses mirror the code-drawn ones in `standing` and `lying`. */
function drawSpriteAthlete(
  ctx: CanvasRenderingContext2D,
  sprites: SpriteAtlas,
  a: Athlete,
  p: Palette,
  x: number,
  y: number,
  time: number,
  facing: number,
  lyingDown: boolean,
) {
  const sheet = sprites.sheetFor(p)

  if (lyingDown) {
    const dx = Math.cos(facing)
    const dy = Math.sin(facing)
    const horizontal = Math.abs(dx) >= Math.abs(dy) * 0.7
    const s = horizontal ? (dx >= 0 ? 1 : -1) : dy >= 0 ? 1 : -1
    const lift = a.action === 'dive' ? 3 : 0
    const drop = 2 - lift
    if (a.action === 'slide') {
      // Feet lead the slide.
      if (horizontal) drawCell(ctx, sheet, ROW.slide, 0, x, y, s < 0, false, drop)
      else drawCell(ctx, sheet, ROW.slide, s > 0 ? 1 : 2, x, y, false, false, drop)
    } else if (horizontal) {
      // Dives, falls and injuries: head towards the facing side.
      if (a.action === 'dive') drawCell(ctx, sheet, ROW.ground, 0, x, y, s < 0, false, drop)
      else drawCell(ctx, sheet, ROW.ground, 3, x, y, s > 0, false, drop)
    } else {
      drawCell(ctx, sheet, ROW.ground, 2, x, y, false, s < 0, drop)
    }
    return
  }

  const { dir, flip } = dirOf(facing)
  const moving = Math.hypot(a.vx, a.vy) > 12
  const col = dir === 'down' ? 0 : dir === 'up' ? 1 : 2
  if (a.action === 'celebrate') {
    const hop = Math.round(Math.abs(Math.sin(time * 9 + a.slot)) * 3)
    const pose = Math.floor(time * 5 + a.slot) % 2
    drawCell(ctx, sheet, ROW.celebrate, col * 2 + pose, x, y - hop, dir === 'side' && flip)
    return
  }
  if (a.action === 'kick') {
    drawCell(ctx, sheet, ROW.kick, col, x, y, dir === 'side' && flip)
    return
  }
  const frame = moving ? Math.floor(a.anim / 0.9) % RUN_FRAMES : IDLE_FRAME
  const row = dir === 'down' ? ROW.runDown : dir === 'up' ? ROW.runUp : ROW.runSide
  drawCell(ctx, sheet, row, frame, x, y, dir === 'side' && flip)
}

function drawBall(ctx: CanvasRenderingContext2D, m: Match, x: number, y: number) {
  const b = m.ball
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  const spread = Math.max(0, 1 - b.z / 120)
  ctx.fillRect(x - 2, y, 4 + Math.round(spread), 2)
  const z = Math.round(b.z * 0.6)
  const r = BALL_R - 1
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(x - r, y - z - r - 1, r * 2 + 1, r * 2 + 1)
  ctx.fillStyle = '#20232f'
  ctx.fillRect(x, y - z - r, 1, 1)
  ctx.fillRect(x - r, y - z, 1, 1)
}

function drawMarker(ctx: CanvasRenderingContext2D, a: Athlete, x: number, y: number, time: number) {
  // Ring under the feet.
  ctx.fillStyle = '#F6D000'
  ctx.fillRect(x - 6, y, 12, 1)
  ctx.fillRect(x - 6, y + 3, 12, 1)
  ctx.fillRect(x - 8, y + 1, 2, 2)
  ctx.fillRect(x + 6, y + 1, 2, 2)
  // Bobbing arrow.
  const bob = Math.round(Math.sin(time * 8) * 1.5)
  const ay = y - 24 + bob
  ctx.fillRect(x - 3, ay, 7, 1)
  ctx.fillRect(x - 2, ay + 1, 5, 1)
  ctx.fillRect(x - 1, ay + 2, 3, 1)
  ctx.fillRect(x, ay + 3, 1, 1)
  void a
}

function drawAim(ctx: CanvasRenderingContext2D, m: Match, a: Athlete, x: number, y: number, charge: number, facing: number, fixed = false) {
  const len = fixed ? 26 + charge * 56 : 12 + charge * 60
  const dx = Math.cos(facing)
  const dy = Math.sin(facing)
  const cy = y - 4
  for (let d = 8; d <= len; d += 5) {
    ctx.fillStyle = d > len - 6 ? '#ffffff' : '#F6D000'
    ctx.fillRect(px(x + dx * d), px(cy + dy * d), 2, 2)
  }
  // Charge bar over the head.
  if (charge > 0) {
    const w = 18
    const bx = x - w / 2
    const by = y - 28
    ctx.fillStyle = '#000000'
    ctx.fillRect(bx - 1, by - 1, w + 2, 5)
    ctx.fillStyle = charge > 0.85 ? '#ff4d4d' : charge > 0.5 ? '#F6D000' : '#7ee081'
    ctx.fillRect(bx, by, Math.round(w * charge), 3)
  }
  void m
  void a
}

function drawRadar(ctx: CanvasRenderingContext2D, m: Match, proj: Projection) {
  // The mini-map is oriented like the main view: pitch length runs up and down.
  const w = 44
  const s = w / PITCH_H
  const h = Math.round(PITCH_W * s)
  const x0 = VIEW_W - w - 5
  const y0 = 24
  const rx = (x: number, y: number) => x0 + Math.round((proj.dir === 1 ? y : PITCH_H - y) * s)
  const ry = (x: number) => y0 + Math.round((proj.dir === 1 ? PITCH_W - x : x) * s)
  ctx.fillStyle = 'rgba(0,33,71,0.72)'
  ctx.fillRect(x0 - 1, y0 - 1, w + 2, h + 2)
  ctx.fillStyle = 'rgba(255,255,255,0.35)'
  ctx.fillRect(x0, y0 + Math.round(h / 2), w, 1)
  for (const a of m.pitchList) {
    const t = m.teams[a.side]
    ctx.fillStyle = a.isKeeper ? t.gkColour : t.kit.shirt
    ctx.fillRect(rx(a.x, a.y), ry(a.x), 2, 2)
  }
  const c = m.controlled
  if (c && !m.autoplay) {
    ctx.fillStyle = '#F6D000'
    ctx.fillRect(rx(c.x, c.y) - 1, ry(c.x) - 1, 4, 4)
    ctx.fillStyle = m.teams[c.side].kit.shirt
    ctx.fillRect(rx(c.x, c.y), ry(c.x), 2, 2)
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(rx(m.ball.x, m.ball.y), ry(m.ball.x), 2, 2)
  // The part of the pitch currently on screen.
  ctx.save()
  ctx.beginPath()
  ctx.rect(x0, y0, w, h)
  ctx.clip()
  ctx.strokeStyle = 'rgba(246,208,0,0.8)'
  ctx.lineWidth = 1
  const left = proj.dir === 1 ? proj.camY * s : (PITCH_H - (proj.camY + VIEW_W)) * s
  const top = proj.dir === 1 ? (PITCH_W - (proj.camX + VIEW_H)) * s : proj.camX * s
  ctx.strokeRect(x0 + left + 0.5, y0 + top + 0.5, VIEW_W * s, VIEW_H * s)
  ctx.restore()
}

function drawScoreboard(ctx: CanvasRenderingContext2D, m: Match) {
  const [home, away] = m.teams
  const hn = abbr(home.data.shortName)
  const an = abbr(away.data.shortName)
  const label = `${hn} ${home.stats.goals}-${away.stats.goals} ${an}`
  const clock = m.clockLabel()
  const w = 4 + 5 + textWidth(label, 2) + 5 + 4 + 6 + textWidth(clock, 2) + 6
  ctx.fillStyle = 'rgba(0,33,71,0.92)'
  ctx.fillRect(4, 4, w, 14)
  ctx.fillStyle = '#F6D000'
  ctx.fillRect(4, 18, w, 1)
  let x = 8
  ctx.fillStyle = home.kit.shirt
  ctx.fillRect(x, 7, 3, 8)
  x += 7
  drawText(ctx, label, x, 8, '#ffffff', 2)
  x += textWidth(label, 2) + 4
  ctx.fillStyle = away.kit.shirt
  ctx.fillRect(x, 7, 3, 8)
  x += 9
  drawText(ctx, clock, x, 8, '#F6D000', 2)
}

export function render(ctx: CanvasRenderingContext2D, m: Match, opts: RenderOptions) {
  ctx.imageSmoothingEnabled = false
  const proj = projection(m)
  const { camX, camY } = proj
  const time = m.time
  const sxOf = (a: { x: number; y: number }) => px(proj.sx(a.y))
  const syOf = (a: { x: number; y: number }) => px(proj.sy(a.x))

  // The pitch is pre-rendered in pitch orientation and rotated a quarter turn here.
  if (proj.dir === 1) ctx.setTransform(0, -1, 1, 0, -(MARGIN + camY), camX + VIEW_H + MARGIN)
  else ctx.setTransform(0, 1, -1, 0, camY + VIEW_W + MARGIN, -(MARGIN + camX))
  ctx.drawImage(opts.pitch, 0, 0)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  drawCrowd(ctx, opts.crowd, proj, m.time, m.cheer)

  // Depth-sorted players and ball (further up the screen is drawn first).
  const list = m.allAthletes.filter((a) => a.visible)
  list.sort((p, q) => proj.sy(p.x) - proj.sy(q.x))
  const ballY = proj.sy(m.ball.x)
  let ballDrawn = false
  const controlled = m.autoplay ? null : m.controlled
  const showMarker = controlled && controlled.visible && m.phase !== 'REPLAY' && m.phase !== 'FULL_TIME'

  if (showMarker && controlled) drawMarker(ctx, controlled, sxOf(controlled), syOf(controlled), time)

  const ballX = px(proj.sx(m.ball.y))
  const ballPy = px(ballY)
  for (const a of list) {
    if (!ballDrawn && ballY < proj.sy(a.x)) {
      drawBall(ctx, m, ballX, ballPy)
      ballDrawn = true
    }
    const x = sxOf(a)
    const y = syOf(a)
    if (x < -24 || x > VIEW_W + 24 || y < -24 || y > VIEW_H + 40) continue
    drawAthlete(ctx, a, m.teams[a.side], x, y, time, screenFacing(a.facing, proj.dir), opts.sprites ?? null)
  }
  if (!ballDrawn) drawBall(ctx, m, ballX, ballPy)

  // Aiming helpers for the human.
  const piece = m.piece
  if (m.phase === 'SET_PIECE' && piece && piece.human && !m.autoplay) {
    const t = piece.taker
    drawAim(ctx, m, t, sxOf(t), syOf(t), m.input.charge(), screenFacing(t.facing, proj.dir), true)
  } else if (controlled && m.live && m.ball.owner === controlled && m.input.isCharging()) {
    drawAim(ctx, m, controlled, sxOf(controlled), syOf(controlled), m.input.charge(), screenFacing(controlled.facing, proj.dir))
  }

  // Replay treatment.
  if (m.phase === 'REPLAY') {
    ctx.fillStyle = 'rgba(40,60,120,0.18)'
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    ctx.fillStyle = 'rgba(0,0,0,0.12)'
    for (let y = 0; y < VIEW_H; y += 3) ctx.fillRect(0, y, VIEW_W, 1)
    ctx.fillStyle = 'rgba(0,33,71,0.92)'
    ctx.fillRect(VIEW_W - 74, 6, 68, 14)
    if (Math.floor(time * 2) % 2 === 0) {
      ctx.fillStyle = '#ff4d4d'
      ctx.fillRect(VIEW_W - 70, 10, 5, 5)
    }
    drawText(ctx, 'REPLAY', VIEW_W - 62, 9, '#ffffff', 2)
    drawText(ctx, 'ENTER OR TAP TO SKIP', VIEW_W / 2, VIEW_H - 14, '#ffffff', 1, 'center', '#000000')
  }

  drawScoreboard(ctx, m)

  // Toasts.
  let ty = 24
  for (const t of m.toasts) {
    const fade = t.t > 2.2 ? Math.max(0, 1 - (t.t - 2.2) / 0.4) : 1
    ctx.globalAlpha = fade
    const w = textWidth(t.text, 2) + 8
    ctx.fillStyle = 'rgba(0,0,0,0.6)'
    ctx.fillRect(4, ty, w, 12)
    drawText(ctx, t.text, 8, ty + 1, '#F6D000', 2)
    ctx.globalAlpha = 1
    ty += 14
  }

  // Controlled player.
  if (controlled && m.live) {
    const label = `${controlled.number} ${controlled.name}`
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillRect(4, VIEW_H - 17, textWidth(label, 2) + 8, 13)
    drawText(ctx, label, 8, VIEW_H - 15, '#ffffff', 2)
  }

  // Set piece hint.
  if (m.phase === 'SET_PIECE' && piece && piece.human && !m.autoplay) {
    const names: Record<string, string> = {
      throw: 'THROW-IN',
      goalkick: 'GOAL KICK',
      corner: 'CORNER',
      freekick: 'FREE KICK',
      penalty: 'PENALTY',
    }
    const hint = `${names[piece.type]}: AIM, HOLD ${opts.passKey} PASS OR ${opts.shootKey} SHOOT`
    const w = textWidth(hint, 2) + 8
    ctx.fillStyle = 'rgba(0,33,71,0.9)'
    ctx.fillRect(Math.round((VIEW_W - w) / 2), VIEW_H - 40, w, 13)
    drawText(ctx, hint, VIEW_W / 2, VIEW_H - 38, '#F6D000', 2, 'center')
  }

  // Banner.
  const bn = m.banner
  if (bn && m.phase !== 'REPLAY') {
    const inT = Math.min(1, bn.t / 0.15)
    const out = bn.t > bn.dur - 0.3 ? Math.max(0, (bn.dur - bn.t) / 0.3) : 1
    ctx.globalAlpha = out
    const top = Math.round(VIEW_H * 0.22)
    const h = Math.round(36 * inT)
    ctx.fillStyle = 'rgba(0,33,71,0.88)'
    ctx.fillRect(0, top + Math.round((36 - h) / 2), VIEW_W, h)
    if (inT >= 1) {
      ctx.fillStyle = bn.color
      ctx.fillRect(0, top, VIEW_W, 1)
      ctx.fillRect(0, top + 35, VIEW_W, 1)
      drawText(ctx, bn.text, VIEW_W / 2, top + (bn.sub ? 3 : 8), bn.color, bn.sub ? 3 : 4, 'center', '#000000')
      if (bn.sub) drawText(ctx, bn.sub, VIEW_W / 2, top + 22, '#ffffff', 2, 'center')
    }
    ctx.globalAlpha = 1
  }

  drawRadar(ctx, m, proj)
}
