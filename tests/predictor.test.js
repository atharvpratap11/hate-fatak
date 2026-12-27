import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

// Provide a minimal in-memory localStorage mock for Node unit tests
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
  key: (i) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  }
};

const { getLiveCorridorTrains, predictCrossingGateStatus, processVotesConsensus } = await import(
  '../src/js/predictor.js'
);
const { getCurrentTimeBucket } = await import('../src/js/utils.js');
const { saveLocalVotes } = await import('../src/js/storage.js');

describe('predictor', () => {
  beforeEach(() => {
    store.clear();
  });

  it('returns corridor trains sorted by ETA', () => {
    const trains = getLiveCorridorTrains('FTP');
    assert.equal(trains.length, 8);
    for (let i = 1; i < trains.length; i++) {
      assert.ok(trains[i].etaMinutes >= trains[i - 1].etaMinutes);
    }
    assert.ok(trains.every((t) => typeof t.num === 'string' && typeof t.scheduled === 'string'));
  });

  it('requires 5 unique devices for consensus and deduplicates repeats', () => {
    const votes = [
      { vote: 'closed', device_id: 'device_0001' },
      { vote: 'closed', device_id: 'device_0001' }, // duplicate
      { vote: 'closed', device_id: 'device_0002' },
      { vote: 'open', device_id: 'device_0003' },
      { vote: 'closed', device_id: 'bad' } // too short, ignored
    ];
    const partial = processVotesConsensus(votes);
    assert.equal(partial.hasConsensus, false);
    assert.equal(partial.uniqueDevicesCount, 3);
    assert.equal(partial.closedCount, 2);
    assert.equal(partial.openCount, 1);

    votes.push(
      { vote: 'closed', device_id: 'device_0004' },
      { vote: 'open', device_id: 'device_0005' }
    );
    const verified = processVotesConsensus(votes);
    assert.equal(verified.hasConsensus, true);
    assert.equal(verified.verifiedState, 'closed');
    assert.equal(verified.uniqueDevicesCount, 5);
  });

  it('returns a valid gate prediction structure', () => {
    const pred = predictCrossingGateStatus(25.9185, 80.8032, 999);
    assert.ok(['open', 'closing_soon', 'closed'].includes(pred.state));
    assert.equal(pred.station.code, 'FTP');
    assert.ok(Array.isArray(pred.nextClosures));
    assert.ok(pred.nextClosures.length <= 3);
    assert.ok(Array.isArray(pred.corridorTrains));
  });

  it('lets verified crowd consensus override the timetable estimate', () => {
    const bucket = getCurrentTimeBucket();
    saveLocalVotes(42, bucket.key, [
      { vote: 'closed', device_id: 'scout_0001' },
      { vote: 'closed', device_id: 'scout_0002' },
      { vote: 'closed', device_id: 'scout_0003' },
      { vote: 'closed', device_id: 'scout_0004' },
      { vote: 'open', device_id: 'scout_0005' }
    ]);

    const pred = predictCrossingGateStatus(25.9185, 80.8032, 42);
    assert.equal(pred.state, 'closed');
    assert.match(pred.source, /Verified \(5 reports\)/);
  });
});
