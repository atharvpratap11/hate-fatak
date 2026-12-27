# Contributing to Hate Fatak

Thanks for your interest in contributing to **Hate Fatak**! Whether you're a commuter, railway enthusiast, data engineer, or frontend developer, your help makes railway crossings more predictable across India.

---

## Highest-Impact Area: Improving Prediction Accuracy (~70% → 90%+)

Our biggest open challenge is improving the gate-closure prediction engine in [`src/js/predictor.js`](src/js/predictor.js). Here are the most valuable ways to help:

1. **Real Timetable & Corridor Data**
   - Replace the uniform `baseInterval = 18` modulo estimate in `getLiveCorridorTrains()` with real station-by-station arrival/departure schedules (e.g., open datasets, verified corridor JSON files, or GTFS-like feeds).
   - Expand `RAILWAY_STATIONS` and `CORRIDOR_TRAIN_CATALOG` in [`src/js/config.js`](src/js/config.js) with accurate coordinates, station codes, and halt lists.

2. **Speed & Train-Class Physics**
   - Replace the flat `distKm / 1.25` (~75 km/h) transit estimate with train-class-aware speeds (`MEMU`, `Passenger`, `Express`, `Superfast`, `Rajdhani`, `Vande Bharat`) and deceleration/acceleration offsets when a train halts at the nearest station.

3. **Adaptive Gate Closure Windows**
   - Move beyond the fixed `-8 min` / `+2 min` closure window by incorporating crossing metadata (single vs. double line, distance from home signal, typical freight frequency, and historical crowd reports).

4. **Weighted Crowd Consensus**
   - Update `fetchVotesForBucket()` and `processVotesConsensus()` to factor in contributor reliability scores and scout level weights (`0.8x`–`1.5x`) rather than unweighted vote counts.

5. **Validation & Backtesting**
   - Add a lightweight test script comparing predicted gate state against real ground-truth crossing logs so contributors can measure accuracy improvements objectively.

---

## Other Ways to Contribute

- **Backend / Security Hardening:** Rate limiting or server-side verification for `submit_fatak` / `update_fatak_status` (e.g., Supabase Edge Functions or Postgres triggers), Sybil resistance for `crossing_votes`.
- **UI & Accessibility:** Keyboard navigation, screen-reader announcements for live status changes, Hindi / regional language localization.
- **Data Quality:** Adding verified Indian railway stations and level crossings with accurate coordinates.

---

## Getting Started

1. Fork the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-improvement
   ```
2. Install dependencies and run the dev server:
   ```bash
   npm install
   npm run dev
   ```
3. Make sure your changes build cleanly:
   ```bash
   npm run build
   ```
4. Never commit `.env`, `.env.local`, or real API keys.
5. Keep UI code safe against XSS: prefer the `el()` helper (`textContent`) or `escapeHtml()` from [`src/js/utils.js`](src/js/utils.js).
6. Open a Pull Request describing:
   - What changed and why
   - How you tested it (including any accuracy measurements if touching `predictor.js`)
   - Screenshots for UI changes

---

## Code Style

- Use clean ES modules and follow existing formatting (2-space indentation, single quotes, semicolons).
- Keep functions small and readable; avoid adding heavy runtime dependencies without discussion.
- Remember: this app is designed to work seamlessly even when Supabase is unconfigured or offline.
