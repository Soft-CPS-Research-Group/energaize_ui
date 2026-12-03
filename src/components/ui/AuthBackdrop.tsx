import { useCallback, useEffect, useState } from 'react';
import { LOGIN_BACKGROUNDS } from '../../constants';
import './AuthBackdrop.css';

type Scene = { day: string; night: string };

const photoPriority = { fetchpriority: 'low' } as const;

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
  const [pictures, setPictures] = useState<{ current?: string; previous?: string }>({});
  const count = scenes?.length ?? images.length;
  const source = scenes ? scenes[index]?.[night ? 'night' : 'day'] : images[index];
  const showPicture = useCallback((url: string) => {
    setPictures(current => current.current === url ? current : { current: url, previous: current.current });
  }, []);
  useEffect(() => {
    if (source && pictures.previous === source) showPicture(source);
  }, [source, pictures.previous, showPicture]);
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
    <div className="auth-backdrop" aria-hidden="true">
      <div className="auth-scene-plane">
        {[...new Set([pictures.previous, pictures.current, source])].map(url => url && (
          <img key={url} className={url === pictures.current ? 'is-visible' : url === pictures.previous ? 'is-previous' : undefined}
            src={url} alt="" decoding="async" {...photoPriority}
            onLoad={url === source ? () => showPicture(url) : undefined} />
        ))}
      </div>
      <div className="auth-backdrop-shade" />
    </div>
    {showMotionControl && !reduced && <button className="auth-motion-toggle" type="button" aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? 'Resume backgrounds' : 'Pause backgrounds'}</button>}
  </>;
}
