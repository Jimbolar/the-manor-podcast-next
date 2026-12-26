A website for *The Manor Podcast*
Live URL: https://themanorpodcast.co.uk/

## Summary of technologies used

**Site**

- **Next.js 16** (App Router) and **React 19**
- **TypeScript** (strict)
- **Tailwind CSS v4**
- **Sanity** headless CMS (via `next-sanity`) for blog content, with Studio embedded at `/studio`
- **Netlify** for hosting and deployment

**Manor Ball** (the game at `/manor-ball`)

- **HTML Canvas 2D** for rendering, with no game engine or sprite assets. Sprites, pitch, crowd and the bitmap font are all drawn in code
- **Custom TypeScript engine** in `lib/manorBall/engine`: fixed-timestep simulation, ball physics, AI, set pieces and replays
- **Web Audio API** for synthesised sound effects, so there are no audio files
- **React** for menus, tactics and overlays around the canvas, with `localStorage` for saved results and settings
- **JSON data** for the Oxford United fixtures and League One squads and ratings
- **tsx** to run a headless match simulation as a test

---

## Getting started

### Prerequisites

- Node.js v20.9 or higher

### Install dependencies

```bash
npm install
```

### Environment variables

Create a `.env.local` file in the project root:

```
NEXT_PUBLIC_SANITY_PROJECT_ID=your_project_id
NEXT_PUBLIC_SANITY_DATASET=production
```

You can find your project ID at [sanity.io/manage](https://www.sanity.io/manage).

### Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Project structure

```
app/              # Next.js App Router pages (blog, manor-cup, manor-ball, studio)
components/       # Shared UI components
  manor-ball/     # Game screens: landing, pre-match, match, tactics, touch controls
lib/manorBall/    # Game logic and data helpers (fixtures, kits, formations, storage)
  engine/         # Simulation, AI, physics, input, rendering and audio
data/manor-ball/  # Fixtures and team data (JSON)
scripts/          # Utility scripts, including the Manor Ball simulation test
sanity/           # Sanity schemas, client and queries
public/images/    # Static assets
```

---

## Manor Ball

A retro, pixel-art arcade football game at `/manor-ball`. You always play as Oxford United against their fixtures, with a top-down, vertical-scrolling pitch in the style of Sensible Soccer. It supports keyboard and touch controls, and is best played in landscape on a phone.

- **Fixtures and teams:** `data/manor-ball/fixtures.json` lists the Oxford fixtures, and `league-one-teams-v2.json` holds each club's kits, ratings and squads. Edit these to change the schedule or the strength of teams.
- **Tuning:** pitch size, view size and `GAME_SPEED` live in `lib/manorBall/engine/constants.ts`.
- **Saved data:** results and settings (controls, mute) are kept in the browser's `localStorage`, so there are no accounts or database.
- **Simulation test:** run a batch of AI-vs-AI matches headlessly, which checks the engine's invariants and prints match statistics.

```bash
npm run test:manor-ball      # 12 matches by default
npm run test:manor-ball 100  # or choose how many
```

---

## Content management

Blog content is managed in Sanity Studio, embedded at `/studio`. Access requires a Sanity account with membership of the project, which is managed at [sanity.io/manage](https://www.sanity.io/manage).

---

## Deployment

The site is hosted on Netlify and **automatically deploys on every push to `main`**.

### Required environment variables in Netlify

| Key | Description |
|-----|-------------|
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | Sanity project ID |
| `NEXT_PUBLIC_SANITY_DATASET` | Sanity dataset (e.g. `production`) |

### CORS

Any new domain must be added to the Sanity project's CORS origins at [sanity.io/manage](https://www.sanity.io/manage) → **API → CORS origins** (with **Allow credentials** enabled).

---

## Dependencies

Run the following to check for outdated packages or vulnerabilities:

```bash
npm outdated
npm audit
```
