export const MAP_REFRESH_KEY = 'fleetops:map:changed';
export const MAP_REFRESH_EVENT = 'fleetops:map:refresh';

/** Refresh open fleet maps after a successful job or stop mutation. */
export function notifyMapChanged() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(MAP_REFRESH_EVENT));
  try {
    window.localStorage.setItem(MAP_REFRESH_KEY, crypto.randomUUID());
  } catch {
    // A disabled localStorage must not turn a saved job into a UI error.
  }
}
