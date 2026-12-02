import { currentAccount } from './api/identityApi';

// Keep the initial status visible while Vite loads the application and its styles.
async function start() {
  const session = currentAccount().catch(() => null);
  try {
    const { mountApp } = await import('./main');
    mountApp(session);
  } catch {
    const message = document.querySelector('#app-loading span');
    if (message) message.textContent = 'Could not load EnergAIze.';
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
