// Keep the initial status visible while Vite loads the application and its styles.
async function start() {
  try {
    await import('./main');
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
