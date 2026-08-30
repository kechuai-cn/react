// @my/react-dom — M6: synthetic events, batching, controlled components.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createElement, Fragment, useState } from '@my/react';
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

describe('event batching', () => {
  it('commits multiple setState calls in one click as a single render', () => {
    let renders = 0;
    function C() {
      renders++;
      const [n, setN] = useState(0);
      return createElement(
        'button',
        {
          onClick: () => {
            setN((v) => v + 1);
            setN((v) => v + 1);
            setN((v) => v + 1);
          },
        },
        'n=' + n,
      );
    }

    const root = createRoot(container!);
    root.render(createElement(C));
    const before = renders; // mount rendered once
    const button = container!.querySelector('button')!;
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(button.textContent).toBe('n=3'); // all three updates applied
    // Only ONE extra render+commit for the whole click (batched).
    expect(renders).toBe(before + 1);
  });

  it('still renders outside events (root.render is synchronous)', () => {
    let renders = 0;
    function C() {
      renders++;
      return createElement('div', null, 'x');
    }
    const root = createRoot(container!);
    root.render(createElement(C));
    expect(renders).toBe(1);
  });
});

describe('synthetic event propagation', () => {
  it('bubbles from target to root through ancestors', () => {
    const order: string[] = [];
    function Inner() {
      return createElement('button', { onClick: () => order.push('button') });
    }
    function Outer() {
      return createElement(
        'div',
        { onClick: () => order.push('div') },
        createElement(Inner),
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Outer));
    container!.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(order).toEqual(['button', 'div']);
  });

  it('stopPropagation stops React-internal bubbling to ancestors', () => {
    const order: string[] = [];
    function Inner() {
      return createElement('button', { onClick: (e: any) => { order.push('button'); e.stopPropagation(); } });
    }
    function Outer() {
      return createElement(
        'div',
        { onClick: () => order.push('div') },
        createElement(Inner),
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Outer));
    container!.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(order).toEqual(['button']); // ancestor handler suppressed
  });

  it('runs capture handlers top-down before bubble handlers', () => {
    const order: string[] = [];
    function Inner() {
      return createElement(
        'button',
        {
          onClick: () => order.push('bubble:button'),
          onClickCapture: () => order.push('capture:button'),
        },
        'x',
      );
    }
    function Outer() {
      return createElement(
        'div',
        {
          onClick: () => order.push('bubble:div'),
          onClickCapture: () => order.push('capture:div'),
        },
        createElement(Inner),
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Outer));
    container!.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(order).toEqual(['capture:div', 'capture:button', 'bubble:button', 'bubble:div']);
  });

  it('capture-phase stopPropagation suppresses the bubble phase', () => {
    const order: string[] = [];
    function Inner() {
      return createElement('button', { onClick: () => order.push('bubble') }, 'x');
    }
    function Outer() {
      return createElement(
        'div',
        { onClickCapture: (e: any) => { order.push('capture'); e.stopPropagation(); } },
        createElement(Inner),
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Outer));
    container!.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(order).toEqual(['capture']); // bubble handler suppressed across phases
  });

  it('exposes synthetic event fields: target, currentTarget, nativeEvent', () => {
    let seen: any = null;
    function Inner() {
      return createElement(
        'button',
        { onClick: (e: any) => { seen = e; } },
        'x',
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Inner));
    const button = container!.querySelector('button')!;
    const native = new MouseEvent('click', { bubbles: true });
    button.dispatchEvent(native);

    expect(seen.target).toBe(button);
    expect(seen.currentTarget).toBe(button);
    expect(seen.nativeEvent).toBe(native);
    expect(seen.type).toBe('click');
    expect(seen.isPropagationStopped()).toBe(false);
  });
});

describe('synthetic event default behavior', () => {
  it('preventDefault sets defaultPrevented and flags the native event', () => {
    let seen: any = null;
    function Inner() {
      return createElement(
        'button',
        { onClick: (e: any) => { seen = e; e.preventDefault(); } },
        'x',
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Inner));
    const native = new MouseEvent('click', { bubbles: true, cancelable: true });
    container!.querySelector('button')!.dispatchEvent(native);

    expect(seen.defaultPrevented).toBe(true);
    expect(seen.isDefaultPrevented()).toBe(true);
    expect(native.defaultPrevented).toBe(true);
  });

  it('prevents checkbox toggle when onClick calls preventDefault', () => {
    let checked = false;
    function Inner() {
      return createElement(
        'input',
        {
          type: 'checkbox',
          onClick: (e: any) => e.preventDefault(),
          onChange: () => { checked = true; },
        },
      );
    }

    const root = createRoot(container!);
    root.render(createElement(Inner));
    const box = container!.querySelector('input')!;
    box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    expect(checked).toBe(false);
    expect(box.checked).toBe(false);
  });
});

describe('controlled components', () => {
  it('syncs input value back to state via onChange', () => {
    function Form() {
      const [v, setV] = useState('');
      return createElement('input', {
        value: v,
        onChange: (e: any) => setV(e.target.value),
      });
    }

    const root = createRoot(container!);
    root.render(createElement(Form));
    const input = container!.querySelector('input')! as HTMLInputElement;

    input.value = 'hello';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input.value).toBe('hello');

    input.value = 'world';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input.value).toBe('world');
  });

  it('forces a controlled input back to props.value when the handler filters it', () => {
    function Form() {
      const [v, setV] = useState('ab');
      return createElement('input', {
        value: v,
        onChange: (e: any) => setV(e.target.value.slice(0, 2)), // clamp to 2 chars
      });
    }

    const root = createRoot(container!);
    root.render(createElement(Form));
    const input = container!.querySelector('input')! as HTMLInputElement;
    expect(input.value).toBe('ab');

    // User types a longer string; the controlled value clamps it back.
    input.value = 'abcdef';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input.value).toBe('ab'); // forced write-back keeps DOM in sync
  });

  it('toggles a controlled checkbox through onChange', () => {
    function Form() {
      const [on, setOn] = useState(false);
      return createElement('input', {
        type: 'checkbox',
        checked: on,
        onChange: (e: any) => setOn(e.target.checked),
      });
    }

    const root = createRoot(container!);
    root.render(createElement(Form));
    const box = container!.querySelector('input')! as HTMLInputElement;
    expect(box.checked).toBe(false);

    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(box.checked).toBe(true);

    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(box.checked).toBe(false);
  });
});