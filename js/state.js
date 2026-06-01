// Tiny pub/sub + shared state. Modules subscribe to keys they care about.

const listeners = new Map();

export const state = {
  season: null,
  raceId: null,
  currentLap: 1,
  maxLap: 1,
  isPlaying: false,
  selectedDrivers: new Set(), // driverIds
  hoveredDriver: null,
  highlightedConstructor: null,
  standingsType: 'drivers',
  standingsSort: 'points',
};

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event).delete(fn);
}

export function emit(event, payload) {
  const set = listeners.get(event);
  if (!set) return;
  for (const fn of set) {
    try { fn(payload); } catch (e) { console.error(`[${event}]`, e); }
  }
}

export function set(patch) {
  Object.assign(state, patch);
  emit('state:changed', { keys: Object.keys(patch), state });
  for (const k of Object.keys(patch)) emit(`state:${k}`, state[k]);
}
