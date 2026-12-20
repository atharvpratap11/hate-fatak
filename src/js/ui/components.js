import { getCurrentTimeBucket, formatDistanceDisplay, el } from '../utils.js';

export function statusLabel(state) {
  if (state === 'closed') return 'CLOSED';
  if (state === 'closing_soon') return 'CLOSING';
  return 'OPEN';
}

export function statusTagClass(state) {
  if (state === 'closed') return 'tag tag--closed';
  if (state === 'closing_soon') return 'tag tag--closing_soon';
  return 'tag tag--open';
}

export function renderCrossingListItem(item, { isSelected = false, onSelect }) {
  return el(
    'button',
    {
      type: 'button',
      role: 'listitem',
      class: `crossing-row${isSelected ? ' is-selected' : ''}`,
      onClick: () => onSelect(item.id)
    },
    [
      el('div', { class: 'crossing-row-main' }, [
        el('div', { class: 'crossing-row-name', text: item.name }),
        el('div', { class: 'crossing-row-meta mono' }, [
          el('span', { text: formatDistanceDisplay(item.dist) }),
          el('span', { 'aria-hidden': 'true', text: '·' }),
          el('span', { text: `${item.lat.toFixed(4)}, ${item.lon.toFixed(4)}` })
        ])
      ]),
      el('div', { class: 'crossing-row-status' }, [
        el('span', { class: statusTagClass(item.status), text: statusLabel(item.status) }),
        el('span', { class: 'mono muted-xs', text: `~${item.pred.timeRemainingMin}m` })
      ])
    ]
  );
}

export function buildDetailViewElement({
  crossing,
  pred,
  userDistFormatted,
  consensus,
  onVerifyClick,
  onOverrideClick,
  onTrackTrain,
  onOpenSettings,
  savedLookupState = null
}) {
  const bucket = getCurrentTimeBucket();
  const isClosed = pred.state === 'closed';
  const timerLabel = isClosed ? 'Re-opens in' : pred.state === 'closing_soon' ? 'Closes in' : 'Clear for';

  // Train lookup controls
  const lookupInput = el('input', {
    type: 'text',
    inputmode: 'numeric',
    maxlength: '5',
    placeholder: 'Train no. (e.g. 12417)',
    class: 'input mono',
    'aria-label': 'Train number',
    value: savedLookupState?.query || ''
  });
  const lookupBtn = el('button', { type: 'submit', class: 'btn btn--secondary', text: 'Lookup' });
  const lookupResult = el('div', { class: savedLookupState?.result ? 'lookup-result' : 'lookup-result hidden' });

  const renderLookupResult = (info) => {
    lookupResult.replaceChildren();
    if (!info) {
      lookupResult.classList.remove('hidden');
      lookupResult.appendChild(el('span', { class: 'muted-xs', text: 'Enter a valid 4–5 digit train number.' }));
      return;
    }
    lookupResult.classList.remove('hidden');
    lookupResult.append(
      el('strong', { text: info.trainName }),
      el('div', { class: 'muted-xs', text: `${info.currentStation} · ${info.delay}` }),
      el('div', { class: 'muted-xs', text: info.status }),
      el('div', { class: 'mono muted-xs', text: info.source })
    );
  };
  if (savedLookupState?.result) renderLookupResult(savedLookupState.result);

  const lookupForm = el(
    'form',
    {
      class: 'lookup-row',
      onSubmit: async (e) => {
        e.preventDefault();
        const q = lookupInput.value.trim();
        lookupBtn.disabled = true;
        lookupBtn.textContent = '...';
        const info = await onTrackTrain(q);
        lookupBtn.disabled = false;
        lookupBtn.textContent = 'Lookup';
        renderLookupResult(info);
      }
    },
    [lookupInput, lookupBtn]
  );

  // Upcoming closures list
  const closuresBox =
    pred.nextClosures.length === 0
      ? el('div', { class: 'muted-xs', text: 'No scheduled closures in the next hour.' })
      : el(
          'div',
          { class: 'data-rows' },
          pred.nextClosures.map((c) =>
            el('div', { class: 'data-row' }, [
              el('div', { class: 'data-row-main' }, [
                el('div', { class: 'data-row-title', text: c.trainName }),
                el('div', { class: 'data-row-sub mono', text: `${c.platform} · in ~${c.startsInMin}m` })
              ]),
              el('div', { class: 'data-row-right mono' }, [
                el('div', { text: c.closeWindow }),
                el('div', { class: 'data-row-sub', text: `~${c.durationMin}m` })
              ])
            ])
          )
        );

  // Station arrivals list (compact scannable rows instead of bloated horizontal cards)
  const arrivalsBox = el(
    'div',
    { class: 'data-rows' },
    pred.corridorTrains.slice(0, 5).map((t) =>
      el('div', { class: 'data-row' }, [
        el('div', { class: 'data-row-main' }, [
          el('div', { class: 'data-row-title', text: `${t.num} ${t.name}` }),
          el('div', {
            class: 'data-row-sub',
            text: `${t.platform} · ${t.hasHaltAtStation ? 'Halts' : 'Through'} · ${t.origin} → ${t.destination}`
          })
        ]),
        el('div', { class: 'data-row-right mono' }, [
          el('div', { text: t.scheduled }),
          el('div', {
            class: 'data-row-sub',
            text: t.status
          })
        ])
      ])
    )
  );

  // Consensus block
  const consData = consensus || { total: 0, rawTotal: 0, openCount: 0, closedCount: 0, hasConsensus: false };
  const denom = Math.max(5, consData.total, 1);
  const consText = consData.hasConsensus
    ? `Verified ${consData.verifiedState.toUpperCase()}`
    : consData.rawTotal > 0
      ? `${consData.rawTotal} of 5 reports`
      : 'No reports in this slot';

  return el('div', { class: 'detail-stack' }, [
    // Header
    el('div', { class: 'detail-header' }, [
      el('h2', { class: 'detail-title', text: crossing.name }),
      el('div', { class: 'detail-coords mono' }, [
        el('span', { text: `${crossing.lat.toFixed(5)}, ${crossing.lon.toFixed(5)}` }),
        el('span', { 'aria-hidden': 'true', text: '·' }),
        el('span', { text: pred.source })
      ])
    ]),

    // Primary signal readout
    el('div', { class: `signal-board signal-board--${pred.state}` }, [
      el('div', {}, [
        el('div', { class: 'signal-board-state', text: statusLabel(pred.state) }),
        el('div', { class: 'signal-board-reason', text: pred.reason })
      ]),
      el('div', { class: 'signal-board-timer' }, [
        el('div', { class: 'signal-board-timer-label', text: timerLabel }),
        el('div', { class: 'signal-board-timer-val mono', text: `~${pred.timeRemainingMin}m` })
      ])
    ]),

    // Metrics strip
    el('div', { class: 'metrics-strip' }, [
      el('div', { class: 'metrics-strip-cell' }, [
        el('span', { class: 'muted-xs', text: 'From you' }),
        el('span', { class: 'metrics-strip-val mono', text: userDistFormatted })
      ]),
      el('div', { class: 'metrics-strip-cell' }, [
        el('span', { class: 'muted-xs', text: `Station (${pred.station.code})` }),
        el('span', { class: 'metrics-strip-val mono', text: pred.station.distFormatted })
      ]),
      el('div', { class: 'metrics-strip-cell' }, [
        el('span', { class: 'muted-xs', text: 'Rail transit' }),
        el('span', { class: 'metrics-strip-val mono', text: `~${pred.transitTimeMin}m` })
      ])
    ]),

    // Upcoming closures
    el('section', { class: 'detail-section' }, [
      el('div', { class: 'detail-section-head' }, [
        el('h3', { class: 'detail-section-title', text: 'Upcoming gate closures' }),
        el('span', { class: 'mono muted-xs', text: '8m prior → 2m after' })
      ]),
      closuresBox
    ]),

    // Crowd verification
    el('section', { class: 'detail-section' }, [
      el('div', { class: 'detail-section-head' }, [
        el('h3', { class: 'detail-section-title', text: 'On-site verification' }),
        el('span', { class: 'mono muted-xs', text: `${bucket.displayWindow} (3m)` })
      ]),
      el('div', { class: 'consensus-box' }, [
        el('div', { class: 'consensus-meter' }, [
          el('div', { class: 'consensus-meter-head' }, [
            el('strong', { text: consText }),
            el('span', { class: 'mono', text: `${consData.rawTotal}/5 min` })
          ]),
          el('div', { class: 'meter-track', role: 'progressbar', 'aria-label': 'Verification reports' }, [
            el('div', { class: 'meter-fill meter-fill--open', style: `width: ${(consData.openCount / denom) * 100}%` }),
            el('div', { class: 'meter-fill meter-fill--closed', style: `width: ${(consData.closedCount / denom) * 100}%` })
          ]),
          el('div', { class: 'consensus-meter-foot mono' }, [
            el('span', { text: `${consData.openCount} open` }),
            el('span', { text: `${consData.closedCount} closed` })
          ])
        ]),
        el('button', {
          type: 'button',
          class: 'btn btn--secondary btn--sm btn--block',
          text: 'Report status (within 800 m)',
          onClick: () => onVerifyClick(crossing, bucket)
        })
      ])
    ]),

    // Station board
    el('section', { class: 'detail-section' }, [
      el('div', { class: 'detail-section-head' }, [
        el('h3', { class: 'detail-section-title', text: `${pred.station.name} (${pred.station.code})` }),
        el('span', { class: 'muted-xs', text: 'Timetable' })
      ]),
      arrivalsBox
    ]),

    // Train lookup
    el('section', { class: 'detail-section' }, [
      el('div', { class: 'detail-section-head' }, [
        el('h3', { class: 'detail-section-title', text: 'Train lookup' }),
        el('button', { type: 'button', class: 'link-btn', text: 'API settings', onClick: onOpenSettings })
      ]),
      lookupForm,
      lookupResult
    ]),

    // Manual override
    el('div', { class: 'override-strip' }, [
      el('span', { class: 'muted-xs', text: 'Manual status report' }),
      el('button', {
        type: 'button',
        class: `btn btn--sm ${isClosed ? 'btn--signal-open' : 'btn--signal-closed'}`,
        text: isClosed ? 'Mark open' : 'Mark closed',
        onClick: () => onOverrideClick(crossing.id, isClosed ? 'open' : 'closed')
      })
    ])
  ]);
}
