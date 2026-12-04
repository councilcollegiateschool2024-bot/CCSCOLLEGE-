import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initFreshAssetsAndVersionCheck} from './lib/appVersion';

async function bootstrapApp() {
  const isReloading = await initFreshAssetsAndVersionCheck();
  if (isReloading) return;
  createRoot(document.getElementById('root')!).render(<App />);
}

void bootstrapApp();
