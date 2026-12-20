import { DUPLICATE_THRESHOLD_METERS, QUOTA_LIMITS, RAILWAY_STATIONS } from '../config.js';
import { markerRegistry } from '../map.js';
import { predictCrossingGateStatus } from '../predictor.js';
import {
  getAllLocalVoteEntriesForCrossingIds,
  getByokSettings,
  getDeviceCrowdId,
  getLevelForXp,
  getLocalVotes,
  getScoutProfile,
  saveByokSettings,
  saveScoutProfile
} from '../storage.js';
import { calculateDistanceKm, el, getCityNameForCrossing, getNearestStation, showToast } from '../utils.js';
import { statusLabel, statusTagClass } from './components.js';

// ---------------------------------------------------------------------------
// Smooth Modal Open / Close (GPU opacity + transform, clean exit before hide)
// ---------------------------------------------------------------------------
const closeTimers = new WeakMap();

function openOverlay(overlayEl, focusEl = null) {
  if (!overlayEl) return;
  const pending = closeTimers.get(overlayEl);
  if (pending) {
    clearTimeout(pending);
    closeTimers.delete(overlayEl);
  }
  overlayEl.classList.remove('hidden');
  // Force next frame so CSS transition always runs cleanly
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      overlayEl.classList.add('is-open');
      if (focusEl) focusEl.focus({ preventScroll: true });
    });
  });
}

function closeOverlay(overlayEl) {
  if (!overlayEl || overlayEl.classList.contains('hidden')) return;
  overlayEl.classList.remove('is-open');
  const timer = setTimeout(() => {
    overlayEl.classList.add('hidden');
    closeTimers.delete(overlayEl);
  }, 220);
  closeTimers.set(overlayEl, timer);
}

// ---------------------------------------------------------------------------
// Sliding Segmented Tab Indicator
// ---------------------------------------------------------------------------
function ensureSlidingTabBar(barEl) {
  if (!barEl) return () => {};
  let indicator = barEl.querySelector('.tab-slider');
  if (!indicator) {
    indicator = document.createElement('span');
    indicator.className = 'tab-slider';
    indicator.setAttribute('aria-hidden', 'true');
    barEl.prepend(indicator);
  }

  const update = (instant = false) => {
    const active = barEl.querySelector('.tab-btn.is-active');
    if (!active) {
      indicator.style.opacity = '0';
      return;
    }
    const barRect = barEl.getBoundingClientRect();
    const btnRect = active.getBoundingClientRect();
    if (barRect.width === 0 || btnRect.width === 0) return;

    const x = btnRect.left - barRect.left + barEl.scrollLeft;
    if (instant) indicator.style.transition = 'none';
    indicator.style.opacity = '1';
    indicator.style.width = `${btnRect.width}px`;
    indicator.style.transform = `translate3d(${x}px, 0, 0)`;
    if (instant) {
      // Force layout then restore transition
      void indicator.offsetWidth;
      indicator.style.transition = '';
    }
  };

  window.addEventListener('resize', () => update(true), { passive: true });
  return update;
}

function triggerPaneSlide(paneEl, direction = 1) {
  if (!paneEl) return;
  paneEl.classList.remove('pane-slide-left', 'pane-slide-right');
  void paneEl.offsetWidth;
  paneEl.classList.add(direction >= 0 ? 'pane-slide-right' : 'pane-slide-left');
}

// ---------------------------------------------------------------------------
// Add / Update Crossing Modal
// ---------------------------------------------------------------------------
export function createCrossingModal({ onSave }) {
  const overlay = document.getElementById('modal');
  const coordsEl = document.getElementById('modal-coords');
  const stationEl = document.getElementById('modal-station-val');
  const dupBox = document.getElementById('duplicate-warning');
  const dupText = document.getElementById('duplicate-warning-text');
  const form = document.getElementById('crossing-form');
  const nameInput = document.getElementById('crossing-name');
  const submitBtn = document.getElementById('modal-submit-btn');

  let pendingLoc = null;
  let dupCrossing = null;

  function findDuplicate(lat, lon, candidateName = '') {
    let closest = null;
    let minM = Infinity;
    markerRegistry.forEach((m) => {
      const c = m._crossingData;
      if (!c) return;
      const dM = calculateDistanceKm(lat, lon, c.lat, c.lon) * 1000;
      const sameName = candidateName && c.name.toLowerCase().trim() === candidateName.toLowerCase().trim();
      if ((dM <= DUPLICATE_THRESHOLD_METERS || (sameName && dM < 800)) && dM < minM) {
        minM = dM;
        closest = { data: c, distM: Math.round(dM) };
      }
    });
    return closest;
  }

  function open(lat, lon, prefillName = '') {
    pendingLoc = { lat, lon };
    coordsEl.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    const station = getNearestStation(lat, lon);
    stationEl.textContent = `${station.name} (${station.code}) · ${station.distFormatted}`;

    const dup = findDuplicate(lat, lon, prefillName);
    if (dup) {
      dupCrossing = dup.data;
      nameInput.value = dup.data.name;
      const radio = form.querySelector(`input[name="crossing-status"][value="${dup.data.status}"]`);
      if (radio) radio.checked = true;
      dupBox.classList.remove('hidden');
      dupText.textContent = `"${dup.data.name}" is ${dup.distM} m away. Saving updates it instead of creating a duplicate.`;
      submitBtn.textContent = 'Update crossing';
    } else {
      dupCrossing = null;
      dupBox.classList.add('hidden');
      nameInput.value = prefillName || `Crossing near ${station.name}`;
      submitBtn.textContent = 'Save crossing';
    }
    openOverlay(overlay, nameInput);
  }

  function close() {
    closeOverlay(overlay);
    dupBox.classList.add('hidden');
    pendingLoc = null;
    dupCrossing = null;
  }

  document.getElementById('modal-close')?.addEventListener('click', close);
  document.getElementById('modal-cancel-btn')?.addEventListener('click', close);
  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pendingLoc) return;
    const name = nameInput.value.trim();
    const status = form.querySelector('input[name="crossing-status"]:checked')?.value || 'open';
    const dup = dupCrossing || findDuplicate(pendingLoc.lat, pendingLoc.lon, name)?.data || null;

    submitBtn.disabled = true;
    submitBtn.textContent = 'Saving...';
    try {
      await onSave({ name, status, lat: pendingLoc.lat, lon: pendingLoc.lon, existing: dup });
      close();
    } catch (err) {
      showToast(err?.message || 'Could not save crossing.', true);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Save crossing';
    }
  });

  return { open, close, isOpen: () => !overlay.classList.contains('hidden') && overlay.classList.contains('is-open') };
}

// ---------------------------------------------------------------------------
// Search Modal (⌘K / /)
// ---------------------------------------------------------------------------
export function createSearchModal({ onSelectCrossing, onFlyToStation, onScan }) {
  const overlay = document.getElementById('search-modal');
  const input = document.getElementById('search-input');
  const resultsEl = document.getElementById('search-results-list');
  const clearBtn = document.getElementById('search-clear-btn');
  const countEl = document.getElementById('search-count-label');

  function render(query = '') {
    const q = query.trim().toLowerCase();
    resultsEl.replaceChildren();

    const matchedCrossings = [];
    markerRegistry.forEach((m) => {
      const c = m._crossingData;
      if (!c) return;
      const st = getNearestStation(c.lat, c.lon);
      if (
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.status.toLowerCase().includes(q) ||
        st.name.toLowerCase().includes(q) ||
        st.code.toLowerCase().includes(q)
      ) {
        matchedCrossings.push({ ...c, station: st });
      }
    });

    const matchedStations = q
      ? RAILWAY_STATIONS.filter((st) => st.name.toLowerCase().includes(q) || st.code.toLowerCase().includes(q))
      : [];

    const total = matchedCrossings.length + matchedStations.length;
    if (countEl) countEl.textContent = `${total} result${total === 1 ? '' : 's'}`;

    if (total === 0) {
      resultsEl.appendChild(
        el('div', { class: 'empty-state' }, [
          el('strong', { text: `No matches for "${query}"` }),
          el('span', { text: 'Try a station code like FTP or CNB, or a status like open / closed.' })
        ])
      );
      return;
    }

    if (matchedStations.length > 0) {
      resultsEl.appendChild(el('div', { class: 'search-group-label', text: 'Stations' }));
      for (const st of matchedStations) {
        resultsEl.appendChild(
          el(
            'button',
            {
              type: 'button',
              role: 'listitem',
              class: 'search-row',
              onClick: () => {
                onFlyToStation(st);
                close();
              }
            },
            [
              el('div', {}, [
                el('div', { class: 'data-row-title', text: `${st.name} (${st.code})` }),
                el('div', { class: 'data-row-sub', text: 'Railway station' })
              ]),
              el('span', { class: 'muted-xs mono', text: 'Fly to →' })
            ]
          )
        );
      }
    }

    if (matchedCrossings.length > 0) {
      resultsEl.appendChild(el('div', { class: 'search-group-label', text: 'Crossings' }));
      for (const c of matchedCrossings) {
        const pred = predictCrossingGateStatus(c.lat, c.lon, c.id);
        resultsEl.appendChild(
          el(
            'button',
            {
              type: 'button',
              role: 'listitem',
              class: 'search-row',
              onClick: () => {
                onSelectCrossing(c);
                close();
              }
            },
            [
              el('div', {}, [
                el('div', { class: 'data-row-title', text: c.name }),
                el('div', { class: 'data-row-sub', text: `Near ${c.station.name} (${c.station.code}) · ${c.station.distFormatted}` })
              ]),
              el('span', { class: statusTagClass(pred.state), text: `${statusLabel(pred.state)} · ~${pred.timeRemainingMin}m` })
            ]
          )
        );
      }
    }
  }

  function open() {
    input.value = '';
    clearBtn.classList.add('hidden');
    render('');
    openOverlay(overlay, input);
  }

  function close() {
    closeOverlay(overlay);
  }

  document.getElementById('search-btn')?.addEventListener('click', open);
  document.getElementById('search-close-btn')?.addEventListener('click', close);
  clearBtn?.addEventListener('click', () => {
    input.value = '';
    clearBtn.classList.add('hidden');
    render('');
    input.focus();
  });
  input?.addEventListener('input', () => {
    clearBtn.classList.toggle('hidden', !input.value);
    render(input.value);
  });
  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.getElementById('scan-tracks-btn')?.addEventListener('click', () => {
    close();
    onScan();
  });

  return { open, close, isOpen: () => !overlay.classList.contains('hidden') && overlay.classList.contains('is-open') };
}

// ---------------------------------------------------------------------------
// Settings & BYOK Modal (smooth sliding segmented control + pane transitions)
// ---------------------------------------------------------------------------
export function createSettingsModal({ onSaved, onOpenTerms }) {
  const overlay = document.getElementById('settings-modal');
  const form = document.getElementById('settings-form');
  const gmapsInput = document.getElementById('gmaps-key-input');
  const mapplsInput = document.getElementById('mappls-key-input');
  const rapidInput = document.getElementById('rapidapi-key-input');
  const tabBar = overlay?.querySelector('.tab-bar');
  const updateSlider = ensureSlidingTabBar(tabBar);
  const tabOrder = ['presets', 'maps', 'trains'];
  let activeTab = 'presets';

  function updateAdvisor() {
    const selectedMap = form.querySelector('input[name="map_provider"]:checked')?.value || 'osm';
    const selectedTrain = form.querySelector('input[name="train_provider"]:checked')?.value || 'community';

    const mapData = QUOTA_LIMITS.maps[selectedMap] || QUOTA_LIMITS.maps.osm;
    const trainData = QUOTA_LIMITS.trains[selectedTrain] || QUOTA_LIMITS.trains.community;

    document.getElementById('advisor-map-limit').textContent = mapData.dailyLimit;
    document.getElementById('advisor-map-sub').textContent = mapData.subtext;
    document.getElementById('advisor-train-limit').textContent = trainData.dailyLimit;
    document.getElementById('advisor-train-sub').textContent = trainData.subtext;

    document.getElementById('gmaps-input-container').classList.toggle('hidden', selectedMap !== 'gmaps');
    document.getElementById('mappls-input-container').classList.toggle('hidden', selectedMap !== 'mappls');
    document.getElementById('rapidapi-input-container').classList.toggle('hidden', selectedTrain !== 'rapidapi');

    const badge = document.getElementById('advisor-badge');
    const note = document.getElementById('advisor-note');
    if (selectedMap === 'osm' && selectedTrain === 'community') {
      badge.textContent = 'Zero setup';
      badge.className = 'tag tag--open';
      note.textContent = 'No keys or billing required. Uses OpenStreetMap tiles and built-in corridor schedules.';
    } else if (selectedMap === 'osm' && selectedTrain === 'rapidapi') {
      badge.textContent = 'Commuter';
      badge.className = 'tag tag--info';
      note.textContent = 'Unlimited OSM maps with up to ~16 live RapidAPI lookups per day on the free tier.';
    } else {
      badge.textContent = 'BYOK';
      badge.className = 'tag';
      note.textContent = 'Keys stay inside localStorage and are sent only to the selected provider.';
    }
  }

  function switchTab(tab, { instant = false } = {}) {
    const prevIdx = tabOrder.indexOf(activeTab);
    const nextIdx = tabOrder.indexOf(tab);
    const dir = nextIdx >= prevIdx ? 1 : -1;
    activeTab = tab;

    document.querySelectorAll('.settings-tab-btn').forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.settings-tab-pane').forEach((pane) => {
      const show = pane.id === `tab-pane-${tab}`;
      pane.classList.toggle('hidden', !show);
      if (show && !instant) triggerPaneSlide(pane, dir);
    });
    updateSlider(instant);
  }

  function open() {
    const cfg = getByokSettings();
    const mr = form.querySelector(`input[name="map_provider"][value="${cfg.mapProvider}"]`);
    const tr = form.querySelector(`input[name="train_provider"][value="${cfg.trainProvider}"]`);
    if (mr) mr.checked = true;
    if (tr) tr.checked = true;
    gmapsInput.value = cfg.googleMapsKey;
    mapplsInput.value = cfg.mapplsKey;
    rapidInput.value = cfg.rapidApiKey;
    switchTab('presets', { instant: true });
    updateAdvisor();
    openOverlay(overlay);
    requestAnimationFrame(() => requestAnimationFrame(() => updateSlider(true)));
  }

  function close() {
    closeOverlay(overlay);
  }

  document.getElementById('settings-btn')?.addEventListener('click', open);
  document.getElementById('settings-close-x')?.addEventListener('click', close);
  document.getElementById('settings-cancel-btn')?.addEventListener('click', close);
  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  document.querySelectorAll('.settings-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('preset-zero')?.addEventListener('click', () => {
    form.querySelector('input[name="map_provider"][value="osm"]').checked = true;
    form.querySelector('input[name="train_provider"][value="community"]').checked = true;
    updateAdvisor();
    showToast('Zero setup preset selected.');
  });
  document.getElementById('preset-commuter')?.addEventListener('click', () => {
    form.querySelector('input[name="map_provider"][value="osm"]').checked = true;
    form.querySelector('input[name="train_provider"][value="rapidapi"]').checked = true;
    updateAdvisor();
    if (!rapidInput.value) {
      switchTab('trains');
      setTimeout(() => rapidInput.focus(), 140);
    }
  });
  document.getElementById('preset-google')?.addEventListener('click', () => {
    form.querySelector('input[name="map_provider"][value="gmaps"]').checked = true;
    form.querySelector('input[name="train_provider"][value="rapidapi"]').checked = true;
    updateAdvisor();
    if (!gmapsInput.value) {
      switchTab('maps');
      setTimeout(() => gmapsInput.focus(), 140);
    }
  });

  form?.querySelectorAll('input[name="map_provider"], input[name="train_provider"]').forEach((r) => {
    r.addEventListener('change', updateAdvisor);
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    saveByokSettings({
      mapProvider: form.querySelector('input[name="map_provider"]:checked')?.value || 'osm',
      trainProvider: form.querySelector('input[name="train_provider"]:checked')?.value || 'community',
      googleMapsKey: gmapsInput.value,
      mapplsKey: mapplsInput.value,
      rapidApiKey: rapidInput.value
    });
    onSaved?.();
    close();
    showToast('Settings saved.');
  });

  document.getElementById('open-terms-from-settings')?.addEventListener('click', () => {
    close();
    setTimeout(() => onOpenTerms?.(), 180);
  });

  return { open, close, isOpen: () => !overlay.classList.contains('hidden') && overlay.classList.contains('is-open') };
}

// ---------------------------------------------------------------------------
// Schedule Matrix & Scouts Modal (smooth sliding toggle + region pills)
// ---------------------------------------------------------------------------
export function createIntelModal({ getSelectedCrossing, getUserCoords }) {
  const overlay = document.getElementById('leaderboard-modal');
  const matrixTabBar = overlay?.querySelector('.tab-bar--compact');
  const updateMatrixSlider = ensureSlidingTabBar(matrixTabBar);
  const cityPillsEl = document.getElementById('city-selector-pills');
  const crossingPillsEl = document.getElementById('crossing-selector-pills');
  const updateCitySlider = ensureSlidingTabBar(cityPillsEl);
  const updateCrossingSlider = ensureSlidingTabBar(crossingPillsEl);

  let selectedCity = null;
  let selectedCrossingId = null;
  let matrixMode = 'today';

  function getActiveCities() {
    const cityMap = new Map();
    markerRegistry.forEach((m) => {
      const c = m._crossingData;
      if (!c) return;
      const city = getCityNameForCrossing(c);
      if (!cityMap.has(city)) cityMap.set(city, []);
      cityMap.get(city).push(c);
    });
    if (cityMap.size === 0) {
      cityMap.set('Fatehpur', [{ id: 1, name: 'Sadipur Crossing (Gate #47)', lat: 25.9185, lon: 80.8032 }]);
    }
    return cityMap;
  }

  function detectCity(cityMap) {
    const cities = Array.from(cityMap.keys());
    const sel = getSelectedCrossing();
    if (sel) {
      const c = getCityNameForCrossing(sel);
      if (cities.includes(c)) return c;
    }
    const u = getUserCoords();
    if (u) {
      let best = cities[0];
      let minD = Infinity;
      cityMap.forEach((list, city) => {
        for (const cr of list) {
          const d = calculateDistanceKm(u.lat, u.lon, cr.lat, cr.lon);
          if (d < minD) {
            minD = d;
            best = city;
          }
        }
      });
      return best;
    }
    return cities[0];
  }

  function getActiveCrossing(cityMap) {
    const list = cityMap.get(selectedCity) || [];
    return list.find((c) => c.id === selectedCrossingId) || list[0];
  }

  function renderMatrix(crossing, { animate = false, direction = 1, instantSlider = false } = {}) {
    const gridEl = document.getElementById('matrix-grid');
    const titleEl = document.getElementById('matrix-title');
    const subEl = document.getElementById('matrix-subtitle');
    const tipEl = document.getElementById('matrix-tooltip');
    const tipTitle = document.getElementById('matrix-tooltip-title');
    const tipBody = document.getElementById('matrix-tooltip-body');
    const tipStatus = document.getElementById('matrix-tooltip-status');
    if (!gridEl || !crossing) return;

    document.getElementById('matrix-mode-today-btn')?.classList.toggle('is-active', matrixMode === 'today');
    document.getElementById('matrix-mode-week-btn')?.classList.toggle('is-active', matrixMode === 'week');
    updateMatrixSlider(instantSlider);

    const pad = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const curHour = now.getHours();
    const curSlotMin = Math.floor(now.getMinutes() / 3) * 3;
    const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    const showTip = (cell, slot, body, status) => {
      tipTitle.textContent = slot;
      tipBody.textContent = body;
      tipStatus.textContent = status;
      const r = cell.getBoundingClientRect();
      const pr = gridEl.parentElement.getBoundingClientRect();
      tipEl.style.left = `${r.left - pr.left + r.width / 2}px`;
      tipEl.style.top = `${r.top - pr.top - 6}px`;
      tipEl.classList.remove('hidden');
    };

    const wrap = el('div', { class: 'matrix-wrap' });

    if (matrixMode === 'today') {
      const axisX = el('div', { class: 'matrix-axis-x mono' });
      for (let h = 0; h < 24; h++) {
        axisX.appendChild(el('span', { text: h % 2 === 0 ? pad(h) : '' }));
      }
      wrap.appendChild(axisX);

      const axisY = el('div', { class: 'matrix-axis-y mono' }, [
        el('span', { text: ':00' }),
        el('span', { text: ':15' }),
        el('span', { text: ':30' }),
        el('span', { text: ':45' }),
        el('span', { text: ':57' })
      ]);

      const cols = el('div', { class: 'matrix-cols' });
      let totalReports = 0;

      for (let h = 0; h < 24; h++) {
        const col = el('div', { class: 'matrix-col' });
        for (let s = 0; s < 20; s++) {
          const m = s * 3;
          const slotStart = `${pad(h)}:${pad(m)}`;
          const slotEnd = `${pad(m + 3 === 60 ? (h + 1) % 24 : h)}:${pad((m + 3) % 60)}`;
          const votes = getLocalVotes(crossing.id, `${todayIso}T${slotStart}`);
          totalReports += votes.length;

          const openV = votes.filter((v) => v?.vote === 'open').length;
          const closedV = votes.length - openV;

          const isPeak = (h >= 7 && h <= 10) || (h >= 17 && h <= 20);
          const isTrain =
            (isPeak && (s === 3 || s === 9 || s === 15)) ||
            (h >= 11 && h <= 15 && s === 4) ||
            ((h >= 22 || h <= 4) && (s === 6 || s === 16));

          let cls = 'matrix-cell';
          let status = 'Clear · No reports';
          let body = isTrain ? 'Scheduled train window' : 'No scheduled passage';

          if (votes.length >= 5) {
            const st = openV >= closedV ? 'OPEN' : 'CLOSED';
            cls += st === 'OPEN' ? ' matrix-cell--open' : ' matrix-cell--closed';
            status = `Verified ${st} (${votes.length} reports)`;
          } else if (votes.length > 0) {
            cls += ' matrix-cell--partial';
            status = `${votes.length}/5 reports (${openV} open, ${closedV} closed)`;
          } else if (isTrain) {
            cls += ' matrix-cell--train';
          }
          if (h === curHour && m === curSlotMin) cls += ' is-live';

          const cell = el('div', { class: cls });
          const label = `${slotStart}–${slotEnd}${h === curHour && m === curSlotMin ? ' · NOW' : ''}`;
          cell.addEventListener('mouseenter', () => showTip(cell, label, body, status));
          cell.addEventListener('mouseleave', () => tipEl.classList.add('hidden'));
          col.appendChild(cell);
        }
        cols.appendChild(col);
      }

      wrap.appendChild(el('div', { class: 'matrix-body' }, [axisY, cols]));
      titleEl.textContent = `Today's 3-minute schedule · ${crossing.name}`;
      subEl.textContent = `${totalReports} report${totalReports === 1 ? '' : 's'} logged today across 480 slots`;
    } else {
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const todayIdx = (now.getDay() + 6) % 7;

      const axisX = el('div', { class: 'matrix-axis-x matrix-axis-x--week mono' });
      for (let h = 0; h < 24; h++) axisX.appendChild(el('span', { text: h % 2 === 0 ? pad(h) : '' }));
      wrap.appendChild(axisX);

      const rows = el('div', { class: 'matrix-week-rows' });
      days.forEach((day, dIdx) => {
        const isWeekend = dIdx >= 5;
        const row = el('div', { class: 'matrix-week-row' }, [
          el('span', { class: `matrix-day-label mono${dIdx === todayIdx ? ' is-today' : ''}`, text: day })
        ]);
        for (let h = 0; h < 24; h++) {
          const isRush = !isWeekend && ((h >= 7 && h <= 10) || (h >= 17 && h <= 20));
          const isWknd = isWeekend && ((h >= 9 && h <= 12) || (h >= 16 && h <= 19));
          let cls = 'matrix-cell matrix-cell--week';
          let body = 'Standard corridor flow';
          if (isRush) {
            cls += ' matrix-cell--train';
            body = 'Weekday commuter peak';
          } else if (isWknd) {
            cls += ' matrix-cell--weekend';
            body = 'Weekend passenger service';
          }
          const cell = el('div', { class: cls });
          cell.addEventListener('mouseenter', () => showTip(cell, `${day} ${pad(h)}:00–${pad((h + 1) % 24)}:00`, body, 'Timetable pattern'));
          cell.addEventListener('mouseleave', () => tipEl.classList.add('hidden'));
          row.appendChild(cell);
        }
        rows.appendChild(row);
      });
      wrap.appendChild(rows);
      titleEl.textContent = `Weekly pattern (Mon–Sun) · ${crossing.name}`;
      subEl.textContent = 'Typical corridor density by hour and day of week';
    }

    gridEl.replaceChildren(wrap);
    if (animate) triggerPaneSlide(gridEl, direction);
  }

  function refresh({ animateMatrix = false, direction = 1, instantSlider = false } = {}) {
    const profile = getScoutProfile();
    const level = getLevelForXp(profile.xp);

    const headerXp = document.getElementById('header-user-xp-badge');
    if (headerXp) headerXp.textContent = `${profile.xp} XP`;

    if (overlay.classList.contains('hidden')) return;

    const cityMap = getActiveCities();
    if (!selectedCity || !cityMap.has(selectedCity)) selectedCity = detectCity(cityMap);
    const crossings = cityMap.get(selectedCity) || [];
    const activeCrossing = getActiveCrossing(cityMap);
    if (activeCrossing) selectedCrossingId = activeCrossing.id;

    document.getElementById('city-active-badge').textContent = `${selectedCity} · ${crossings.length} gate${crossings.length === 1 ? '' : 's'}`;

    const cityPills = document.getElementById('city-selector-pills');
    const existingCitySlider = cityPills.querySelector('.tab-slider');
    cityPills.replaceChildren(
      ...(existingCitySlider ? [existingCitySlider] : []),
      ...Array.from(cityMap.keys()).map((city) =>
        el('button', {
          type: 'button',
          class: `tab-btn pill-btn${city === selectedCity ? ' is-active' : ''}`,
          text: `${city} (${cityMap.get(city).length})`,
          onClick: () => {
            selectedCity = city;
            selectedCrossingId = null;
            refresh({ animateMatrix: true, direction: 1 });
          }
        })
      )
    );
    updateCitySlider(instantSlider);

    const subWrap = document.getElementById('crossing-selector-container');
    const subPills = document.getElementById('crossing-selector-pills');
    if (crossings.length > 1) {
      subWrap.classList.remove('hidden');
      const existingSubSlider = subPills.querySelector('.tab-slider');
      subPills.replaceChildren(
        ...(existingSubSlider ? [existingSubSlider] : []),
        ...crossings.map((cr) =>
          el('button', {
            type: 'button',
            class: `tab-btn pill-btn${cr.id === selectedCrossingId ? ' is-active' : ''}`,
            text: cr.name,
            onClick: () => {
              selectedCrossingId = cr.id;
              refresh({ animateMatrix: true, direction: 1 });
            }
          })
        )
      );
      updateCrossingSlider(instantSlider);
    } else {
      subWrap.classList.add('hidden');
    }

    document.getElementById('scout-badge-icon').textContent = level.badge;
    document.getElementById('scout-alias-display').textContent = profile.alias || 'You';
    document.getElementById('scout-level-title').textContent = level.title;
    const weightEl = document.getElementById('scout-weight-badge');
    const quarantined = profile.strikeCount >= 3 || profile.reliabilityScore < 0.25;
    weightEl.textContent = quarantined ? 'Quarantined (0.0x)' : `${level.weight}x weight`;

    document.getElementById('scout-xp-display').textContent = `${profile.xp} XP`;
    const pct = Math.min(100, Math.max(0, Math.round(((profile.xp - level.minXp) / (level.nextXp - level.minXp)) * 100)));
    document.getElementById('scout-progress-pct').textContent = `${pct}%`;
    document.getElementById('scout-progress-bar').style.width = `${pct}%`;
    document.getElementById('scout-stat-verifications').textContent = String(profile.verificationsCount || 0);
    document.getElementById('scout-stat-reliability').textContent = `${Math.round((profile.reliabilityScore ?? 1) * 100)}%`;
    document.getElementById('scout-stat-streak').textContent = `${profile.streakDays || 1}d`;
    document.getElementById('scout-stat-strikes').textContent = `${profile.strikeCount || 0}/3`;

    const myId = getDeviceCrowdId();
    const scoutsMap = new Map([
      [myId, { alias: profile.alias || 'You', isSelf: true, xp: profile.xp, verif: profile.verificationsCount || 0 }]
    ]);
    const votes = getAllLocalVoteEntriesForCrossingIds(new Set(crossings.map((c) => c.id)));
    for (const v of votes) {
      if (!v?.device_id || v.device_id === myId) continue;
      if (!scoutsMap.has(v.device_id)) {
        scoutsMap.set(v.device_id, {
          alias: `Scout #${v.device_id.slice(-4).toUpperCase()}`,
          isSelf: false,
          xp: 20,
          verif: 0
        });
      }
      const s = scoutsMap.get(v.device_id);
      s.verif += 1;
      s.xp += 10;
    }
    const sorted = Array.from(scoutsMap.values()).sort((a, b) => b.xp - a.xp);
    document.getElementById('scout-rank-display').textContent = `#${sorted.findIndex((s) => s.isSelf) + 1}`;
    document.getElementById('leaderboard-city-title').textContent = `Contributors · ${selectedCity}`;

    document.getElementById('leaderboard-list').replaceChildren(
      ...sorted.map((s, idx) =>
        el('div', { class: `scout-row${s.isSelf ? ' is-self' : ''}` }, [
          el('div', { class: 'scout-row-left' }, [
            el('span', { class: 'scout-rank mono', text: `#${idx + 1}` }),
            el('div', {}, [
              el('strong', { text: s.isSelf ? `${s.alias} (you)` : s.alias }),
              el('div', { class: 'muted-xs', text: `${s.verif} report${s.verif === 1 ? '' : 's'}` })
            ])
          ]),
          el('span', { class: 'mono', text: `${s.xp} XP` })
        ])
      )
    );

    renderMatrix(activeCrossing, { animate: animateMatrix, direction, instantSlider });
  }

  function open() {
    selectedCity = null;
    openOverlay(overlay);
    refresh({ instantSlider: true });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        updateMatrixSlider(true);
        updateCitySlider(true);
        updateCrossingSlider(true);
      })
    );
  }

  function close() {
    closeOverlay(overlay);
  }

  document.getElementById('leaderboard-btn')?.addEventListener('click', open);
  document.getElementById('leaderboard-close-btn')?.addEventListener('click', close);
  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  document.getElementById('matrix-mode-today-btn')?.addEventListener('click', () => {
    if (matrixMode === 'today') return;
    matrixMode = 'today';
    refresh({ animateMatrix: true, direction: -1 });
  });
  document.getElementById('matrix-mode-week-btn')?.addEventListener('click', () => {
    if (matrixMode === 'week') return;
    matrixMode = 'week';
    refresh({ animateMatrix: true, direction: 1 });
  });
  document.getElementById('scout-edit-alias-btn')?.addEventListener('click', () => {
    const profile = getScoutProfile();
    const next = window.prompt('Set your scout alias (2–20 characters):', profile.alias || 'Scout');
    if (next && next.trim().length >= 2) {
      profile.alias = next.trim().slice(0, 20);
      saveScoutProfile(profile);
      refresh();
      showToast(`Alias updated to ${profile.alias}.`);
    }
  });

  return { open, close, refresh, isOpen: () => !overlay.classList.contains('hidden') && overlay.classList.contains('is-open') };
}

// ---------------------------------------------------------------------------
// Terms & Safety Modal
// ---------------------------------------------------------------------------
export function createTermsModal() {
  const overlay = document.getElementById('terms-modal');
  const open = () => openOverlay(overlay, document.getElementById('terms-continue-btn'));
  const close = () => closeOverlay(overlay);

  document.getElementById('terms-close-x')?.addEventListener('click', close);
  document.getElementById('terms-continue-btn')?.addEventListener('click', close);
  document.getElementById('open-terms-from-footer')?.addEventListener('click', open);
  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  return { open, close, isOpen: () => !overlay.classList.contains('hidden') && overlay.classList.contains('is-open') };
}
