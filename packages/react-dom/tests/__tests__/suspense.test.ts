// @my/react-dom — M8: Suspense, lazy & use().
// Verifies that a component which suspends (throws a thenable) causes the
// nearest Suspense boundary to render its fallback, and that once the resource
// settles the boundary re-renders with the primary content. Also covers
// lazy() dynamic imports and use() reading a pending promise.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createElement, useState, Suspense, lazy, use, createContext } from '@my/react';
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

// Creates a "suspense-able" async value: calling read() throws the promise
// until it settles, then returns the value. The promise is stable across
// renders so retries can succeed.
function createResource<T>(value: T, delay = 20): { read: () => T; promise: Promise<T> } {
  let status: 'pending' | 'fulfilled' | 'rejected' = 'pending';
  let result: T;
  const promise = new Promise<T>((resolve, reject) => {
    setTimeout(() => resolve(value), delay);
  });
  promise.then(
    (v) => { status = 'fulfilled'; result = v; },
    (e) => { status = 'rejected'; throw e; },
  );
  return {
    promise,
    read() {
      if (status === 'fulfilled') return result;
      if (status === 'rejected') throw promise;
      throw promise; // suspend
    },
  };
}

describe('Suspense fallback', () => {
  it('renders fallback while suspending, then swaps in the primary content', async () => {
    const resource = createResource('hello');
    function Async() {
      return createElement('span', null, String(resource.read()));
    }
    function App() {
      return createElement(Suspense, { fallback: createElement('b', null, 'loading...') },
        createElement(Async),
      );
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('loading...');

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('hello');
    });
  });

  it('shows nothing (empty fallback) while suspended', async () => {
    const resource = createResource('done');
    function Async() {
      return createElement('span', null, String(resource.read()));
    }
    function App() {
      return createElement(Suspense, { fallback: null }, createElement(Async));
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('');

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('done');
    });
  });

  it('only suspends the boundary that contains the suspending component (sibling stays)', async () => {
    const resource = createResource('loaded');
    function Slow() {
      return createElement('span', null, String(resource.read()));
    }
    function Fast() {
      return createElement('span', null, 'fast');
    }
    function App() {
      return createElement('div', null,
        createElement(Suspense, { fallback: createElement('i', null, 'slow...') },
          createElement(Slow),
        ),
        createElement(Fast),
      );
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('slow...fast');

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('loadedfast');
    });
  });

  it('supports nested Suspense boundaries (inner fallback shown, outer intact)', async () => {
    const resource = createResource('inner');
    function Inner() {
      return createElement('span', null, String(resource.read()));
    }
    function App() {
      return createElement(Suspense, { fallback: createElement('i', null, 'outer') },
        createElement(Suspense, { fallback: createElement('i', null, 'inner...') },
          createElement(Inner),
        ),
      );
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('inner...');

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('inner');
    });
  });
});

describe('use()', () => {
  it('suspends on a pending promise and renders the resolved value', async () => {
    const promise = Promise.resolve('from-use').then((v) => v);
    function Reads() {
      const value = use(promise);
      return createElement('span', null, String(value));
    }
    function App() {
      return createElement(Suspense, { fallback: createElement('b', null, 'wait') },
        createElement(Reads),
      );
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('wait');

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('from-use');
    });
  });

  it('reads a context value through use() without suspending', () => {
    const Theme = createContext('light');
    function Reads() {
      const theme = use(Theme);
      return createElement('span', null, 'theme=' + theme);
    }
    function App() {
      return createElement(Theme.Provider, { value: 'dark' }, createElement(Reads));
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('theme=dark');
  });

  it('allows calling use() conditionally (order-independent, unlike normal hooks)', () => {
    // use() is not tied to the hook order: it may be called in some renders and
    // skipped in others without breaking subsequent state updates.
    const Theme = createContext('light');
    function Reads() {
      const [show, set] = useState(false);
      const value = show ? use(Theme) : 'nothing';
      return createElement('button', { onClick: () => set(!show) }, 'val=' + value);
    }
    function App() {
      return createElement(Theme.Provider, { value: 'dark' }, createElement(Reads));
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('val=nothing');
    const btn = container!.querySelector('button')!;
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container!.textContent).toBe('val=dark');
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container!.textContent).toBe('val=nothing');
  });
});

describe('lazy()', () => {
  it('shows fallback while the dynamic import resolves, then renders the component', async () => {
    const LazyComp = lazy(() =>
      new Promise<any>((resolve) => {
        setTimeout(() => resolve({ default: () => createElement('span', null, 'lazy-loaded') }), 20);
      }),
    );
    function App() {
      return createElement(Suspense, { fallback: createElement('i', null, 'loading lazy...') },
        createElement(LazyComp),
      );
    }
    renderTree(createElement(App));
    expect(container!.textContent).toBe('loading lazy...');

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('lazy-loaded');
    });
  });

  it('keeps the resolved lazy component interactive (state updates work)', async () => {
    const LazyCounter = lazy(() =>
      Promise.resolve({ default: function Counter() {
        const [n, set] = useState(0);
        return createElement('button', { onClick: () => set(n + 1) }, 'count=' + n);
      } }),
    );
    function App() {
      return createElement(Suspense, { fallback: createElement('i', null, '...') },
        createElement(LazyCounter),
      );
    }
    renderTree(createElement(App));

    await vi.waitFor(() => {
      expect(container!.textContent).toBe('count=0');
    });
    const btn = container!.querySelector('button')!;
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(container!.textContent).toBe('count=1');
  });
});
