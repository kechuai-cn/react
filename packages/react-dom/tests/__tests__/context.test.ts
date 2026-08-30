// @my/react-dom — M7: Context propagation.
// Verifies createContext default/Provider values, useContext re-renders when the
// Provider value changes (dependencies recorded during render), nested providers,
// and the Context.Consumer render-prop form.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createElement, createContext, useContext, useState } from '@my/react';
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

function span(text: string) {
  return createElement('span', null, text);
}

describe('useContext default & Provider value', () => {
  it('reads the default value when no Provider is present', () => {
    const Ctx = createContext('fallback');
    function Reader() {
      const v = useContext(Ctx);
      return span(v);
    }
    renderTree(createElement(Reader));
    expect(container!.querySelector('span')!.textContent).toBe('fallback');
  });

  it('overrides the default value through a Provider', () => {
    const Ctx = createContext('fallback');
    function Reader() {
      const v = useContext(Ctx);
      return span(v);
    }
    renderTree(
      createElement(Ctx.Provider, { value: 'provided' }, createElement(Reader)),
    );
    expect(container!.querySelector('span')!.textContent).toBe('provided');
  });

  it('re-renders consumers when the Provider value changes', () => {
    const Ctx = createContext(0);
    let setV!: (n: number) => void;
    function Reader() {
      const v = useContext(Ctx);
      return span('v=' + v);
    }
    function App() {
      const [v, set] = useState(1);
      setV = set;
      return createElement(Ctx.Provider, { value: v }, createElement(Reader));
    }
    renderTree(createElement(App));
    expect(container!.querySelector('span')!.textContent).toBe('v=1');

    setV(2);
    expect(container!.querySelector('span')!.textContent).toBe('v=2');

    setV(3);
    expect(container!.querySelector('span')!.textContent).toBe('v=3');
  });

  it('propagates through a deep (non-reading) middle component', () => {
    const Ctx = createContext('x');
    let setV!: (n: string) => void;
    function DeepReader() {
      const v = useContext(Ctx);
      return span('deep:' + v);
    }
    function Middle() {
      // Does not read Ctx itself; the consumer below must still update.
      return createElement('section', null, createElement(DeepReader));
    }
    function App() {
      const [v, set] = useState('a');
      setV = set;
      return createElement(Ctx.Provider, { value: v }, createElement(Middle));
    }
    renderTree(createElement(App));
    expect(container!.querySelector('span')!.textContent).toBe('deep:a');

    setV('b');
    expect(container!.querySelector('span')!.textContent).toBe('deep:b');
  });

  it('updates every subscribed consumer under the Provider', () => {
    const Ctx = createContext('x');
    let setV!: (n: string) => void;
    function ReaderA() {
      const v = useContext(Ctx);
      return span('A:' + v);
    }
    function ReaderB() {
      const v = useContext(Ctx);
      return span('B:' + v);
    }
    function App() {
      const [v, set] = useState('a');
      setV = set;
      return createElement(
        Ctx.Provider,
        { value: v },
        createElement(ReaderA),
        createElement('br'),
        createElement(ReaderB),
      );
    }
    renderTree(createElement(App));
    const spans = container!.querySelectorAll('span');
    expect(spans[0].textContent).toBe('A:a');
    expect(spans[1].textContent).toBe('B:a');

    setV('z');
    const spans2 = container!.querySelectorAll('span');
    expect(spans2[0].textContent).toBe('A:z');
    expect(spans2[1].textContent).toBe('B:z');
  });
});

describe('nested Providers', () => {
  it('inner Provider wins; outer changes do not affect the effective value', () => {
    const Ctx = createContext('default');
    let setOuter!: (n: string) => void;
    let setInner!: (n: string) => void;
    function Reader() {
      const v = useContext(Ctx);
      return span(v);
    }
    function App() {
      const [outer, setO] = useState('O');
      const [inner, setI] = useState('I');
      setOuter = setO;
      setInner = setI;
      return createElement(
        Ctx.Provider,
        { value: outer },
        createElement(Ctx.Provider, { value: inner }, createElement(Reader)),
      );
    }
    renderTree(createElement(App));
    expect(container!.querySelector('span')!.textContent).toBe('I');

    // Outer provider changes: the effective value read by the consumer is
    // still governed by the inner provider, so the DOM text stays 'I'.
    setOuter('O2');
    expect(container!.querySelector('span')!.textContent).toBe('I');

    setInner('I2');
    expect(container!.querySelector('span')!.textContent).toBe('I2');
  });
});

describe('Context.Consumer render-prop', () => {
  it('renders via the children-as-function form', () => {
    const Ctx = createContext('default');
    renderTree(
      createElement(
        Ctx.Provider,
        { value: 'ctx-value' },
        createElement(Ctx.Consumer, null, (v: string) => createElement('b', null, v)),
      ),
    );
    expect(container!.querySelector('b')!.textContent).toBe('ctx-value');
  });

  it('reads the default value without a Provider', () => {
    const Ctx = createContext('dflt');
    renderTree(createElement(Ctx.Consumer, null, (v: string) => createElement('b', null, v)));
    expect(container!.querySelector('b')!.textContent).toBe('dflt');
  });
});

describe('Provider bailout', () => {
  it('does not re-render the subtree when value and children are unchanged', () => {
    const Ctx = createContext('x');
    let force!: () => void;
    let readerRenders = 0;
    function Reader() {
      readerRenders++;
      const v = useContext(Ctx);
      return span(v);
    }
    const stableChildren = createElement(Reader);
    function App() {
      const [, setTick] = useState(0);
      force = () => setTick((t) => t + 1);
      return createElement(Ctx.Provider, { value: 'stable' }, stableChildren);
    }
    renderTree(createElement(App));
    expect(container!.querySelector('span')!.textContent).toBe('stable');
    const before = readerRenders;

    force(); // re-render App; provider value/children unchanged
    expect(readerRenders).toBe(before); // consumer was bailed out
    expect(container!.querySelector('span')!.textContent).toBe('stable');
  });
});
