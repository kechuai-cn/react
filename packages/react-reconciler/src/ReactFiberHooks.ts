import {
  ReactCurrentDispatcher,
  ReactCurrentBatchConfig,
  ReactSharedInternals,
  isDEV,
  type Dispatcher,
  type Context,
  type RefObject,
} from '@my/shared';
import type { Fiber } from './ReactFiber.js';
import { createWorkInProgress } from './ReactFiber.js';
import type { Lane } from './ReactLanes.js';
import { SyncLane, NoLane, IdleLane, getNextTransitionLane } from './ReactLanes.js';
import { Passive } from './ReactFiberFlags.js';
import { LayoutMask } from './ReactFiberFlags.js';
import { isArray, typeOfFiber, REACT_CONTEXT_TYPE } from '@my/shared';
import { ReactBridges } from './ReactBridges.js';
import { readContext, prepareToReadContext, propagateContextChange } from './ReactFiberContext.js';
import { HostRoot } from './ReactWorkTags.js';

// ---------------------------------------------------------------------------
// HostTransitionContext — drives Form Actions (M10).
// Its value is null (no pending form action) or a FormStatus object:
//   { isPending, data, method, action }.
// useFormStatus reads it via useHostTransitionStatus(); useActionState's
// isPending reflects the nearest pending form transition.
// ---------------------------------------------------------------------------
export const HostTransitionContext: Context<any> = {
  $$typeof: REACT_CONTEXT_TYPE,
  Provider: null as any,
  Consumer: null as any,
  _currentValue: null,
  _defaultValue: null,
  _threadCount: 0,
};

function setFormStatus(status: any): void {
  HostTransitionContext._currentValue = status;
}
function getHostRootFiber(fiber: Fiber | null): Fiber | null {
  let node: Fiber | null = fiber;
  while (node !== null && node.tag !== HostRoot) node = node.return;
  return node;
}

// ---------------------------------------------------------------------------
// Per-fiber rendering state
// ---------------------------------------------------------------------------
let currentlyRenderingFiber: Fiber | null = null;
let workInProgressHook: Hook | null = null;
let currentHook: Hook | null = null;
let renderLanes: Lane = 0;
let isMountPhase = false;
let didScheduleRenderPhaseUpdate = false;
let pendingRenderingHooks: any = null;

// When non-null, dispatchSetState uses this lane instead of deriving one. Used
// by useTransition to schedule setPending(false) at the Idle lane so the
// pending-clear always renders AFTER the transition's own (higher-priority)
// lanes — the round-robin transition lanes alone cannot guarantee that order.
let forcedUpdateLane: Lane | null = null;
function withForcedLane<T>(lane: Lane, fn: () => T): T {
  const prev = forcedUpdateLane;
  forcedUpdateLane = lane;
  try {
    return fn();
  } finally {
    forcedUpdateLane = prev;
  }
}

type Update<State = any> = {
  lane: Lane;
  action: any;
  eagerReducer: any;
  eagerState: any;
  next: Update<State> | null;
};

type UpdateQueue<State> = {
  dispatch: ((action: any) => void) | null;
  lastRenderedReducer: ((state: State, action: any) => State) | null;
  lastRenderedState: State | null;
  pending: Update<State> | null;
  lanes?: number;
};

type Hook = {
  memoizedState: any;
  baseState: any;
  baseQueue: Update | null;
  queue: UpdateQueue<any> | null;
  next: Hook | null;
};

type Effect = {
  tag: number;
  create: () => any;
  destroy: (() => void) | null;
  deps: Array<any> | null;
  next: Effect | null;
};

export const HookHasEffect = 1;
export const HookLayout = 2;
export const HookPassive = 4;
export const HookInsertion = 8;

function basicStateReducer(state: any, action: any): any {
  return typeof action === 'function' ? action(state) : action;
}

function mountWorkInProgressHook(): Hook {
  const hook: Hook = {
    memoizedState: null,
    baseState: null,
    baseQueue: null,
    queue: null,
    next: null,
  };
  if (workInProgressHook === null) {
    currentlyRenderingFiber!.memoizedState = hook;
  } else {
    workInProgressHook.next = hook;
  }
  workInProgressHook = hook;
  return workInProgressHook;
}

function updateWorkInProgressHook(): Hook {
  if (currentHook === null) {
    currentHook = currentlyRenderingFiber!.alternate?.memoizedState ?? null;
  }
  let nextCurrentHook = currentHook ? currentHook.next : null;
  let nextWorkInProgressHook: Hook | null;
  if (workInProgressHook !== null) {
    nextWorkInProgressHook = workInProgressHook.next;
  } else {
    nextWorkInProgressHook = null;
  }
  if (nextWorkInProgressHook !== null) {
    // clone for update reuse
    workInProgressHook = nextWorkInProgressHook;
    nextCurrentHook = currentHook ? currentHook.next : null;
  } else if (currentHook !== null) {
    // Reuse existing hook
    const newHook: Hook = {
      memoizedState: currentHook.memoizedState,
      baseState: currentHook.baseState,
      baseQueue: currentHook.baseQueue,
      queue: currentHook.queue,
      next: null,
    };
    if (pendingRenderingHooks === null) {
      pendingRenderingHooks = newHook;
    } else {
      // append
      let last = pendingRenderingHooks;
      while (last.next) last = last.next;
      last.next = newHook;
    }
    workInProgressHook = newHook;
  }
  currentHook = nextCurrentHook;
  return workInProgressHook!;
}

function createWorkInProgressHookList(): void {
  pendingRenderingHooks = null;
}

function isThenable(value: any): boolean {
  return value !== null && (typeof value === 'object' || typeof value === 'function') && typeof value.then === 'function';
}

function ensureRenderingHook(): void {
  if (currentlyRenderingFiber === null) {
    throw new Error(
      'MyReact Hooks can only be called inside of the body of a function component.',
    );
  }
}

function scheduleUpdate(fiber: Fiber, lane: Lane): void {
  if (ReactBridges.scheduleUpdateOnFiber) {
    ReactBridges.scheduleUpdateOnFiber(fiber, lane);
  }
}

function dispatchSetState<S, A>(fiber: Fiber, queue: UpdateQueue<S>, action: A): void {
  const lane = forcedUpdateLane !== null ? forcedUpdateLane : isRenderingInsideTransition() ? getTransitionLane() : pickUrgentLane();
  const update: Update<S> = {
    lane,
    action,
    eagerReducer: null,
    eagerState: null,
    next: null,
  };
  const last = queue.pending;
  if (last === null) {
    update.next = update;
  } else {
    update.next = last.next;
    last.next = update;
  }
  queue.pending = update;
  const alternate = fiber.alternate;
  // Stamp the pending lane so the next render does not bail out (the fiber is
  // reused with identical props; without a lane, beginWork skips it and the
  // update is never re-read). createWorkInProgress copies current.lanes.
  fiber.lanes |= lane;
  if (alternate !== null) alternate.lanes |= lane;
  if (alternate !== null && alternate === currentlyRenderingFiber) {
    didScheduleRenderPhaseUpdate = true;
  }
  if (fiber === currentlyRenderingFiber) {
    didScheduleRenderPhaseUpdate = true;
    return;
  }
  scheduleUpdate(fiber, lane);
}

function isRenderingInsideTransition(): boolean {
  return !!ReactCurrentBatchConfig.transition;
}

function getTransitionLane(): Lane {
  if (ReactBridges.getNextLaneForTransitions) {
    return ReactBridges.getNextLaneForTransitions();
  }
  return getNextTransitionLane();
}

function pickUrgentLane(): Lane {
  return SyncLane;
}

// ---------------------------------------------------------------------------
// update queue processing
// ---------------------------------------------------------------------------
// Applies only the updates whose lane is included in the current render lanes
// and carries the rest over via hook.baseQueue (so a transition update pending
// during an urgent render is re-applied once the transition renders). Mirrors
// React's processUpdateQueue lane-filtering + baseQueue carry-forward.
function processUpdateQueue<State>(
  hook: Hook,
  queue: UpdateQueue<State>,
  reducer: (state: State, action: any) => State,
  isUpdate: boolean,
): State {
  let state: State;
  if (isUpdate) {
    state = hook.baseState as State;
  } else {
    state = hook.memoizedState as State;
  }
  const pending = queue.pending;

  // Merge carried-over updates (hook.baseQueue, circular) with fresh pending
  // updates (queue.pending, circular) into a single list headed at `first`.
  let first: Update | null;
  const baseQueue = hook.baseQueue;
  if (baseQueue !== null) {
    first = baseQueue;
    if (pending !== null) {
      let last = baseQueue;
      while (last.next !== baseQueue) last = last.next!;
      last.next = pending.next;
      pending.next = baseQueue;
    }
  } else if (pending !== null) {
    first = pending.next;
  } else {
    first = null;
  }

  if (first === null) {
    return state;
  }

  let update = first;
  let newState = state;
  let newBaseState: State | null = null;
  let newBaseQueueFirst: Update | null = null;
  let newBaseQueueLast: Update | null = null;
  let guards = 0;
  do {
    const updateLane = update.lane;
    const isIncluded = updateLane === NoLane || (updateLane & renderLanes) !== 0;
    if (!isIncluded) {
      // Priority insufficient for this render — skip the action but carry the
      // update (and everything after it) forward from the current base state.
      const clone: Update = { ...update, next: null };
      if (newBaseQueueLast === null) {
        newBaseQueueFirst = clone;
        newBaseQueueLast = clone;
        newBaseState = newState;
      } else {
        newBaseQueueLast.next = clone;
        newBaseQueueLast = clone;
      }
    } else {
      if (newBaseQueueLast !== null) {
        // A previous update was skipped; keep this one for the next render too.
        const clone: Update = { ...update, next: null };
        newBaseQueueLast.next = clone;
        newBaseQueueLast = clone;
      }
      newState = reducer(newState, update.action);
    }
    guards++;
    update = update.next!;
  } while (update !== null && update !== first && guards < 1000);

  queue.pending = null;
  queue.lastRenderedState = newState;
  if (newBaseQueueLast !== null) {
    newBaseQueueLast.next = newBaseQueueFirst;
    hook.baseQueue = newBaseQueueFirst;
    hook.baseState = newBaseState === null ? newState : newBaseState;
  } else {
    hook.baseQueue = null;
    hook.baseState = newState;
  }
  return newState;
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------
function pushEffect(tag: number, create: () => any, deps: Array<any> | null, destroy?: (() => void) | null): Effect {
  const effect: Effect = {
    tag,
    create,
    destroy: destroy ?? null,
    deps,
    next: null,
  };
  let componentUpdateQueue = currentlyRenderingFiber!.updateQueue as any;
  if (componentUpdateQueue === null) {
    componentUpdateQueue = { lastEffect: null, effectsBeforePaint: null };
    currentlyRenderingFiber!.updateQueue = componentUpdateQueue;
  }
  const lastEffect = componentUpdateQueue.lastEffect;
  if (lastEffect === null) {
    effect.next = effect;
    componentUpdateQueue.lastEffect = effect;
  } else {
    const firstEffect = lastEffect.next!;
    lastEffect.next = effect;
    effect.next = firstEffect;
    componentUpdateQueue.lastEffect = effect;
  }
  return effect;
}

function areHookInputsEqual(nextDeps: Array<any> | null | undefined, prevDeps: Array<any> | null | undefined): boolean {
  if (prevDeps === null || prevDeps === undefined) return false;
  if (nextDeps === null || nextDeps === undefined) return false;
  if (nextDeps.length !== prevDeps.length) return false;
  for (let i = 0; i < prevDeps.length && i < nextDeps.length; i++) {
    if (Object.is(nextDeps[i], prevDeps[i])) {
      continue;
    }
    return false;
  }
  return true;
}

function updateEffectImpl(fiberFlags: number, hookFlags: number, create: () => any, deps: Array<any> | undefined | null): void {
  const hook = updateWorkInProgressHook();
  const nextDeps = deps === undefined ? null : deps;
  let destroy: (() => void) | null = null;
  // updateWorkInProgressHook() returns a clone whose memoizedState is the
  // PREVIOUS value (the previously-created Effect), since currentHook is
  // advanced past it during the call.
  const prevHookState = hook.memoizedState as Effect | null | undefined;
  if (prevHookState != null && typeof prevHookState === 'object' && prevHookState.tag !== undefined) {
    const prevEffect = prevHookState as Effect;
    destroy = prevEffect.destroy;
    if (areHookInputsEqual(nextDeps, prevEffect.deps)) {
      // Deps unchanged → retain the effect without scheduling a re-run.
      hook.memoizedState = pushEffect(hookFlags & ~HookHasEffect, create, nextDeps, destroy);
      return;
    }
  }
  currentlyRenderingFiber!.flags |= fiberFlags;
  hook.memoizedState = pushEffect(hookFlags, create, nextDeps, destroy);
}

function mountEffectImpl(fiberFlags: number, hookFlags: number, create: () => any, deps: Array<any> | undefined | null): void {
  const hook = mountWorkInProgressHook();
  const nextDeps = deps === undefined ? null : deps;
  currentlyRenderingFiber!.flags |= fiberFlags;
  hook.memoizedState = pushEffect(hookFlags, create, nextDeps, null);
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------
function mountState<S>(initialState: S | (() => S)): [S, (action: any) => void] {
  const hook = mountWorkInProgressHook();
  let state = initialState as S;
  if (typeof initialState === 'function') {
    // React invokes the lazy initializer exactly once at mount.
    state = (initialState as () => S)();
  }
  hook.memoizedState = state;
  hook.baseState = state;
  const queue: UpdateQueue<S> = {
    pending: null,
    lanes: 0,
    dispatch: null,
    lastRenderedReducer: basicStateReducer,
    lastRenderedState: state,
  };
  hook.queue = queue;
  const dispatch = (dispatchSetState as any).bind(null, currentlyRenderingFiber, queue);
  queue.dispatch = dispatch;
  return [hook.memoizedState, dispatch];
}

function updateState<S>(initialState: S | (() => S)): [S, (action: any) => void] {
  return updateReducer(basicStateReducer, initialState, undefined);
}

function mountReducer<S, I, A>(reducer: (state: S, action: A) => S, initialArg: I, init?: (a: I) => S): [S, (action: A) => void] {
  const hook = mountWorkInProgressHook();
  let initialState = init !== undefined ? init(initialArg) : (initialArg as unknown as S);
  hook.memoizedState = initialState;
  hook.baseState = initialState;
  const queue: UpdateQueue<S> = {
    pending: null,
    lanes: 0,
    dispatch: null,
    lastRenderedReducer: reducer,
    lastRenderedState: initialState,
  };
  hook.queue = queue;
  const dispatch = (dispatchSetState as any).bind(null, currentlyRenderingFiber, queue);
  queue.dispatch = dispatch;
  return [hook.memoizedState, dispatch];
}

function updateReducer(reducer: (state: any, action: any) => any, initialArg: any, init?: any): [any, (action: any) => void] {
  const hook = updateWorkInProgressHook();
  const queue = hook.queue!;
  // processUpdateQueue sets hook.baseState (next render's base) itself when
  // updates were skipped; memoizedState is the freshly rendered value.
  const result = processUpdateQueue(hook, queue, reducer, true);
  hook.memoizedState = result;
  return [hook.memoizedState, queue!.dispatch!];
}

function mountRef<T>(initialValue: T): RefObject<T> {
  const hook = mountWorkInProgressHook();
  const ref = { current: initialValue };
  hook.memoizedState = ref;
  return ref;
}

function updateRef<T>(initialValue: T): RefObject<T> {
  const hook = updateWorkInProgressHook();
  return hook.memoizedState;
}

function mountMemo<T>(factory: () => T, deps: Array<any> | undefined | null): T {
  const hook = mountWorkInProgressHook();
  const nextDeps = deps === undefined ? null : deps;
  const value = factory();
  hook.memoizedState = [value, nextDeps];
  return value;
}

function updateMemo<T>(factory: () => T, deps: Array<any> | undefined | null): T {
  const hook = updateWorkInProgressHook();
  const nextDeps = deps === undefined ? null : deps;
  const prevState = hook.memoizedState;
  const prevDeps = prevState ? prevState[1] : null;
  if (areHookInputsEqual(nextDeps, prevDeps)) {
    return prevState[0];
  }
  const value = factory();
  hook.memoizedState = [value, nextDeps];
  return value;
}

function mountCallback<T extends (...args: any) => any>(callback: T, deps: Array<any> | undefined | null): T {
  const hook = mountWorkInProgressHook();
  const nextDeps = deps === undefined ? null : deps;
  hook.memoizedState = [callback, nextDeps];
  return callback;
}

function updateCallback<T extends (...args: any) => any>(callback: T, deps: Array<any> | undefined | null): T {
  const hook = updateWorkInProgressHook();
  const nextDeps = deps === undefined ? null : deps;
  const prevState = hook.memoizedState;
  const prevDeps = prevState ? prevState[1] : null;
  if (areHookInputsEqual(nextDeps, prevDeps)) {
    return prevState[0];
  }
  hook.memoizedState = [callback, nextDeps];
  return callback;
}

function mountEffect(create: () => any, deps?: any[] | null): void {
  mountEffectImpl(Passive, HookHasEffect | HookPassive, create, deps);
}
function updateEffect(create: () => any, deps?: any[] | null): void {
  updateEffectImpl(Passive, HookHasEffect | HookPassive, create, deps);
}
function mountLayoutEffect(create: () => any, deps?: any[] | null): void {
  mountEffectImpl(0, HookHasEffect | HookLayout, create, deps);
}
function updateLayoutEffect(create: () => any, deps?: any[] | null): void {
  updateEffectImpl(0, HookHasEffect | HookLayout, create, deps);
}
function mountInsertionEffect(create: () => any, deps?: any[] | null): void {
  mountEffectImpl(0, HookHasEffect | HookInsertion, create, deps);
}
function updateInsertionEffect(create: () => any, deps?: any[] | null): void {
  updateEffectImpl(0, HookHasEffect | HookInsertion, create, deps);
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------
function mountContext<T>(context: Context<T>): T {
  return readContext(context);
}
function updateContext<T>(context: Context<T>): T {
  return readContext(context);
}

// ---------------------------------------------------------------------------
// useId
// ---------------------------------------------------------------------------
let hookIdCounter = 0;
function useIdImpl(): string {
  const hook = workInProgressHook === null ? null : workInProgressHook;
  if (currentHook === null && workInProgressHook === null) {
    mountWorkInProgressHook();
  }
  const currentIdHook = currentHook;
  if (currentIdHook !== null && currentIdHook.memoizedState != null) {
    // update path: reuse
    const existing = updateWorkInProgressHook();
    return existing.memoizedState;
  }
  const id = ':r' + (hookIdCounter++).toString(36) + ':';
  workInProgressHook!.memoizedState = id;
  return id;
}

// Track id state via a dedicated memo slot to keep deterministic
function mountId(): string {
  const hook = mountWorkInProgressHook();
  const id = ':r' + (hookIdCounter++).toString(36) + ':';
  hook.memoizedState = id;
  return id;
}
function updateId(): string {
  const hook = updateWorkInProgressHook();
  return hook.memoizedState;
}

// ---------------------------------------------------------------------------
// useImperativeHandle
// ---------------------------------------------------------------------------
function mountImperativeHandle(ref: any, create: () => any, deps: any[] | undefined | null): void {
  // avoid double invoke during SSR-like
  const effectDeps = deps !== null && deps !== undefined ? deps.concat([ref]) : null;
  mountLayoutEffect(() => {
    if (typeof ref === 'function') {
      const refCallback = ref as (instance: any) => void;
      refCallback(create());
      return () => {
        refCallback(null);
      };
    }
    if (ref !== null && ref !== undefined) {
      ref.current = create();
      return () => {
        if (ref !== null && ref !== undefined) {
          ref.current = null;
        }
      };
    }
    return undefined;
  }, effectDeps);
}
function updateImperativeHandle(ref: any, create: () => any, deps: any[] | undefined | null): void {
  const effectDeps = deps !== null && deps !== undefined ? deps.concat([ref]) : null;
  updateLayoutEffect(() => {
    if (typeof ref === 'function') {
      const refCallback = ref as (instance: any) => void;
      refCallback(create());
      return () => {
        refCallback(null);
      };
    }
    if (ref !== null && ref !== undefined) {
      ref.current = create();
      return () => {
        if (ref !== null && ref !== undefined) {
          ref.current = null;
        }
      };
    }
    return undefined;
  }, effectDeps);
}

function mountDebugValue(value: any, formatter?: (value: any) => any): void {
  // noop for mount
  return undefined as void;
}
function updateDebugValue(value: any, formatter?: (value: any) => any): void {
  // noop
  return undefined as void;
}

// ---------------------------------------------------------------------------
// useTransition
// ---------------------------------------------------------------------------
function mountTransition(): [boolean, (fn: () => void) => void] {
  const [isPending, setPending] = mountState(false);
  const start = mountTransitionStartThing(setPending);
  return [isPending, start];
}
function mountTransitionStartThing(setPending: (v: boolean) => void): (fn: () => void) => void {
  return (scope: () => void) => {
    const prev = ReactCurrentBatchConfig.transition;
    ReactCurrentBatchConfig.transition = { isTransition: true };
    let result: any;
    try {
      setPending(true);
      result = scope();
    } finally {
      ReactCurrentBatchConfig.transition = prev;
    }
    // Schedule the pending-clear after the transition. It must render after
    // the transition's own updates, so it is dispatched at the Idle lane
    // (lower priority than every transition lane) instead of a round-robin
    // transition lane, whose order relative to the transition is not stable.
    const clear = () => {
      withForcedLane(IdleLane, () => setPending(false));
    };
    if (result !== undefined && isThenable(result)) {
      Promise.resolve(result).then(clear, clear);
    } else {
      clear();
    }
  };
}
function updateTransition(): [boolean, (fn: () => void) => void] {
  const [isPending, setPending] = updateState(false);
  const start = mountTransitionStartThing(setPending);
  return [isPending, start];
}

// ---------------------------------------------------------------------------
// useDeferredValue
// ---------------------------------------------------------------------------
function mountDeferredValue<T>(value: T, initialValue?: T): T {
  const hook = mountWorkInProgressHook();
  hook.memoizedState = initialValue !== undefined ? initialValue : value;
  return hook.memoizedState;
}
function updateDeferredValue<T>(value: T, initialValue?: T): T {
  const hook = updateWorkInProgressHook();
  const previousValue = hook.memoizedState;
  if (Object.is(value, previousValue)) {
    return value;
  }
  // Defer: mark a transition-priority update on the fiber and keep rendering
  // the STALE value for this render. memoizedState stores the new value so the
  // deferred (transition) render — which schedules another pass — sees
  // previousValue === value and settles on it.
  if (ReactBridges.scheduleUpdateOnFiber && currentlyRenderingFiber) {
    const lane = getTransitionLane();
    const fiber = currentlyRenderingFiber;
    // Stamp the fiber's own lanes: scheduleUpdateOnFiber only bubbles childLanes
    // up the return path. Without marking the source fiber, the deferred render
    // would bail out of this component before re-reading the hook.
    fiber.lanes |= lane;
    if (fiber.alternate !== null) fiber.alternate.lanes |= lane;
    ReactBridges.scheduleUpdateOnFiber(fiber, lane);
  }
  hook.memoizedState = value;
  return previousValue;
}

// ---------------------------------------------------------------------------
// useSyncExternalStore
// ---------------------------------------------------------------------------
let singletonSnapshots = new Map<Fiber, { getSnapshot: () => any; value: any; subscribe: (l: () => void) => () => void }>();

function mountSyncExternalStore(
  subscribe: (listener: () => void) => () => void,
  getSnapshot: () => any,
  getServerSnapshot?: () => any,
): any {
  const snapshot = getSnapshot();
  const hook = mountWorkInProgressHook();
  hook.memoizedState = snapshot;
  singletons: mountEffect(() => {
    const unsubscribe = subscribe(() => {
      // notify: schedule render
      if (currentlyRenderingFiber === null) {
        // use ForceUpdate dispatch if available
      }
      dispatchSyncExternalNotify(fiberOfHook(), subscribe, getSnapshot);
    });
    return unsubscribe;
  }, [subscribe, getSnapshot]);
  return snapshot;
}
function fiberOfHook(): Fiber {
  if (!currentlyRenderingFiber) throw new Error('hooks only in render');
  return currentlyRenderingFiber;
}
function dispatchSyncExternalNotify(fiber: Fiber, subscribe: any, getSnapshot: () => any): void {
  // Schedules a sync re-render so the new snapshot is picked up.
  scheduleUpdate(fiber, SyncLane);
}
function updateSyncExternalStore(
  subscribe: (listener: () => void) => () => void,
  getSnapshot: () => any,
  getServerSnapshot?: () => any,
): any {
  const hook = updateWorkInProgressHook();
  const snapshot = getSnapshot();
  hook.memoizedState = snapshot;
  mountEffect(() => {
    const unsubscribe = subscribe(() => {
      scheduleUpdate(fiberOfHook(), SyncLane);
    });
    return unsubscribe;
  }, [subscribe, getSnapshot]);
  return snapshot;
}

// ---------------------------------------------------------------------------
// useActionState / useOptimistic / use / useEffectEvent
// ---------------------------------------------------------------------------
function mountActionState(action: any, initialState: any, permalink?: any): [any, any, boolean] {
  const [state, setState] = mountState(initialState);
  const actionRef = mountRef(action);
  const stateRef = mountRef(initialState); // latest committed state passed to the action
  const status = mountHostTransitionStatus(); // reads HostTransitionContext (no hook)
  const isPending = status != null ? status.isPending === true : false;
  const formAction = (payload: any) => {
    const curAction = actionRef.current;
    const curState = stateRef.current;
    const prevTransition = ReactCurrentBatchConfig.transition;
    ReactCurrentBatchConfig.transition = { isTransition: true };
    try {
      // The result's promise also drives dispatchFormAction's pending-clear.
      const result = curAction(curState, payload);
      if (result != null && typeof result.then === 'function') {
        return Promise.resolve(result).then(
          (next: any) => {
            stateRef.current = next;
            setState(next);
            return next;
          },
          (e: any) => {
            stateRef.current = curState;
            setState(curState);
            throw e;
          },
        );
      }
      setState(result);
      return result;
    } finally {
      ReactCurrentBatchConfig.transition = prevTransition;
    }
  };
  return [state, formAction, isPending];
}
function updateActionState(action: any, initialState: any, permalink?: any): [any, any, boolean] {
  const [state, setState] = updateState(initialState);
  const actionHook = updateWorkInProgressHook();
  actionHook.memoizedState = action;
  const stateHook = updateWorkInProgressHook();
  stateHook.memoizedState = state;
  const status = updateHostTransitionStatus();
  const isPending = status != null ? status.isPending === true : false;
  const formAction = (payload: any) => {
    const curAction = actionHook.memoizedState;
    const curState = stateHook.memoizedState;
    const prevTransition = ReactCurrentBatchConfig.transition;
    ReactCurrentBatchConfig.transition = { isTransition: true };
    try {
      const result = curAction(curState, payload);
      if (result != null && typeof result.then === 'function') {
        return Promise.resolve(result).then(
          (next: any) => {
            stateHook.memoizedState = next;
            setState(next);
            return next;
          },
          (e: any) => {
            stateHook.memoizedState = curState;
            setState(curState);
            throw e;
          },
        );
      }
      setState(result);
      return result;
    } finally {
      ReactCurrentBatchConfig.transition = prevTransition;
    }
  };
  return [state, formAction, isPending];
}

// useHostTransitionStatus — reads HostTransitionContext so useFormStatus (in
// react-dom) can observe the pending form action no matter where the consumer
// sits.
function mountHostTransitionStatus(): any {
  return readContext(HostTransitionContext);
}
function updateHostTransitionStatus(): any {
  return readContext(HostTransitionContext);
}

function mountOptimistic<State>(passthrough: State, reducer?: (current: State, action: any) => State): [State, (action: any) => void] {
  const hook = mountWorkInProgressHook();
  hook.memoizedState = passthrough;
  hook.baseState = passthrough;
  const queue: UpdateQueue<State> = {
    pending: null as Update<State> | null,
    lanes: 0,
    dispatch: null,
    lastRenderedReducer: reducer ?? ((s: State, a: any) => s),
    lastRenderedState: passthrough,
  };
  hook.queue = queue;
  const dispatch = (optimisticDispatch as any).bind(null, currentlyRenderingFiber, queue);
  queue.dispatch = dispatch;
  return [passthrough, dispatch];
}
function updateOptimistic<State>(passthrough: State, reducer?: (current: State, action: any) => State): [State, (action: any) => void] {
  const hook = updateWorkInProgressHook();
  const optimisticReducer = reducer ?? ((s: State, a: any) => s);
  const queue = hook.queue!;
  // If the external passthrough changed (real data arrived), the optimistic
  // updates no longer apply — drop them and show the authoritative value.
  if (!Object.is(passthrough, hook.baseState)) {
    queue.pending = null;
    hook.memoizedState = passthrough;
    hook.baseState = passthrough;
    queue.lastRenderedState = passthrough;
    const resetDispatch = (optimisticDispatch as any).bind(null, currentlyRenderingFiber, queue);
    return [passthrough, resetDispatch];
  }
  // Otherwise apply any queued optimistic updates on top of passthrough,
  // retaining the queue so they persist across renders until the transition
  // settles (passthrough then changes and the branch above resets it).
  let value = passthrough;
  const pending = queue.pending;
  if (pending !== null) {
    let first = pending.next!;
    let update = first;
    let guards = 0;
    do {
      value = optimisticReducer(value, update.action);
      guards++;
      update = update.next!;
    } while (update !== null && update !== first && guards < 1000);
  }
  hook.memoizedState = value;
  queue.lastRenderedState = value;
  const dispatch = (optimisticDispatch as any).bind(null, currentlyRenderingFiber, queue);
  return [value, dispatch];
}
function optimisticDispatch(fiber: Fiber, queue: any, action: any): void {
  const update: Update<any> = { lane: getTransitionLane(), action, eagerReducer: null, eagerState: null, next: null };
  const last = queue.pending;
  if (last === null) {
    update.next = update;
  } else {
    update.next = last.next;
    last.next = update;
  }
  queue.pending = update;
  if (fiber === currentlyRenderingFiber) {
    didScheduleRenderPhaseUpdate = true;
    return;
  }
  scheduleUpdate(fiber, getTransitionLane());
}

// ---------------------------------------------------------------------------
// dispatchFormAction — form <form action={fn}> submission. Sets the pending
// FormStatus, runs the action inside a transition, and clears pending once the
// action settles. Depends on HostTransitionContext readers being re-marked.
// ---------------------------------------------------------------------------
export function dispatchFormAction(
  formFiber: Fiber | null,
  action: (payload: any) => any,
  formData: any,
  method: string | null,
): void {
  const transitionLane = getTransitionLane();
  const status = { isPending: true, data: formData, method, action };
  const rootFiber = getHostRootFiber(formFiber);

  const rerenderAll = (lane: Lane) => {
    if (rootFiber === null) return;
    // Re-mark every fiber that reads HostTransitionContext so it re-reads the
    // new status instead of bailing out (like a Provider value change).
    propagateContextChange(rootFiber, HostTransitionContext, lane);
    scheduleUpdate(rootFiber, lane);
  };

  // Enter pending state and reflect it in a fresh render.
  setFormStatus(status);
  rerenderAll(transitionLane);

  const clear = () => {
    setFormStatus(null);
    rerenderAll(IdleLane);
  };

  const prevTransition = ReactCurrentBatchConfig.transition;
  ReactCurrentBatchConfig.transition = { isTransition: true };
  try {
    const result = action(formData);
    if (result != null && typeof result.then === 'function') {
      result.then(clear, clear);
    } else {
      clear();
    }
  } finally {
    ReactCurrentBatchConfig.transition = prevTransition;
  }
}

function mountUse(usable: any): any {
  if (usable !== null && typeof usable === 'object') {
    if (typeof usable.then === 'function') {
      // Thenable
      return unwrapThenable(usable);
    }
    if (usable.$$typeof === REACT_CONTEXT_TYPE) {
      return readContext(usable);
    }
  }
  if (typeof usable === 'function' && usable.$$typeof === REACT_CONTEXT_TYPE) {
    return readContext(usable);
  }
  throw new Error('MyReact use() called with an unsupported argument.');
}
function updateUse(usable: any): any {
  if (usable !== null && typeof usable === 'object') {
    if (typeof usable.then === 'function') {
      return unwrapThenable(usable);
    }
    if (usable.$$typeof === REACT_CONTEXT_TYPE) {
      return readContext(usable);
    }
  }
  if (typeof usable === 'function' && usable.$$typeof === REACT_CONTEXT_TYPE) {
    return readContext(usable);
  }
  throw new Error('MyReact use() called with an unsupported argument.');
}
function unwrapThenable(thenable: PromiseLike<any>): any {
  const tracked = thenable as any;
  if (tracked.status === 'fulfilled') {
    return tracked.value;
  }
  if (tracked.status === 'rejected') {
    throw tracked.reason;
  }
  // attach status tracking
  if (tracked.status === undefined) {
    const pending: any = thenable;
    pending.status = 'pending';
    pending.then(
      (v: any) => { pending.status = 'fulfilled'; pending.value = v; },
      (e: any) => { pending.status = 'rejected'; pending.reason = e; },
    );
  }
  throw thenable; // suspends
}

function mountEffectEvent<T extends (...args: any[]) => any>(callback: T): T {
  const hook = mountRef(callback as any);
  return (function (...args: any[]) {
    return (hook as any).current.apply(null, args);
  }) as T;
}
function updateEffectEvent<T extends (...args: any[]) => any>(callback: T): T {
  const hook = updateRef(callback as any);
  (hook as any).current = callback;
  return (function (...args: any[]) {
    return (hook as any).current.apply(null, args);
  }) as T;
}

// ---------------------------------------------------------------------------
// Dispatchers
// ---------------------------------------------------------------------------
function makeDispatcher(mount: boolean): Dispatcher {
  return {
    useState: mount ? mountState : updateState,
    useReducer: mount ? mountReducer : updateReducer,
    useEffect: mount ? mountEffect : updateEffect,
    useLayoutEffect: mount ? mountLayoutEffect : updateLayoutEffect,
    useInsertionEffect: mount ? mountInsertionEffect : updateInsertionEffect,
    useRef: mount ? mountRef : updateRef,
    useContext: mount ? mountContext : updateContext,
    useMemo: mount ? mountMemo : updateMemo,
    useCallback: mount ? mountCallback : updateCallback,
    useId: mount ? mountId : updateId,
    useTransition: mount ? mountTransition : updateTransition,
    useDeferredValue: mount ? mountDeferredValue : updateDeferredValue,
    useImperativeHandle: mount ? mountImperativeHandle : updateImperativeHandle,
    useDebugValue: mount ? mountDebugValue : updateDebugValue,
    useSyncExternalStore: mount ? mountSyncExternalStore : updateSyncExternalStore,
    useActionState: mount ? mountActionState : updateActionState,
    useOptimistic: mount ? mountOptimistic : updateOptimistic,
    use: mount ? mountUse : updateUse,
    useEffectEvent: mount ? mountEffectEvent : updateEffectEvent,
    useHostTransitionStatus: mount ? mountHostTransitionStatus : updateHostTransitionStatus,
  };
}

const MountDispatcher = makeDispatcher(true);
const UpdateDispatcher = makeDispatcher(false);

function useActionStateRef(current: any): any {
  return current;
}

// ---------------------------------------------------------------------------
// Public: renderWithHooks
// ---------------------------------------------------------------------------
export function renderWithHooks(
  current: Fiber | null,
  workInProgress: Fiber,
  Component: any,
  props: any,
  secondArg: any,
  nextRenderLanes: Lane,
): any {
  renderLanes = nextRenderLanes;
  workInProgress.memoizedState = null;
  workInProgress.updateQueue = null;
  isMountPhase = current === null;

  const prevDispatcher = ReactCurrentDispatcher.current;
  const prevFiber = currentlyRenderingFiber;
  currentlyRenderingFiber = workInProgress;
  workInProgressHook = null;
  currentHook = null;
  pendingRenderingHooks = null;
  workInProgress.alternate = current;
  prepareToReadContext(workInProgress);

  ReactCurrentDispatcher.current = isMountPhase ? MountDispatcher : UpdateDispatcher;
  ReactSharedInternals.H = ReactCurrentDispatcher.current;
  let children: any;
  try {
    children = Component(props, secondArg);
    // Persist the freshly-built hook chain BEFORE restoring
    // currentlyRenderingFiber: finishRenderingHooksForState writes to the
    // current rendering fiber, and by this point the render finished without
    // throwing (a suspended render is discarded, not persisted).
    finishRenderingHooksForState();
  } finally {
    // Always restore the dispatcher — a component may throw (e.g. `use()`
    // suspends by throwing a thenable) and the next render attempt must not
    // inherit a stale dispatcher / rendering fiber.
    currentHook = null;
    ReactCurrentDispatcher.current = prevDispatcher;
    ReactSharedInternals.H = prevDispatcher;
    currentlyRenderingFiber = prevFiber;
  }

  return children;
}

function finishRenderingHooksForState(): void {
  // Persist the freshly-built hook chain so the committed fiber carries real
  // memoized hooks (baseState/baseQueue) for the NEXT render to reuse.
  if (pendingRenderingHooks !== null) {
    currentlyRenderingFiber!.memoizedState = pendingRenderingHooks;
    pendingRenderingHooks = null;
  }
}

// ---------------------------------------------------------------------------
// Shared callback registry (so module-level bridge functions exist)
// ---------------------------------------------------------------------------
export function getRenderLanesForHooks(): Lane {
  return renderLanes;
}
export function resetHooksState(): void {
  currentlyRenderingFiber = null;
  workInProgressHook = null;
  currentHook = null;
}

export function isRenderPhaseUpdateScheduled(): boolean {
  return didScheduleRenderPhaseUpdate;
}
export function resetRenderPhaseUpdate(): void {
  didScheduleRenderPhaseUpdate = false;
}

export const HooksDispatcherOnMount = MountDispatcher;
export const HooksDispatcherOnUpdate = UpdateDispatcher;
export function setCurrentRenderingFiber(fiber: Fiber | null): void { currentlyRenderingFiber = fiber; }
export function getCurrentRenderingFiber(): Fiber | null { return currentlyRenderingFiber; }