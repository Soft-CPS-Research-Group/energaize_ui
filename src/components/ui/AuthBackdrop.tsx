import { useEffect, useState } from 'react';
import { LOGIN_BACKGROUNDS } from '../../constants';
import './AuthBackdrop.css';

type Scene = { day: string; night: string };

function LandscapePair({ day, night }: Scene): JSX.Element {
  const [dayLoaded, setDayLoaded] = useState(false);
  const [nightLoaded, setNightLoaded] = useState(false);
  return <div className="auth-scene-plane" data-day-loaded={dayLoaded} data-night-loaded={nightLoaded}>
    <img className="auth-scene-day" src={day} width="1672" height="941" alt="" decoding="async" onLoad={() => setDayLoaded(true)} />
    <img className="auth-scene-night" src={night} width="1672" height="941" alt="" decoding="async" onLoad={() => setNightLoaded(true)}/>
  </div>;
}

type Props = {
  images?: readonly string[];
  scenes?: readonly Scene[];
  night?: boolean;
  showMotionControl?: boolean;
};

export function AuthBackdrop({ images = LOGIN_BACKGROUNDS, scenes, night = false, showMotionControl = true }: Props): JSX.Element {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const count = scenes?.length ?? images.length;
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(preference.matches);
    update();
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (paused || reduced || count < 2) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex(value => (value + 1) % count);
    }, 9000);
    return () => window.clearInterval(timer);
    // Restart the rotation so the current composition stays on screen during the theme transition.
  }, [paused, reduced, count, night]);
  return <>
    <div className="auth-backdrop" data-night={night} aria-hidden="true">
      {scenes ? scenes.map((scene, i) => (
        <div key={scene.day} className={`auth-backdrop-image${i === index ? ' is-visible' : ''}`}>
          <LandscapePair {...scene} />
        </div>
      )) : images.map((url, i) => <div key={url} className={`auth-backdrop-image${i === index ? ' is-visible' : ''}`} style={{ backgroundImage: `url("${url}")` }} />)}
      <div className="auth-backdrop-shade" />
    </div>
    {showMotionControl && !reduced && <button className="auth-motion-toggle" type="button" aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? 'Resume backgrounds' : 'Pause backgrounds'}</button>}
  </>;
}
