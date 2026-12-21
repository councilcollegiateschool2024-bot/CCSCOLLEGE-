import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initFreshAssetsAndVersionCheck} from './lib/appVersion';
import {attemptGuardedChunkReload} from './lib/lazyWithRetry';

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  attemptGuardedChunkReload();
});

async function bootstrapApp() {
  const isReloading = await initFreshAssetsAndVersionCheck();
  if (isReloading) return;
  createRoot(document.getElementById('root')!).render(<App />);
}

void bootstrapApp();
