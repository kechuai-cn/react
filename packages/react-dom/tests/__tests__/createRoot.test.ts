// @my/react-dom — first end-to-end render test.
// Verifies createRoot().render() mounts a static React tree into the DOM with
// correct element structure, text, class/id/attribute/style mapping.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createElement, Fragment } from '@my/react';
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

describe('createRoot static rendering', () => {
  it('mounts a simple text node', () => {
    const root = createRoot(container!);
    root.render(createElement('div', null, 'Hello, World!'));
    expect(container!.childNodes).toHaveLength(1);
    expect(container!.querySelector('div')!.textContent).toBe('Hello, World!');
  });

  it('renders a nested tree with class/id/attributes/style', () => {
    const root = createRoot(container!);
    root.render(
      createElement(
        'div',
        { className: 'app', id: 'root' },
        createElement('h1', null, 'Title'),
        createElement('p', { style: { color: 'red' }, 'data-x': '1' }, 'Body text'),
      ),
    );

    const div = container!.firstElementChild as HTMLDivElement;
    expect(div.tagName).toBe('DIV');
    expect(div.className).toBe('app');
    expect(div.id).toBe('root');

    const h1 = div.querySelector('h1')!;
    expect(h1.textContent).toBe('Title');

    const p = div.querySelector('p')!;
    expect(p.textContent).toBe('Body text');
    expect(p.getAttribute('data-x')).toBe('1');
    expect(p.style.color).toBe('red');
  });

  it('renders boolean and number attributes', () => {
    const root = createRoot(container!);
    root.render(
      createElement('input', { type: 'checkbox', checked: true, disabled: true }),
    );
    const input = container!.querySelector('input')! as HTMLInputElement;
    expect(input.checked).toBe(true);
    expect(input.disabled).toBe(true);
  });

  it('renders Fragments transparently', () => {
    const root = createRoot(container!);
    root.render(
      createElement(
        'ul',
        null,
        createElement(Fragment, null, createElement('li', null, 'a'), createElement('li', null, 'b')),
      ),
    );
    const lis = container!.querySelectorAll('li');
    expect(lis).toHaveLength(2);
    expect(lis[0].textContent).toBe('a');
    expect(lis[1].textContent).toBe('b');
  });

  it('renders arrays of children', () => {
    const root = createRoot(container!);
    root.render(
      createElement('ul', null, ['x', 'y', 'z'].map((c) => createElement('li', { key: c }, c))),
    );
    const lis = container!.querySelectorAll('li');
    expect(lis).toHaveLength(3);
    expect(lis[2].textContent).toBe('z');
  });

  it('supports unmount clearing the container', () => {
    const root = createRoot(container!);
    root.render(createElement('div', null, 'temp'));
    expect(container!.hasChildNodes()).toBe(true);
    root.unmount();
    expect(container!.childNodes).toHaveLength(0);
  });
});