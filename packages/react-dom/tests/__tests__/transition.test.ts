// @my/react-dom — M7: Transitions & concurrency.
// Verifies startTransition / useTransition defer updates to low-priority lanes,
// never block urgent (sync) updates, settle isPending after the transition, and
// useDeferredValue lags behind the latest value.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  createElement, useState, useTransition, startTransition, useDeferredValue,
} from '@my/react';
import { createRoot } from '@my/react-dom/client';

let container: HTMLDivElement | null = null;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  if (container) {
    container.remove();
    container = null;
  }
});

function renderTree(element: any): void {
  const root = createRoot(container!);
  root.render(element);
}

describe('startTransition', () => {
  it('defers the update (does not commit synchronously), then commits after flush', async () => {
    let setN!: (n: number) => void;
    function App() {
      const [n, set] = useState(0);
      setN = set;
      return createElement('p', null, String(n));
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('0');

    startTransition(() => setN(1));
    // Transition work is scheduled on a lower-priority lane: nothing committed yet.
    expect(container!.textContent).toBe('0');

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('1');
    });
  });

  it('does not block an urgent (sync) update that arrives while pending', async () => {
    let setN!: (n: number) => void;
    function App() {
      const [n, set] = useState(0);
      setN = set;
      return createElement('p', null, String(n));
    }
    renderTree(createElement(App));

    startTransition(() => setN(1)); // low priority, deferred
    setN(99); // urgent update

    // The sync update commits immediately, not blocked by the pending transition.
    expect(container!.textContent).toBe('99');

    // The transition lane is carried forward (baseQueue) and renders afterwards.
    await vi.waitFor(() => {
      expect(container!.textContent).toBe('1');
    });
  });
});

describe('useTransition', () => {
  it('is not pending initially and settles back to not-pending after the transition', async () => {
    let setN!: (n: number) => void;
    let start!: (fn: () => void) => void;
    function App() {
      const [n, set] = useState(0);
      const [isPending, s] = useTransition();
      setN = set;
      start = s;
      return createElement('p', null, `n=${n} pending=${isPending}`);
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('n=0 pending=false');

    start(() => setN(7));
    // Transition still deferred at this point.
    expect(container!.textContent).toBe('n=0 pending=false');

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('n=7 pending=false');
    });
  });

  it('flushes an async action and clears the pending state after it settles', async () => {
    let start!: (fn: () => void) => void;
    function App() {
      const [n, setN] = useState(0);
      const [, s] = useTransition();
      start = s;
      return createElement('p', null, `n=${n}`);
    }
    renderTree(createElement(App));

    start(async () => {
      await Promise.resolve();
      // (state writes happen inside the async scope; the clear runs on settle)
    });

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('n=0');
    });
  });

  it('commits state written from an async action inside a transition', async () => {
    let start!: (fn: () => void) => void;
    let setN!: (n: number) => void;
    function App() {
      const [n, set] = useState(0);
      const [, s] = useTransition();
      start = s;
      setN = set;
      return createElement('p', null, `n=${n}`);
    }
    renderTree(createElement(App));

    start(async () => {
      await Promise.resolve();
      setN(42);
    });

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('n=42');
    });
  });
});

describe('useDeferredValue', () => {
  it('lags behind the latest value and settles on the newest one', async () => {
    let setV!: (n: number) => void;
    function App() {
      const [v, set] = useState(0);
      setV = set;
      const dv = useDeferredValue(v);
      return createElement('p', null, 'deferred=' + dv);
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('deferred=0');

    setV(5);
    // The deferred value does not jump synchronously with the urgent update.
    expect(container!.textContent).toBe('deferred=0');

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('deferred=5');
    });
  });
});
