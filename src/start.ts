import { currentAccount } from './api/identityApi';
import { loadCommunityConsole, usesCommunityConsole } from './routes/communityConsole';
import { prepareAppRoute, loadLoginPage } from './routes/entryViews';
import { prepareCommunityEntry, prepareLoginPhoto } from './routes/entryResources';
import { roleHomePath } from './utils/roles';

async function start() {
  const path = location.pathname.replace(/\/$/, '') || '/';
  const session = currentAccount().catch(() => null);
  void session.then(async account => {
    const target = account && (path === '/' || path === '/login') ? roleHomePath(account.role) : path;
    if (account && usesCommunityConsole(account.role, target)) {
      prepareCommunityEntry(account, target);
      await loadCommunityConsole();
    } else if (!account && (path === '/' || path === '/login' || path === '/communities' || path.startsWith('/app'))) {
      prepareLoginPhoto();
      await loadLoginPage();
    } else if (account && target.startsWith('/app')) {
      await prepareAppRoute(target);
    }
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
