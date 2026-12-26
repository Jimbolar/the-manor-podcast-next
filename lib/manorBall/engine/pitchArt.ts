import {
  BOX_DEPTH,
  BOX_HALF,
  CENTRE_R,
  CX,
  CY,
  GOAL_DEPTH,
  GOAL_HALF,
  MARGIN,
  PEN_SPOT,
  PITCH_H,
  PITCH_W,
  SIX_DEPTH,
  SIX_HALF,
} from './constants'
import { drawText } from './font'
import { crowdSlots } from './crowd'
import { hashString, mulberry32 } from './math'

const GRASS_A = '#2f8f3a'
const GRASS_B = '#2a8234'
const RUNOFF = 26
const LINE = '#e8f3e4'

const SEAT_COLOURS = ['#232638', '#2a2d42', '#1d2030']

function plot(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillRect(Math.round(x), Math.round(y), 2, 2)
}

/** Pixel-perfect circle outline, optionally restricted to a predicate. */
function pixelCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  keep: (x: number, y: number) => boolean = () => true,
) {
  const steps = Math.ceil(r * 8)
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2
    const x = cx + Math.cos(a) * r
    const y = cy + Math.sin(a) * r
    if (keep(x, y)) plot(ctx, x - 1, y - 1)
  }
}

function drawBox(ctx: CanvasRenderingContext2D, left: boolean) {
  const dir = left ? 1 : -1
  const gx = left ? 0 : PITCH_W
  const rect = (depth: number, half: number) => {
    const x0 = left ? gx : gx - depth
    ctx.fillRect(x0, CY - half - 1, depth, 2)
    ctx.fillRect(x0, CY + half - 1, depth, 2)
    ctx.fillRect(left ? gx + depth - 2 : gx - depth, CY - half, 2, half * 2)
  }
  rect(BOX_DEPTH, BOX_HALF)
  rect(SIX_DEPTH, SIX_HALF)
  const spotX = gx + dir * PEN_SPOT
  ctx.fillRect(spotX - 2, CY - 2, 4, 4)
  const edge = gx + dir * BOX_DEPTH
  pixelCircle(ctx, spotX, CY, CENTRE_R, (x) => (left ? x > edge + 1 : x < edge - 1))
}

function drawGoal(ctx: CanvasRenderingContext2D, left: boolean) {
  const x0 = left ? -GOAL_DEPTH : PITCH_W
  const w = GOAL_DEPTH
  ctx.fillStyle = 'rgba(0,0,0,0.28)'
  ctx.fillRect(x0 + (left ? -2 : 2), CY - GOAL_HALF + 4, w, GOAL_HALF * 2)
  ctx.fillStyle = '#10301a'
  ctx.fillRect(x0, CY - GOAL_HALF, w, GOAL_HALF * 2)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  for (let y = CY - GOAL_HALF; y < CY + GOAL_HALF; y += 4) ctx.fillRect(x0, y, w, 1)
  for (let x = x0; x < x0 + w; x += 4) ctx.fillRect(x, CY - GOAL_HALF, 1, GOAL_HALF * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(x0, CY - GOAL_HALF - 2, w + 2, 3)
  ctx.fillRect(x0, CY + GOAL_HALF - 1, w + 2, 3)
  ctx.fillRect(left ? -2 : PITCH_W - 1, CY - GOAL_HALF - 2, 3, GOAL_HALF * 2 + 5)
}

/** Renders the whole pitch (and surroundings) once so frames are a single drawImage. */
export function createPitchCanvas(accent = '#F6D000'): HTMLCanvasElement {
  const W = PITCH_W + MARGIN * 2
  const H = PITCH_H + MARGIN * 2
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const rng = mulberry32(hashString('manor-ball-pitch'))

  // Stand and ad boards fill the whole canvas first.
  ctx.fillStyle = '#12131c'
  ctx.fillRect(0, 0, W, H)

  // Empty seats; the fans themselves are drawn each frame so they can react to goals.
  for (const s of crowdSlots()) {
    ctx.fillStyle = SEAT_COLOURS[Math.floor(rng() * SEAT_COLOURS.length)]
    ctx.fillRect(s.cx - 1, s.cy - 1, 3, 3)
  }
  // Darken the back of the stands for depth.
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, 'rgba(0,0,0,0.5)')
  g.addColorStop(0.18, 'rgba(0,0,0,0)')
  g.addColorStop(0.82, 'rgba(0,0,0,0)')
  g.addColorStop(1, 'rgba(0,0,0,0.5)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)

  // Ad boards.
  const bx0 = MARGIN - RUNOFF - 12
  const by0 = MARGIN - RUNOFF - 12
  const bw = PITCH_W + (RUNOFF + 12) * 2
  const bh = PITCH_H + (RUNOFF + 12) * 2
  ctx.fillStyle = '#002147'
  ctx.fillRect(bx0, by0, bw, bh)
  const adTexts = ['THE MANOR', 'MANOR BALL', 'OXFORD UNITED', 'FAST FUN SILLY', 'THE MANOR PODCAST']
  ctx.fillStyle = accent
  for (let i = 0; i * 96 < bw; i++) {
    const t = adTexts[i % adTexts.length]
    drawText(ctx, t, bx0 + i * 96 + 6, by0 + 2, i % 2 ? '#ffffff' : accent)
    drawText(ctx, t, bx0 + i * 96 + 6, by0 + bh - 8, i % 2 ? accent : '#ffffff')
  }
  for (let i = 0; i * 96 < bh; i++) {
    drawText(ctx, 'MANOR', bx0 + 1, by0 + 6 + i * 48, i % 2 ? '#ffffff' : accent)
    drawText(ctx, 'MANOR', bx0 + bw - 21, by0 + 6 + i * 48, i % 2 ? accent : '#ffffff')
  }

  // Grass: everything inside the boards.
  const gx0 = bx0 + 6
  const gy0 = by0 + 6
  const gw = bw - 12
  const gh = bh - 12
  for (let x = 0; x < gw; x += 56) {
    ctx.fillStyle = (x / 56) % 2 === 0 ? GRASS_A : GRASS_B
    ctx.fillRect(gx0 + x, gy0, Math.min(56, gw - x), gh)
  }
  // Mown speckle.
  for (let i = 0; i < 5200; i++) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)'
    ctx.fillRect(gx0 + Math.floor(rng() * gw), gy0 + Math.floor(rng() * gh), 2, 1)
  }

  // Everything below is in pitch coordinates.
  ctx.save()
  ctx.translate(MARGIN, MARGIN)
  ctx.fillStyle = LINE
  ctx.fillRect(-1, -1, PITCH_W + 2, 2)
  ctx.fillRect(-1, PITCH_H - 1, PITCH_W + 2, 2)
  ctx.fillRect(-1, -1, 2, PITCH_H + 2)
  ctx.fillRect(PITCH_W - 1, -1, 2, PITCH_H + 2)
  ctx.fillRect(CX - 1, 0, 2, PITCH_H)
  ctx.fillRect(CX - 2, CY - 2, 4, 4)
  pixelCircle(ctx, CX, CY, CENTRE_R)
  drawBox(ctx, true)
  drawBox(ctx, false)
  // Corner arcs.
  for (const [cx, cy] of [
    [0, 0],
    [PITCH_W, 0],
    [0, PITCH_H],
    [PITCH_W, PITCH_H],
  ]) {
    pixelCircle(ctx, cx, cy, 10, (x, y) => x >= 0 && x <= PITCH_W && y >= 0 && y <= PITCH_H)
    // Flag.
    ctx.fillStyle = accent
    ctx.fillRect(cx - 1, cy - 9, 5, 3)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(cx - 1, cy - 9, 1, 11)
  }
  drawGoal(ctx, true)
  drawGoal(ctx, false)
  ctx.restore()

  return canvas
}
