import type { Session } from '../types';

const profilePath = '/telemetry-api/api/telemetry-profiles/';
const chooserPaths = [
  '/community-api/api/recs/', '/community-api/api/sites/', '/community-api/api/assets/',
  '/community-api/api/users/', '/community-api/api/identity/permissions',
  '/access-api/api/roles/', '/access-api/api/grants/',
];
type EntryRequests = Map<string, Promise<Response | null>>;
const initialRequests = new WeakMap<Session, EntryRequests>();

function preloadPhoto(name: string, priority: 'high' | 'low' = 'high') {
  const href = '/assets/mediterranean/login-' + name + '.webp';
  if (document.querySelector(`link[rel="preload"][href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'image';
  link.href = href;
  link.fetchPriority = priority;
  document.head.append(link);
}

export function prepareLoginPhoto() {
  const dark = document.documentElement.dataset.theme === 'dark';
  preloadPhoto(dark ? 'olive-retreat-night' : 'olive-retreat');
}

export function prepareCommunityEntry(session: Session, path: string) {
  if (session.role === 'rec_manager') {
    if (path === '/communities') {
      preloadPhoto('coastal-village');
      preloadPhoto('community', 'low');
    }
    if (path === '/app/community/dashboard') preloadPhoto('community');
  }
  // These are one-use GETs, scoped to the verified session. Normal catalogue
  // reads, including refreshes after edits, keep going through the workspace.
  if (initialRequests.has(session)) return;
  const requests: EntryRequests = new Map();
  initialRequests.set(session, requests);
  const chooser = session.role === 'rec_manager' && path === '/communities';
  for (const url of chooser ? [...chooserPaths, profilePath] : [profilePath]) {
    requests.set(url, fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(url === profilePath ? 45000 : 15000),
    }).catch(() => null));
  }
}

export function takeEntryRequests(session: Session) {
  const requests = initialRequests.get(session);
  initialRequests.delete(session);
  return requests;
}
