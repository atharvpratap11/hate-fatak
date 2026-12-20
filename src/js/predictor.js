import { CORRIDOR_TRAIN_CATALOG } from './config.js';
import {
  getByokSettings,
  getDailyRapidApiUsage,
  getDeviceCrowdId,
  getLocalVotes,
  getScoutProfile,
  incrementRapidApiUsage
} from './storage.js';
import { getCurrentTimeBucket, getNearestStation, sanitizeTrainNumber, showToast } from './utils.js';

export function getLiveCorridorTrains(stationCode) {
  const now = new Date();
  const currentMinute = now.getHours() * 60 + now.getMinutes();

  const sCode = String(stationCode || 'FTP').toUpperCase();
  let stationSeed = 0;
  for (let i = 0; i < sCode.length; i++) stationSeed += sCode.charCodeAt(i);

  const trains = [];
  const baseInterval = 18;

  for (let i = -1; i <= 6; i++) {
    const trainIdx = Math.abs(
      (Math.floor(currentMinute / baseInterval) + i + stationSeed) % CORRIDOR_TRAIN_CATALOG.length
    );
    const catalogTrain = CORRIDOR_TRAIN_CATALOG[trainIdx];
    const baseOffset = currentMinute % baseInterval;
    const etaMinutes = i * baseInterval - baseOffset + (stationSeed % 4);
    const scheduledTime = new Date(now.getTime() + etaMinutes * 60000);
    const hh = String(scheduledTime.getHours()).padStart(2, '0');
    const mm = String(scheduledTime.getMinutes()).padStart(2, '0');
    const hasHaltAtStation = Array.isArray(catalogTrain.stops) ? catalogTrain.stops.includes(sCode) : true;

    trains.push({
      ...catalogTrain,
      etaMinutes: etaMinutes + catalogTrain.delay,
      scheduled: `${hh}:${mm}`,
      status: catalogTrain.delay > 0 ? `+${catalogTrain.delay}m late` : 'On time',
      hasHaltAtStation
    });
  }

  return trains.sort((a, b) => a.etaMinutes - b.etaMinutes);
}

export function processVotesConsensus(votesList) {
  let openCount = 0;
  let closedCount = 0;
  const devicesSeen = new Set();
  const currentDevId = getDeviceCrowdId();
  const myProfile = getScoutProfile();

  for (const v of Array.isArray(votesList) ? votesList : []) {
    if (!v || !v.vote) continue;
    if (!v.device_id || typeof v.device_id !== 'string' || v.device_id.trim().length < 5) continue;
    const dev = v.device_id.trim();

    if (dev === currentDevId && (myProfile.strikeCount >= 3 || myProfile.reliabilityScore < 0.25)) {
      continue;
    }

    if (devicesSeen.has(dev)) continue;
    devicesSeen.add(dev);

    const vote = String(v.vote).toLowerCase();
    if (vote === 'open') openCount++;
    if (vote === 'closed') closedCount++;
  }

  const rawTotal = devicesSeen.size;
  const minApprovals = 5;
  const maxApprovals = 10;
  const total = Math.min(rawTotal, maxApprovals);

  let verifiedState = null;
  let hasConsensus = false;

  if (rawTotal >= minApprovals) {
    hasConsensus = true;
    verifiedState = openCount > closedCount ? 'open' : 'closed';
  }

  return {
    total,
    rawTotal,
    openCount,
    closedCount,
    minApprovals,
    maxApprovals,
    hasConsensus,
    verifiedState,
    uniqueDevicesCount: devicesSeen.size
  };
}

export function predictCrossingGateStatus(crossingLat, crossingLon, crossingId = null) {
  const station = getNearestStation(crossingLat, crossingLon);
  const distKm = station.distRaw || 1.0;
  const transitTimeMin = Math.max(0.2, distKm / 1.25);
  const corridorTrains = getLiveCorridorTrains(station.code);

  let state = 'open';
  let activeTrain = null;
  let timeRemainingMin = 18;
  let reason = 'No approaching train in block section.';
  let source = 'Timetable estimate';
  const nextClosures = [];

  for (const train of corridorTrains) {
    const isUp = train.dir.toLowerCase().includes('up');
    const crossingPassageMin = train.etaMinutes - (isUp ? transitTimeMin : -transitTimeMin);
    const gateCloseStartMin = crossingPassageMin - 8;
    const gateReopenMin = crossingPassageMin + 2;

    if (gateReopenMin > 0 && nextClosures.length < 3) {
      const nowMs = Date.now();
      const closeTime = new Date(nowMs + Math.max(0, gateCloseStartMin) * 60000);
      const reopenTime = new Date(nowMs + gateReopenMin * 60000);
      const fmt = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

      nextClosures.push({
        trainName: `${train.num} ${train.name}`,
        platform: train.platform,
        closeWindow: `${fmt(closeTime)}–${fmt(reopenTime)}`,
        startsInMin: Math.max(0, Math.round(gateCloseStartMin)),
        durationMin: Math.max(1, Math.round(gateReopenMin - Math.max(0, gateCloseStartMin)))
      });
    }

    if (gateCloseStartMin <= 0 && gateReopenMin >= 0) {
      state = 'closed';
      activeTrain = train;
      timeRemainingMin = Math.max(1, Math.round(gateReopenMin));
      reason = `${train.num} ${train.name} passing section`;
      break;
    }

    if (gateCloseStartMin > 0 && gateCloseStartMin <= 6) {
      state = 'closing_soon';
      activeTrain = train;
      timeRemainingMin = Math.max(1, Math.round(gateCloseStartMin));
      reason = `${train.num} ${train.name} approaching`;
      break;
    }

    if (gateCloseStartMin > 6 && !activeTrain) {
      activeTrain = train;
      timeRemainingMin = Math.round(gateCloseStartMin);
      reason = `Next train: ${train.num} ${train.name}`;
    }
  }

  // Override with crowd consensus if 5+ independent devices agreed in this 3-min slot
  let crowdConsensus = null;
  const bucket = getCurrentTimeBucket();
  if (crossingId !== null && crossingId !== undefined) {
    const cached = getLocalVotes(crossingId, bucket.key);
    if (cached.length > 0) crowdConsensus = processVotesConsensus(cached);
  }

  if (crowdConsensus?.hasConsensus && crowdConsensus.verifiedState) {
    state = crowdConsensus.verifiedState;
    source = `Verified (${crowdConsensus.uniqueDevicesCount} reports)`;
    const count = state === 'open' ? crowdConsensus.openCount : crowdConsensus.closedCount;
    reason = `${count} on-site reports confirmed gate is ${state.toUpperCase()} (${bucket.displayWindow}).`;
    timeRemainingMin = state === 'closed' ? 6 : 20;
  }

  return {
    state,
    source,
    activeTrain: activeTrain || corridorTrains[0],
    timeRemainingMin,
    reason,
    station,
    transitTimeMin: transitTimeMin.toFixed(1),
    nextClosures,
    crowdConsensus,
    corridorTrains
  };
}

export async function trackLiveTrainStatus(rawInput) {
  const cleanNum = sanitizeTrainNumber(rawInput);
  if (cleanNum.length < 4) return null;

  const { rapidApiKey, trainProvider } = getByokSettings();

  if (trainProvider === 'rapidapi' && rapidApiKey) {
    const usage = getDailyRapidApiUsage();
    if (usage.count >= usage.max) {
      showToast(`Daily RapidAPI limit reached (${usage.max}/day). Using timetable fallback.`);
    } else {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(
          `https://irctc1.p.rapidapi.com/api/v1/liveTrainStatus?trainNo=${encodeURIComponent(cleanNum)}&startDay=1`,
          {
            signal: controller.signal,
            headers: {
              'x-rapidapi-key': rapidApiKey,
              'x-rapidapi-host': 'irctc1.p.rapidapi.com'
            }
          }
        );
        if (res.ok) {
          const json = await res.json();
          if (json?.data) {
            incrementRapidApiUsage();
            const current = getDailyRapidApiUsage();
            return {
              trainName: String(json.data.train_name || `Train ${cleanNum}`),
              currentStation: String(json.data.current_station_name || 'In transit'),
              delay: json.data.delay ? `+${Number(json.data.delay) || 0}m` : 'On time',
              status: String(json.data.status_as_of || 'Live status reported'),
              source: `RapidAPI (${current.count}/${current.max} today)`
            };
          }
        }
      } catch {
        // Fall through to local catalog
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  const catalogMatch = CORRIDOR_TRAIN_CATALOG.find((t) => t.num === cleanNum);
  if (catalogMatch) {
    return {
      trainName: `${catalogMatch.num} ${catalogMatch.name}`,
      currentStation: `Between ${catalogMatch.lastStop} and ${catalogMatch.nextStop}`,
      delay: catalogMatch.delay > 0 ? `+${catalogMatch.delay}m late` : 'On time',
      status: `${catalogMatch.origin} → ${catalogMatch.destination}`,
      source: 'Corridor timetable (no live GPS)'
    };
  }

  return {
    trainName: `Train #${cleanNum}`,
    currentStation: 'Not in local corridor catalog',
    delay: 'Unknown',
    status: 'Add a RapidAPI key in Settings for live nationwide lookup.',
    source: 'Offline catalog'
  };
}
