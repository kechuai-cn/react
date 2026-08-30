import {
  REACT_FRAGMENT_TYPE,
  REACT_STRICT_MODE_TYPE,
  REACT_SUSPENSE_TYPE,
  REACT_SUSPENSE_LIST_TYPE,
  REACT_PROFILER_TYPE,
  REACT_ACTIVITY_TYPE,
  isDEV,
  ReactCurrentBatchConfig,
  ReactSharedInternals,
  type ReactNode,
} from '@my/shared';
import { createElement, cloneElement, isValidElement } from './ReactElement.js';
import { Children } from './ReactChildren.js';
import { createContext } from './ReactContext.js';
import { createRef } from './createRef.js';
import { forwardRef } from './ReactForwardRef.js';
import { memo, lazy } from './ReactLazyMemo.js';
import { Component, PureComponent } from './ReactComponent.js';

export { createElement, cloneElement, isValidElement, Children };
export { createContext, createRef, forwardRef, memo, lazy };
export { Component, PureComponent };

// ----- component primitives (as symbols, host-agnostic) -----
export const Fragment = REACT_FRAGMENT_TYPE;
export const StrictMode = REACT_STRICT_MODE_TYPE;
export const Suspense = REACT_SUSPENSE_TYPE;
export const SuspenseList = REACT_SUSPENSE_LIST_TYPE;
export const Profiler = REACT_PROFILER_TYPE;
export const Activity = REACT_ACTIVITY_TYPE;

// ----- hooks -----
export {
  useState,
  useReducer,
  useEffect,
  useLayoutEffect,
  useInsertionEffect,
  useRef,
  useContext,
  useMemo,
  useCallback,
  useId,
  useTransition,
  useDeferredValue,
  useImperativeHandle,
  useDebugValue,
  useSyncExternalStore,
  useActionState,
  useOptimistic,
  use,
  useEffectEvent,
} from './hooks.js';

export function createFactory(type: any) {
  const factory = createElement.bind(null, type) as any;
  factory.type = type;
  return factory;
}

export function cache<Fn extends (...args: any[]) => any>(fn: Fn): Fn {
  if (typeof fn !== 'function') {
    if (isDEV) console.error('MyReact cache(): expects a function.');
    return fn;
  }
  // Client-scope: cache is primarily a Server Component affordance. Provide a
  // minimal per-object memo so calling it remains valid in client code.
  const memoized = new Map<string, any>();
  const wrapped = function (...args: any[]) {
    const key = JSON.stringify(args);
    if (memoized.has(key)) return memoized.get(key);
    const result = fn(...args);
    memoized.set(key, result);
    return result;
  } as Fn;
  (wrapped as any).$$typeof = Symbol.for('react.cache');
  return wrapped;
}

export function startTransition(scope: () => void): void {
  const previousConfig = ReactCurrentBatchConfig.transition;
  ReactCurrentBatchConfig.transition = { isTransition: true };
  try {
    scope();
  } finally {
    ReactCurrentBatchConfig.transition = previousConfig;
  }
}

// ----- public surface parity -----
export const version = '19.2.4';

// Internal shared bucket so DevTools-style delegation can find internals.
export const __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED = ReactSharedInternals;