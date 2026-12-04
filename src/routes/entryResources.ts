import type { Session } from '../types';

const profilePath = '/telemetry-api/api/telemetry-profiles/';
const initialProfiles = new WeakMap<Session, Promise<Response | null>>();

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
  // Start the slow catalogue read alongside the console code. Only the exact
  // authenticated session that started this request can claim its response.
  if (!initialProfiles.has(session)) {
    initialProfiles.set(session, fetch(profilePath, {
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45000),
    }).catch(() => null));
  }
}

export function takeInitialProfiles(session: Session) {
  const response = initialProfiles.get(session);
  initialProfiles.delete(session);
  return response;
}
