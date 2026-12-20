import { FALLBACK_CROSSINGS } from './config.js';
import { getLocalCrossings, getLocalVotes, saveLocalCrossings, saveLocalVotes } from './storage.js';
import { isValidCoord, parseLocation, sanitizeStatus } from './utils.js';

const envUrl = import.meta.env?.VITE_SUPABASE_URL || '';
const envKey = import.meta.env?.VITE_SUPABASE_ANON_KEY || '';

function isSafeSupabaseUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.endsWith('.supabase.co');
  } catch {
    return false;
  }
}

export const supabaseClient =
  isSafeSupabaseUrl(envUrl) && envKey && typeof window !== 'undefined' && window.supabase
    ? window.supabase.createClient(envUrl, envKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      })
    : null;

// Status: 'live' | 'offline' | 'unconfigured'
let dbStatus = supabaseClient ? 'offline' : 'unconfigured';
const statusListeners = new Set();

export function getDbStatus() {
  return dbStatus;
}

export function onDbStatusChange(fn) {
  statusListeners.add(fn);
  fn(dbStatus);
  return () => statusListeners.delete(fn);
}

function setDbStatus(next) {
  if (next === dbStatus) return;
  dbStatus = next;
  for (const fn of statusListeners) fn(next);
}

function isRealCrossing(c) {
  if (!c || !isValidCoord(c.lat, c.lon)) return false;
  return !(c.name || '').toLowerCase().includes('test');
}

export async function fetchCrossings() {
  if (!supabaseClient) {
    setDbStatus('unconfigured');
    return getLocalCrossings(FALLBACK_CROSSINGS).filter(isRealCrossing);
  }

  // Try RPC first
  try {
    const { data, error } = await supabaseClient.rpc('get_crossings');
    if (!error && Array.isArray(data)) {
      setDbStatus('live');
      const mapped = data
        .map((g) => ({
          id: g.id,
          name: String(g.name || '').trim() || `Crossing #${g.id}`,
          status: sanitizeStatus(g.status),
          lat: Number(g.latitude),
          lon: Number(g.longitude)
        }))
        .filter(isRealCrossing);
      if (mapped.length > 0) saveLocalCrossings(mapped);
      return mapped;
    }
  } catch {
    // Fall through to direct table select
  }

  // Fallback to table select
  try {
    const { data, error } = await supabaseClient.from('level_crossings').select('id, name, status, location');
    if (!error && Array.isArray(data)) {
      setDbStatus('live');
      const mapped = data
        .map((g) => {
          const coords = parseLocation(g.location);
          if (!coords) return null;
          return {
            id: g.id,
            name: String(g.name || '').trim() || `Crossing #${g.id}`,
            status: sanitizeStatus(g.status),
            lat: coords.lat,
            lon: coords.lon
          };
        })
        .filter(isRealCrossing);
      if (mapped.length > 0) saveLocalCrossings(mapped);
      return mapped;
    }
  } catch {
    // Database unreachable (e.g. paused/DNS failure)
  }

  setDbStatus('offline');
  return getLocalCrossings(FALLBACK_CROSSINGS).filter(isRealCrossing);
}

export async function createCrossing({ name, status, lat, lon }) {
  const cleanName = String(name || '').trim().slice(0, 120);
  const cleanStatus = sanitizeStatus(status);
  if (cleanName.length < 2 || !isValidCoord(lat, lon)) {
    throw new Error('Please provide a valid crossing name and location.');
  }

  if (supabaseClient && dbStatus !== 'unconfigured') {
    try {
      const { data: rpcData, error: rpcErr } = await supabaseClient.rpc('submit_fatak', {
        p_name: cleanName,
        p_status: cleanStatus,
        p_lat: lat,
        p_lon: lon
      });
      if (!rpcErr && rpcData && rpcData.id) {
        setDbStatus('live');
        return { id: rpcData.id, name: cleanName, status: cleanStatus, lat, lon, source: 'db' };
      }

      const { data, error } = await supabaseClient
        .from('level_crossings')
        .insert([{ name: cleanName, status: cleanStatus, location: `POINT(${lon} ${lat})` }])
        .select('id')
        .single();
      if (!error && data?.id) {
        setDbStatus('live');
        return { id: data.id, name: cleanName, status: cleanStatus, lat, lon, source: 'db' };
      }
    } catch {
      setDbStatus('offline');
    }
  }

  // Local fallback so app remains usable while Supabase is down
  const localId = Date.now();
  const entry = { id: localId, name: cleanName, status: cleanStatus, lat, lon };
  const list = getLocalCrossings(FALLBACK_CROSSINGS);
  list.push(entry);
  saveLocalCrossings(list);
  return { ...entry, source: 'local' };
}

export async function updateCrossing(id, { status, name = null }) {
  const cleanStatus = sanitizeStatus(status);
  const cleanName = name !== null ? String(name).trim().slice(0, 120) : null;

  let persistedRemote = false;
  if (supabaseClient && dbStatus !== 'unconfigured') {
    try {
      const params = { p_id: id, p_status: cleanStatus };
      if (cleanName) params.p_name = cleanName;
      const { error } = await supabaseClient.rpc('update_fatak_status', params);
      if (!error) {
        persistedRemote = true;
        setDbStatus('live');
      }
    } catch {
      setDbStatus('offline');
    }
  }

  // Keep local cache in sync
  const list = getLocalCrossings(FALLBACK_CROSSINGS);
  const item = list.find((x) => x.id === id);
  if (item) {
    item.status = cleanStatus;
    if (cleanName) item.name = cleanName;
    saveLocalCrossings(list);
  }
  return persistedRemote;
}

export async function fetchVotesForBucket(crossingId, bucketKey) {
  if (supabaseClient && dbStatus === 'live') {
    try {
      const { data, error } = await supabaseClient
        .from('crossing_votes')
        .select('vote, device_id, created_at')
        .eq('crossing_id', crossingId)
        .eq('time_bucket', bucketKey);

      if (!error && Array.isArray(data)) {
        saveLocalVotes(crossingId, bucketKey, data);
        return data;
      }
    } catch {
      // Fall back to local cache
    }
  }
  return getLocalVotes(crossingId, bucketKey);
}

export async function insertVote(voteEntry) {
  if (!supabaseClient || dbStatus !== 'live') return false;
  try {
    const { error } = await supabaseClient.from('crossing_votes').insert([voteEntry]);
    return !error;
  } catch {
    return false;
  }
}
