import { lazy, Suspense, useEffect } from 'react';
import { useApp } from '@/state/store';
import { ProfilePicker } from '@/ui/screens/Profiles';
import { Onboarding } from '@/ui/screens/Onboarding';
import { Shell } from '@/ui/Shell';
import { VoiceControl } from '@/ui/voice/VoiceControl';
import { Sheet } from '@/ui/components/Overlay';
import { t } from '@/core/i18n';
import { IcArrowLeft, IcPower } from '@/ui/icons';
import { quitApp } from './services';
import { hideSplash } from './splash';

const Player = lazy(() => import('@/ui/screens/Player').then((m) => ({ default: m.Player })));

export function App() {
  const screen = useApp((s) => s.screen);
  const player = useApp((s) => s.player);
  const toasts = useApp((s) => s.toasts);
  const launching = useApp((s) => s.launching);
  const exitAsk = useApp((s) => s.exitAsk);
  // while booting, the animated splash from index.html stays on screen
  useEffect(() => {
    if (screen !== 'boot') hideSplash();
  }, [screen]);
  return (
    <>
      {screen === 'profiles' && <ProfilePicker />}
      {screen === 'onboarding' && <Onboarding />}
      {screen === 'app' && <Shell />}
      {player && (
        <Suspense fallback={null}>
          <Player req={player} />
        </Suspense>
      )}
      {launching && !player && (
        <div className="launching" role="status" aria-label="…">
          <div className="spinner big" />
        </div>
      )}
      {exitAsk && <ExitConfirm />}
      <VoiceControl />
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.text}
          </div>
        ))}
      </div>
    </>
  );
}

/** Back at the root of a tab (Android): leave the app? "Annuler" is focused so a second Back / OK stays */
function ExitConfirm() {
  const close = () => useApp.setState({ exitAsk: false });
  return (
    <Sheet onClose={close} bottom={false} className="exit-sheet">
      <div className="exit-mark">
        <LogoMark />
      </div>
      <h3>{t('app.exitTitle')}</h3>
      <div className="exit-actions" data-row>
        <button className="btn" data-f data-autofocus onClick={close}>
          <IcArrowLeft />
          {t('common.cancel')}
        </button>
        <button className="btn exit-quit" data-f onClick={() => void quitApp()}>
          <IcPower />
          {t('app.exit')}
        </button>
      </div>
    </Sheet>
  );
}

export function Logo({ size = 1 }: { size?: number }) {
  return (
    <div className="logo" style={{ fontSize: `${1.55 * size}rem` }} aria-label="Cyberstream">
      <LogoMark />
      <span>
        <span className="w1">Cyber</span>
        <span className="w2">stream</span>
      </span>
    </div>
  );
}

/**
 * Brand mark ("Billes"): an equilateral play triangle of 15 staggered dots on a dark rounded square,
 * centroid on the centre. Same geometry as scripts/brand-icons.mjs and the splash in index.html.
 */
const MARK_DOTS = (() => {
  const n = 5, step = 7.4, h = Math.sqrt(3) / 2, cx = ((n - 1) * h * step) / 3, cy = ((n - 1) * step) / 2;
  const dots: { x: number; y: number; tip: boolean }[] = [];
  for (let c = 0; c < n; c++) for (let i = 0; i < n - c; i++) dots.push({ x: 32 + c * h * step - cx, y: 32 + (c / 2 + i) * step - cy, tip: c === n - 1 });
  return dots;
})();

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="16" fill="#0e1512" />
      <rect x=".5" y=".5" width="63" height="63" rx="15.5" fill="none" stroke="#4fe3a8" strokeOpacity=".2" />
      {MARK_DOTS.map((d, k) => <circle key={k} cx={d.x} cy={d.y} r={3.034} fill={d.tip ? '#b6f5da' : '#4fe3a8'} />)}
    </svg>
  );
}
