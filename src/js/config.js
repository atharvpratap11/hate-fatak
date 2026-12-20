export const DEFAULT_CENTER = [25.9185, 80.8032];
export const DEFAULT_ZOOM = 13;
export const NEARBY_MAX_RADIUS_KM = 25.0;
export const GEOFENCE_RADIUS_KM = 0.8;
export const RAIL_SNAP_MAX_METERS = 10;
export const DUPLICATE_THRESHOLD_METERS = 400;
export const MAX_GPS_ACCURACY_METERS = 50;
export const POPUP_COOLDOWN_MS = 7 * 60 * 1000;
export const RAPIDAPI_DAILY_CAP = 16;

export const FALLBACK_CROSSINGS = [
  { id: 1, name: 'Sadipur Crossing (Gate #47)', status: 'open', lat: 25.9185, lon: 80.8032 }
];

export const RAILWAY_STATIONS = [
  { name: 'Fatehpur', code: 'FTP', lat: 25.9168, lon: 80.8017 },
  { name: 'Kanpur Central', code: 'CNB', lat: 26.4539, lon: 80.3508 },
  { name: 'Prayagraj Junction', code: 'PRYJ', lat: 25.4484, lon: 81.8333 },
  { name: 'Lucknow Charbagh', code: 'LKO', lat: 26.8322, lon: 80.9197 },
  { name: 'Unnao Junction', code: 'ON', lat: 26.5458, lon: 80.4878 },
  { name: 'Phaphamau Junction', code: 'PFM', lat: 25.5222, lon: 81.8600 },
  { name: 'Mirzapur', code: 'MZP', lat: 25.1337, lon: 82.5644 },
  { name: 'Pt. Deen Dayal Upadhyaya', code: 'DDU', lat: 25.2818, lon: 83.1232 },
  { name: 'Varanasi Junction', code: 'BSB', lat: 25.3267, lon: 82.9863 },
  { name: 'Aligarh Junction', code: 'ALJN', lat: 27.8967, lon: 78.0772 },
  { name: 'Tundla Junction', code: 'TDL', lat: 27.2081, lon: 78.2394 },
  { name: 'Etawah Junction', code: 'ETW', lat: 26.7766, lon: 79.0253 },
  { name: 'Ghaziabad Junction', code: 'GZB', lat: 28.6653, lon: 77.4338 },
  { name: 'New Delhi', code: 'NDLS', lat: 28.6429, lon: 77.2195 },
  { name: 'Bareilly Junction', code: 'BE', lat: 28.3470, lon: 79.4140 },
  { name: 'Moradabad Junction', code: 'MB', lat: 28.8389, lon: 78.7768 },
  { name: 'Gorakhpur Junction', code: 'GKP', lat: 26.7606, lon: 83.3732 },
  { name: 'Ayodhya Dham', code: 'AY', lat: 26.7922, lon: 82.1998 },
  { name: 'VGL Jhansi', code: 'VGLJ', lat: 25.4484, lon: 78.5685 },
  { name: 'Gwalior Junction', code: 'GWL', lat: 26.2183, lon: 78.1828 },
  { name: 'Agra Cantt', code: 'AGC', lat: 27.1592, lon: 77.9904 },
  { name: 'Mathura Junction', code: 'MTJ', lat: 27.4924, lon: 77.6737 }
];

export const CORRIDOR_TRAIN_CATALOG = [
  {
    num: '04129', name: 'Fatehpur - Kanpur Central MEMU', type: 'MEMU',
    origin: 'Fatehpur (FTP)', destination: 'Kanpur Central (CNB)',
    stops: ['FTP', 'KWW', 'BKO', 'AUNG', 'SSL', 'GOY', 'CNB'],
    dir: 'Up Line (Towards Kanpur)', speed: 60, platform: 'PF 3', delay: 0,
    lastStop: 'Kurasti Kalan', nextStop: 'Bindki Road'
  },
  {
    num: '04130', name: 'Kanpur - Fatehpur MEMU Express', type: 'MEMU',
    origin: 'Kanpur Central (CNB)', destination: 'Fatehpur (FTP)',
    stops: ['CNB', 'GOY', 'SSL', 'AUNG', 'BKO', 'KWW', 'FTP'],
    dir: 'Down Line (Towards Fatehpur)', speed: 60, platform: 'PF 2', delay: 4,
    lastStop: 'Aung', nextStop: 'Fatehpur'
  },
  {
    num: '64591', name: 'Prayagraj - Kanpur Central MEMU', type: 'MEMU',
    origin: 'Prayagraj Jn (PRYJ)', destination: 'Kanpur Central (CNB)',
    stops: ['PRYJ', 'SFG', 'MRE', 'SRO', 'FTP', 'BKO', 'CNB'],
    dir: 'Up Line (Towards Kanpur)', speed: 55, platform: 'PF 1', delay: 6,
    lastStop: 'Sirathu', nextStop: 'Fatehpur'
  },
  {
    num: '64592', name: 'Kanpur Central - Prayagraj MEMU', type: 'MEMU',
    origin: 'Kanpur Central (CNB)', destination: 'Prayagraj Jn (PRYJ)',
    stops: ['CNB', 'BKO', 'FTP', 'SRO', 'MRE', 'SFG', 'PRYJ'],
    dir: 'Down Line (Towards Prayagraj)', speed: 55, platform: 'PF 2', delay: 1,
    lastStop: 'Bindki Road', nextStop: 'Fatehpur'
  },
  {
    num: '12417', name: 'Prayagraj Express', type: 'Superfast',
    origin: 'Prayagraj Jn (PRYJ)', destination: 'New Delhi (NDLS)',
    stops: ['PRYJ', 'FTP', 'CNB', 'ALJN', 'GZB', 'NDLS'],
    dir: 'Up Line (Towards New Delhi)', speed: 75, platform: 'PF 1', delay: 0,
    lastStop: 'Prayagraj Jn', nextStop: 'Kanpur Central'
  },
  {
    num: '22436', name: 'Vande Bharat Express', type: 'Vande Bharat',
    origin: 'New Delhi (NDLS)', destination: 'Varanasi Jn (BSB)',
    stops: ['NDLS', 'CNB', 'PRYJ', 'BSB'],
    dir: 'Down Line (Towards Varanasi)', speed: 90, platform: 'PF 1', delay: 2,
    lastStop: 'Kanpur Central', nextStop: 'Prayagraj Jn'
  },
  {
    num: '12559', name: 'Shiv Ganga Express', type: 'Superfast',
    origin: 'Banaras (BSBS)', destination: 'New Delhi (NDLS)',
    stops: ['BSBS', 'PRYJ', 'CNB', 'NDLS'],
    dir: 'Up Line (Towards New Delhi)', speed: 80, platform: 'PF 1', delay: 0,
    lastStop: 'Prayagraj Jn', nextStop: 'Kanpur Central'
  },
  {
    num: '14723', name: 'Kalindi Express', type: 'Express',
    origin: 'Prayagraj Jn (PRYJ)', destination: 'Bhiwani Jn (BNW)',
    stops: ['PRYJ', 'FTP', 'CNB', 'FBD', 'TDL', 'ALJN', 'BNW'],
    dir: 'Down Line (Towards Bhiwani)', speed: 65, platform: 'PF 2', delay: 8,
    lastStop: 'Sirathu', nextStop: 'Fatehpur'
  },
  {
    num: '12801', name: 'Purushottam Express', type: 'Superfast',
    origin: 'Puri (PURI)', destination: 'New Delhi (NDLS)',
    stops: ['PURI', 'DDU', 'PRYJ', 'FTP', 'CNB', 'NDLS'],
    dir: 'Up Line (Towards New Delhi)', speed: 75, platform: 'PF 1', delay: 4,
    lastStop: 'Prayagraj Jn', nextStop: 'Fatehpur'
  },
  {
    num: '12451', name: 'Shram Shakti Express', type: 'Superfast',
    origin: 'Kanpur Central (CNB)', destination: 'New Delhi (NDLS)',
    stops: ['CNB', 'NDLS'],
    dir: 'Down Line (Towards Kanpur)', speed: 80, platform: 'PF 2', delay: 0,
    lastStop: 'Etawah', nextStop: 'Kanpur Central'
  },
  {
    num: '12313', name: 'Sealdah Rajdhani', type: 'Rajdhani',
    origin: 'Sealdah (SDAH)', destination: 'New Delhi (NDLS)',
    stops: ['SDAH', 'DDU', 'CNB', 'NDLS'],
    dir: 'Up Line (Towards New Delhi)', speed: 85, platform: 'PF 1', delay: 0,
    lastStop: 'Pt. Deen Dayal Upadhyaya', nextStop: 'Kanpur Central'
  },
  {
    num: '12423', name: 'Dibrugarh Rajdhani', type: 'Rajdhani',
    origin: 'New Delhi (NDLS)', destination: 'Dibrugarh (DBRG)',
    stops: ['NDLS', 'CNB', 'PRYJ', 'DDU', 'DBRG'],
    dir: 'Down Line (Towards Guwahati)', speed: 85, platform: 'PF 1', delay: 0,
    lastStop: 'Kanpur Central', nextStop: 'Prayagraj Jn'
  }
];

export const SCOUT_LEVELS = [
  { minXp: 0, title: 'Gate Scout', badge: 'L1', weight: 0.8, nextXp: 100 },
  { minXp: 100, title: 'Track Guardian', badge: 'L2', weight: 1.0, nextXp: 500 },
  { minXp: 500, title: 'Signal Master', badge: 'L3', weight: 1.25, nextXp: 2000 },
  { minXp: 2000, title: 'Fatak Legend', badge: 'L4', weight: 1.5, nextXp: 10000 }
];

export const QUOTA_LIMITS = {
  maps: {
    osm: { name: 'OpenStreetMap', dailyLimit: 'Unlimited', subtext: 'Community fair use' },
    gmaps: { name: 'Google Maps', dailyLimit: '~950 / day', subtext: '28.5k loads / mo free credit' },
    mappls: { name: 'Mappls', dailyLimit: '~333 / day', subtext: '10k req / mo free tier' }
  },
  trains: {
    community: { name: 'Corridor Timetable', dailyLimit: 'Unlimited', subtext: 'Built-in schedules' },
    rapidapi: { name: 'RapidAPI Railways', dailyLimit: '~16 / day', subtext: '500 calls / mo free tier' }
  }
};
