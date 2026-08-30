// @my/shared — cross-cutting helpers shared across @my packages.
// Zero runtime dependencies.

// Development-mode switch. Bundlers/bundles may flip this at build time.
// Defaults to on so DEV-only asserts and warnings are active during tests/dev.
export let isDEV = true;
export function setIsDEV(value: boolean): void {
  isDEV = value;
}

/** Throws an Error constructed from `format`/args when `condition` is falsy. */
export function invariant(condition: unknown, format: string, ...args: unknown[]): asserts condition {
  if (condition) return;
  let index = 0;
  const message = format.replace(/%s/g, () => String(args[index++]));
  const error = new Error(message);
  error.name = 'Invariant Violation';
  throw error;
}

/** DEV-only warning that never throws. */
export function warn(format: string, ...args: unknown[]): void {
  if (!isDEV) return;
  let index = 0;
  const message = format.replace(/%s/g, () => String(args[index++]));
  // eslint-disable-next-line no-console
  console.error('Warning: %s', message);
}

export const hasOwnProperty = Object.prototype.hasOwnProperty;
export const isArray = Array.isArray;

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Symbol registry keys. Using Symbol.for keeps them stable when multiple
 * copies of @my/react end up in the same process (e.g. dedupe across bundles).
 */
export const REACT_ELEMENT_TYPE: symbol = Symbol.for('react.element');
export const REACT_FRAGMENT_TYPE: symbol = Symbol.for('react.fragment');
export const REACT_PROVIDER_TYPE: symbol = Symbol.for('react.provider');
export const REACT_CONTEXT_TYPE: symbol = Symbol.for('react.context');
export const REACT_FORWARD_REF_TYPE: symbol = Symbol.for('react.forward_ref');
export const REACT_MEMO_TYPE: symbol = Symbol.for('react.memo');
export const REACT_LAZY_TYPE: symbol = Symbol.for('react.lazy');
export const REACT_SUSPENSE_TYPE: symbol = Symbol.for('react.suspense');
export const REACT_SUSPENSE_LIST_TYPE: symbol = Symbol.for('react.suspense_list');
export const REACT_PROFILER_TYPE: symbol = Symbol.for('react.profiler');
export const REACT_STRICT_MODE_TYPE: symbol = Symbol.for('react.strict_mode');
export const REACT_PORTAL_TYPE: symbol = Symbol.for('react.portal');
export const REACT_ACTIVITY_TYPE: symbol = Symbol.for('react.activity');

export type ReactSymbol = symbol;

export function isSimpleObject(value: unknown): boolean {
  if (!isObject(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// ---------------------------------------------------------------------------
// Shared React types (used by both @my/react and @my/react-reconciler).
// ---------------------------------------------------------------------------
export type Key = string | number | null;
export type Ref<T = unknown> =
  | { bivarianceHack(instance: T | null): void }
  | ((instance: T | null) => void)
  | { current: T | null };

export interface ReactElement<
  P = Record<string, any>,
  T = any,
> {
  $$typeof: symbol;
  type: T;
  key: Key;
  ref: any;
  props: P;
  _owner: any;
  _store: { validated: boolean };
  [other: string]: any;
}

export type ReactNode =
  | ReactElement
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | Iterable<ReactNode>;

export type ReactFragment = Iterable<ReactNode>;

export interface ReactPortal extends ReactElement {
  key: null | string;
  children: ReactNode;
  containerInfo: any;
}

export type RendererProviderProps<T> = { value: T; children?: ReactNode };

export interface Context<T> {
  $$typeof: symbol;
  Provider: { $$typeof: symbol; _context: Context<T> };
  Consumer: { $$typeof: symbol; _context: Context<T> };
  _currentValue: T;
  _defaultValue: T;
  _threadCount: number;
}

export interface RefObject<T> {
  current: T | null;
}

export type ComponentType<P = Record<string, any>> =
  | React.FC<P>
  | React.ClassComponent<P>;

export type Thenable<T> = PromiseLike<T> & { status?: unknown; value?: T; reason?: unknown };

export function isValidElementType(type: unknown): boolean {
  return (
    typeof type === 'string' ||
    typeof type === 'function' ||
    type === REACT_FRAGMENT_TYPE ||
    type === REACT_PROFILER_TYPE ||
    type === REACT_STRICT_MODE_TYPE ||
    type === REACT_SUSPENSE_TYPE ||
    type === REACT_SUSPENSE_LIST_TYPE ||
    type === REACT_ACTIVITY_TYPE ||
    typeof type === 'object' &&
      type !== null &&
      ((type as any).$$typeof === REACT_LAZY_TYPE ||
        (type as any).$$typeof === REACT_MEMO_TYPE ||
        (type as any).$$typeof === REACT_PROVIDER_TYPE ||
        (type as any).$$typeof === REACT_CONTEXT_TYPE ||
        (type as any).$$typeof === REACT_FORWARD_REF_TYPE)
  );
}

export function typeOfFiber(object: any): symbol | null {
  if (typeof object === 'object' && object !== null) {
    const $$typeof = (object as any).$$typeof;
    if (
      $$typeof === REACT_ELEMENT_TYPE ||
      $$typeof === REACT_PORTAL_TYPE ||
      $$typeof === REACT_LAZY_TYPE
    ) {
      return $$typeof;
    }
  }
  return null;
}

// namespace merged below for ergonomic use in react package
// eslint-disable-next-line @typescript-eslint/no-namespace
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace React {
    export interface FC<P> {
      (props: P): ReactNode;
      displayName?: string;
    }
    export interface ClassComponent<P> {
      new (props: P): any;
    }
  }
}

// ---------------------------------------------------------------------------
// Current dispatcher / owner / batch-config. Mutable singletons that let
// @my/react's thin hook exports delegate to the reconciler's real mont/update
// implementations without a circular import.
// ---------------------------------------------------------------------------
export interface Dispatcher {
  useState: (initialState: any) => [any, (nextState: unknown) => void];
  useReducer: (reducer: any, initialArg: any, init?: any) => [any, (action: never) => void];
  useEffect: (create: () => any, deps?: any[] | null) => void;
  useLayoutEffect: (create: () => any, deps?: any[] | null) => void;
  useInsertionEffect: (create: () => any, deps?: any[] | null) => void;
  useRef: (initialValue: any) => RefObject<any>;
  useContext: (context: Context<any>) => any;
  useMemo: (factory: () => any, deps?: any[] | null) => any;
  useCallback: (callback: any, deps?: any[] | null) => any;
  useId: () => string;
  useTransition: () => [boolean, (fn: () => void) => void];
  useDeferredValue: (value: any, initialValue?: any) => any;
  useImperativeHandle: (ref: any, create: () => any, deps?: any[] | null) => void;
  useDebugValue: (value: any, formatter?: (value: any) => any) => void;
  useSyncExternalStore: (
    subscribe: (listener: () => void) => () => void,
    getSnapshot: () => any,
    getServerSnapshot?: () => any,
  ) => any;
  useActionState: (action: any, initialState: any, permalink?: any) => [any, any, boolean];
  useOptimistic: (passthrough: any, reducer?: any) => [any, (action: any) => void];
  use: (usable: any) => any;
  useEffectEvent: (callback: any) => any;
  useHostTransitionStatus?: () => any;
}

export const ReactCurrentDispatcher: { current: Dispatcher | null } = { current: null };
export const ReactCurrentOwner: { current: unknown } = { current: null };
export const ReactCurrentBatchConfig: {
  transition: { isTransition: boolean; requestTime?: number } | null;
} = { transition: null };
export const ReactSharedInternals: Record<string, any> = {
  H: null, // set to the client Dispatcher by @my/react on mount
  ReactCurrentDispatcher,
  ReactCurrentOwner,
  ReactCurrentBatchConfig,
  assign(schema: Record<string, unknown>): void {
    Object.assign(ReactSharedInternals, schema);
  },
};