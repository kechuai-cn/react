// @my/react-dom — M10: Actions & Forms.
// Covers useActionState, <form action>, useFormStatus, useOptimistic, and
// requestFormReset. Verifies pending flips during async form actions, the
// action receiving (previousState, formData), optimistic updates rolling back
// once real data arrives, a child reading the parent form's pending status,
// and form reset to the initial field values.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  createElement, useState, useActionState, useOptimistic, useRef,
} from '@my/react';
import { createRoot } from '@my/react-dom/client';
import { useFormStatus, requestFormReset } from '@my/react-dom';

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

function submit(container: Element): void {
  const form = container.querySelector('form')!;
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

describe('useActionState + <form action>', () => {
  it('flips pending while an async form action runs, then commits the state', async () => {
    function App() {
      const [state, formAction, isPending] = useActionState(
        async (prev: number, formData: FormData) => {
          await new Promise((r) => setTimeout(r, 60));
          return prev + 1;
        },
        0,
      );
      return createElement(
        'form',
        { action: formAction },
        createElement('button', { type: 'submit' }, 'go'),
        createElement('p', null, `state=${state} pending=${isPending}`),
      );
    }
    renderTree(createElement(App));
    expect(container!.textContent).toContain('state=0 pending=false');

    submit(container!);

    // The pending:true render commits before the 60ms action settles.
    await vi.waitFor(() => {
      expect(container!.textContent).toContain('state=0 pending=true');
    });
    // Once the action settles, the new state commits and pending clears.
    await vi.waitFor(() => {
      expect(container!.textContent).toContain('state=1 pending=false');
    });
  });

  it('passes the previous state and the form data to the action', async () => {
    let seen: any = null;
    function App() {
      const [state, formAction] = useActionState(
        async (prev: string, formData: FormData) => {
          seen = { prev, name: formData.get('name') };
          return prev + String(formData.get('name'));
        },
        'hello',
      );
      return createElement(
        'form',
        { action: formAction },
        createElement('input', { name: 'name', defaultValue: 'x' }),
        createElement('button', { type: 'submit' }, 'go'),
        createElement('p', null, state),
      );
    }
    renderTree(createElement(App));
    expect(container!.textContent).toContain('hello');

    submit(container!);

    await vi.waitFor(() => {
      expect(container!.textContent).toContain('hellox');
    });
    expect(seen).not.toBeNull();
    expect(seen.prev).toBe('hello');
    expect(seen.name).toBe('x');
  });
});

describe('useFormStatus', () => {
  it('child reads the parent form pending status during a submit', async () => {
    function Status() {
      return createElement('p', null, 'pending=' + useFormStatus().pending);
    }
    function Form_() {
      const [n, formAction] = useActionState(
        async (prev: number) => {
          await new Promise((r) => setTimeout(r, 60));
          return prev + 1;
        },
        0,
      );
      return createElement(
        'form',
        { action: formAction },
        createElement(Status),
        createElement('button', { type: 'submit' }, 'go'),
        createElement('span', null, `n=${n}`),
      );
    }
    renderTree(createElement(Form_));
    expect(container!.textContent).toContain('pending=false');

    submit(container!);

    await vi.waitFor(() => {
      expect(container!.textContent).toContain('pending=true');
    });
    await vi.waitFor(() => {
      expect(container!.textContent).toContain('pending=false');
    });
  });
});

describe('useOptimistic', () => {
  it('shows optimistic items during the action and rolls back to real data', async () => {
    function App() {
      const [items, setItems] = useState<string[]>(['initial']);
      const [optimistic, addOptimistic] = useOptimistic<string[], string>(
        items,
        (list, item) => list.concat(item),
      );
      const [, formAction] = useActionState(
        async (prev: number) => {
          // Optimistically append before the async work completes.
          addOptimistic('optimistic-item');
          await new Promise((r) => setTimeout(r, 60));
          setItems((p) => p.concat('server-item'));
          return prev;
        },
        0,
      );
      return createElement(
        'form',
        { action: formAction },
        createElement(
          'ul',
          null,
          optimistic.map((i) => createElement('li', { key: i }, i)),
        ),
        createElement('button', { type: 'submit' }, 'go'),
      );
    }
    renderTree(createElement(App));
    expect(container!.textContent).toContain('initial');
    expect(container!.textContent).not.toContain('optimistic-item');

    submit(container!);

    // The optimistic item appears while the action is in flight...
    await vi.waitFor(() => {
      expect(container!.textContent).toContain('optimistic-item');
    });
    // ...and rolls back once the authoritative data arrives.
    await vi.waitFor(() => {
      expect(container!.textContent).toContain('server-item');
      expect(container!.textContent).not.toContain('optimistic-item');
    });
  });
});

describe('requestFormReset', () => {
  it('resets the form fields to their initial values after a submit', async () => {
    function App() {
      const formRef = useRef<HTMLFormElement>(null);
      const [, formAction] = useActionState(
        async (prev: number) => {
          await new Promise((r) => setTimeout(r, 40));
          requestFormReset(formRef.current);
          return prev;
        },
        0,
      );
      return createElement(
        'form',
        { ref: formRef, action: formAction },
        createElement('input', { name: 'q', defaultValue: 'initial' }),
        createElement('button', { type: 'submit' }, 'go'),
      );
    }
    renderTree(createElement(App));
    const input = container!.querySelector('input')! as HTMLInputElement;
    expect(input.value).toBe('initial');

    input.value = 'typed';
    expect(input.value).toBe('typed');

    submit(container!);

    await vi.waitFor(() => {
      expect(input.value).toBe('initial');
    });
  });
});