import {
  GEOFENCE_RADIUS_KM,
  MAX_GPS_ACCURACY_METERS,
  NEARBY_MAX_RADIUS_KM,
  POPUP_COOLDOWN_MS
} from './config.js';
import {
  applyMapProvider,
  clearMarkers,
  getMap,
  getNearestRailPoint,
  getRailSnapMaxMeters,
  initMap,
  loadRailLinesInView,
  markerRegistry,
  renderMarker,
  scanOsmCrossingsInView,
  setAddCrossingMode,
  setUserLocationMarker,
  showRailSnapFeedback
} from './map.js';
import { predictCrossingGateStatus, processVotesConsensus, trackLiveTrainStatus } from './predictor.js';
import {
  awardScoutXP,
  dismissSafetyBanner,
  getAppTheme,
  getDeviceCrowdId,
  getLastPopupTime,
  getLocalVotes,
  getScoutProfile,
  hasFlag,
  hasVotedLocally,
  isSafetyBannerDismissed,
  markVotedLocally,
  penalizeScout,
  saveLocalVotes,
  setAppTheme,
  setFlag,
  setLastPopupTime
} from './storage.js';
import {
  createCrossing,
  fetchCrossings,
  fetchVotesForBucket,
  insertVote,
  onDbStatusChange,
  updateCrossing
} from './supabase.js';
import { buildDetailViewElement, renderCrossingListItem } from './ui/components.js';
import { createCrossingModal, createIntelModal, createSearchModal, createSettingsModal, createTermsModal } from './ui/modals.js';
import {
  calculateDistanceKm,
  el,
  formatDistanceDisplay,
  getCurrentTimeBucket,
  showToast
} from './utils.js';

// ---------------------------------------------------------------------------
// App State
// ---------------------------------------------------------------------------
let userCoords = null;
let selectedCrossing = null;
let activeFilter = 'all';
let isMobileSheetOpen = false;
let isAddingCrossing = false;
let lastRailLoadStatus = 'idle'; // 'idle' | 'loading' | 'ok' | 'zoom-out' | 'network'
let currentPopupCrossing = null;
let lastLookupState = { crossingId: null, query: '', result: null };

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------
function applyTheme(theme) {
  const isLight = theme === 'light';
  document.documentElement.setAttribute('data-theme', isLight ? 'light' : 'dark');
  document.getElementById('meta-theme-color')?.setAttribute('content', isLight ? '#ffffff' : '#1c1c1e');
  document.getElementById('map-theme-moon-icon')?.classList.toggle('hidden', !isLight);
  document.getElementById('map-theme-sun-icon')?.classList.toggle('hidden', isLight);
  applyMapProvider();
}

// ---------------------------------------------------------------------------
// Connection Status UI
// ---------------------------------------------------------------------------
function updateDbStatusUI(status) {
  const dot = document.getElementById('db-status-dot');
  const label = document.getElementById('db-status-label');
  const banner = document.getElementById('connection-banner');
  const bannerText = document.getElementById('connection-banner-text');

  if (dot) dot.className = `status-dot status-dot--${status === 'live' ? 'live' : status === 'unconfigured' ? 'local' : 'offline'}`;
  if (label) label.textContent = status === 'live' ? 'Live' : status === 'unconfigured' ? 'Local' : 'Offline';

  if (banner && bannerText) {
    if (status === 'live') {
      banner.classList.add('hidden');
    } else if (status === 'unconfigured') {
      bannerText.textContent = 'Running in local mode (no Supabase keys configured).';
      banner.classList.remove('hidden');
    } else {
      bannerText.textContent = 'Database unreachable — showing cached local data. Check Supabase status.';
      banner.classList.remove('hidden');
    }
  }
}

// ---------------------------------------------------------------------------
// Mobile Bottom Sheet Helpers
// ---------------------------------------------------------------------------
const mobileSheet = document.getElementById('mobile-sheet');
const mobileBackdrop = document.getElementById('mobile-sheet-backdrop');
const mobileContent = document.getElementById('mobile-sheet-content');

function openMobileSheet() {
  isMobileSheetOpen = true;
  mobileSheet.style.transform = '';
  mobileSheet.classList.add('is-open');
  mobileBackdrop.classList.add('is-open');
}

function closeMobileSheet() {
  isMobileSheetOpen = false;
  mobileSheet.style.transform = '';
  mobileSheet.classList.remove('is-open');
  mobileBackdrop.classList.remove('is-open');
}

function isDesktop() {
  return window.innerWidth >= 900;
}

// ---------------------------------------------------------------------------
// Sidebar Views & Counter
// ---------------------------------------------------------------------------
function showListView() {
  selectedCrossing = null;
  document.getElementById('sidebar-list-view')?.classList.remove('hidden');
  document.getElementById('sidebar-detail-view')?.classList.add('hidden');
  updateNearbyList();
}

function updateCounter() {
  let closed = 0;
  markerRegistry.forEach((m) => {
    if (m._crossingData?.status === 'closed') closed++;
  });
  const countEl = document.getElementById('crossing-count');
  if (!countEl) return;
  const total = markerRegistry.size;
  countEl.textContent = closed > 0 ? `${total} gates · ${closed} closed` : `${total} gate${total === 1 ? '' : 's'}`;
}

function getNearbyItems() {
  const map = getMap();
  const center = userCoords || { lat: map.getCenter().lat, lon: map.getCenter().lng };
  const items = [];
  markerRegistry.forEach((m, id) => {
    const c = m._crossingData;
    if (!c) return;
    const dist = calculateDistanceKm(center.lat, center.lon, c.lat, c.lon);
    const pred = predictCrossingGateStatus(c.lat, c.lon, id);
    items.push({ id, name: c.name, status: pred.state, pred, lat: c.lat, lon: c.lon, dist });
  });
  return items.sort((a, b) => a.dist - b.dist);
}

function updateNearbyList() {
  const container = document.getElementById('nearby-crossings-list');
  const badge = document.getElementById('nearby-badge');
  if (!container || !badge) return;

  const all = getNearbyItems();
  const withinRadius = all.filter((i) => i.dist <= NEARBY_MAX_RADIUS_KM);
  const filtered = activeFilter === 'all' ? withinRadius : withinRadius.filter((i) => i.status === activeFilter);

  badge.textContent = `${withinRadius.length} within ${NEARBY_MAX_RADIUS_KM} km`;
  container.replaceChildren();

  if (all.length === 0) {
    container.appendChild(el('div', { class: 'empty-state', text: 'No crossings loaded yet. Click the map to add one.' }));
    return;
  }

  if (withinRadius.length === 0) {
    const closest = all[0];
    container.appendChild(
      el('div', { class: 'empty-state' }, [
        el('strong', { text: `No crossings within ${NEARBY_MAX_RADIUS_KM} km` }),
        el('span', { text: `Closest is ${closest.name} (${formatDistanceDisplay(closest.dist)}). Click map to add one here.` })
      ])
    );
    return;
  }

  if (filtered.length === 0) {
    container.appendChild(el('div', { class: 'empty-state', text: `No ${activeFilter.replace('_', ' ')} crossings nearby.` }));
    return;
  }

  for (const item of filtered) {
    container.appendChild(
      renderCrossingListItem(item, {
        isSelected: selectedCrossing?.id === item.id,
        onSelect: selectAndFocusCrossing
      })
    );
  }
}

function openMobileNearbyList() {
  const all = getNearbyItems().filter((i) => i.dist <= NEARBY_MAX_RADIUS_KM);
  const header = el('div', { class: 'detail-header', style: 'margin-bottom: 12px;' }, [
    el('div', { class: 'modal-head' }, [
      el('div', {}, [
        el('h2', { class: 'detail-title', text: 'Nearby crossings' }),
        el('span', { class: 'muted-xs mono', text: `${all.length} within ${NEARBY_MAX_RADIUS_KM} km` })
      ]),
      el('button', {
        type: 'button',
        class: 'btn btn--ghost btn--icon btn--xs',
        'aria-label': 'Close list',
        text: '✕',
        onClick: closeMobileSheet
      })
    ])
  ]);

  const list = el('div', { class: 'crossing-list', style: 'padding: 0;' });
  if (all.length === 0) {
    list.appendChild(el('div', { class: 'empty-state', text: `No crossings within ${NEARBY_MAX_RADIUS_KM} km. Tap the map to add one.` }));
  } else {
    for (const item of all) {
      list.appendChild(
        renderCrossingListItem(item, {
          isSelected: false,
          onSelect: (id) => {
            closeMobileSheet();
            selectAndFocusCrossing(id);
          }
        })
      );
    }
  }

  mobileContent.replaceChildren(header, list);
  openMobileSheet();
}

// ---------------------------------------------------------------------------
// Crossing Selection & Detail Rendering (Single Source of Truth)
// ---------------------------------------------------------------------------
async function renderDetailForCrossing(crossing, { openSheet = false, isAutoRefresh = false } = {}) {
  selectedCrossing = crossing;
  const pred = predictCrossingGateStatus(crossing.lat, crossing.lon, crossing.id);
  const userDistFormatted = userCoords
    ? formatDistanceDisplay(calculateDistanceKm(userCoords.lat, userCoords.lon, crossing.lat, crossing.lon))
    : 'No GPS';

  const bucket = getCurrentTimeBucket();
  const cachedVotes = getLocalVotes(crossing.id, bucket.key);
  const initialConsensus = cachedVotes.length > 0 ? processVotesConsensus(cachedVotes) : null;

  const savedLookup = lastLookupState.crossingId === crossing.id ? lastLookupState : null;

  const buildNode = (consensus) =>
    buildDetailViewElement({
      crossing,
      pred,
      userDistFormatted,
      consensus,
      savedLookupState: savedLookup,
      onVerifyClick: (cr, bk) => handleVerifyClick(cr, bk),
      onOverrideClick: (id, status) => handleManualOverride(id, status),
      onTrackTrain: async (q) => {
        const res = await trackLiveTrainStatus(q);
        lastLookupState = { crossingId: crossing.id, query: q, result: res };
        return res;
      },
      onOpenSettings: () => settingsModal.open()
    });

  // Don't clobber active typing inside a lookup input during 15s background refresh
  const activeTag = document.activeElement?.tagName;
  const typingInDetail =
    isAutoRefresh &&
    activeTag === 'INPUT' &&
    (document.getElementById('desktop-detail-content')?.contains(document.activeElement) ||
      mobileContent?.contains(document.activeElement));

  if (!typingInDetail) {
    document.getElementById('sidebar-list-view')?.classList.add('hidden');
    document.getElementById('sidebar-detail-view')?.classList.remove('hidden');
    document.getElementById('desktop-detail-content')?.replaceChildren(buildNode(initialConsensus));

    if (openSheet || (isMobileSheetOpen && !isDesktop())) {
      mobileContent.replaceChildren(buildNode(initialConsensus));
      if (openSheet && !isDesktop()) openMobileSheet();
    }
  }

  if (!isAutoRefresh) checkAndShowCrowdPopup(crossing);

  // Refresh votes from Supabase asynchronously if live
  const remoteVotes = await fetchVotesForBucket(crossing.id, bucket.key);
  if (selectedCrossing?.id === crossing.id && remoteVotes.length > 0 && !typingInDetail) {
    const freshConsensus = processVotesConsensus(remoteVotes);
    document.getElementById('desktop-detail-content')?.replaceChildren(buildNode(freshConsensus));
    if (isMobileSheetOpen && !isDesktop()) {
      mobileContent.replaceChildren(buildNode(freshConsensus));
    }
  }
}

function selectAndFocusCrossing(id) {
  const marker = markerRegistry.get(id);
  if (!marker?._crossingData) return;
  getMap().flyTo(marker.getLatLng(), 15, { duration: 0.7 });
  renderDetailForCrossing(marker._crossingData, { openSheet: true });
}

// ---------------------------------------------------------------------------
// Crowd Verification Logic (fixed stale profile overwrite & GPS accuracy)
// ---------------------------------------------------------------------------
function handleVerifyClick(crossing, bucket) {
  if (!userCoords) {
    showToast('Tap the location button first to enable GPS.', true);
    return;
  }
  const distKm = calculateDistanceKm(userCoords.lat, userCoords.lon, crossing.lat, crossing.lon);
  if (distKm > GEOFENCE_RADIUS_KM) {
    showToast(`You are ${formatDistanceDisplay(distKm)} away. Reporting requires being within 800 m.`, true);
    return;
  }
  currentPopupCrossing = crossing;
  showCrowdPopup(crossing, bucket);
}

function checkAndShowCrowdPopup(crossing) {
  if (!crossing || !userCoords) return;
  const distKm = calculateDistanceKm(userCoords.lat, userCoords.lon, crossing.lat, crossing.lon);
  if (distKm > GEOFENCE_RADIUS_KM) return;
  if (Date.now() - getLastPopupTime() < POPUP_COOLDOWN_MS) return;
  const bucket = getCurrentTimeBucket();
  if (hasVotedLocally(crossing.id, bucket.key)) return;
  currentPopupCrossing = crossing;
  showCrowdPopup(crossing, bucket);
}

async function showCrowdPopup(crossing, bucket = getCurrentTimeBucket()) {
  const popup = document.getElementById('crowd-verification-popup');
  if (!popup) return;
  const votes = await fetchVotesForBucket(crossing.id, bucket.key);
  const cons = processVotesConsensus(votes);

  document.getElementById('crowd-popup-title').textContent = `At ${crossing.name} right now?`;
  document.getElementById('crowd-popup-time-window').textContent = bucket.displayWindow;
  document.getElementById('crowd-popup-count-badge').textContent = `${cons.total} / 5–10`;
  const denom = Math.max(5, cons.total, 1);
  document.getElementById('crowd-popup-progress-open').style.width = `${(cons.openCount / denom) * 100}%`;
  document.getElementById('crowd-popup-progress-closed').style.width = `${(cons.closedCount / denom) * 100}%`;
  document.getElementById('crowd-popup-open-count').textContent = `${cons.openCount} open`;
  document.getElementById('crowd-popup-closed-count').textContent = `${cons.closedCount} closed`;
  document.getElementById('crowd-popup-status-note').textContent = cons.hasConsensus
    ? `Verified ${cons.verifiedState.toUpperCase()}`
    : `${Math.max(0, 5 - cons.rawTotal)} more needed`;

  popup.classList.remove('hidden');
}

function hideCrowdPopup() {
  setLastPopupTime(Date.now());
  document.getElementById('crowd-verification-popup')?.classList.add('hidden');
}

async function submitCrowdVote(crossingId, vote) {
  if (!userCoords) {
    showToast('Enable GPS location before submitting a gate report.', true);
    return;
  }
  if (userCoords.accuracy && userCoords.accuracy > MAX_GPS_ACCURACY_METERS) {
    showToast(`GPS accuracy is too low (±${Math.round(userCoords.accuracy)} m). Move outdoors for a clearer fix.`, true);
    return;
  }

  const crossing = markerRegistry.get(crossingId)?._crossingData || selectedCrossing;
  if (!crossing) return;

  const distKm = calculateDistanceKm(userCoords.lat, userCoords.lon, crossing.lat, crossing.lon);
  if (distKm > GEOFENCE_RADIUS_KM) {
    showToast(`Must be within 800 m of the gate (currently ${formatDistanceDisplay(distKm)}).`, true);
    return;
  }

  const profile = getScoutProfile();
  if (profile.cooldownUntil && Date.now() < profile.cooldownUntil) {
    const mins = Math.ceil((profile.cooldownUntil - Date.now()) / 60000);
    showToast(`Reporting paused for ${mins} min due to prior strikes.`, true);
    return;
  }

  const bucket = getCurrentTimeBucket();
  if (hasVotedLocally(crossingId, bucket.key)) {
    showToast(`You already reported for ${bucket.centerDisplay}.`, true);
    return;
  }

  const deviceId = getDeviceCrowdId();
  const cleanVote = vote === 'closed' ? 'closed' : 'open';
  const entry = {
    crossing_id: crossingId,
    vote: cleanVote,
    device_id: deviceId,
    time_bucket: bucket.key,
    latitude: userCoords.lat,
    longitude: userCoords.lon,
    reliability: profile.reliabilityScore ?? 1.0,
    created_at: new Date().toISOString()
  };

  // Deduplicated local save
  const existing = getLocalVotes(crossingId, bucket.key);
  const idx = existing.findIndex((x) => x?.device_id === deviceId);
  if (idx >= 0) existing[idx] = entry;
  else existing.push(entry);
  saveLocalVotes(crossingId, bucket.key, existing);
  markVotedLocally(crossingId, bucket.key, cleanVote);

  // Atomic XP + verification count increment (no stale overwrite)
  const { leveledUp } = awardScoutXP(10, (p) => {
    p.verificationsCount = (p.verificationsCount || 0) + 1;
  });

  await insertVote(entry);

  const votes = await fetchVotesForBucket(crossingId, bucket.key);
  const cons = processVotesConsensus(votes);

  if (cons.hasConsensus && cons.verifiedState) {
    if (cleanVote === cons.verifiedState) {
      const flag = `consensus_awarded_${crossingId}_${bucket.key}`;
      if (!hasFlag(flag)) {
        setFlag(flag);
        awardScoutXP(25, (p) => {
          p.correctReports = (p.correctReports || 0) + 1;
          p.reliabilityScore = Math.min(1.0, (p.reliabilityScore ?? 1.0) + 0.05);
        });
      }
      showToast(`Consensus confirmed: ${cons.verifiedState.toUpperCase()}. (+35 XP total)`);
    } else {
      const flag = `consensus_slashed_${crossingId}_${bucket.key}`;
      if (!hasFlag(flag)) {
        setFlag(flag);
        penalizeScout(50);
      }
      showToast(`Report contradicted consensus (${cons.verifiedState.toUpperCase()}). -50 XP.`, true);
    }
    await updateCrossing(crossingId, { status: cons.verifiedState });
  } else {
    showToast(`Report saved for ${bucket.centerDisplay}. (${cons.rawTotal}/5 reports, +10 XP)`);
  }

  if (leveledUp) showToast(`Rank up: ${leveledUp.badge} ${leveledUp.title}!`);

  hideCrowdPopup();
  intelModal.refresh();
  await reloadCrossings();
}

async function handleManualOverride(id, newStatus) {
  const remoteOk = await updateCrossing(id, { status: newStatus });

  // Also record in the current 3-min slot locally
  const bucket = getCurrentTimeBucket();
  const deviceId = getDeviceCrowdId();
  if (!hasVotedLocally(id, bucket.key)) {
    const existing = getLocalVotes(id, bucket.key);
    const idx = existing.findIndex((x) => x?.device_id === deviceId);
    const entry = {
      crossing_id: id,
      vote: newStatus,
      device_id: deviceId,
      time_bucket: bucket.key,
      created_at: new Date().toISOString()
    };
    if (idx >= 0) existing[idx] = entry;
    else existing.push(entry);
    saveLocalVotes(id, bucket.key, existing);
    markVotedLocally(id, bucket.key, newStatus);
    awardScoutXP(10, (p) => {
      p.verificationsCount = (p.verificationsCount || 0) + 1;
    });
  }

  const marker = markerRegistry.get(id);
  if (marker?._crossingData) {
    const pred = predictCrossingGateStatus(marker._crossingData.lat, marker._crossingData.lon, id);
    renderMarker({ ...marker._crossingData, status: newStatus }, { ...pred, state: newStatus }, (c) =>
      renderDetailForCrossing(c, { openSheet: true })
    );
    if (selectedCrossing?.id === id) {
      await renderDetailForCrossing(marker._crossingData, { openSheet: false });
    }
  }
  intelModal.refresh();
  showToast(remoteOk ? `Status updated to ${newStatus.toUpperCase()}.` : `Saved locally (${newStatus.toUpperCase()}) — database offline.`);
}

// ---------------------------------------------------------------------------
// Load & Refresh Crossings
// ---------------------------------------------------------------------------
async function reloadCrossings({ recenter = false } = {}) {
  const list = await fetchCrossings();
  clearMarkers();
  for (const c of list) {
    const pred = predictCrossingGateStatus(c.lat, c.lon, c.id);
    renderMarker(c, pred, (cr) => renderDetailForCrossing(cr, { openSheet: true }));
  }
  updateCounter();
  updateNearbyList();

  if (recenter && markerRegistry.size > 0) {
    const map = getMap();
    const ref = userCoords || { lat: map.getCenter().lat, lon: map.getCenter().lng };
    let nearest = null;
    let minD = Infinity;
    markerRegistry.forEach((m) => {
      const d = calculateDistanceKm(ref.lat, ref.lon, m._crossingData.lat, m._crossingData.lon);
      if (d < minD) {
        minD = d;
        nearest = m._crossingData;
      }
    });
    if (nearest && minD <= 35) {
      map.setView([nearest.lat, nearest.lon], 14);
    }
  }

  intelModal.refresh();
}

// ---------------------------------------------------------------------------
// Initialize Modals & Map
// ---------------------------------------------------------------------------
const termsModal = createTermsModal();

const crossingModal = createCrossingModal({
  onSave: async ({ name, status, lat, lon, existing }) => {
    if (existing) {
      await updateCrossing(existing.id, { name, status });
      const pred = predictCrossingGateStatus(existing.lat, existing.lon, existing.id);
      renderMarker({ ...existing, name, status }, pred, (c) => renderDetailForCrossing(c, { openSheet: true }));
      updateCounter();
      updateNearbyList();
      showToast(`Updated "${name}".`);
      renderDetailForCrossing({ ...existing, name, status });
      return;
    }
    const created = await createCrossing({ name, status, lat, lon });
    const pred = predictCrossingGateStatus(created.lat, created.lon, created.id);
    renderMarker(created, pred, (c) => renderDetailForCrossing(c, { openSheet: true }));
    updateCounter();
    updateNearbyList();
    showToast(created.source === 'db' ? `Saved "${name}".` : `Saved "${name}" locally (database offline).`);
    renderDetailForCrossing(created);
  }
});

const scanButtons = [
  document.getElementById('sidebar-scan-btn'),
  document.getElementById('mobile-scan-btn'),
  document.getElementById('scan-tracks-btn')
];

const triggerScan = () =>
  scanOsmCrossingsInView((lat, lon, osmName) => crossingModal.open(lat, lon, osmName), scanButtons);

const searchModal = createSearchModal({
  onSelectCrossing: (c) => selectAndFocusCrossing(c.id),
  onFlyToStation: (st) => {
    getMap().flyTo([st.lat, st.lon], 14, { duration: 0.9 });
    showToast(`Centered on ${st.name} (${st.code}).`);
  },
  onScan: triggerScan
});

const settingsModal = createSettingsModal({
  onSaved: () => applyMapProvider(),
  onOpenTerms: () => termsModal.open()
});

const intelModal = createIntelModal({
  getSelectedCrossing: () => selectedCrossing,
  getUserCoords: () => userCoords
});

// ---------------------------------------------------------------------------
// Add Crossing Mode (explicit + button -> open map -> ±10m rail validation)
// ---------------------------------------------------------------------------
const mapAppEl = document.querySelector('.map-app');
const addModeBanner = document.getElementById('add-mode-banner');
const addModeSub = document.getElementById('add-mode-sub');

async function refreshAddModeTracks() {
  if (!isAddingCrossing) return;
  lastRailLoadStatus = 'loading';
  if (addModeSub) addModeSub.textContent = 'Loading railway tracks in view…';
  const res = await loadRailLinesInView();
  if (!isAddingCrossing) return;

  if (res.ok && res.count > 0) {
    lastRailLoadStatus = 'ok';
    if (addModeSub) addModeSub.textContent = `${res.count} track segment${res.count === 1 ? '' : 's'} shown · ±${getRailSnapMaxMeters()} m required`;
  } else if (res.reason === 'zoom-out') {
    lastRailLoadStatus = 'zoom-out';
    if (addModeSub) addModeSub.textContent = 'Zoom in closer to load railway tracks';
  } else if (res.ok && res.count === 0) {
    lastRailLoadStatus = 'ok';
    if (addModeSub) addModeSub.textContent = 'No tracks mapped in this area — pan or zoom';
  } else if (res.reason !== 'aborted') {
    lastRailLoadStatus = 'network';
    if (addModeSub) addModeSub.textContent = 'Could not load tracks — retry or zoom in';
  }
}

function enterAddMode() {
  isAddingCrossing = true;
  closeMobileSheet();
  mapAppEl?.classList.add('is-adding');
  addModeBanner?.classList.remove('hidden');
  setAddCrossingMode(true);
  refreshAddModeTracks();
}

function exitAddMode() {
  isAddingCrossing = false;
  lastRailLoadStatus = 'idle';
  mapAppEl?.classList.remove('is-adding');
  addModeBanner?.classList.add('hidden');
  setAddCrossingMode(false);
}

function handleMapClick(lat, lon) {
  // Only allow adding when user explicitly pressed the + button
  if (!isAddingCrossing) return;

  if (lastRailLoadStatus === 'loading') {
    showToast('Still loading railway tracks — wait a moment.');
    return;
  }
  if (lastRailLoadStatus === 'zoom-out') {
    showToast('Zoom in closer so railway lines are clearly visible.', true);
    return;
  }

  const maxM = getRailSnapMaxMeters();
  const nearestRail = getNearestRailPoint(lat, lon);

  if (!nearestRail) {
    showToast(
      lastRailLoadStatus === 'network'
        ? 'Could not verify railway lines (Overpass unavailable). Please try again.'
        : 'No railway line found in this view. Pan over a track first.',
      true
    );
    return;
  }

  if (nearestRail.dist > maxM) {
    showRailSnapFeedback(lat, lon, false);
    showToast(`Tap closer to the railway line (${Math.round(nearestRail.dist)} m away, max ±${maxM} m).`, true);
    return;
  }

  showRailSnapFeedback(nearestRail.lat, nearestRail.lon, true);
  setTimeout(() => {
    exitAddMode();
    crossingModal.open(nearestRail.lat, nearestRail.lon);
  }, 160);
}

// Debounced moveend handler for light CPU usage during panning
let moveEndTimer = null;
function handleMoveEnd() {
  clearTimeout(moveEndTimer);
  moveEndTimer = setTimeout(() => {
    if (isAddingCrossing) {
      refreshAddModeTracks();
    } else {
      updateNearbyList();
    }
  }, 150);
}

// Init map
const map = initMap({
  onMapClick: handleMapClick,
  onMoveEnd: handleMoveEnd
});

applyTheme(getAppTheme());
onDbStatusChange(updateDbStatusUI);

// ---------------------------------------------------------------------------
// Wire Controls
// ---------------------------------------------------------------------------
document.getElementById('custom-zoom-in')?.addEventListener('click', () => map.zoomIn());
document.getElementById('custom-zoom-out')?.addEventListener('click', () => map.zoomOut());
document.getElementById('toggle-map-theme')?.addEventListener('click', () => {
  const next = getAppTheme() === 'dark' ? 'light' : 'dark';
  setAppTheme(next);
  applyTheme(next);
});

document.getElementById('add-crossing-btn')?.addEventListener('click', enterAddMode);
document.getElementById('add-mode-cancel-btn')?.addEventListener('click', exitAddMode);

document.getElementById('drawer-back-btn')?.addEventListener('click', showListView);
document.getElementById('drawer-close-btn')?.addEventListener('click', showListView);
document.getElementById('mobile-nearby-toggle-btn')?.addEventListener('click', openMobileNearbyList);
document.getElementById('sidebar-scan-btn')?.addEventListener('click', triggerScan);
document.getElementById('mobile-scan-btn')?.addEventListener('click', triggerScan);
mobileBackdrop?.addEventListener('click', closeMobileSheet);

document.querySelectorAll('.filter-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    activeFilter = chip.dataset.filter || 'all';
    document.querySelectorAll('.filter-chip').forEach((c) => c.classList.toggle('is-active', c === chip));
    updateNearbyList();
  });
});

document.getElementById('locate-btn')?.addEventListener('click', () => {
  if (!('geolocation' in navigator)) {
    showToast('Geolocation is not supported by this browser.', true);
    return;
  }
  showToast('Locating...');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude, accuracy } = pos.coords;
      // Preserve accuracy for on-site verification check
      userCoords = { lat: latitude, lon: longitude, accuracy };
      setUserLocationMarker(latitude, longitude);
      map.flyTo([latitude, longitude], 15, { duration: 1.0 });
      updateNearbyList();
      if (selectedCrossing) renderDetailForCrossing(selectedCrossing, { isAutoRefresh: false });
      showToast(`Location synced (±${Math.round(accuracy || 0)} m).`);
    },
    (err) => showToast(`Location error: ${err.message}`, true),
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
});

// Crowd popup buttons
document.getElementById('crowd-popup-close-btn')?.addEventListener('click', hideCrowdPopup);
document.getElementById('crowd-vote-open-btn')?.addEventListener('click', () => {
  if (currentPopupCrossing) submitCrowdVote(currentPopupCrossing.id, 'open');
});
document.getElementById('crowd-vote-closed-btn')?.addEventListener('click', () => {
  if (currentPopupCrossing) submitCrowdVote(currentPopupCrossing.id, 'closed');
});

// Non-blocking safety strip
const safetyBanner = document.getElementById('safety-banner');
if (safetyBanner && !isSafetyBannerDismissed()) safetyBanner.classList.remove('hidden');
document.getElementById('safety-dismiss')?.addEventListener('click', () => {
  dismissSafetyBanner();
  safetyBanner?.classList.add('hidden');
});
document.getElementById('safety-learn-more')?.addEventListener('click', () => termsModal.open());

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    searchModal.isOpen() ? searchModal.close() : searchModal.open();
  } else if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
    e.preventDefault();
    searchModal.open();
  } else if (e.key === 'Escape') {
    if (searchModal.isOpen()) searchModal.close();
    else if (settingsModal.isOpen()) settingsModal.close();
    else if (crossingModal.isOpen()) crossingModal.close();
    else if (intelModal.isOpen()) intelModal.close();
    else if (termsModal.isOpen()) termsModal.close();
    else if (isAddingCrossing) exitAddMode();
    else if (isMobileSheetOpen) closeMobileSheet();
  }
});

// Swipe-down gesture for mobile sheet (works from handle OR top of sheet when scrolled to top)
(function setupSheetSwipe() {
  const handle = document.getElementById('mobile-sheet-drag-handle');
  const body = document.getElementById('mobile-sheet-content');
  if (!mobileSheet) return;
  let startY = 0;
  let deltaY = 0;
  let dragging = false;
  let fromHandle = false;

  const onStart = (e) => {
    if (e.touches.length !== 1) return;
    fromHandle = handle ? handle.contains(e.target) : false;
    const scrollTop = body ? body.scrollTop : 0;
    if (!fromHandle && scrollTop > 2) return;
    startY = e.touches[0].clientY;
    deltaY = 0;
    dragging = true;
    mobileSheet.style.transition = 'none';
  };

  const onMove = (e) => {
    if (!dragging || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0) {
      deltaY = 0;
      mobileSheet.style.transform = '';
      return;
    }
    const scrollTop = body ? body.scrollTop : 0;
    if (!fromHandle && scrollTop > 2) {
      dragging = false;
      mobileSheet.style.transform = '';
      return;
    }
    if (e.cancelable) e.preventDefault();
    deltaY = dy;
    mobileSheet.style.transform = `translate3d(0, ${deltaY}px, 0)`;
  };

  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    mobileSheet.style.transition = '';
    if (deltaY > 80) closeMobileSheet();
    else mobileSheet.style.transform = '';
  };

  mobileSheet.addEventListener('touchstart', onStart, { passive: true });
  mobileSheet.addEventListener('touchmove', onMove, { passive: false });
  mobileSheet.addEventListener('touchend', onEnd, { passive: true });
  mobileSheet.addEventListener('touchcancel', onEnd, { passive: true });
})();

// PWA Install & Service Worker
let deferredPrompt = null;
const installHeaderBtn = document.getElementById('install-app-btn');
const installSettingsBtn = document.getElementById('settings-install-app-btn');

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installHeaderBtn?.classList.remove('hidden');
});

async function handleInstall() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installHeaderBtn?.classList.add('hidden');
  } else if (window.matchMedia('(display-mode: standalone)').matches) {
    showToast('Hate Fatak is already installed.');
  } else {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    showToast(
      isIOS
        ? 'On iPhone: tap Share → "Add to Home Screen" to install.'
        : 'Open browser menu (⋮) → "Install app" or "Add to Home screen".'
    );
  }
}

installHeaderBtn?.addEventListener('click', handleInstall);
installSettingsBtn?.addEventListener('click', handleInstall);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// Auto-refresh predictions every 15s (pauses in background tabs to save battery/CPU)
setInterval(() => {
  if (document.hidden) return;
  markerRegistry.forEach((m) => {
    const c = m._crossingData;
    if (!c) return;
    const pred = predictCrossingGateStatus(c.lat, c.lon, c.id);
    renderMarker(c, pred, (cr) => renderDetailForCrossing(cr, { openSheet: true }));
  });
  updateCounter();
  if (!isAddingCrossing) updateNearbyList();
  if (selectedCrossing && !isAddingCrossing) {
    renderDetailForCrossing(selectedCrossing, { openSheet: false, isAutoRefresh: true });
  }
}, 15000);

// Initial load
intelModal.refresh();
reloadCrossings({ recenter: true });
