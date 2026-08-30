import {
  ReactCurrentDispatcher,
  type Dispatcher,
  type Context,
  type RefObject,
} from '@my/shared';

// Default dispatcher used when no renderer is actively rendering a component —
// calling a hook here means it was invoked outside of render (or on the server
// without a renderer), which React reports as an error.
const InvalidHookError = new Error(
  'MyReact: Invalid hook call. Hooks can only be called inside of the body of a function component.',
);

const invalidDispatcher: Dispatcher = {
  useState() {
    throw InvalidHookError;
  },
  useReducer() {
    throw InvalidHookError;
  },
  useEffect() {
    throw InvalidHookError;
  },
  useLayoutEffect() {
    throw InvalidHookError;
  },
  useInsertionEffect() {
    throw InvalidHookError;
  },
  useRef() {
    throw InvalidHookError;
  },
  useContext() {
    throw InvalidHookError;
  },
  useMemo() {
    throw InvalidHookError;
  },
  useCallback() {
    throw InvalidHookError;
  },
  useId() {
    throw InvalidHookError;
  },
  useTransition() {
    throw InvalidHookError;
  },
  useDeferredValue() {
    throw InvalidHookError;
  },
  useImperativeHandle() {
    throw InvalidHookError;
  },
  useDebugValue() {},
  useSyncExternalStore() {
    throw InvalidHookError;
  },
  useActionState() {
    throw InvalidHookError;
  },
  useOptimistic() {
    throw InvalidHookError;
  },
  use() {
    throw InvalidHookError;
  },
  useEffectEvent() {
    throw InvalidHookError;
  },
  useHostTransitionStatus() {
    throw InvalidHookError;
  },
};

// Set the default dispatcher so calling a hook before any render fails clearly.
if (ReactCurrentDispatcher.current === null) {
  ReactCurrentDispatcher.current = invalidDispatcher;
}

export function useState<S>(initialState: S | (() => S)): [S, (nextState: S | ((prev: S) => S)) => void] {
  return ReactCurrentDispatcher!.current!.useState(initialState);
}
export function useReducer<R extends (state: any, action: any) => any>(
  reducer: R,
  initialArg: any,
  init?: (arg: any) => any,
): [ReturnType<R>, (action: any) => void] {
  return ReactCurrentDispatcher!.current!.useReducer(
    reducer,
    initialArg,
    init,
  ) as [ReturnType<R>, (action: any) => void];
}
export function useEffect(create: () => (() => void) | void, deps?: any[]): void {
  return ReactCurrentDispatcher!.current!.useEffect(create, deps);
}
export function useLayoutEffect(create: () => (() => void) | void, deps?: any[]): void {
  return ReactCurrentDispatcher!.current!.useLayoutEffect(create, deps);
}
export function useInsertionEffect(create: () => any, deps?: any[]): void {
  return ReactCurrentDispatcher!.current!.useInsertionEffect(create, deps);
}
export function useRef<T>(initialValue: T): RefObject<T> {
  return ReactCurrentDispatcher!.current!.useRef(initialValue);
}
export function useContext<T>(context: Context<T>): T {
  return ReactCurrentDispatcher!.current!.useContext(context);
}
export function useMemo<T>(factory: () => T, deps?: any[]): T {
  return ReactCurrentDispatcher!.current!.useMemo(factory, deps);
}
export function useCallback<T extends (...args: any) => any>(callback: T, deps?: any[]): T {
  return ReactCurrentDispatcher!.current!.useCallback(callback, deps);
}
export function useId(): string {
  return ReactCurrentDispatcher!.current!.useId();
}
export function useTransition(): [boolean, (fn: () => void) => void] {
  return ReactCurrentDispatcher!.current!.useTransition();
}
export function useDeferredValue<T>(value: T, initialValue?: T): T {
  return ReactCurrentDispatcher!.current!.useDeferredValue(value, initialValue);
}
export function useImperativeHandle<T, R extends T>(ref: RefObject<T> | T | null, create: () => R, deps?: any[]): void {
  return ReactCurrentDispatcher!.current!.useImperativeHandle(ref, create, deps);
}
export function useDebugValue(value: any, formatter?: (value: any) => any): void {
  return ReactCurrentDispatcher!.current!.useDebugValue(value, formatter);
}
export function useSyncExternalStore(
  subscribe: (listener: () => void) => () => void,
  getSnapshot: () => any,
  getServerSnapshot?: () => any,
): any {
  return ReactCurrentDispatcher!.current!.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
export function useActionState<State, Payload>(
  action: (state: State, payload: Payload) => State | Promise<State>,
  initialState: State,
  permalink?: string,
): [State, (payload: Payload) => void, boolean] {
  return ReactCurrentDispatcher!.current!.useActionState(action, initialState, permalink);
}
export function useOptimistic<State>(
  value: State,
  reducer?: (current: State, action: any) => State,
): [State, (action: any) => void] {
  return ReactCurrentDispatcher!.current!.useOptimistic(value, reducer);
}
export function use<T>(usable: T): T {
  return ReactCurrentDispatcher!.current!.use(usable);
}
export function useEffectEvent<T extends (...args: any[]) => any>(callback: T): T {
  return ReactCurrentDispatcher!.current!.useEffectEvent(callback);
}

// Internal: allow the reconciler to install the real client dispatcher.
export function __setDispatcher(d: Dispatcher | null): void {
  ReactCurrentDispatcher.current = d;
}