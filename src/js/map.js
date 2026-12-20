import { DEFAULT_CENTER, DEFAULT_ZOOM, RAIL_SNAP_MAX_METERS } from './config.js';
import { getAppTheme, getByokSettings } from './storage.js';
import { escapeHtml, getNearestStation, isValidCoord, showToast } from './utils.js';

let mapInstance = null;
let tileLayer = null;
let scannedGroup = null;
let railLinesGroup = null;
let railPreviewMarker = null;
let userMarker = null;

// Cached railway track polylines (array of array of [lat, lon])
let cachedRailSegments = [];
let cachedRailBounds = null;
let railFetchController = null;
let isAddMode = false;

export const markerRegistry = new Map();

// ---------------------------------------------------------------------------
// Lightweight velocity-based motion blur during fast panning (120Hz feel)
// Respects prefers-reduced-motion and clears immediately when settled.
// ---------------------------------------------------------------------------
function setupPanMotionBlur(map) {
  const prefersReduced =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) return;

  const container = map.getContainer();
  let lastCenter = null;
  let lastTime = 0;
  let rafId = null;
  let settleTimer = null;
  let currentBlur = 0;

  const applyBlur = (px) => {
    const rounded = px < 0.15 ? 0 : Math.min(1.5, Math.round(px * 10) / 10);
    if (rounded === currentBlur) return;
    currentBlur = rounded;
    if (rounded === 0) {
      container.classList.remove('is-panning-fast');
      container.style.removeProperty('--pan-blur');
    } else {
      container.style.setProperty('--pan-blur', `${rounded}px`);
      container.classList.add('is-panning-fast');
    }
  };

  const resetSoon = () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => applyBlur(0), 65);
  };

  map.on('movestart', () => {
    lastCenter = map.project(map.getCenter(), map.getZoom());
    lastTime = performance.now();
  });

  map.on('move', () => {
    if (rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      const now = performance.now();
      const pt = map.project(map.getCenter(), map.getZoom());
      if (lastCenter && now > lastTime) {
        const dt = Math.max(8, now - lastTime);
        const dx = pt.x - lastCenter.x;
        const dy = pt.y - lastCenter.y;
        const speedPxPerSec = (Math.hypot(dx, dy) / dt) * 1000;
        // Only apply gentle blur during brisk drags/flings (> 380 px/s) so slow reading stays sharp
        const target = speedPxPerSec > 380 ? Math.min(1.5, (speedPxPerSec - 380) / 1100) : 0;
        applyBlur(target);
      }
      lastCenter = pt;
      lastTime = now;
      resetSoon();
    });
  });

  map.on('moveend zoomend', () => {
    clearTimeout(settleTimer);
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    applyBlur(0);
    lastCenter = null;
  });
}

export function initMap({ onMapClick, onMoveEnd }) {
  mapInstance = window.L.map('map', {
    zoomControl: false,
    attributionControl: true,
    preferCanvas: true,
    inertia: true,
    inertiaDeceleration: 2400,
    inertiaMaxSpeed: 1900,
    easeLinearity: 0.18,
    zoomAnimation: true,
    fadeAnimation: true,
    markerZoomAnimation: true,
    wheelPxPerZoomLevel: 90
  }).setView(DEFAULT_CENTER, DEFAULT_ZOOM);

  scannedGroup = window.L.layerGroup().addTo(mapInstance);
  railLinesGroup = window.L.layerGroup().addTo(mapInstance);
  applyMapProvider();
  setupPanMotionBlur(mapInstance);
  setTimeout(() => mapInstance?.invalidateSize(), 120);

  if (onMapClick) mapInstance.on('click', (e) => onMapClick(e.latlng.lat, e.latlng.lng));
  if (onMoveEnd) mapInstance.on('moveend', onMoveEnd);

  return mapInstance;
}

export function getMap() {
  return mapInstance;
}

export function applyMapProvider() {
  if (!mapInstance) return;
  const { mapProvider, googleMapsKey, mapplsKey } = getByokSettings();
  const isDark = getAppTheme() === 'dark';

  if (tileLayer) {
    mapInstance.removeLayer(tileLayer);
    tileLayer = null;
  }

  const mapEl = document.getElementById('map');
  if (mapEl) mapEl.classList.remove('map-tiles-dark');

  const commonOpts = {
    keepBuffer: 4,
    updateWhenZooming: false
  };

  if (mapProvider === 'gmaps') {
    const url = googleMapsKey
      ? `https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=${encodeURIComponent(googleMapsKey)}`
      : 'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}';
    tileLayer = window.L.tileLayer(url, {
      ...commonOpts,
      subdomains: ['0', '1', '2', '3'],
      maxZoom: 20,
      attribution: '&copy; Google'
    }).addTo(mapInstance);
  } else if (mapProvider === 'mappls' && mapplsKey) {
    tileLayer = window.L.tileLayer(
      `https://apis.mappls.com/advancedmaps/v1/${encodeURIComponent(mapplsKey)}/still_map/{z}/{x}/{y}.png`,
      { ...commonOpts, maxZoom: 19, attribution: '&copy; Mappls' }
    ).addTo(mapInstance);
  } else {
    tileLayer = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      ...commonOpts,
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(mapInstance);
    if (mapEl && isDark) mapEl.classList.add('map-tiles-dark');
  }
}

// ---------------------------------------------------------------------------
// Railway Track Geometry (Overpass) & ±10m Distance Validation
// ---------------------------------------------------------------------------
function pointToSegmentMeters(pLat, pLon, aLat, aLon, bLat, bLon) {
  const cosLat = Math.cos((pLat * Math.PI) / 180);
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * cosLat;

  const ax = (aLon - pLon) * mPerDegLon;
  const ay = (aLat - pLat) * mPerDegLat;
  const bx = (bLon - pLon) * mPerDegLon;
  const by = (bLat - pLat) * mPerDegLat;

  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return { dist: Math.hypot(ax, ay), lat: aLat, lon: aLon };

  const t = Math.max(0, Math.min(1, -(ax * abx + ay * aby) / lenSq));
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  return {
    dist: Math.hypot(cx, cy),
    lat: aLat + t * (bLat - aLat),
    lon: aLon + t * (bLon - aLon)
  };
}

export function getNearestRailPoint(lat, lon) {
  if (cachedRailSegments.length === 0) return null;
  let best = { dist: Infinity, lat, lon };
  for (const pts of cachedRailSegments) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const res = pointToSegmentMeters(lat, lon, a[0], a[1], b[0], b[1]);
      if (res.dist < best.dist) best = res;
    }
  }
  return Number.isFinite(best.dist) ? best : null;
}

export function hasRailDataForView() {
  if (!mapInstance || !cachedRailBounds || cachedRailSegments.length === 0) return false;
  return cachedRailBounds.contains(mapInstance.getCenter());
}

function drawRailLines() {
  if (!railLinesGroup) return;
  railLinesGroup.clearLayers();
  if (!isAddMode) return;

  const isDark = getAppTheme() === 'dark';
  const baseColor = isDark ? '#38bdf8' : '#007aff';

  for (const pts of cachedRailSegments) {
    // Soft wide highlight (±10m corridor feel) + crisp center rail line
    window.L.polyline(pts, {
      color: baseColor,
      weight: 9,
      opacity: 0.2,
      interactive: false
    }).addTo(railLinesGroup);

    window.L.polyline(pts, {
      color: baseColor,
      weight: 2.5,
      opacity: 0.9,
      dashArray: '6 5',
      interactive: false
    }).addTo(railLinesGroup);
  }
}

export async function loadRailLinesInView({ force = false } = {}) {
  if (!mapInstance) return { ok: false, reason: 'no-map' };
  const bounds = mapInstance.getBounds();

  if (!force && cachedRailBounds && cachedRailBounds.contains(bounds) && cachedRailSegments.length > 0) {
    drawRailLines();
    return { ok: true, count: cachedRailSegments.length, cached: true };
  }

  // Pad slightly so minor pans don't re-fetch
  const padBounds = bounds.pad(0.18);
  const s = padBounds.getSouth();
  const w = padBounds.getWest();
  const n = padBounds.getNorth();
  const e = padBounds.getEast();

  if (Math.abs(n - s) > 0.6 || Math.abs(e - w) > 0.6) {
    return { ok: false, reason: 'zoom-out' };
  }

  if (railFetchController) railFetchController.abort();
  railFetchController = new AbortController();
  const timeout = setTimeout(() => railFetchController?.abort(), 12000);

  const query = `[out:json][timeout:10];way["railway"~"^(rail|light_rail|narrow_gauge|tram)$"](${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)});out geom;`;
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;

  try {
    const res = await fetch(url, { signal: railFetchController.signal });
    if (!res.ok) throw new Error('Overpass busy');
    const json = await res.json();
    const elements = Array.isArray(json.elements) ? json.elements : [];

    const segments = [];
    for (const el of elements) {
      if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 2) {
        segments.push(el.geometry.map((g) => [g.lat, g.lon]));
      }
    }

    cachedRailSegments = segments;
    cachedRailBounds = padBounds;
    drawRailLines();
    return { ok: true, count: segments.length };
  } catch (err) {
    if (err?.name === 'AbortError') return { ok: false, reason: 'aborted' };
    return { ok: false, reason: 'network' };
  } finally {
    clearTimeout(timeout);
  }
}

export function setAddCrossingMode(active) {
  isAddMode = Boolean(active);
  const mapEl = document.getElementById('map');
  if (mapEl) mapEl.classList.toggle('is-add-mode', isAddMode);
  if (!isAddMode) {
    if (railLinesGroup) railLinesGroup.clearLayers();
    if (railPreviewMarker && mapInstance) {
      mapInstance.removeLayer(railPreviewMarker);
      railPreviewMarker = null;
    }
  } else {
    drawRailLines();
  }
}

export function showRailSnapFeedback(lat, lon, ok) {
  if (!mapInstance || !isValidCoord(lat, lon)) return;
  if (railPreviewMarker) mapInstance.removeLayer(railPreviewMarker);
  const cls = ok ? 'snap-dot snap-dot--ok' : 'snap-dot snap-dot--bad';
  const icon = window.L.divIcon({
    className: 'custom-leaflet-icon',
    html: `<div class="${cls}" aria-hidden="true"></div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9]
  });
  railPreviewMarker = window.L.marker([lat, lon], { icon, interactive: false }).addTo(mapInstance);
}

export function getRailSnapMaxMeters() {
  return RAIL_SNAP_MAX_METERS;
}

// ---------------------------------------------------------------------------
// Crossing Markers
// ---------------------------------------------------------------------------
function createMarkerIcon(state) {
  const s = state === 'closed' || state === 'closing_soon' || state === 'open' ? state : 'unknown';
  const symbol = s === 'closed' ? '✕' : s === 'closing_soon' ? '!' : s === 'open' ? '•' : '?';
  return window.L.divIcon({
    className: 'custom-leaflet-icon',
    html: `<div class="gate-marker gate-marker--${s}" aria-hidden="true">${symbol}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13]
  });
}

function buildTooltipHtml(name, state, mins) {
  const label = state === 'closed' ? 'CLOSED' : state === 'closing_soon' ? 'CLOSING' : 'OPEN';
  return `<strong>${escapeHtml(name)}</strong><br><span class="mono">${label} · ~${Number(mins) || 0}m</span>`;
}

export function renderMarker(crossing, pred, onSelect) {
  if (!mapInstance || !isValidCoord(crossing.lat, crossing.lon)) return null;

  const icon = createMarkerIcon(pred.state);
  const tooltipHtml = buildTooltipHtml(crossing.name, pred.state, pred.timeRemainingMin);
  const payload = { ...crossing, status: pred.state, prediction: pred };

  if (crossing.id && markerRegistry.has(crossing.id)) {
    const existing = markerRegistry.get(crossing.id);
    existing.setLatLng([crossing.lat, crossing.lon]);
    existing.setIcon(icon);
    existing._crossingData = payload;
    existing.unbindTooltip();
    existing.bindTooltip(tooltipHtml, { direction: 'top', offset: [0, -14], className: 'hf-tooltip' });
    return existing;
  }

  const marker = window.L.marker([crossing.lat, crossing.lon], {
    icon,
    keyboard: true,
    title: crossing.name
  }).addTo(mapInstance);
  marker._crossingData = payload;
  marker.bindTooltip(tooltipHtml, { direction: 'top', offset: [0, -14], className: 'hf-tooltip' });
  marker.on('click', () => onSelect?.(marker._crossingData));

  if (crossing.id) markerRegistry.set(crossing.id, marker);
  return marker;
}

export function clearMarkers() {
  if (!mapInstance) return;
  markerRegistry.forEach((m) => mapInstance.removeLayer(m));
  markerRegistry.clear();
}

export function setUserLocationMarker(lat, lon) {
  if (!mapInstance || !isValidCoord(lat, lon)) return;
  if (userMarker) mapInstance.removeLayer(userMarker);
  const icon = window.L.divIcon({
    className: 'custom-leaflet-icon',
    html: '<div class="user-pulse-dot" aria-label="Your location"></div>',
    iconSize: [14, 14],
    iconAnchor: [7, 7]
  });
  userMarker = window.L.marker([lat, lon], { icon, interactive: false }).addTo(mapInstance);
}

export async function scanOsmCrossingsInView(onPickOsmNode, buttons = []) {
  if (!mapInstance) return;

  const setBusy = (busy) => {
    for (const btn of buttons) {
      if (!btn) continue;
      btn.disabled = busy;
      const label = btn.querySelector('span');
      if (label) label.textContent = busy ? 'Scanning...' : btn.dataset.idleLabel || label.textContent;
    }
  };

  for (const btn of buttons) {
    if (!btn) continue;
    const label = btn.querySelector('span');
    if (label && !btn.dataset.idleLabel) btn.dataset.idleLabel = label.textContent;
  }

  setBusy(true);
  const bounds = mapInstance.getBounds();
  const s = bounds.getSouth().toFixed(5);
  const w = bounds.getWest().toFixed(5);
  const n = bounds.getNorth().toFixed(5);
  const e = bounds.getEast().toFixed(5);

  if (Math.abs(Number(n) - Number(s)) > 1.5 || Math.abs(Number(e) - Number(w)) > 1.5) {
    showToast('Zoom in closer before scanning railway crossings.', true);
    setBusy(false);
    return;
  }

  const query = `[out:json][timeout:12];node["railway"="level_crossing"](${s},${w},${n},${e});out 40;`;
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error('Overpass unavailable');
    const json = await res.json();
    const nodes = Array.isArray(json.elements) ? json.elements : [];

    scannedGroup.clearLayers();
    if (nodes.length === 0) {
      showToast('No OSM level crossings found in this view.');
      return;
    }

    nodes.forEach((node) => {
      if (!isValidCoord(node.lat, node.lon)) return;
      const icon = window.L.divIcon({
        className: 'custom-leaflet-icon',
        html: '<div class="osm-scan-dot" title="OSM level crossing">+</div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      });
      const nearest = getNearestStation(node.lat, node.lon);
      const osmName = String(node.tags?.name || node.tags?.ref || `Crossing near ${nearest.name}`).slice(0, 120);
      const m = window.L.marker([node.lat, node.lon], { icon, title: osmName });
      m.on('click', () => onPickOsmNode?.(node.lat, node.lon, osmName));
      scannedGroup.addLayer(m);
    });

    showToast(`Found ${nodes.length} OSM crossing${nodes.length === 1 ? '' : 's'}. Click a dashed marker to add it.`);
  } catch {
    showToast('Scan timed out or Overpass is busy. Try zooming in.', true);
  } finally {
    clearTimeout(timeout);
    setBusy(false);
  }
}
