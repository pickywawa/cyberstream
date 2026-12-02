import { startRust } from './rust/runtime';
import { hideSplash } from './app/splash';

void startRust().then(() => import('./app-entry')).catch(() => {
  hideSplash(true);
  document.getElementById('root')!.textContent = 'Impossible de démarrer Cyberstream. Vérifiez la mise à jour de votre WebView Android puis relancez l’application.';
});
