import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const hadActiveController = Boolean(navigator.serviceWorker.controller);
    let reloadedForUpdate = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadActiveController || reloadedForUpdate) return;
      reloadedForUpdate = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register('/sw.js', {updateViaCache: 'none'})
      .then((registration) => {
        void registration.update().catch(() => undefined);
      })
      .catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(<App />);
