# F1 2026 · Season Tracker

A clean, fast, dependency-free Formula 1 tracker. Live standings, full schedule,
last-race results, BBC F1 news, and a Wikimedia photo gallery — all from open data.

## Features
- Live countdown to the next Grand Prix
- Drivers' & Constructors' championship standings (team colors, flags)
- Full 2026 race calendar with DONE / NEXT badges
- Last race results (podium + full table)
- **Race Replay** — animated simulation of the last race: team-colored cars
  sweep around a stylised circuit; scrub/play the timeline; key events
  (lights out, retirements, pit window, fastest lap, chequered flag) are
  clickable and open a focused replay clip + a real YouTube highlights link
- BBC F1 news feed with photos
- Wikimedia Commons photo gallery (searchable)

## Data sources (all public, no API keys)
- **Results / standings / schedule:** Jolpica F1 (Ergast API) — `api.jolpi.ca/ergast`
- **News:** BBC Sport F1 RSS
- **Photos:** Wikimedia Commons

## Project layout
```
f1/
├─ index.html        # app shell
├─ style.css         # dark carbon + F1-red theme
├─ app.js            # front-end logic (fetches /api/*)
├─ vercel.json       # Vercel config
└─ api/              # serverless functions (Node) — the data proxies
   ├─ ergast.js      # /api/ergast/*  -> Jolpica F1
   ├─ news.js        # /api/news      -> BBC F1 RSS
   └─ wiki.js        # /api/wiki?q=   -> Wikimedia Commons
```

## Deploy to Vercel (GitHub import)
1. Push this `f1/` folder to a GitHub repo.
2. In Vercel: **Add New → Project → Import Git Repository**.
3. Framework Preset: **Other**. Build Command: **none**. Output Directory: **.** (root).
4. Deploy. The three `/api/*` functions run as serverless Node functions automatically.

## Run locally (Vercel)
```
npm i -g vercel
vercel dev
```
Or just open `index.html` after a static server that also serves `/api`.

## License
MIT — built for personal F1 tracking.
