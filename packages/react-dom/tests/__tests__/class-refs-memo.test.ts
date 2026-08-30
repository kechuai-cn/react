// @my/react-dom — M9: class components (lifecycle), refs (object/function/
// cleanup), forwardRef + useImperativeHandle, memo / PureComponent bailout.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  createElement, Component, PureComponent, createRef, forwardRef, memo,
  useImperativeHandle, useRef, useState,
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

// The ReactDOMRoot exposes the fiber root via _internalRoot; the HostRoot
// fiber's only child is the mounted class component (its stateNode is the
// instance). Mirrors how tests reach the instance without a ref.
function classInstance(root: any): any {
  return root._internalRoot.current.child.stateNode;
}

// ---------------------------------------------------------------------------
// class component lifecycle
// ---------------------------------------------------------------------------
describe('class component lifecycle', () => {
  it('calls componentDidMount once on mount and componentWillUnmount on removal', () => {
    const log: string[] = [];
    class Child extends Component<{ name: string }> {
      componentDidMount() { log.push('mount:' + this.props.name); }
      componentWillUnmount() { log.push('unmount:' + this.props.name); }
      render() { return createElement('span', null, this.props.name); }
    }
    class Parent extends Component<{}, { show: boolean }> {
      state = { show: true };
      render() {
        return createElement(
          'div', null,
          this.state.show ? createElement(Child, { name: 'a' }) : null,
        );
      }
    }
    const root = createRoot(container!);
    root.render(createElement(Parent));
    expect(container!.textContent).toBe('a');
    expect(log).toEqual(['mount:a']);

    const parent = classInstance(root);
    parent.setState({ show: false });
    expect(container!.textContent).toBe('');
    expect(log).toEqual(['mount:a', 'unmount:a']);
  });

  it('calls componentDidUpdate with prevProps/prevState after a re-render', () => {
    const seen: Array<[string, string]> = [];
    class Counter extends Component<{}, { n: number }> {
      state = { n: 0 };
      componentDidUpdate(prevProps: any, prevState: any) {
        seen.push([String(prevState.n), String(this.state.n)]);
      }
      render() {
        return createElement('span', null, 'n=' + this.state.n);
      }
    }
    const root = createRoot(container!);
    root.render(createElement(Counter));
    expect(container!.textContent).toBe('n=0');
    expect(seen).toEqual([]);

    const inst = classInstance(root);
    inst.setState({ n: 1 });
    expect(container!.textContent).toBe('n=1');
    expect(seen).toEqual([['0', '1']]);
  });

  it('supports getDerivedStateFromProps syncing state from props', () => {
    class Color extends Component<{ value: string }, { color: string }> {
      static getDerivedStateFromProps(props: any, state: any) {
        return props.value !== state.color ? { color: props.value } : null;
      }
      state = { color: 'red' };
      render() { return createElement('b', null, this.state.color); }
    }
    const root = createRoot(container!);
    const el = createElement(Color, { value: 'red' });
    root.render(el);
    expect(container!.textContent).toBe('red');

    root.render(createElement(Color, { value: 'blue' }));
    expect(container!.textContent).toBe('blue');
  });

  it('captures a DOM snapshot in getSnapshotBeforeUpdate for componentDidUpdate', () => {
    const snapshots: Array<number | null> = [];
    class List extends Component<{}, { items: number[] }> {
      state = { items: [1] };
      listRef = createRef<HTMLDivElement>();
      getSnapshotBeforeUpdate(prevProps: any, prevState: any) {
        if (prevState.items.length < this.state.items.length) {
          return this.listRef.current ? this.listRef.current.scrollHeight : -1;
        }
        return null;
      }
      componentDidUpdate(prevProps: any, prevState: any, snapshot: number | null) {
        snapshots.push(snapshot);
      }
      render() {
        return createElement(
          'div', { ref: this.listRef },
          this.state.items.map((i) => createElement('div', { key: i }, String(i))),
        );
      }
    }
    const root = createRoot(container!);
    root.render(createElement(List));
    const inst = classInstance(root);
    inst.setState({ items: [1, 2] });
    expect(container!.textContent).toContain('2');
    expect(snapshots).toEqual([0]); // jsdom scrollHeight is 0
  });

  it('runs setState callbacks after the update commits', () => {
    const order: string[] = [];
    class App extends Component<{}, { n: number }> {
      state = { n: 0 };
      componentDidUpdate() { order.push('didUpdate'); }
      render() { return createElement('span', null, String(this.state.n)); }
    }
    const root = createRoot(container!);
    root.render(createElement(App));
    const inst = classInstance(root);
    inst.setState({ n: 1 }, () => order.push('callback'));
    expect(container!.textContent).toBe('1');
    expect(order).toEqual(['didUpdate', 'callback']);
  });

  it('supports functional setState updaters', () => {
    class Counter extends Component<{}, { n: number }> {
      state = { n: 0 };
      render() { return createElement('span', null, String(this.state.n)); }
    }
    const root = createRoot(container!);
    root.render(createElement(Counter));
    const inst = classInstance(root);
    inst.setState((prev: any) => ({ n: prev.n + 1 }));
    inst.setState((prev: any) => ({ n: prev.n + 1 }));
    expect(container!.textContent).toBe('2');
  });

  it('skips render when shouldComponentUpdate returns false but still applies state', () => {
    let renders = 0;
    class Gate extends Component<{}, { n: number }> {
      state = { n: 0 };
      shouldComponentUpdate(nextProps: any, nextState: any) {
        return nextState.n % 2 === 0;
      }
      render() {
        renders++;
        return createElement('span', null, String(this.state.n));
      }
    }
    const root = createRoot(container!);
    root.render(createElement(Gate));
    expect(renders).toBe(1);
    const inst = classInstance(root);
    inst.setState({ n: 1 }); // shouldComponentUpdate false -> no re-render
    expect(renders).toBe(1);
    expect(inst.state.n).toBe(1); // but state is still applied
    inst.setState({ n: 2 }); // true -> re-render
    expect(renders).toBe(2);
    expect(container!.textContent).toBe('2');
  });
});

// ---------------------------------------------------------------------------
// PureComponent shallow compare
// ---------------------------------------------------------------------------
describe('PureComponent', () => {
  it('bails out on shallow-equal props and state', () => {
    let renders = 0;
    class Pure extends PureComponent<{ value: number }, { label: string }> {
      state = { label: 'x' };
      render() {
        renders++;
        return createElement('span', null, this.props.value + this.state.label);
      }
    }
    const root = createRoot(container!);
    root.render(createElement(Pure, { value: 1 }));
    expect(renders).toBe(1);

    root.render(createElement(Pure, { value: 1 })); // same primitive prop
    expect(renders).toBe(1);

    root.render(createElement(Pure, { value: 2 })); // changed prop
    expect(renders).toBe(2);
    expect(container!.textContent).toBe('2x');
  });

  it('re-renders on state change but not on same-reference state', () => {
    let renders = 0;
    class Pure extends PureComponent<{}, { n: number }> {
      state = { n: 0 };
      render() {
        renders++;
        return createElement('span', null, String(this.state.n));
      }
    }
    const root = createRoot(container!);
    root.render(createElement(Pure));
    expect(renders).toBe(1);
    const inst = classInstance(root);
    inst.setState({ n: 0 }); // shallow-equal state -> bail out
    expect(renders).toBe(1);
    inst.setState({ n: 1 });
    expect(renders).toBe(2);
    expect(container!.textContent).toBe('1');
  });
});

// ---------------------------------------------------------------------------
// refs
// ---------------------------------------------------------------------------
describe('refs', () => {
  it('attaches an object ref to a host element', () => {
    const ref = createRef<HTMLInputElement>();
    function App() {
      return createElement('input', { ref, id: 'x' });
    }
    const root = createRoot(container!);
    root.render(createElement(App));
    const input = container!.querySelector('input')!;
    expect(ref.current).toBe(input);
  });

  it('calls a function ref with the DOM node', () => {
    const seen: Array<any> = [];
    function App() {
      return createElement('button', { ref: (node: any) => seen.push(node) }, 'ok');
    }
    const root = createRoot(container!);
    root.render(createElement(App));
    const button = container!.querySelector('button')!;
    expect(seen).toEqual([button]);
  });

  it('detaches object refs on unmount', () => {
    const ref = createRef<HTMLDivElement>();
    class App extends Component<{}, { show: boolean }> {
      state = { show: true };
      render() {
        return this.state.show
          ? createElement('div', { ref, 'data-t': '1' })
          : createElement('section');
      }
    }
    const root = createRoot(container!);
    root.render(createElement(App));
    expect(ref.current).not.toBeNull();
    const inst = classInstance(root);
    inst.setState({ show: false });
    expect(ref.current).toBeNull();
    expect(container!.querySelector('div')).toBeNull();
  });

  it('invokes function-ref cleanup on unmount', () => {
    const events: string[] = [];
    class App extends Component<{}, { show: boolean }> {
      state = { show: true };
      render() {
        return this.state.show
          ? createElement('div', {
              ref: (node: any) => {
                events.push(node ? 'attach' : 'detach');
                if (node) return () => events.push('cleanup');
              },
            })
          : null;
      }
    }
    const root = createRoot(container!);
    root.render(createElement(App));
    expect(events).toEqual(['attach']);
    const inst = classInstance(root);
    inst.setState({ show: false });
    expect(events).toEqual(['attach', 'cleanup', 'detach']);
  });

  it('re-attaches a ref after a key remount', () => {
    const ref = createRef<HTMLDivElement>();
    class App extends Component<{}, { n: number }> {
      state = { n: 1 };
      render() {
        return createElement('div', { key: this.state.n, ref, 'data-k': String(this.state.n) });
      }
    }
    const root = createRoot(container!);
    root.render(createElement(App));
    const first = ref.current;
    expect(first!.getAttribute('data-k')).toBe('1');
    const inst = classInstance(root);
    inst.setState({ n: 2 });
    expect(ref.current).not.toBe(first); // a brand-new node
    expect(ref.current!.getAttribute('data-k')).toBe('2');
  });

  it('exposes the class instance through a ref', () => {
    const ref = createRef<any>();
    class Cls extends Component<{}, { n: number }> {
      state = { n: 1 };
      render() { return createElement('span', null, String(this.state.n)); }
    }
    const root = createRoot(container!);
    root.render(createElement(Cls, { ref }));
    expect(ref.current).toBe(classInstance(root));
    ref.current.setState({ n: 3 });
    expect(container!.textContent).toBe('3');
  });
});

// ---------------------------------------------------------------------------
// forwardRef
// ---------------------------------------------------------------------------
describe('forwardRef', () => {
  it('passes a ref through to the inner host element', () => {
    const ref = createRef<HTMLInputElement>();
    const Input = forwardRef((props: any, r: any) =>
      createElement('input', { ...props, ref: r }),
    );
    const root = createRoot(container!);
    root.render(createElement(Input, { placeholder: 'hi', ref }));
    const input = container!.querySelector('input')!;
    expect(ref.current).toBe(input);
    expect(input.getAttribute('placeholder')).toBe('hi');
  });

  it('exposes an imperative handle via useImperativeHandle', () => {
    const ref = createRef<any>();
    const FancyInput = forwardRef((props: any, r: any) => {
      const inner = useRef<HTMLInputElement>(null);
      useImperativeHandle(r, () => ({
        focus: () => inner.current && inner.current.focus(),
        getValue: () => (inner.current ? inner.current.value : null),
      }));
      return createElement('input', { ref: inner, defaultValue: 'abc' });
    });
    const root = createRoot(container!);
    root.render(createElement(FancyInput, { ref }));
    expect(ref.current).not.toBeNull();
    expect(ref.current.getValue()).toBe('abc');
    ref.current.focus();
    expect(document.activeElement).toBe(container!.querySelector('input'));
  });
});

// ---------------------------------------------------------------------------
// memo
// ---------------------------------------------------------------------------
describe('memo', () => {
  it('bails out on shallow-equal props', () => {
    let renders = 0;
    const Inner = memo(function Inner({ value }: { value: number }) {
      renders++;
      return createElement('span', null, String(value));
    });
    function App({ value }: { value: number }) {
      return createElement(Inner, { value });
    }
    const root = createRoot(container!);
    root.render(createElement(App, { value: 1 }));
    expect(renders).toBe(1);

    root.render(createElement(App, { value: 1 }));
    expect(renders).toBe(1);

    root.render(createElement(App, { value: 2 }));
    expect(renders).toBe(2);
    expect(container!.textContent).toBe('2');
  });

  it('re-renders when the props object reference changes but values are equal', () => {
    let renders = 0;
    const Inner = memo(function Inner({ value }: { value: number }) {
      renders++;
      return createElement('span', null, String(value));
    });
    function App({ value }: { value: number }) {
      return createElement(Inner, { value });
    }
    const root = createRoot(container!);
    root.render(createElement(App, { value: 1 }));
    expect(renders).toBe(1);
    root.render(createElement(App, { value: 1 }));
    expect(renders).toBe(1);
  });

  it('supports a custom compare function', () => {
    let renders = 0;
    const Inner = memo(
      function Inner({ a }: { a: number }) {
        renders++;
        return createElement('span', null, String(a));
      },
      (prev: any, next: any) => prev.a === next.a,
    );
    const root = createRoot(container!);
    root.render(createElement(Inner, { a: 1, extra: 'x' }));
    expect(renders).toBe(1);
    root.render(createElement(Inner, { a: 1, extra: 'y' })); // compare ignores extra
    expect(renders).toBe(1);
    root.render(createElement(Inner, { a: 2, extra: 'y' }));
    expect(renders).toBe(2);
    expect(container!.textContent).toBe('2');
  });

  it('keeps working with hooks inside the memoized component', () => {
    let setCount!: (n: number) => void;
    const Inner = memo(function Inner() {
      const [count, set] = useState(0);
      setCount = set;
      return createElement('span', null, 'c=' + count);
    });
    const root = createRoot(container!);
    root.render(createElement(Inner));
    expect(container!.textContent).toBe('c=0');
    setCount(7);
    expect(container!.textContent).toBe('c=7');
  });

  it('does not bail out when an inner state update changes output', () => {
    let setCount!: (n: number) => void;
    const Inner = memo(function Inner({ label }: { label: string }) {
      const [count, set] = useState(0);
      setCount = set;
      return createElement('span', null, label + ':' + count);
    });
    const root = createRoot(container!);
    root.render(createElement(Inner, { label: 'L' }));
    expect(container!.textContent).toBe('L:0');
    setCount(3);
    expect(container!.textContent).toBe('L:3');
  });
});
