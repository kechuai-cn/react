// Temporary debug for transition scheduling.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createElement, useState, startTransition } from '@my/react';
import { createRoot } from '@my/react-dom/client';

let container: HTMLDivElement | null = null;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(() => {
  if (container) { container.remove(); container = null; }
});

describe('debug', () => {
  it('traces transition lanes', async () => {
    let setN!: (n: number) => void;
    function App() {
      const [n, set] = useState(0);
      setN = set;
      return createElement('p', null, String(n));
    }
    const root = createRoot(container!);
    root.render(createElement(App));
    console.log('mount:', container!.textContent);

    startTransition(() => setN(1));
    console.log('after start:', container!.textContent, 'root=', JSON.stringify({
      pendingLanes: (root._internalRoot as any).pendingLanes,
    }));

    setN(99);
    console.log('after sync:', container!.textContent, 'root=', JSON.stringify({
      pendingLanes: (root._internalRoot as any).pendingLanes,
      callbackNode: (root._internalRoot as any).callbackNode,
    }));

    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 0));
      console.log(`after macrotask ${i}:`, container!.textContent, 'pendingLanes=', (root._internalRoot as any).pendingLanes);
    }
    expect(container!.textContent).toBe('1');
  });
});
