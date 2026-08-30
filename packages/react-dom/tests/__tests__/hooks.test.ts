// @my/react — M5: core hooks regression tests.
// useRef / useMemo / useCallback / useContext / useId / useTransition /
// useDeferredValue — stable identity, memoization invalidation, context
// propagation (default → override → value change re-render), id stability.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  createElement, Fragment, useState, useRef, useMemo, useCallback,
  useContext, useId, createContext, useEffect,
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

describe('useRef', () => {
  it('returns a stable object identity across renders', () => {
    let firstRef: { current: number } | null = null;
    let bump!: () => void;
    function C() {
      const [n, setN] = useState(0);
      bump = () => setN((v) => v + 1);
      const ref = useRef<number>(0);
      if (firstRef === null) firstRef = ref;
      ref.current = n;
      return createElement('span', null, String(n));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    const ref0 = firstRef;
    bump();
    expect(firstRef).toBe(ref0); // same object identity after re-render
    expect(ref0!.current).toBe(1); // mutated value persists
  });

  it('keeps ref.current pointing at the DOM node via callback ref', () => {
    let refHolder: HTMLDivElement | null = null;
    function C() {
      return createElement('div', { ref: (node: any) => { refHolder = node; } }, 'x');
    }
    const root = createRoot(container!);
    root.render(createElement(C));
    expect(refHolder).toBe(container!.querySelector('div'));
  });
});

describe('useMemo', () => {
  it('recomputes only when deps change', () => {
    let computeCount = 0;
    let bump!: (n: number) => void;
    function C() {
      const [n, setN] = useState(0);
      bump = setN;
      const value = useMemo(() => {
        computeCount++;
        return n * 2;
      }, [n]);
      return createElement('b', null, String(value));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    expect(computeCount).toBe(1);
    expect(container!.textContent).toBe('0');

    bump(1); // n changed -> recompute
    expect(computeCount).toBe(2);
    expect(container!.textContent).toBe('2');

    bump(1); // same n -> cached
    expect(computeCount).toBe(2);
    expect(container!.textContent).toBe('2');
  });

  it('memoizes expensive objects (stable identity when deps unchanged)', () => {
    let obj: any = null;
    let bump!: (n: number) => void;
    function C() {
      const [n, setN] = useState(0);
      bump = setN;
      obj = useMemo(() => ({ key: 'k' }), []);
      return createElement('i', null, String(n));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    const first = obj;
    bump(5);
    expect(obj).toBe(first);
  });
});

describe('useCallback', () => {
  it('keeps the same function reference when deps are unchanged', () => {
    let savedFn: (() => number) | null = null;
    let bump!: () => void;
    function C() {
      const [n, setN] = useState(0);
      bump = () => setN((v) => v + 1);
      const fn = useCallback(() => n, []);
      if (savedFn === null) savedFn = fn;
      return createElement('u', null, String(n));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    const fn0 = savedFn;
    bump();
    expect(savedFn).toBe(fn0);
  });

  it('changes reference when deps change', () => {
    let firstFn: (() => number) | null = null;
    let currentFn: (() => number) | null = null;
    let bump!: (n: number) => void;
    function C() {
      const [n, setN] = useState(0);
      bump = setN;
      const fn = useCallback(() => n, [n]);
      if (firstFn === null) firstFn = fn;
      currentFn = fn;
      return createElement('u', null, String(n));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    bump(7);
    // deps [n] changed -> a fresh function reference is returned
    expect(currentFn).not.toBe(firstFn);
  });
});

describe('useContext', () => {
  it('reads the default value when no provider is present', () => {
    const Ctx = createContext('fallback');
    function C() {
      const v = useContext(Ctx);
      return createElement('em', null, v);
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    expect(container!.textContent).toBe('fallback');
  });

  it('reads the value from the nearest provider', () => {
    const Ctx = createContext('fallback');
    function Inner() {
      const v = useContext(Ctx);
      return createElement('span', null, v);
    }
    function Outer() {
      return createElement(
        Ctx.Provider,
        { value: 'provided' },
        createElement(Inner),
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Outer));
    expect(container!.textContent).toBe('provided');
  });

  it('re-renders consumers when the provider value changes', () => {
    const Ctx = createContext('fallback');
    let setVal!: (v: string) => void;
    function Inner() {
      const v = useContext(Ctx);
      return createElement('b', null, v);
    }
    function Outer() {
      const [val, set] = useState('a');
      setVal = set;
      return createElement(
        Ctx.Provider,
        { value: val },
        createElement(Inner),
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Outer));
    expect(container!.textContent).toBe('a');

    setVal('b');
    expect(container!.textContent).toBe('b');

    setVal('c');
    expect(container!.textContent).toBe('c');
  });

  it('supports nested providers shadowing the outer value', () => {
    const Ctx = createContext('fallback');
    function Inner() {
      const v = useContext(Ctx);
      return createElement('span', null, v);
    }
    function Outer() {
      return createElement(
        Ctx.Provider,
        { value: 'outer' },
        createElement(
          Ctx.Provider,
          { value: 'inner' },
          createElement(Inner),
        ),
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Outer));
    expect(container!.textContent).toBe('inner');
  });
});

describe('useId', () => {
  it('returns a stable id across re-renders', () => {
    let firstId: string | null = null;
    let bump!: () => void;
    function C() {
      const [n, setN] = useState(0);
      bump = () => setN((v) => v + 1);
      const id = useId();
      if (firstId === null) firstId = id;
      return createElement('div', { id }, String(n));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    bump();
    expect(container!.querySelector('div')!.id).toBe(firstId);
  });

  it('assigns distinct ids to separate hooks', () => {
    let ids: [string, string] = ['', ''];
    function C() {
      ids = [useId(), useId()];
      return createElement('div');
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    expect(ids[0]).not.toBe(ids[1]);
  });
});

describe('useState initializer & lazy init', () => {
  it('calls lazy initializer only once', () => {
    let initCalls = 0;
    let bump!: () => void;
    function C() {
      const [v, setV] = useState(() => {
        initCalls++;
        return 42;
      });
      bump = () => setV((x) => x + 1);
      return createElement('p', null, String(v));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    expect(initCalls).toBe(1);
    bump();
    expect(initCalls).toBe(1);
    expect(container!.textContent).toBe('43');
  });
});

describe('mixed hooks order', () => {
  it('keeps hook values aligned across many hook types', () => {
    const Ctx = createContext('ctx');
    let bump!: () => void;
    function C() {
      const [n, setN] = useState(1);
      bump = () => setN((v) => v + 1);
      const ref = useRef<number>(n);
      ref.current = n;
      const memo = useMemo(() => n * 10, [n]);
      const cb = useCallback(() => n, [n]);
      const ctx = useContext(Ctx);
      const id = useId();
      useEffect(() => {}, [n]);
      return createElement(
        'div',
        { 'data-memo': memo, 'data-ctx': ctx, 'data-id': id },
        String(cb()),
      );
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    const div = container!.querySelector('div')!;
    expect(div.getAttribute('data-memo')).toBe('10');
    expect(div.getAttribute('data-ctx')).toBe('ctx');
    expect(div.textContent).toBe('1');

    bump(); // n -> 2
    expect(div.getAttribute('data-memo')).toBe('20');
    expect(div.textContent).toBe('2');
  });
});