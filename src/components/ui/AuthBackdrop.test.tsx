import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthBackdrop } from './AuthBackdrop';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
function pendingPhoto(container: HTMLElement) {
  return container.querySelector<HTMLImageElement>('img:not(.is-visible):not(.is-previous)')!;
}

describe('shared login backgrounds', () => {
  it('can pause rotation and releases its timer when leaving login', () => {
    vi.useFakeTimers();
    const view = render(<AuthBackdrop />);
    const visible = () => view.container.querySelector('.is-visible');
    fireEvent.load(pendingPhoto(view.container));
    const first = visible();
    act(() => { vi.advanceTimersByTime(9000); });
    fireEvent.load(pendingPhoto(view.container));
    expect(visible()).not.toBe(first);
    fireEvent.click(screen.getByRole('button', {name: 'Pause backgrounds'}));
    const paused = visible();
    act(() => { vi.advanceTimersByTime(18000); });
    expect(visible()).toBe(paused);
    fireEvent.click(screen.getByRole('button', {name: 'Resume backgrounds'}));
    act(() => { vi.advanceTimersByTime(9000); });
    fireEvent.load(pendingPhoto(view.container));
    expect(visible()).not.toBe(paused);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('rotates custom backgrounds without rendering a motion control', () => {
    vi.useFakeTimers();
    const view = render(<AuthBackdrop images={['/villa.webp', '/community.webp']} showMotionControl={false} />);
    fireEvent.load(pendingPhoto(view.container));
    const first = view.container.querySelector('.is-visible');
    expect(view.container.querySelector('button')).toBeNull();
    act(() => { vi.advanceTimersByTime(9000); });
    fireEvent.load(pendingPhoto(view.container));
    expect(view.container.querySelector('.is-visible')).not.toBe(first);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('requests only the selected scene and theme while keeping the displayed photo until it loads', () => {
    const scenes = [
      { day: '/first-day.webp', night: '/first-night.webp' },
      { day: '/second-day.webp', night: '/second-night.webp' },
    ];
    const view = render(<AuthBackdrop scenes={scenes} />);
    const photos = () => [...view.container.querySelectorAll('img')].map(img => img.getAttribute('src'));
    expect(photos()).toEqual(['/first-day.webp']);
    fireEvent.load(pendingPhoto(view.container));
    view.rerender(<AuthBackdrop scenes={scenes} night />);
    expect(photos()).toEqual(['/first-day.webp', '/first-night.webp']);
    expect(view.container.querySelector('.is-visible')).toHaveAttribute('src', '/first-day.webp');
    fireEvent.load(pendingPhoto(view.container));
    expect(view.container.querySelector('.is-visible')).toHaveAttribute('src', '/first-night.webp');
    view.rerender(<AuthBackdrop scenes={scenes} />);
    expect(view.container.querySelector('.is-visible')).toHaveAttribute('src', '/first-day.webp');
  });

  it('keeps the scene still for reduced motion', () => {
    vi.useFakeTimers();
    const remove = vi.fn();
    vi.stubGlobal('matchMedia', () => ({matches:true,addEventListener:vi.fn(),removeEventListener:remove}));
    const view = render(<AuthBackdrop />);
    fireEvent.load(pendingPhoto(view.container));
    const first = view.container.querySelector('.is-visible');
    act(() => { vi.advanceTimersByTime(27000); });
    expect(view.container.querySelector('.is-visible')).toBe(first);
    expect(screen.queryByRole('button')).toBeNull();
    view.unmount();
    expect(remove).toHaveBeenCalled();
  });
});
