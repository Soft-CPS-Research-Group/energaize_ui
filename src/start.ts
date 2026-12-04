import { currentAccount } from './api/identityApi';
import { loadCommunityConsole, usesCommunityConsole } from './routes/communityConsole';
import { loadAppShell, loadLoginPage } from './routes/entryViews';
import { prepareCommunityEntry, prepareLoginPhoto } from './routes/entryResources';
import { roleHomePath } from './utils/roles';

async function start() {
  const path = location.pathname.replace(/\/$/, '') || '/';
  const session = currentAccount().catch(() => null);
  void session.then(account => {
    const target = account && (path === '/' || path === '/login') ? roleHomePath(account.role) : path;
    if (account && usesCommunityConsole(account.role, target)) {
      prepareCommunityEntry(account, target);
      return loadCommunityConsole();
    }
    if (!account && (path === '/' || path === '/login' || path === '/communities' || path.startsWith('/app'))) {
      prepareLoginPhoto();
      return loadLoginPage();
    }
    if (account && target.startsWith('/app')) return loadAppShell();
  }).catch(() => { /* The route boundary offers a retry if its import fails. */ });

  try {
    const { mountApp } = await import('./main');
    mountApp(session);
  } catch {
    const status = document.querySelector('#app-loading [role="status"]');
    if (status) { status.textContent = 'Could not load EnergAIze.'; status.setAttribute('role', 'alert'); }
    const retry = document.querySelector<HTMLAnchorElement>('#app-loading a');
    if (retry) retry.hidden = false;
  }
}
void start();
