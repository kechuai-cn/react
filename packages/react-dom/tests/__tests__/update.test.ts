// @my/react-dom — M4: update loop + diff + hook-driven state updates.
// Verifies that setState triggers a synchronous re-render which reconciles the
// host tree (attributes, text, insertions, removals) onto the existing DOM.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createElement, Fragment, useState, useReducer, useEffect, useLayoutEffect, useRef } from '@my/react';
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

describe('useState update loop', () => {
  it('re-renders text after a state update', () => {
    let setCount!: (n: number) => void;
    function Counter() {
      const [count, set] = useState(0);
      setCount = set;
      return createElement('button', null, 'Count: ' + count);
    }

    const root = createRoot(container!);
    root.render(createElement(Counter));
    expect(container!.querySelector('button')!.textContent).toBe('Count: 0');

    setCount(5);
    expect(container!.querySelector('button')!.textContent).toBe('Count: 5');
  });

  it('supports functional updates reading latest state', () => {
    let inc!: (updater: (c: number) => number) => void;
    function Counter() {
      const [count, set] = useState(10);
      inc = set;
      return createElement('span', null, String(count));
    }

    const root = createRoot(container!);
    root.render(createElement(Counter));

    inc((c) => c + 1);
    inc((c) => c + 1);
    expect(container!.textContent).toBe('12');
  });

  it('preserves and updates DOM attributes (diff), not rebuilding the node', () => {
    let toggle!: () => void;
    function Card() {
      const [on, setOn] = useState(false);
      toggle = () => setOn((v) => !v);
      return createElement(
        'div',
        { className: on ? 'active' : 'idle', 'data-on': String(on), id: 'card' },
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Card));
    const div = container!.querySelector('div')!;
    expect(div.className).toBe('idle');
    expect(div.getAttribute('data-on')).toBe('false');

    toggle(); // false -> true
    expect(div).toBe(container!.querySelector('div')); // same DOM node reused
    expect(div.className).toBe('active');
    expect(div.getAttribute('data-on')).toBe('true');

    toggle(); // true -> false, attribute removed path
    expect(div.className).toBe('idle');
    expect(div.getAttribute('data-on')).toBe('false');
  });

  it('updates inline styles on re-render', () => {
    let dim!: (c: string) => void;
    function Box() {
      const [color, setColor] = useState('red');
      dim = setColor;
      return createElement('div', { style: { color, fontWeight: 'bold' } }, 'hello');
    }

    const root = createRoot(container!);
    root.render(createElement(Box));
    const div = container!.querySelector('div') as HTMLDivElement;
    expect(div.style.color).toBe('red');

    dim('blue');
    expect(div.style.color).toBe('blue');
    expect(div.style.fontWeight).toBe('bold');
  });

  it('inserts and removes children (diff) based on state', () => {
    let flip!: () => void;
    function View() {
      const [show, setShow] = useState(false);
      flip = () => setShow((v) => !v);
      return createElement(
        'div',
        null,
        createElement('span', null, 'fixed'),
        show ? createElement('em', null, 'extra') : null,
      );
    }

    const root = createRoot(container!);
    root.render(createElement(View));
    const div = container!.querySelector('div')!;
    expect(div.querySelectorAll('em')).toHaveLength(0);

    flip(); // insert <em>extra</em>
    const em = div.querySelector('em')!;
    expect(em.textContent).toBe('extra');

    flip(); // remove it
    expect(div.querySelectorAll('em')).toHaveLength(0);
    expect(div.querySelector('span')!.textContent).toBe('fixed');
  });

  it('reorders keyed children (placement via sibling insert)', () => {
    let rev!: () => void;
    function List() {
      const [reverse, setReverse] = useState(false);
      rev = () => setReverse((v) => !v);
      const items = reverse ? ['c', 'b', 'a'] : ['a', 'b', 'c'];
      return createElement(
        'ul',
        null,
        items.map((it) => createElement('li', { key: it }, it)),
      );
    }

    const root = createRoot(container!);
    root.render(createElement(List));
    const lis = container!.querySelectorAll('li');
    expect(Array.from(lis).map((l) => l.textContent)).toEqual(['a', 'b', 'c']);

    rev(); // reverse
    const lis2 = container!.querySelectorAll('li');
    expect(Array.from(lis2).map((l) => l.textContent)).toEqual(['c', 'b', 'a']);
  });
});

describe('useReducer', () => {
  it('applies reducer actions to drive updates', () => {
    let dispatch!: (a: { type: string }) => void;
    function reducer(state: number, action: { type: 'inc' | 'dec' }) {
      switch (action.type) {
        case 'inc':
          return state + 1;
        case 'dec':
          return state - 1;
        default:
          return state;
      }
    }
    function Counter() {
      const [count, d] = useReducer(reducer, 0);
      dispatch = d;
      return createElement('b', null, String(count));
    }

    const root = createRoot(container!);
    root.render(createElement(Counter));
    expect(container!.textContent).toBe('0');

    dispatch({ type: 'inc' });
    dispatch({ type: 'inc' });
    expect(container!.textContent).toBe('2');

    dispatch({ type: 'dec' });
    expect(container!.textContent).toBe('1');
  });
});

describe('useEffect on update', () => {
  it('runs cleanup then re-runs effect when deps change', () => {
    const log: string[] = [];
    let bump!: () => void;
    function C() {
      const [n, setN] = useState(0);
      bump = () => setN((v) => v + 1);
      useEffect(() => {
        log.push('effect:' + n);
        return () => log.push('cleanup:' + n);
      }, [n]);
      return createElement('p', null, String(n));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    expect(log).toEqual(['effect:0']);
    expect(container!.textContent).toBe('0');

    bump(); // 0 -> 1, effect deps changed
    expect(log).toEqual(['effect:0', 'cleanup:0', 'effect:1']);
    expect(container!.textContent).toBe('1');
  });

  it('skips effect when deps are unchanged', () => {
    const log: string[] = [];
    let bump!: () => void;
    function C() {
      const [n, setN] = useState(0);
      bump = () => setN((v) => v + 1);
      // deps never include n -> effect runs once
      useEffect(() => {
        log.push('effect');
      }, []);
      return createElement('p', null, String(n));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    bump();
    expect(log).toEqual(['effect']);
  });

  it('useLayoutEffect runs synchronously before paint commit', () => {
    let ref!: (n: number) => void;
    function C() {
      const [n, setN] = useState(0);
      ref = setN;
      useLayoutEffect(() => {
        const mark = document.createElement('mark');
        mark.textContent = 'layout';
        container!.appendChild(mark);
      });
      return createElement('span', null, String(n));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    expect(container!.querySelector('mark')!.textContent).toBe('layout');

    ref(1);
    // layout effect runs again on update
    expect(container!.querySelectorAll('mark')).toHaveLength(2);
    expect(container!.querySelector('span')!.textContent).toBe('1');
  });
});

describe('event-driven state updates', () => {
  it('updates state from a click handler through the delegated event system', () => {
    function Counter() {
      const [count, setCount] = useState(0);
      return createElement(
        'button',
        { onClick: () => setCount((c) => c + 1) },
        'clicks: ' + count,
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Counter));
    const button = container!.querySelector('button')!;
    expect(button.textContent).toBe('clicks: 0');

    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(button.textContent).toBe('clicks: 2');
  });

  it('keeps refs pointing at the same DOM node across updates', () => {
    let bump!: () => void;
    function C() {
      const [n, setN] = useState(0);
      bump = () => setN((v) => v + 1);
      const divRef = useRef<HTMLDivElement | null>(null);
      return createElement('div', { className: 'wrap' , ref: (node: any) => ((divRef.current = node)) }, String(n));
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    const first = container!.querySelector('div')!;
    bump();
    expect(container!.querySelector('div')).toBe(first);
  });
});