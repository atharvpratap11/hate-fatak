# Hate Fatak

[![CI](https://github.com/atharvpratap11/hate-fatak/actions/workflows/ci.yml/badge.svg)](https://github.com/atharvpratap11/hate-fatak/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live railway level crossing (fatak) status, crowd-verified reports, and upcoming train gate-closure predictions across India.**

Hate Fatak is a lightweight, installable Progressive Web App (PWA) built for everyday Indian commuters who are tired of getting stuck at closed railway crossings without warning. It combines interactive railway-aware maps, corridor timetable estimates, and geofenced crowd verification so you can check whether a gate is open, closing soon, or closed before you leave.

---

## Why I Built This

Every day, millions of commuters in India lose time waiting at railway level crossings (`fatak`). Even a 10–15 minute wait throws off school runs, office commutes, and emergency travel — and most map apps only show static crossing pins, not whether the gate is likely **open** or **closed** right now.

**Hate Fatak** focuses on solving that exact problem with zero forced logins and zero mandatory API keys:

- **Zero-setup default:** Works out of the box with OpenStreetMap tiles and built-in corridor schedules.
- **Full-bleed interactive map:** Smooth mobile bottom-sheet UX and desktop HUD with Light/Dark themes.
- **Rail-snapped crossing submissions:** Uses OpenStreetMap Overpass railway track geometry to validate new crossings within `±10 m` of a real track line.
- **Geofenced crowd consensus:** On-site commuters within `800 m` (and GPS accuracy `≤ 50 m`) can submit reports inside 3-minute time buckets. When `5+` independent devices agree, consensus overrides the timetable estimate.
- **Schedule matrix & Scout ranks:** Visual 24-hour / 3-minute daily matrix, Mon–Sun weekly pattern, and reliability-weighted contributor profile.
- **Optional BYOK live lookups:** Bring your own Google Maps, Mappls, or RapidAPI Indian Railways keys in Settings (stored only in your browser's `localStorage`).

> **Safety Notice:** Always obey physical railway signals, barriers, warning bells, and crossing guards. Predictions are informational estimates only.

---

## Current Accuracy & Open Call for Contributors

Right now, the **train gate-closure prediction engine (`src/js/predictor.js`) has roughly ~70% accuracy** because:

1. **Corridor schedules are estimated** rather than pulled from full, verified station-by-station Indian Railways timetables.
2. **Average transit speed is simplified** (`distKm / 1.25`, ~75 km/h) instead of accounting for train class (`MEMU`, `Express`, `Superfast`, `Rajdhani`, `Vande Bharat`) and halts vs. through-running trains.
3. **Closure windows use fixed offsets** (`-8 min` before passage to `+2 min` after) rather than track count, interlocking type, or historical gate data.
4. **Consensus voting is currently unweighted** even though scout reliability scores are tracked.

**Want to help push accuracy from ~70% toward 90%+?** Check out the pinned public overview issue on GitHub and [CONTRIBUTING.md](CONTRIBUTING.md) for high-impact areas where you can contribute!

---

## Tech Stack

- **Frontend:** Vanilla ES Modules, HTML5, CSS3 (zero heavy frameworks)
- **Build Tool:** [Vite](https://vitejs.dev/)
- **Maps & Geometry:** [Leaflet 1.9.4](https://leafletjs.com/) + OpenStreetMap / Overpass API (optional Google Maps & Mappls BYOK)
- **Backend / Database:** [Supabase](https://supabase.com/) + PostGIS (`level_crossings`, `crossing_votes`, hardened RLS & RPCs)
- **PWA:** Service Worker (`public/sw.js`) with network-first HTML navigation and Web App Manifest
- **Hosting:** Vercel (with CSP, HSTS, and security headers in `vercel.json`)

---

## Project Structure

```text
hate-fatak/
├── index.html                  # App shell, HUD, modals, SRI-pinned CDN scripts
├── public/
│   ├── manifest.webmanifest    # PWA metadata & icons
│   ├── sw.js                   # Service worker (same-origin caching only)
│   └── favicon.svg / icon-*.png
├── src/
│   ├── js/
│   │   ├── config.js           # Constants, station catalog, train catalog, scout levels
│   │   ├── main.js             # App orchestration, UI events, geofenced crowd voting
│   │   ├── map.js              # Leaflet map, tile providers, Overpass rail snapping
│   │   ├── predictor.js        # Gate status prediction engine & RapidAPI live lookup
│   │   ├── storage.js          # Safe localStorage helpers, atomic scout XP updates
│   │   ├── supabase.js         # Supabase client, RPC calls, offline fallback cache
│   │   ├── utils.js            # Escaping, coordinate validation, EWKB parser, DOM helper
│   │   └── ui/
│   │       ├── components.js   # Detail panel & crossing list row components
│   │       └── modals.js       # Search, Settings/BYOK, Crossing, Intel & Terms modals
│   └── styles/
│       ├── main.css            # Base design system & theme variables
│       └── maps-ui.css         # Full-bleed maps HUD & responsive bottom sheet
├── supabase_fix.sql            # Hardened PostGIS schema, RLS policies & RPC functions
├── vercel.json                 # Deployment config & HTTP security headers
└── .env.example                # Environment variable template
```

---

## Local Development

### Prerequisites

- Node.js 18+ and npm
- *(Optional)* A [Supabase](https://supabase.com/) project with PostGIS enabled (the app also runs cleanly in **local offline mode** without any keys!)

### Setup

```bash
git clone https://github.com/atharvpratap11/hate-fatak.git
cd hate-fatak
npm install
```

*(Optional)* Configure Supabase:

```bash
cp .env.example .env.local
# Edit .env.local with your VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
```

If using Supabase, run [`supabase_fix.sql`](supabase_fix.sql) in **Supabase Dashboard → SQL Editor → Run** to create the PostGIS tables, constraints, RLS policies, and RPC functions.

### Commands

```bash
npm run dev       # Start local Vite dev server
npm test          # Run unit tests (Node built-in test runner)
npm run build     # Build production bundle to dist/
npm run preview   # Preview production build locally
```

---

## Security & Privacy

- All user-supplied text rendered in HTML/tooltips is escaped (`escapeHtml`) or created via DOM `textContent` (`el()`).
- Third-party CDN scripts (Leaflet, Supabase JS) use **Subresource Integrity (SRI)** hashes.
- Strict Content Security Policy (`CSP`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, and `Permissions-Policy` are configured in [`vercel.json`](vercel.json).
- Contributor GPS coordinates in `crossing_votes` are excluded from public `SELECT` grants in [`supabase_fix.sql`](supabase_fix.sql).
- BYOK API keys are stored strictly in the user's browser `localStorage` and are never sent to Hate Fatak servers.

To report a security vulnerability, please see [SECURITY.md](SECURITY.md).

---

## Contributing

Contributions of all sizes are welcome — from mapping railway crossings and improving Indian Railways timetable accuracy to strengthening anti-abuse protections and refining the UI.

Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started.

---

## License

Released under the [MIT License](LICENSE).
