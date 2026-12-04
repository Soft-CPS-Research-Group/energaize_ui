import { accountPagePath } from '../../config/communityConsolePaths';
import type { Session } from '../types';

const profilePath = '/telemetry-api/api/telemetry-profiles/';
const directoryPath = '/community-api/api/recs/';
let chooserPhoto: Promise<void> | undefined;
export function prepareChooserPhoto() {
  if (!chooserPhoto) {
    const photo = new Image();
    photo.fetchPriority = 'high';
    photo.src = '/assets/mediterranean/login-coastal-village.webp';
    chooserPhoto = (photo.decode?.() ?? Promise.resolve()).catch(() => { chooserPhoto = undefined; });
  }
  return chooserPhoto;
}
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
  if (accountPagePath(path)) return;
  if (session.role === 'rec_manager') {
    if (path === '/communities') {
      void prepareChooserPhoto();
    }
    if (path === '/app/community/dashboard') preloadPhoto('community');
  }
  // These are one-use GETs, scoped to the verified session. Normal catalogue
  // reads, including refreshes after edits, keep going through the workspace.
  if (initialRequests.has(session)) return;
  const requests: EntryRequests = new Map();
  initialRequests.set(session, requests);
  const chooser = session.role === 'rec_manager' && path === '/communities';
  const url = chooser ? directoryPath : profilePath;
  requests.set(url, fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(chooser ? 15000 : 45000),
  }).catch(() => null));
}

export function takeEntryRequests(session: Session) {
  const requests = initialRequests.get(session);
  initialRequests.delete(session);
  return requests;
}
