import { currentAccount } from './api/identityApi';
import { ERMESINDE_DEMO_PATH } from '../config/communityConsolePaths';
import { loadCommunityConsole, loadErmesindeDemo, usesCommunityConsole } from './routes/communityConsole';
import { loadAppShell, loadLoginPage } from './routes/entryViews';
import { roleHomePath } from './utils/roles';

async function start() {
  const directPath = window.location.pathname.replace(/\/$/, '') || '/';
  const session = currentAccount().catch(() => null);
  if (directPath === '/login') void loadLoginPage().catch(() => {});
  void session.then(account => {
    if (!account) {
      if (directPath === '/' || directPath === '/communities' || directPath.startsWith('/app')) {
        void loadLoginPage().catch(() => {});
      }
      return;
    }
    const path = directPath === '/' || directPath === '/login' ? roleHomePath(account.role) : directPath;
    // Load the view code alongside the app. It mounts after the session is verified.
    if (usesCommunityConsole(account.role, path)) {
      void loadCommunityConsole().catch(() => {});
      if (path === ERMESINDE_DEMO_PATH) void loadErmesindeDemo().catch(() => {});
    } else if (path === '/app' || path.startsWith('/app/')) {
      void loadAppShell().catch(() => {});
    }
  });
  try {
    const { mountApp } = await import('./main');
    mountApp(session);
  } catch {
    const message = document.querySelector('#app-loading span');
    if (message) {
      message.textContent = 'Could not load EnergAIze.';
      message.setAttribute('role', 'alert');
    }
    const reload = document.querySelector<HTMLAnchorElement>('#app-loading a');
    if (reload) reload.hidden = false;
    return;
  }

  const fonts = document.createElement('link');
  fonts.rel = 'stylesheet';
  fonts.media = 'print';
  fonts.href = 'https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;500;600;700&family=Sora:wght@500;600;700&display=swap';
  fonts.onload = () => { fonts.media = 'all'; };
  document.head.append(fonts);
}

void start();
