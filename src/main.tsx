import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {PWAUpdateBanner} from './components/PWAUpdateBanner.tsx';
import {initPWAUpdates} from './services/pwaUpdateManager.ts';
import './index.css';

initPWAUpdates();

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <PWAUpdateBanner />
  </>
);
