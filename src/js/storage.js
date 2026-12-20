import { RAPIDAPI_DAILY_CAP, SCOUT_LEVELS } from './config.js';

function safeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Storage quota full or unavailable
  }
}

function safeGetJson(key, fallback) {
  const raw = safeGet(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function getDeviceCrowdId() {
  let id = safeGet('crowd_device_uuid');
  if (!id || id.length < 8) {
    const bytes = new Uint8Array(12);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
      id = 'dev_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    } else {
      id = 'dev_' + Math.random().toString(36).slice(2, 12) + '_' + Date.now().toString(36);
    }
    safeSet('crowd_device_uuid', id);
  }
  return id;
}

export function getLevelForXp(xp) {
  let current = SCOUT_LEVELS[0];
  for (const lvl of SCOUT_LEVELS) {
    if (xp >= lvl.minXp) current = lvl;
  }
  return current;
}

export function getScoutProfile() {
  let profile = safeGetJson('hf_scout_profile', null);
  if (!profile || typeof profile !== 'object') {
    profile = {
      alias: 'Scout #' + Math.floor(10 + Math.random() * 89),
      xp: 20,
      verificationsCount: 0,
      correctReports: 0,
      falseReports: 0,
      reliabilityScore: 1.0,
      streakDays: 1,
      lastActiveDay: new Date().toISOString().split('T')[0],
      strikeCount: 0,
      cooldownUntil: 0
    };
    safeSet('hf_scout_profile', JSON.stringify(profile));
  }
  return profile;
}

export function saveScoutProfile(profile) {
  safeSet('hf_scout_profile', JSON.stringify(profile));
}

// Atomic updater — fixes the stale-object overwrite bug where awardScoutXP/penalizeScout
// had their writes clobbered by a caller saving an outdated copy of profile.
export function updateScoutProfile(mutator) {
  const profile = getScoutProfile();
  mutator(profile);
  saveScoutProfile(profile);
  return profile;
}

export function awardScoutXP(amount, mutator = null) {
  let leveledUp = null;
  const profile = updateScoutProfile((p) => {
    const oldLevel = getLevelForXp(p.xp);
    p.xp = Math.max(0, (p.xp || 0) + amount);
    const newLevel = getLevelForXp(p.xp);
    if (newLevel.title !== oldLevel.title && p.xp > oldLevel.minXp) {
      leveledUp = newLevel;
    }

    const today = new Date().toISOString().split('T')[0];
    if (p.lastActiveDay !== today) {
      const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
      p.streakDays = p.lastActiveDay === yesterday ? (p.streakDays || 1) + 1 : 1;
      p.lastActiveDay = today;
    }

    if (typeof mutator === 'function') mutator(p);
  });
  return { profile, leveledUp };
}

export function penalizeScout(amount) {
  return updateScoutProfile((p) => {
    p.xp = Math.max(0, (p.xp || 0) - amount);
    p.falseReports = (p.falseReports || 0) + 1;
    p.strikeCount = (p.strikeCount || 0) + 1;
    p.reliabilityScore = Math.max(0.0, (p.reliabilityScore ?? 1.0) - 0.25);

    if (p.strikeCount === 2) {
      p.cooldownUntil = Date.now() + 60 * 60 * 1000;
    } else if (p.strikeCount >= 3) {
      p.cooldownUntil = Date.now() + 24 * 60 * 60 * 1000;
    }
  });
}

// Local crossings cache
export function getLocalCrossings(fallback) {
  return safeGetJson('local_saved_crossings', fallback);
}

export function saveLocalCrossings(list) {
  safeSet('local_saved_crossings', JSON.stringify(list));
}

// Local votes cache
export function getLocalVotes(crossingId, bucketKey) {
  const arr = safeGetJson(`crowd_votes_${crossingId}_${bucketKey}`, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveLocalVotes(crossingId, bucketKey, votes) {
  safeSet(`crowd_votes_${crossingId}_${bucketKey}`, JSON.stringify(votes));
}

export function hasVotedLocally(crossingId, bucketKey) {
  return Boolean(safeGet(`user_voted_${crossingId}_${bucketKey}`));
}

export function markVotedLocally(crossingId, bucketKey, vote) {
  safeSet(`user_voted_${crossingId}_${bucketKey}`, vote);
}

export function hasFlag(key) {
  return safeGet(key) === 'true';
}

export function setFlag(key, value = 'true') {
  safeSet(key, value);
}

export function getLastPopupTime() {
  return parseInt(safeGet('crowd_popup_last_prompt_time') || '0', 10) || 0;
}

export function setLastPopupTime(ts = Date.now()) {
  safeSet('crowd_popup_last_prompt_time', String(ts));
}

// Theme (fresh warm light default, dark option)
export function getAppTheme() {
  const saved = safeGet('app_theme');
  if (saved === 'dark') return 'dark';
  return 'light';
}

export function setAppTheme(theme) {
  const clean = theme === 'light' ? 'light' : 'dark';
  safeSet('app_theme', clean);
  safeSet('map_dark_mode', String(clean === 'dark'));
}

// Safety banner acknowledgment
export function isSafetyBannerDismissed() {
  return safeGet('hf_safety_dismissed') === 'true';
}

export function dismissSafetyBanner() {
  safeSet('hf_safety_dismissed', 'true');
}

// BYOK Settings
export function getByokSettings() {
  return {
    mapProvider: safeGet('byok_map_provider') || 'osm',
    trainProvider: safeGet('byok_train_provider') || 'community',
    googleMapsKey: safeGet('google_maps_key') || '',
    mapplsKey: safeGet('mappls_key') || '',
    rapidApiKey: safeGet('rapidapi_rail_key') || ''
  };
}

export function saveByokSettings({ mapProvider, trainProvider, googleMapsKey, mapplsKey, rapidApiKey }) {
  safeSet('byok_map_provider', mapProvider || 'osm');
  safeSet('byok_train_provider', trainProvider || 'community');
  safeSet('google_maps_key', (googleMapsKey || '').trim());
  safeSet('mappls_key', (mapplsKey || '').trim());
  safeSet('rapidapi_rail_key', (rapidApiKey || '').trim());
}

// Daily RapidAPI usage tracking
export function getDailyRapidApiUsage() {
  const today = new Date().toISOString().split('T')[0];
  const storedDate = safeGet('rapidapi_usage_date');
  let count = parseInt(safeGet('rapidapi_usage_count') || '0', 10) || 0;
  if (storedDate !== today) {
    count = 0;
    safeSet('rapidapi_usage_date', today);
    safeSet('rapidapi_usage_count', '0');
  }
  return { count, max: RAPIDAPI_DAILY_CAP };
}

export function incrementRapidApiUsage() {
  const today = new Date().toISOString().split('T')[0];
  const { count } = getDailyRapidApiUsage();
  safeSet('rapidapi_usage_date', today);
  safeSet('rapidapi_usage_count', String(count + 1));
}

export function getAllLocalVoteEntriesForCrossingIds(crossingIds) {
  const result = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('crowd_votes_')) continue;
      const parts = k.split('_');
      const cId = Number(parts[2]);
      if (!crossingIds.has(cId)) continue;
      const arr = safeGetJson(k, []);
      if (Array.isArray(arr)) result.push(...arr);
    }
  } catch {
    // ignore storage access issues
  }
  return result;
}
