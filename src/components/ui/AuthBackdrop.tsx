import { useEffect, useRef, useState } from 'react';
import { LOGIN_BACKGROUNDS } from '../../constants';
import './AuthBackdrop.css';

type Scene = { day: string; night: string };

type Props = {
  images?: readonly string[];
  scenes?: readonly Scene[];
  night?: boolean;
  showMotionControl?: boolean;
};

export function AuthBackdrop({ images = LOGIN_BACKGROUNDS, scenes, night = false, showMotionControl = true }: Props): JSX.Element {
  const decoded = useRef(new Set<string>());
  const [galleryReady, setGalleryReady] = useState(false);
  const markReady = async (image: HTMLImageElement, url: string) => {
    try { await image.decode(); } catch { if (!image.naturalWidth) return; }
    decoded.current.add(url);
    image.dataset.ready = 'true';
    setGalleryReady(true);
  };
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
      if (document.hidden) return;
      setIndex(value => {
        for (let offset = 1; offset < count; offset++) {
          const next = (value + offset) % count;
          if (!scenes || decoded.current.has(night ? scenes[next].night : scenes[next].day)) return next;
        }
        return value;
      });
    }, 9000);
    return () => window.clearInterval(timer);
    // Restart the rotation so the current composition stays on screen during the theme transition.
  }, [paused, reduced, count, night, scenes]);
  return <>
    <div className="auth-backdrop" data-night={night} aria-hidden="true">
      {scenes ? scenes.map((scene, i) => (
        <div key={scene.day} className={`auth-backdrop-image${i === index ? ' is-visible' : ''}`}>
          <div className="auth-scene-plane">
            {(['day', 'night'] as const).map(time => {
              const first = i === 0 && time === (night ? 'night' : 'day');
              return (first || galleryReady) && <img key={time} className={`auth-scene-${time}`}
                src={scene[time]} width="1672" height="941" alt="" decoding="async"
                {...{ fetchpriority: first ? 'high' : 'low' }}
                onLoad={event => void markReady(event.currentTarget, scene[time])}
                onError={() => setGalleryReady(true)} />;
            })}
          </div>
        </div>
      )) : images.map((url, i) => <div key={url} className={`auth-backdrop-image${i === index ? ' is-visible' : ''}`} style={{ backgroundImage: `url("${url}")` }} />)}
      <div className="auth-backdrop-shade" />
    </div>
    {showMotionControl && !reduced && <button className="auth-motion-toggle" type="button" aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? 'Resume backgrounds' : 'Pause backgrounds'}</button>}
  </>;
}
