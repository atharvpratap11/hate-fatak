import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateDistanceKm,
  escapeHtml,
  formatDistanceDisplay,
  getCityNameForCrossing,
  getCurrentTimeBucket,
  getNearestStation,
  isValidCoord,
  parseLocation,
  sanitizeStatus,
  sanitizeTrainNumber
} from '../src/js/utils.js';

describe('utils', () => {
  it('escapes HTML special characters safely', () => {
    assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    assert.equal(escapeHtml("O'Reilly & Co"), 'O&#39;Reilly &amp; Co');
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(undefined), '');
  });

  it('sanitizes Indian Railways train numbers to 5 digits max', () => {
    assert.equal(sanitizeTrainNumber('12417'), '12417');
    assert.equal(sanitizeTrainNumber('train #12417-UP'), '12417');
    assert.equal(sanitizeTrainNumber('123456789'), '12345');
    assert.equal(sanitizeTrainNumber('abc'), '');
  });

  it('validates WGS84 coordinates', () => {
    assert.equal(isValidCoord(25.9185, 80.8032), true);
    assert.equal(isValidCoord(91, 80), false);
    assert.equal(isValidCoord(25, -181), false);
    assert.equal(isValidCoord(NaN, 80), false);
    assert.equal(isValidCoord('25.9', 80), false);
  });

  it('sanitizes crossing statuses', () => {
    assert.equal(sanitizeStatus('OPEN'), 'open');
    assert.equal(sanitizeStatus(' closed '), 'closed');
    assert.equal(sanitizeStatus('closing_soon'), 'closing_soon');
    assert.equal(sanitizeStatus('invalid'), 'unknown');
  });

  it('computes Haversine distances and formats display strings', () => {
    assert.equal(calculateDistanceKm(25.9185, 80.8032, 25.9185, 80.8032), 0);
    const ftpToCnb = calculateDistanceKm(25.9168, 80.8017, 26.4539, 80.3508);
    assert.ok(ftpToCnb > 70 && ftpToCnb < 80, `Expected ~74.5 km, got ${ftpToCnb}`);

    assert.equal(formatDistanceDisplay(null), 'No GPS');
    assert.equal(formatDistanceDisplay(0.45), '450 m');
    assert.equal(formatDistanceDisplay(2.34), '2.3 km');
  });

  it('finds nearest railway station', () => {
    const nearest = getNearestStation(25.9185, 80.8032);
    assert.equal(nearest.code, 'FTP');
    assert.equal(nearest.name, 'Fatehpur');
  });

  it('buckets timestamps into 3-minute windows', () => {
    const date = new Date(2026, 11, 27, 14, 17, 45);
    const bucket = getCurrentTimeBucket(date);
    assert.equal(bucket.key, '2026-12-27T14:15');
    assert.equal(bucket.displayWindow, '14:15–14:18');
    assert.equal(bucket.centerDisplay, '14:15');
  });

  it('parses GeoJSON, WKT, and rejects invalid locations', () => {
    assert.deepEqual(parseLocation({ type: 'Point', coordinates: [80.8032, 25.9185] }), {
      lat: 25.9185,
      lon: 80.8032
    });
    assert.deepEqual(parseLocation('POINT(80.8032 25.9185)'), {
      lat: 25.9185,
      lon: 80.8032
    });
    assert.equal(parseLocation('POINT(999 25)'), null);
    assert.equal(parseLocation(null), null);
  });

  it('infers city name from crossing name or nearest station', () => {
    assert.equal(getCityNameForCrossing({ name: 'Sadipur Crossing', lat: 25.91, lon: 80.8 }), 'Fatehpur');
    assert.equal(getCityNameForCrossing({ name: 'Rawatpur Gate', lat: 26.47, lon: 80.3 }), 'Kanpur');
    assert.equal(getCityNameForCrossing({ name: 'Unknown Gate', lat: 25.4484, lon: 81.8333 }), 'Prayagraj');
  });
});
