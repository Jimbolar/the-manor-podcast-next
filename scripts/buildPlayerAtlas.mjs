// Turns the hand-made player sheet into the small, game-ready sprite atlas.
//
//   node scripts/buildPlayerAtlas.mjs
//
// Input:  public/images/manor-ball/players.png        (large, anti-aliased, colour-keyed artwork)
// Output: public/images/manor-ball/players-atlas.png  (CELL x CELL cells, exact key colours, hard edges)
//
// Each sprite is found automatically, scaled down with a "most common colour" filter so the pixels
// stay crisp, and snapped to the key colours below. The game recolours those key colours per team.
// Rows of the atlas follow the rows of the sheet; see lib/manorBall/engine/sprites.ts for what each means.

import sharp from 'sharp'

const SRC = 'public/images/manor-ball/players.png'
const OUT = 'public/images/manor-ball/players-atlas.png'
const PREVIEW = process.argv[2] === '--preview' ? process.argv[3] : null

/** Height in game pixels of a standing player. Change this to make players bigger or smaller. */
const PLAYER_H = 16
/** Atlas cell size in game pixels. */
const CELL = 20
/** Spacing of the sprite centres in the source sheet. */
const SHEET_PITCH = 144
const SHEET_FIRST_CENTRE = 72

// Key colours: [r, g, b]. The names are the roles the renderer recolours.
const KEYS = [
  ['dark', [26, 26, 26]],
  ['shirt', [255, 0, 0]],
  ['trim', [0, 0, 255]],
  ['shorts', [0, 255, 0]],
  ['socks', [255, 255, 0]],
  ['skin', [255, 0, 255]],
  ['hair', [0, 255, 255]],
]

const { data, info } = await sharp(SRC).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const W = info.width
const H = info.height

/** -1 for background (transparent, grid lines, grey blocks), otherwise an index into KEYS. */
function classify(r, g, b, a) {
  if (a < 128) return -1
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  if (mx - mn < 40 && mx >= 90) return -1
  if (mx < 80) return 0
  let best = 0
  let bd = Infinity
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i][1]
    const d = (r - k[0]) ** 2 + (g - k[1]) ** 2 + (b - k[2]) ** 2
    if (d < bd) {
      bd = d
      best = i
    }
  }
  return best
}

const cls = new Int8Array(W * H)
for (let i = 0; i < W * H; i++) cls[i] = classify(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3])

// Eyes are tiny dark marks inside the face. The "most common colour" filter below would paint them
// over with skin, so find them first: a dark pixel is an eye when, looking left, right, up and down
// past any dark pixels, the first thing it meets each way is skin (an outline would meet empty space).
const SKIN = 5
const REACH = 16
const eye = new Uint8Array(W * H)
function meetsSkin(x, y, dx, dy) {
  for (let i = 1; i <= REACH; i++) {
    const nx = x + dx * i
    const ny = y + dy * i
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return false
    const c = cls[ny * W + nx]
    if (c === 0) continue
    return c === SKIN
  }
  return false
}
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    if (cls[y * W + x] !== 0) continue
    if (meetsSkin(x, y, -1, 0) && meetsSkin(x, y, 1, 0) && meetsSkin(x, y, 0, -1) && meetsSkin(x, y, 0, 1)) eye[y * W + x] = 1
  }
}

// Each eye is one blob; keep its centre so it can be drawn as a single game pixel.
const eyeSeen = new Uint8Array(W * H)
const eyes = []
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    if (!eye[y * W + x] || eyeSeen[y * W + x]) continue
    const stack = [[x, y]]
    eyeSeen[y * W + x] = 1
    let sx = 0
    let sy = 0
    let n = 0
    while (stack.length) {
      const [cx, cy] = stack.pop()
      sx += cx
      sy += cy
      n++
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx
        const ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || !eye[ny * W + nx] || eyeSeen[ny * W + nx]) continue
        eyeSeen[ny * W + nx] = 1
        stack.push([nx, ny])
      }
    }
    if (n >= 8) eyes.push({ x: sx / n, y: sy / n })
  }
}

// Find every sprite as a connected blob of foreground pixels.
const seen = new Uint8Array(W * H)
const sprites = []
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    if (seen[y * W + x] || cls[y * W + x] < 0) continue
    const stack = [[x, y]]
    seen[y * W + x] = 1
    let x0 = x
    let x1 = x
    let y0 = y
    let y1 = y
    let n = 0
    while (stack.length) {
      const [cx, cy] = stack.pop()
      n++
      x0 = Math.min(x0, cx)
      x1 = Math.max(x1, cx)
      y0 = Math.min(y0, cy)
      y1 = Math.max(y1, cy)
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || seen[ny * W + nx] || cls[ny * W + nx] < 0) continue
          seen[ny * W + nx] = 1
          stack.push([nx, ny])
        }
      }
    }
    if (n > 600) sprites.push({ x0, y0, x1, y1, n })
  }
}

// Group into rows by the bottom edge, then order left to right.
sprites.sort((a, b) => a.y1 - b.y1)
const rows = []
for (const s of sprites) {
  const last = rows[rows.length - 1]
  if (last && s.y1 - last[last.length - 1].y1 < 40) last.push(s)
  else rows.push([s])
}
for (const r of rows) r.sort((a, b) => a.x0 - b.x0)

const standing = rows[0]
const standH = Math.max(...standing.map((s) => s.y1 - s.y0 + 1))
const k = PLAYER_H / standH

const cols = Math.max(...rows.map((r) => r.length))
const out = Buffer.alloc(cols * CELL * rows.length * CELL * 4)
const OW = cols * CELL
const counts = new Map()

rows.forEach((row, ri) => {
  const base = Math.max(...row.map((s) => s.y1)) + 1
  row.forEach((s, ci) => {
    const col = Math.round(((s.x0 + s.x1) / 2 - SHEET_FIRST_CENTRE) / SHEET_PITCH)
    const centre = SHEET_FIRST_CENTRE + col * SHEET_PITCH
    for (let oy = 0; oy < CELL; oy++) {
      for (let ox = 0; ox < CELL; ox++) {
        const sx0 = Math.floor(centre + (ox - CELL / 2) / k)
        const sx1 = Math.max(sx0 + 1, Math.ceil(centre + (ox + 1 - CELL / 2) / k))
        const sy0 = Math.floor(base - (CELL - oy) / k)
        const sy1 = Math.max(sy0 + 1, Math.ceil(base - (CELL - oy - 1) / k))
        const tally = new Array(KEYS.length).fill(0)
        let clear = 0
        let total = 0
        for (let yy = sy0; yy < sy1; yy++) {
          for (let xx = sx0; xx < sx1; xx++) {
            total++
            const inside = xx >= s.x0 - 4 && xx <= s.x1 + 4 && yy >= s.y0 - 4 && yy <= s.y1 + 4
            const c = inside && xx >= 0 && yy >= 0 && xx < W && yy < H ? cls[yy * W + xx] : -1
            if (c < 0) clear++
            else tally[c]++
          }
        }
        if (clear * 2 >= total) continue
        let best = 0
        for (let i = 1; i < tally.length; i++) if (tally[i] > tally[best]) best = i
        const o = ((ri * CELL + oy) * OW + ci * CELL + ox) * 4
        const key = KEYS[best][1]
        out[o] = key[0]
        out[o + 1] = key[1]
        out[o + 2] = key[2]
        out[o + 3] = 255
        counts.set(KEYS[best][0], (counts.get(KEYS[best][0]) ?? 0) + 1)
      }
    }

    // Eyes: one dark pixel each. Two eyes that land side by side are pushed apart so skin shows between.
    const spots = eyes
      .filter((e) => e.x >= s.x0 && e.x <= s.x1 && e.y >= s.y0 && e.y <= s.y1)
      .map((e) => ({
        x: Math.floor(CELL / 2 + (e.x - centre) * k),
        y: Math.floor(CELL - (base - e.y) * k),
      }))
    if (spots.length === 2 && spots[0].y === spots[1].y) {
      spots.sort((a, b) => a.x - b.x)
      if (spots[1].x - spots[0].x === 1) {
        spots[0].x--
        spots[1].x++
      }
    }
    for (const p of spots) {
      if (p.x < 0 || p.y < 0 || p.x >= CELL || p.y >= CELL) continue
      const o = ((ri * CELL + p.y) * OW + ci * CELL + p.x) * 4
      if (out[o + 3] === 0) continue
      out[o] = KEYS[0][1][0]
      out[o + 1] = KEYS[0][1][1]
      out[o + 2] = KEYS[0][1][2]
    }
  })
})

const raw = { width: OW, height: rows.length * CELL, channels: 4 }
await sharp(out, { raw }).png({ compressionLevel: 9 }).toFile(OUT)
console.log(`${sprites.length} sprites in ${rows.length} rows (${rows.map((r) => r.length).join(', ')} per row)`)
console.log(`standing height ${standH}px -> ${PLAYER_H}px, atlas ${raw.width}x${raw.height}`)
console.log('pixels per key colour:', Object.fromEntries(counts))

if (PREVIEW) {
  await sharp(out, { raw })
    .resize(raw.width * 8, raw.height * 8, { kernel: 'nearest' })
    .flatten({ background: '#3d8b3d' })
    .png()
    .toFile(PREVIEW)
  console.log('preview written to', PREVIEW)
}
