// Player sprites drawn from public/images/manor-ball/players-atlas.png.
//
// The atlas is produced by scripts/buildPlayerAtlas.mjs from the hand-made sheet. It is a grid of
// CELL x CELL cells coloured with flat key colours, which are swapped for each player's kit, skin
// and hair when the sheet is first used. If the image is missing or the `spriteSheet` flag in
// tuning.ts is off, the renderer falls back to the code-drawn players.

import { TUNING } from './tuning'

export const ATLAS_URL = '/images/manor-ball/players-atlas.png'
/** Size of one atlas cell in game pixels. Must match CELL in scripts/buildPlayerAtlas.mjs. */
export const CELL = 20

/** Atlas rows (and the column order inside them). */
export const ROW = {
  /** Running, facing the camera. 5 frames. */
  runDown: 0,
  /** Running, facing away. 5 frames. */
  runUp: 1,
  /** Running, facing right. 5 frames. */
  runSide: 2,
  /** Kicking: down, up, right. */
  kick: 3,
  /** Celebrating: down x2, up x2, right x2. */
  celebrate: 4,
  /** Sliding tackle: right, down, up. */
  slide: 5,
  /** On the ground: dive right, other lying poses; see render.ts for the ones used. */
  ground: 6,
} as const

export const RUN_FRAMES = 5
/** Frame used when standing still. */
export const IDLE_FRAME = 1

export interface SpritePalette {
  shirt: string
  trim: string
  shorts: string
  socks: string
  skin: string
  hair: string
}

type Rgb = [number, number, number]

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  const n = parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** The key colours in the atlas, as r<<16 | g<<8 | b, mapped to the palette role they stand for. */
const KEY_ROLE: Record<number, keyof SpritePalette> = {
  0xff0000: 'shirt',
  0x0000ff: 'trim',
  0x00ff00: 'shorts',
  0xffff00: 'socks',
  0xff00ff: 'skin',
  0x00ffff: 'hair',
}

export class SpriteAtlas {
  private readonly base: ImageData
  private readonly cache = new Map<string, HTMLCanvasElement>()

  constructor(image: HTMLImageElement) {
    const c = document.createElement('canvas')
    c.width = image.naturalWidth
    c.height = image.naturalHeight
    const ctx = c.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2d canvas unavailable')
    ctx.drawImage(image, 0, 0)
    this.base = ctx.getImageData(0, 0, c.width, c.height)
  }

  /** The whole atlas recoloured for one set of colours (cached). */
  sheetFor(p: SpritePalette): HTMLCanvasElement {
    const key = `${p.shirt}|${p.trim}|${p.shorts}|${p.socks}|${p.skin}|${p.hair}`
    let sheet = this.cache.get(key)
    if (sheet) return sheet

    const colours: Partial<Record<number, Rgb>> = {}
    for (const [k, role] of Object.entries(KEY_ROLE)) colours[Number(k)] = hexToRgb(p[role])

    const { width, height, data } = this.base
    const out = new ImageData(width, height)
    for (let i = 0; i < data.length; i += 4) {
      out.data[i + 3] = data[i + 3]
      if (data[i + 3] === 0) continue
      const rgb = colours[(data[i] << 16) | (data[i + 1] << 8) | data[i + 2]] ?? [data[i], data[i + 1], data[i + 2]]
      out.data[i] = rgb[0]
      out.data[i + 1] = rgb[1]
      out.data[i + 2] = rgb[2]
    }
    sheet = document.createElement('canvas')
    sheet.width = width
    sheet.height = height
    sheet.getContext('2d')?.putImageData(out, 0, 0)
    this.cache.set(key, sheet)
    return sheet
  }
}

/** Loads the atlas. Resolves to null when sprites are switched off or the image cannot be loaded. */
export function loadSpriteAtlas(): Promise<SpriteAtlas | null> {
  if (!TUNING.spriteSheet) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      try {
        resolve(new SpriteAtlas(img))
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = ATLAS_URL
  })
}

/**
 * Draws one cell with its feet at (x, y). `flipX` mirrors it around x, `flipY` turns it upside down
 * and `drop` moves it down by that many pixels (used for sprites that lie on the ground).
 */
export function drawCell(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLCanvasElement,
  row: number,
  col: number,
  x: number,
  y: number,
  flipX = false,
  flipY = false,
  drop = 0,
) {
  const sx = col * CELL
  const sy = row * CELL
  const top = y - CELL + drop
  if (!flipX && !flipY) {
    ctx.drawImage(sheet, sx, sy, CELL, CELL, x - CELL / 2, top, CELL, CELL)
    return
  }
  ctx.save()
  ctx.translate(x, flipY ? top + CELL : top)
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1)
  ctx.drawImage(sheet, sx, sy, CELL, CELL, -CELL / 2, 0, CELL, CELL)
  ctx.restore()
}
