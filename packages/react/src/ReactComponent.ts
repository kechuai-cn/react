import { isDEV, type ReactNode } from '@my/shared';

export interface Updater<Inst, State> {
  isMounted(inst: Inst): boolean;
  enqueueSetState(
    inst: Inst,
    partialState: State | ((prev: State, props: any) => State),
    callback?: () => void,
  ): void;
  enqueueReplaceState(inst: Inst, state: State, callback?: () => void): void;
  enqueueForceUpdate(inst: Inst, callback?: () => void): void;
}

// Default updater used before React attaches a real one (e.g. the reconciler
// injects an updater at construction time). Mirrors React's "no renderer in
// act" guard so using setState outside a mounted renderer errors clearly.
const NoopUpdater: Updater<any, any> = {
  isMounted(): boolean {
    return false;
  },
  enqueueSetState(inst, payload, callback) {
    throw new Error('MyReact: Can only update a mounted or mounting component.');
  },
  enqueueReplaceState(inst, payload, callback) {
    throw new Error('MyReact: Can only update a mounted or mounting component.');
  },
  enqueueForceUpdate(inst, callback) {
    throw new Error('MyReact: Can only update a mounted or mounting component.');
  },
};

class ReactComponent<Props, State> {
  props: Props;
  state: State;
  context: unknown;
  refs: Record<string, unknown>;
  updater: Updater<this, State>;
  _reactInternals: any;
  // binding cache (instance.getSnapshot -> this) used by mount helper
  static isReactComponent: unknown = true;

  constructor(props: Props, context?: unknown) {
    this.props = props;
    this.context = context;
    this.refs = {};
    this.updater = NoopUpdater;
    this.state = {} as State;
  }

  setState(partialState: State | ((prev: State, props: Props) => State), callback?: () => void): void {
    if (
      partialState === null ||
      partialState === undefined ||
      typeof partialState === 'object' ||
      typeof partialState === 'function'
    ) {
      this.updater.enqueueSetState(this, partialState, callback);
    } else if (isDEV) {
      console.error('MyReact setState(...): takes an object or function.');
    }
  }

  forceUpdate(callback?: () => void): void {
    this.updater.enqueueForceUpdate(this, callback);
  }

  render(): ReactNode {
    throw new Error(
      'MyReact.Component subclasses must define a render() method.',
    );
  }
}

class ReactPureComponent<Props, State> extends ReactComponent<Props, State> {
  shouldComponentUpdate(nextProps: Props, nextState: State): boolean {
    return !shallowEqual(this.props, nextProps) || !shallowEqual(this.state, nextState);
  }
}

// Shallow equality of plain props/state objects (React's shallowEqual): same
// reference, or equal key sets where every value is Object.is-equal.
export function shallowEqual(objA: any, objB: any): boolean {
  if (Object.is(objA, objB)) return true;
  if (
    typeof objA !== 'object' || objA === null ||
    typeof objB !== 'object' || objB === null
  ) {
    return false;
  }
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
    if (!Object.is(objA[key], objB[key])) return false;
  }
  return true;
}

export { ReactComponent as Component, ReactPureComponent as PureComponent };