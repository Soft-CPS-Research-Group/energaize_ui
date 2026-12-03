import { Component, lazy, Suspense, type Attributes, type ComponentProps, type ComponentType, type ReactNode } from 'react';

class ViewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <p role="alert">Could not load this view. <a href="">Reload</a></p>;
    return this.props.children;
  }
}

/** Each view can load or fail without replacing the surrounding workspace. */
export function deferredView<P extends object>(load: () => Promise<ComponentType<P>>, fallback: ReactNode = <p role="status">Loading…</p>) {
  const View = lazy(async () => ({ default: await load() }));
  return function DeferredView(props: Attributes & ComponentProps<typeof View>) {
    return <ViewBoundary><Suspense fallback={fallback}><View {...props} /></Suspense></ViewBoundary>;
  };
}

export function EntryLoading({ failed = false }: { failed?: boolean } = {}): JSX.Element {
  return <div className="entry-loading">
    <img src="/assets/logos/energaize-light.webp" alt="EnergAIze" />
    {failed ? <>
      <span role="alert">Could not load EnergAIze.</span>
      <a href="">Reload</a>
    </> : <span role="status">Opening workspace…</span>}
  </div>;
}
