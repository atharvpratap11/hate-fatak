import { RAILWAY_STATIONS } from './config.js';

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeTrainNumber(raw) {
  // Indian Railways train numbers are strictly 4–5 digits
  return String(raw || '').replace(/[^\d]/g, '').slice(0, 5);
}

export function isValidCoord(lat, lon) {
  return (
    typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
    typeof lon === 'number' && Number.isFinite(lon) && lon >= -180 && lon <= 180
  );
}

export function sanitizeStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'open' || s === 'closed' || s === 'closing_soon' || s === 'unknown') {
    return s;
  }
  return 'unknown';
}

export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistanceDisplay(distKm) {
  if (distKm === null || distKm === undefined || Number.isNaN(distKm)) {
    return 'No GPS';
  }
  if (distKm < 1) {
    return `${Math.round(distKm * 1000)} m`;
  }
  return `${distKm.toFixed(1)} km`;
}

export function getNearestStation(lat, lon) {
  let nearest = null;
  let minDistance = Infinity;

  for (const station of RAILWAY_STATIONS) {
    const d = calculateDistanceKm(lat, lon, station.lat, station.lon);
    if (d < minDistance) {
      minDistance = d;
      nearest = station;
    }
  }

  if (!nearest) {
    return { name: 'Railway Station', code: 'IR', distKm: '5.0', distRaw: 5.0, distFormatted: '5.0 km' };
  }

  return {
    name: nearest.name,
    code: nearest.code,
    distKm: minDistance.toFixed(1),
    distRaw: minDistance,
    distFormatted: formatDistanceDisplay(minDistance)
  };
}

export function getCurrentTimeBucket(date = new Date()) {
  const bucketMinutes = Math.floor(date.getMinutes() / 3) * 3;
  const bucketDate = new Date(date);
  bucketDate.setMinutes(bucketMinutes, 0, 0);

  const start = new Date(bucketDate.getTime());
  const end = new Date(bucketDate.getTime() + 3 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');

  return {
    key: `${bucketDate.getFullYear()}-${pad(bucketDate.getMonth() + 1)}-${pad(bucketDate.getDate())}T${pad(bucketDate.getHours())}:${pad(bucketDate.getMinutes())}`,
    displayWindow: `${pad(start.getHours())}:${pad(start.getMinutes())}–${pad(end.getHours())}:${pad(end.getMinutes())}`,
    centerDisplay: `${pad(bucketDate.getHours())}:${pad(bucketDate.getMinutes())}`,
    bucketDate,
    start,
    end
  };
}

export function parseLocation(loc) {
  if (!loc) return null;

  if (typeof loc === 'object' && Array.isArray(loc.coordinates) && loc.coordinates.length >= 2) {
    const lon = Number(loc.coordinates[0]);
    const lat = Number(loc.coordinates[1]);
    return isValidCoord(lat, lon) ? { lat, lon } : null;
  }

  if (typeof loc !== 'string') return null;

  const wkt = loc.match(/POINT\s*\(\s*([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s*\)/i);
  if (wkt) {
    const lon = parseFloat(wkt[1]);
    const lat = parseFloat(wkt[2]);
    return isValidCoord(lat, lon) ? { lat, lon } : null;
  }

  // PostGIS EWKB hex Point parser
  if (/^[0-9a-fA-F]{42,}$/.test(loc.trim())) {
    const hex = loc.trim();
    const littleEndian = hex.slice(0, 2) === '01';
    const hasSrid = (parseInt(hex.slice(2, 10), 16) & 0x20000000) !== 0 || hex.length >= 50;
    const coordStart = hasSrid ? 18 : 10;
    if (hex.length >= coordStart + 32) {
      const readDouble = (start) => {
        const buf = new ArrayBuffer(8);
        const view = new DataView(buf);
        for (let i = 0; i < 8; i++) {
          view.setUint8(i, parseInt(hex.slice(start + i * 2, start + i * 2 + 2), 16));
        }
        return view.getFloat64(0, littleEndian);
      };
      const lon = readDouble(coordStart);
      const lat = readDouble(coordStart + 16);
      return isValidCoord(lat, lon) ? { lat, lon } : null;
    }
  }

  return null;
}

export function getCityNameForCrossing(c) {
  if (!c) return 'Fatehpur';
  const name = (c.name || '').toLowerCase();
  if (name.includes('fatehpur') || name.includes('sadipur') || name.includes('radhanagar') || name.includes('bilanda')) {
    return 'Fatehpur';
  }
  if (name.includes('kanpur') || name.includes('rawatpur') || name.includes('gurudev') || name.includes('kalyanpur') || name.includes('govindpuri')) {
    return 'Kanpur';
  }
  if (isValidCoord(c.lat, c.lon)) {
    const nearest = getNearestStation(c.lat, c.lon);
    return nearest.name.replace(/ Junction| Central| Cantt/gi, '').trim();
  }
  return 'Fatehpur';
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = dv;
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else {
      node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

let toastTimer = null;
export function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  const msg = document.getElementById('toast-message');
  if (!toast || !msg) return;
  msg.textContent = message;
  toast.className = isError ? 'toast toast--error' : 'toast';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add('hidden');
  }, 3600);
}
