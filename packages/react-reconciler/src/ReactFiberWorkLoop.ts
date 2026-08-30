// @my/react-reconciler — the render + commit work loop.
// Host-agnostic: all DOM/host operations go through the installed HostConfig
// (see ReactFiberHostConfig.ts). Responsibilities:
//   - updateContainer / scheduleUpdateOnFiber (update entry points)
//   - render phase: beginWork / completeWork / completeUnitOfWork
//   - commit phase: mutation (DOM ops) + layout (refs/lifecycle) + passive
//   - synchronous scheduling first; concurrent lanes deferred to M7

import type { Fiber } from './ReactFiber.js';
import { createWorkInProgress } from './ReactFiber.js';
import {
  HostRoot, HostComponent, HostText, Fragment, FunctionComponent, ClassComponent,
  IndeterminateComponent, ContextProvider, ContextConsumer, ForwardRef,
  MemoComponent, SimpleMemoComponent, SuspenseComponent, LazyComponent,
} from './ReactWorkTags.js';
import {
  NoFlags, Placement, Update, Snapshot, ChildDeletion, Ref, Passive,
} from './ReactFiberFlags.js';
import {
  NoLanes, NoLane, SyncLane, includesSomeLanes, includesBlockingLane, mergeLanes,
  markRootUpdated, getNextLanes, getNextTransitionLane,
} from './ReactLanes.js';
import * as Scheduler from '@my/scheduler';
import { getHostConfig, type HostConfig, type Container } from './ReactFiberHostConfig.js';
import {
  renderWithHooks, resetHooksState, HookHasEffect, HookLayout, HookPassive, HookInsertion,
} from './ReactFiberHooks.js';
import { reconcileChildFibers, mountChildFibers, useFiber, createFiberFromTypeAndProps } from './ReactChildFiber.js';
import {
  processUpdateQueue, enqueueUpdate, drainRootCallback, type FiberRootNode,
} from './ReactFiberRoot.js';
import {
  pushProvider, popProvider, resetContextStack, propagateContextChange, recordContextDependency,
  readContext,
} from './ReactFiberContext.js';
import { setBridge } from './ReactBridges.js';
import { isDEV, REACT_ELEMENT_TYPE, REACT_MEMO_TYPE, REACT_FORWARD_REF_TYPE } from '@my/shared';

// ---------------------------------------------------------------------------
// Globals
// ---------------------------------------------------------------------------
let workInProgress: Fiber | null = null;
let workInProgressRoot: FiberRootNode | null = null;
let workInProgressRootRenderLanes = NoLanes;
let finishedHostRoot: Fiber | null = null;

let hostConfig: HostConfig | null = null;
function hc(): HostConfig {
  if (hostConfig === null) hostConfig = getHostConfig();
  return hostConfig;
}

// ---------------------------------------------------------------------------
// event batching
// React batches all updates triggered inside a discrete event (click/input...)
// and flushes them in a single render+commit at the end of the handler. This is
// what makes "setState twice in one click" produce a single DOM commit.
// ---------------------------------------------------------------------------
let batchedContext = 0;
const batchedRoots = new Set<FiberRootNode>();

export function batchedUpdates(fn: () => void): void {
  batchedContext++;
  try {
    fn();
  } finally {
    batchedContext--;
    if (batchedContext === 0) flushBatchedUpdates();
  }
}

function flushBatchedUpdates(): void {
  if (batchedRoots.size === 0) return;
  const roots = Array.from(batchedRoots);
  batchedRoots.clear();
  for (const root of roots) {
    ensureRootIsScheduled(root);
  }
}

export function flushSync(fn?: () => void): void {
  const prevContext = batchedContext;
  batchedContext = 0;
  try {
    if (fn) fn();
    flushBatchedUpdates();
  } finally {
    batchedContext = prevContext;
  }
}

const hostContextStack: any[] = [];
let rootHostContainer: Container | null = null;
function getRootHostContainer(): Container {
  if (rootHostContainer === null) throw new Error('@my/react: Not inside a root container.');
  return rootHostContainer;
}
function pushHostContainer(container: Container): void {
  rootHostContainer = container;
  hostContextStack.push(hc().getRootHostContext(container));
}
function popHostContainer(): void {
  hostContextStack.pop();
  rootHostContainer = null;
}
function getHostContext(): any {
  return hostContextStack[hostContextStack.length - 1];
}
function pushHostContext(type: string): void {
  hostContextStack.push(hc().getChildHostContext(getHostContext(), type, getRootHostContainer()));
}
function popHostContext(): void {
  hostContextStack.pop();
}

// ---------------------------------------------------------------------------
// update entry points
// ---------------------------------------------------------------------------
export function updateContainer(element: unknown, container: Container, parentComponent: unknown, callback?: () => void): void {
  const root = getRootForContainer(container);
  const current = root.current;
  // HostRoot stores the element directly (ReplaceState, tag 2).
  enqueueUpdate(current, SyncLane, 2, element, callback ?? null);
  markRootUpdated(root, SyncLane);
  if (workInProgressRoot !== root || workInProgressRootRenderLanes === NoLanes) {
    ensureRootIsScheduled(root);
  }
}

export function setContainerRoot(container: Container, root: FiberRootNode): void {
  container.__myRoot = root;
}

function getRootForContainer(container: Container): FiberRootNode {
  if (container.__myRoot) return container.__myRoot as FiberRootNode;
  throw new Error('@my/react: No root attached to container.');
}

export function scheduleUpdateOnFiber(fiber: Fiber, lane: number): void {
  const root = markUpdateFromFiberToRoot(fiber, lane);
  if (root === null) return;
  markRootUpdated(root, lane);
  if (batchedContext > 0) {
    // Inside a batched (event) context: defer the render until the outermost
    // handler returns, so multiple setState calls commit only once.
    batchedRoots.add(root);
    return;
  }
  if (workInProgressRoot !== root || workInProgressRootRenderLanes === NoLanes) {
    ensureRootIsScheduled(root);
  }
}

function markUpdateFromFiberToRoot(fiber: Fiber, lane: number): FiberRootNode | null {
  // Stamp the source fiber's own lanes first (React's
  // markUpdateLaneFromFiberToRoot). beginWork bails out on unchanged props
  // unless the fiber carries a pending lane, so without this the class
  // updater (setState/forceUpdate → scheduleUpdateOnFiber) would be skipped.
  // dispatchSetState stamps this manually; marking it here covers every
  // caller uniformly.
  fiber.lanes = mergeLanes(fiber.lanes, lane);
  if (fiber.alternate !== null) {
    fiber.alternate.lanes = mergeLanes(fiber.alternate.lanes, lane);
  }
  let node = fiber;
  let parent = node.return;
  // Bubble the lane up the return path (childLanes) so bailout checks
  // (`bailoutOnAlreadyFinishedWork`) never skip the updated subtree. Mirrors
  // React's markUpdateLaneFromFiberToRoot.
  while (parent !== null) {
    parent.childLanes = mergeLanes(parent.childLanes, lane);
    if (parent.alternate !== null) {
      parent.alternate.childLanes = mergeLanes(parent.alternate.childLanes, lane);
    }
    node = parent;
    parent = node.return;
  }
  return node.tag === HostRoot ? (node.stateNode as FiberRootNode) : null;
}

function ensureRootIsScheduled(root: FiberRootNode): void {
  const nextLanes = getNextLanes(root);
  if (nextLanes === NoLane) return;
  if (workInProgressRoot === root && workInProgressRootRenderLanes !== NoLanes) return;
  // Drop any previously scheduled (transition) callback — the lane set changed.
  if (root.callbackNode !== null) {
    Scheduler.cancelCallback(root.callbackNode);
    root.callbackNode = null;
  }
  if (includesBlockingLane(nextLanes)) {
    // Urgent (sync/default) work: render immediately and synchronously.
    root.callbackPriority = nextLanes;
    performSyncWorkOnRoot(root, nextLanes);
  } else {
    // Only transition/idle lanes remain: defer via the scheduler so urgent
    // work can interleave instead of being blocked.
    root.callbackPriority = nextLanes;
    root.callbackNode = Scheduler.scheduleCallback(Scheduler.NormalPriority, () => {
      performConcurrentWorkOnRoot(root);
    });
  }
}

// Renders whatever lanes are currently pending (usually transition lanes that
// were deferred by the scheduler) and commits the result.
function performConcurrentWorkOnRoot(root: FiberRootNode): void {
  const lanes = getNextLanes(root);
  if (lanes === NoLane) {
    root.callbackNode = null;
    return;
  }
  const exitStatus = renderRootSync(root, lanes);
  root.callbackNode = null;
  if (exitStatus !== 'completed' || root.finishedWork === null) return;
  const finishedWork = root.finishedWork;
  commitRoot(root, finishedWork);
  drainRootCallback(root);
  finishRenderingRoot(root, lanes);
}

// ---------------------------------------------------------------------------
// render phase
// ---------------------------------------------------------------------------
export function performSyncWorkOnRoot(root: FiberRootNode, lanes: number): void {
  const exitStatus = renderRootSync(root, lanes);
  if (exitStatus !== 'completed' || root.finishedWork === null) return;
  const finishedWork = root.finishedWork;
  commitRoot(root, finishedWork);
  drainRootCallback(root);
  finishRenderingRoot(root, lanes);
}

// Consumes the lanes that were just rendered and schedules whatever remains
// (e.g. a transition update that was deferred behind an urgent render).
function finishRenderingRoot(root: FiberRootNode, renderedLanes: number): void {
  root.pendingLanes &= ~renderedLanes;
  if (root.pendingLanes !== NoLanes) {
    ensureRootIsScheduled(root);
  }
}

function renderRootSync(root: FiberRootNode, lanes: number): 'completed' | 'error' {
  if (workInProgressRoot !== root || workInProgressRootRenderLanes !== lanes) {
    prepareFreshStack(root, lanes);
  }
  try {
    workLoopWithSuspense();
  } catch (e) {
    console.error(e);
    return 'error';
  }
  root.finishedWork = finishedHostRoot;
  workInProgressRoot = null;
  workInProgressRootRenderLanes = NoLanes;
  resetHooksState();
  resetContextStack();
  return 'completed';
}

function prepareFreshStack(root: FiberRootNode, lanes: number): void {
  root.finishedWork = null;
  workInProgressRoot = root;
  workInProgressRootRenderLanes = lanes;
  const rootWIP = createWorkInProgress(root.current, null);
  rootWIP.stateNode = root;
  rootWIP.lanes = lanes;
  finishedHostRoot = rootWIP;
  workInProgress = rootWIP;
  hostContextStack.length = 0;
  pushHostContainer(root.containerInfo);
}

function workLoopSync(): void {
  while (workInProgress !== null) {
    performUnitOfWork(workInProgress);
  }
}

// Renders the whole tree, restarting from the root whenever a component
// suspends (throws a thenable). On a suspension the nearest Suspense boundary
// is marked to show its fallback, then the tree is rebuilt from the root so
// the boundary can render the fallback instead of the suspending children.
function workLoopWithSuspense(): void {
  let attempts = 0;
  for (;;) {
    try {
      while (workInProgress !== null) {
        performUnitOfWork(workInProgress);
      }
      return; // render completed without suspending
    } catch (thrown) {
      if (!isThenable(thrown)) throw thrown; // real error, propagate
      if (attempts++ > 100) throw new Error('@my/react: Too many Suspense retries in a single render.');
      // Mark the nearest boundary to show its fallback, then continue rendering
      // FROM that boundary. The ancestors above it were already completed, so
      // resuming here renders the fallback in place (React's unwind approach).
      const boundary = handleSuspension(thrown);
      if (boundary === null) throw thrown; // no boundary above → error
      workInProgress = boundary;
    }
  }
}

// Walks from the suspending fiber up to the nearest Suspense boundary, marks it
// to show the fallback, and registers a ping so the boundary re-renders once
// the suspended resource settles. Returns the boundary, or null when no
// boundary exists above the suspending fiber.
function handleSuspension(thenable: any): Fiber | null {
  const sourceFiber = workInProgress;
  if (sourceFiber === null) return null;
  let boundary: Fiber | null = sourceFiber.return;
  while (boundary !== null && boundary.tag !== SuspenseComponent) {
    boundary = boundary.return;
  }
  if (boundary === null) return null;
  const retryLane = workInProgressRootRenderLanes;
  // Persists through commit → current → next WIP (createWorkInProgress copies
  // memoizedState), so a later render knows this boundary shows fallback.
  boundary.memoizedState = { didSuspend: true, retryLane };
  const retry = () => pingSuspenseBoundary(boundary, retryLane);
  if (typeof thenable.then === 'function') thenable.then(retry, retry);
  return boundary;
}

// Called when a suspended resource resolves: stamp the retry lane on the
// boundary (so beginWork does not bail out) and schedule a re-render. The
// boundary then clears didSuspend and renders its primary children again.
function pingSuspenseBoundary(boundary: Fiber, retryLane: number): void {
  boundary.lanes = mergeLanes(boundary.lanes, retryLane);
  if (boundary.alternate !== null) {
    boundary.alternate.lanes = mergeLanes(boundary.alternate.lanes, retryLane);
  }
  scheduleUpdateOnFiber(boundary, retryLane);
}

function isThenable(value: any): boolean {
  return value !== null && (typeof value === 'object' || typeof value === 'function') && typeof value.then === 'function';
}

function performUnitOfWork(unitOfWork: Fiber): void {
  const current = unitOfWork.alternate;
  const next = beginWork(current, unitOfWork, workInProgressRootRenderLanes);
  unitOfWork.memoizedProps = unitOfWork.pendingProps;
  if (next === null) {
    completeUnitOfWork(unitOfWork);
  } else {
    workInProgress = next;
  }
}

function completeUnitOfWork(unitOfWork: Fiber): void {
  let completedWork: Fiber | null = unitOfWork;
  do {
    const next = completeWork(completedWork.alternate, completedWork, workInProgressRootRenderLanes);
    if (next !== null) {
      workInProgress = next;
      return;
    }
    const siblingFiber = completedWork.sibling;
    if (siblingFiber !== null) {
      workInProgress = siblingFiber;
      return;
    }
    completedWork = completedWork.return;
    workInProgress = completedWork;
  } while (completedWork !== null);
  workInProgress = null;
}

// ---------------------------------------------------------------------------
// beginWork
// ---------------------------------------------------------------------------
function beginWork(current: Fiber | null, workInProgress: Fiber, renderLanes: number): Fiber | null {
  if (current !== null && workInProgress.tag !== ContextProvider) {
    const oldProps = current.memoizedProps;
    const newProps = workInProgress.pendingProps;
    if (oldProps === newProps && !includesSomeLanes(workInProgress.lanes, renderLanes)) {
      return bailoutOnAlreadyFinishedWork(current, workInProgress, renderLanes);
    }
  }
  // Clear only the lanes this render processed. Lanes outside renderLanes (e.g.
  // a pending transition update carried over in a hook's baseQueue) must stay
  // marked on the fiber so the next (deferred) render does not bail out.
  // Capture the pre-clear lanes: a Suspense boundary's retryLane is stamped on
  // lanes by pingSuspenseBoundary, and clearing before updateSuspenseComponent
  // would hide that the resource settled.
  const preClearLanes = workInProgress.lanes;
  workInProgress.lanes &= ~renderLanes;

  switch (workInProgress.tag) {
    case IndeterminateComponent:
      return mountIndeterminateComponent(current, workInProgress, workInProgress.type, renderLanes);
    case FunctionComponent:
      return updateFunctionComponent(current, workInProgress, workInProgress.type, renderLanes);
    case ClassComponent:
      return updateClassComponent(current, workInProgress, workInProgress.type, renderLanes);
    case HostRoot:
      return updateHostRoot(current, workInProgress, renderLanes);
    case HostComponent: {
      pushHostContext(workInProgress.type as string);
      reconcileChildren(current, workInProgress, workInProgress.pendingProps.children, renderLanes);
      return workInProgress.child;
    }
    case HostText:
      return null;
    case Fragment: {
      const fragmentProps = workInProgress.pendingProps;
      // A Fragment fiber may carry either a raw children array (array path) or a
      // props object ({...children}) from a <Fragment>/<></> element.
      const nextChildren =
        fragmentProps && typeof fragmentProps === 'object' && !Array.isArray(fragmentProps) && 'children' in fragmentProps
          ? fragmentProps.children
          : fragmentProps;
      reconcileChildren(current, workInProgress, nextChildren, renderLanes);
      return workInProgress.child;
    }
    case ContextProvider: {
      const context = workInProgress.type._context;
      const oldProps = workInProgress.memoizedProps;
      const newProps = workInProgress.pendingProps;
      pushProvider(workInProgress, context, newProps.value);
      if (oldProps !== null && current !== null) {
        const oldValue = oldProps.value;
        const newValue = newProps.value;
        if (Object.is(oldValue, newValue)) {
          // Value unchanged. If the children element is also identical, nothing
          // below can have changed — bail out the whole subtree.
          if (oldProps.children === newProps.children) {
            return bailoutOnAlreadyFinishedWork(current, workInProgress, renderLanes);
          }
        } else {
          // Value changed — mark every dependent fiber so this render re-reads
          // the new provider value instead of bailing out.
          propagateContextChange(workInProgress, context, renderLanes);
        }
      }
      reconcileChildren(current, workInProgress, newProps.children, renderLanes);
      return workInProgress.child;
    }
    case ContextConsumer: {
      const context = workInProgress.type._context;
      recordContextDependency(workInProgress, context);
      const render = workInProgress.pendingProps.children;
      reconcileChildren(current, workInProgress, render(context._currentValue), renderLanes);
      return workInProgress.child;
    }
    case ForwardRef: {
      const render = workInProgress.type.render;
      const children = renderWithHooks(
        current, workInProgress, render, workInProgress.pendingProps, workInProgress.ref, renderLanes,
      );
      reconcileChildren(current, workInProgress, children, renderLanes);
      return workInProgress.child;
    }
    case MemoComponent:
    case SimpleMemoComponent:
      return updateMemoComponent(current, workInProgress, renderLanes);
    case SuspenseComponent:
      return updateSuspenseComponent(current, workInProgress, renderLanes, preClearLanes);
    case LazyComponent:
      return updateLazyComponent(current, workInProgress, renderLanes);
    default:
      throw new Error('@my/react: Unsupported work tag during beginWork: ' + workInProgress.tag);
  }
}

// Suspense boundary. When the boundary is showing fallback (memoizedState
// holds { didSuspend, retryLane }) and the current render includes the retry
// lane, the suspended resource settled → clear didSuspend and render primary
// children. Otherwise keep rendering whatever it currently shows.
function updateSuspenseComponent(current: Fiber | null, workInProgress: Fiber, renderLanes: number, suspenseLanes: number): Fiber | null {
  const props = workInProgress.pendingProps;
  const state = workInProgress.memoizedState;
  let showFallback = false;
  if (state !== null) {
    if (includesSomeLanes(suspenseLanes, state.retryLane)) {
      // The retry lane was stamped on the boundary (pingSuspenseBoundary) and is
      // part of this render → the resource settled, show the primary children.
      workInProgress.memoizedState = null;
      showFallback = false;
    } else {
      showFallback = true;
    }
  }
  if (showFallback) {
    // The boundary suspended: its primary children were never committed, so the
    // fallback is genuinely new content. Reconcile with side effects (not the
    // plain mount path) so the fallback is placed into the DOM on commit.
    workInProgress.child = reconcileChildFibers(
      workInProgress,
      current !== null ? current.child : null,
      props.fallback ?? null,
      renderLanes,
    );
  } else {
    reconcileChildren(current, workInProgress, props.children, renderLanes);
  }
  return workInProgress.child;
}

// Lazy component: run the initializer once. It may throw a thenable (pending
// dynamic import) which suspends up to the nearest Suspense boundary; once
// resolved, retag the fiber as the resolved type and continue rendering.
function updateLazyComponent(current: Fiber | null, workInProgress: Fiber, renderLanes: number): Fiber | null {
  const lazyType = workInProgress.type;
  const resolvedType = lazyType._init(lazyType._payload); // may suspend
  workInProgress.type = resolvedType;
  if (typeof resolvedType === 'function') {
    if (resolvedType.prototype && typeof resolvedType.prototype.render === 'function') {
      workInProgress.tag = ClassComponent;
      return updateClassComponent(current, workInProgress, resolvedType, renderLanes);
    }
    workInProgress.tag = FunctionComponent;
    return updateFunctionComponent(current, workInProgress, resolvedType, renderLanes);
  }
  if (resolvedType !== null && typeof resolvedType === 'object') {
    if (resolvedType.$$typeof === REACT_MEMO_TYPE) {
      workInProgress.tag = MemoComponent;
      return updateMemoComponent(current, workInProgress, renderLanes);
    }
    if (resolvedType.$$typeof === REACT_FORWARD_REF_TYPE) {
      workInProgress.tag = ForwardRef;
      const render = resolvedType.render;
      const children = renderWithHooks(current, workInProgress, render, workInProgress.pendingProps, workInProgress.ref, renderLanes);
      reconcileChildren(current, workInProgress, children, renderLanes);
      return workInProgress.child;
    }
  }
  // Anything else: fall back to the regular type dispatch (fragments, etc.).
  return beginWork(current, workInProgress, renderLanes);
}

function bailoutOnAlreadyFinishedWork(current: Fiber, workInProgress: Fiber, renderLanes: number): Fiber | null {
  if (!includesSomeLanes(current.childLanes, renderLanes)) {
    return null; // nothing below needs to render
  }
  // This fiber doesn't need to re-render, but its subtree does. Clone the
  // current children into the WIP tree (mirrors React's cloneChildFibers) so
  // every fiber keeps a proper double-buffer alternate pair. Aliasing
  // current.child directly would put a current-tree fiber (alternate === null)
  // into the WIP tree, making it re-render as a fresh mount and corrupting the
  // alternate relationship — which broke Suspense retries.
  workInProgress.child = cloneChildFibers(workInProgress, current.child);
  return workInProgress.child;
}

function cloneChildFibers(parent: Fiber, currentFirstChild: Fiber | null): Fiber | null {
  if (currentFirstChild === null) return null;
  let currentChild: Fiber | null = currentFirstChild;
  const firstChild = useFiber(currentChild, currentChild.pendingProps);
  firstChild.return = parent;
  let newChild = firstChild;
  currentChild = currentChild.sibling;
  while (currentChild !== null) {
    newChild = newChild.sibling = useFiber(currentChild, currentChild.pendingProps);
    newChild.return = parent;
    currentChild = currentChild.sibling;
  }
  newChild.sibling = null;
  return firstChild;
}

function updateFunctionComponent(current: Fiber | null, workInProgress: Fiber, Component: any, renderLanes: number): Fiber | null {
  const children = renderWithHooks(current, workInProgress, Component, workInProgress.pendingProps, null, renderLanes);
  reconcileChildren(current, workInProgress, children, renderLanes);
  return workInProgress.child;
}

function mountIndeterminateComponent(current: Fiber | null, workInProgress: Fiber, Component: any, renderLanes: number): Fiber | null {
  if (Component.prototype && typeof Component.prototype.render === 'function') {
    workInProgress.tag = ClassComponent;
    return updateClassComponent(current, workInProgress, Component, renderLanes);
  }
  workInProgress.tag = FunctionComponent;
  return updateFunctionComponent(current, workInProgress, Component, renderLanes);
}

function updateMemoComponent(current: Fiber | null, workInProgress: Fiber, renderLanes: number): Fiber | null {
  const type = workInProgress.type;
  const innerType = type.type;
  const compare: (a: any, b: any) => boolean = (type as any).compare || defaultMemoCompare;
  if (current !== null) {
    if (compare(current.memoizedProps, workInProgress.pendingProps)) {
      // Bail out: clone the current children into the WIP tree (same as
      // bailoutOnAlreadyFinishedWork) so the double-buffer alternate pairs stay
      // intact. Aliasing current.child directly would hand the WIP tree a
      // current-tree fiber (alternate === null) and corrupt the next render.
      workInProgress.child = cloneChildFibers(workInProgress, current.child);
      return workInProgress.child;
    }
  }
  // re-render the inner component with the same props (MemoComponent only).
  // The child must be linked onto this fiber (like reconcileChildren does) —
  // returning it without assigning workInProgress.child orphans the inner
  // fiber: it renders during this pass but is not reachable from the tree, so
  // its DOM never commits and later updates can't find it.
  const fiberForChild = reconcileCachedChild(workInProgress, current !== null ? current.child : null, innerType, workInProgress.pendingProps, workInProgress.ref, renderLanes);
  workInProgress.child = fiberForChild;
  return fiberForChild;
}

function reconcileCachedChild(parent: Fiber, currentFirstChild: Fiber | null, type: any, props: any, ref: any, renderLanes: number): Fiber | null {
  // Reuse the existing inner fiber when the inner type matches.
  if (currentFirstChild !== null && currentFirstChild.elementType === type) {
    const existing = useFiber(currentFirstChild, props);
    existing.ref = ref;
    existing.return = parent;
    return existing;
  }
  // No reusable child (first mount or the inner component changed shape):
  // synthesize a real element so the ordinary single-child reconciliation path
  // builds the inner fiber with proper side-effect tracking. Passing a bare
  // { type, props } object here used to fall through reconcileChildFibers'
  // dispatch and silently delete the cached child.
  const element = { $$typeof: REACT_ELEMENT_TYPE, type, key: null, ref, props, _owner: null };
  return reconcileChildFibers(parent, currentFirstChild, element, renderLanes);
}

function defaultMemoCompare(prev: any, next: any): boolean {
  if (Object.is(prev, next)) return true;
  if (typeof prev !== 'object' || prev === null || typeof next !== 'object' || next === null) return false;
  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(next);
  if (prevKeys.length !== nextKeys.length) return false;
  for (let i = 0; i < prevKeys.length; i++) {
    if (prevKeys[i] !== nextKeys[i] || !Object.is(prev[prevKeys[i]], next[nextKeys[i]])) return false;
  }
  return true;
}

function updateHostRoot(current: Fiber | null, workInProgress: Fiber, renderLanes: number): Fiber | null {
  let element: any;
  const queue = workInProgress.updateQueue;
  if (queue && ((queue.shared && queue.shared.pending) || queue.firstBaseUpdate)) {
    const base = current !== null && current.memoizedState ? current.memoizedState.element : null;
    const { state } = processUpdateQueue(workInProgress, renderLanes, base);
    element = state;
  } else {
    element = current !== null ? current.memoizedState.element : null;
  }
  workInProgress.memoizedState = { element };
  reconcileChildren(current, workInProgress, element, renderLanes);
  return workInProgress.child;
}

function updateClassComponent(current: Fiber | null, workInProgress: Fiber, Component: any, renderLanes: number): Fiber | null {
  const newProps = workInProgress.pendingProps;
  let instance = workInProgress.stateNode;
  let shouldUpdate = true;

  if (instance === null) {
    // ---------- mount ----------
    instance = new Component(newProps);
    instance.updater = classInstanceUpdater;
    instance.props = newProps;
    instance._reactInternals = workInProgress;
    workInProgress.stateNode = instance;
    if (Component.contextType) {
      instance.context = readContext(Component.contextType);
    }
    workInProgress.memoizedState = instance.state;
    if (typeof Component.getDerivedStateFromProps === 'function') {
      applyDerivedStateFromProps(workInProgress, Component.getDerivedStateFromProps, newProps);
    }
    if (typeof instance.componentWillMount === 'function') {
      instance.componentWillMount();
      // componentWillMount may call setState — fold those updates in.
      processClassUpdateQueue(workInProgress, renderLanes, instance.state);
    }
    instance.state = workInProgress.memoizedState;
  } else {
    // ---------- update ----------
    const oldProps = instance.props;
    const oldState = instance.state;
    // Remember prev props/state for componentDidUpdate + getSnapshotBeforeUpdate.
    (workInProgress as any)._prevProps = oldProps;
    (workInProgress as any)._prevState = oldState;

    // 1. Apply queued setState updates (instance.props/state still OLD here).
    processClassUpdateQueue(workInProgress, renderLanes, instance.state);
    // 2. getDerivedStateFromProps runs on top of the freshly processed state.
    if (typeof Component.getDerivedStateFromProps === 'function') {
      applyDerivedStateFromProps(workInProgress, Component.getDerivedStateFromProps, newProps);
    }
    // 3. Legacy componentWillReceiveProps (classic lifecycles).
    if (typeof instance.componentWillReceiveProps === 'function' && oldProps !== newProps) {
      instance.componentWillReceiveProps(newProps);
      processClassUpdateQueue(workInProgress, renderLanes, instance.state);
    }
    // 4. shouldComponentUpdate — this.props/this.state are still the OLD values
    //    (instance.props is assigned below, after the check).
    shouldUpdate =
      !instance.shouldComponentUpdate ||
      instance.shouldComponentUpdate(newProps, workInProgress.memoizedState) === true;
    // 5. Now commit the new props/state to the instance.
    instance.props = newProps;
    instance.state = workInProgress.memoizedState;
    if (shouldUpdate && typeof instance.componentWillUpdate === 'function') {
      instance.componentWillUpdate(newProps, instance.state);
    }
    if (shouldUpdate && typeof instance.getSnapshotBeforeUpdate === 'function') {
      workInProgress.flags |= Snapshot;
    }
  }

  workInProgress.memoizedState = instance.state;
  if (current !== null && !shouldUpdate) {
    // Bail out: reuse the existing children without re-rendering. Must CLONE
    // the current children into the WIP tree (like bailoutOnAlreadyFinishedWork)
    // — aliasing current.child directly would put a current-tree fiber
    // (alternate === null) into the WIP tree, so the next re-render treats it
    // as a fresh mount, recreating DOM nodes and stalling updates.
    workInProgress.child = cloneChildFibers(workInProgress, current.child);
    return workInProgress.child;
  }
  const children = instance.render();
  workInProgress.flags |= Update;
  reconcileChildren(current, workInProgress, children, renderLanes);
  return workInProgress.child;
}

// getDerivedStateFromProps merges its return value into the current state.
function applyDerivedStateFromProps(workInProgress: Fiber, getDerivedStateFromProps: (p: any, s: any) => any, nextProps: any): void {
  const prevState = workInProgress.memoizedState;
  const partialState = getDerivedStateFromProps(nextProps, prevState);
  workInProgress.memoizedState =
    partialState === null || typeof partialState !== 'object'
      ? prevState
      : { ...prevState, ...partialState };
}

// Applies the class fiber's update queue (setState) to memoizedState. Returns
// nothing; callers read workInProgress.memoizedState afterwards.
function processClassUpdateQueue(workInProgress: Fiber, renderLanes: number, initialBaseState: any): void {
  const queue = workInProgress.updateQueue;
  if (queue && ((queue.shared && queue.shared.pending) || queue.firstBaseUpdate)) {
    const { state } = processUpdateQueue(workInProgress, renderLanes, initialBaseState);
    workInProgress.memoizedState = state;
  } else {
    workInProgress.memoizedState = initialBaseState;
  }
}

const classInstanceUpdater = {
  isMounted(): boolean {
    return true;
  },
  enqueueSetState(inst: any, payload: any, callback?: () => void): void {
    const fiber = inst._reactInternals as Fiber;
    enqueueUpdate(fiber, SyncLane, 0, payload, callback ?? null);
    scheduleUpdateOnFiber(fiber, SyncLane);
  },
  enqueueReplaceState(inst: any, state: any, callback?: () => void): void {
    const fiber = inst._reactInternals as Fiber;
    enqueueUpdate(fiber, SyncLane, 2, state, callback ?? null);
    scheduleUpdateOnFiber(fiber, SyncLane);
  },
  enqueueForceUpdate(inst: any, callback?: () => void): void {
    const fiber = inst._reactInternals as Fiber;
    enqueueUpdate(fiber, SyncLane, 1, null, callback ?? null);
    scheduleUpdateOnFiber(fiber, SyncLane);
  },
};

function reconcileChildren(current: Fiber | null, workInProgress: Fiber, nextChildren: any, renderLanes: number): void {
  if (current === null) {
    workInProgress.child = mountChildFibers(workInProgress, null, nextChildren, renderLanes);
  } else {
    workInProgress.child = reconcileChildFibers(workInProgress, current.child, nextChildren, renderLanes);
  }
}

// ---------------------------------------------------------------------------
// completeWork
// ---------------------------------------------------------------------------
function completeWork(current: Fiber | null, workInProgress: Fiber, renderLanes: number): Fiber | null {
  switch (workInProgress.tag) {
    case HostRoot:
      popHostContainer();
      bubbleProperties(workInProgress);
      return null;
    case Fragment:
      bubbleProperties(workInProgress);
      return null;
    case HostComponent: {
      popHostContext();
      const rootContainerInstance = getRootHostContainer();
      const type = workInProgress.type as string;
      const newProps = workInProgress.pendingProps;
      if (current !== null && workInProgress.stateNode != null) {
        const oldProps = current.memoizedProps;
        const hostContext = getHostContext();
        const updatePayload = hc().prepareUpdate(
          workInProgress.stateNode, type, oldProps, newProps, rootContainerInstance, hostContext,
        );
        workInProgress.updateQueue = updatePayload;
        if (updatePayload) workInProgress.flags |= Update;
        if (current.ref !== workInProgress.ref) workInProgress.flags |= Ref;
      } else {
        const hostContext = getHostContext();
        const instance = hc().createInstance(type, newProps, rootContainerInstance, hostContext, workInProgress);
        appendAllChildren(instance, workInProgress);
        workInProgress.stateNode = instance;
        if (hc().finalizeInitialChildren(instance, type, newProps, rootContainerInstance, hostContext)) {
          workInProgress.flags |= Update;
        }
        if (workInProgress.ref !== null) workInProgress.flags |= Ref;
      }
      bubbleProperties(workInProgress);
      return null;
    }
    case HostText: {
      const rootContainerInstance = getRootHostContainer();
      const newText = workInProgress.pendingProps as string;
      if (current !== null && workInProgress.stateNode != null) {
        if (current.memoizedProps !== newText) workInProgress.flags |= Update;
      } else {
        workInProgress.stateNode = hc().createTextInstance(newText, rootContainerInstance, getHostContext(), workInProgress);
      }
      bubbleProperties(workInProgress);
      return null;
    }
    case ContextProvider:
      popProvider(workInProgress.type._context, workInProgress);
      bubbleProperties(workInProgress);
      return null;
    case ClassComponent:
      // A class component with a ref (mount, or ref changed) must be attached
      // to the instance in the layout phase.
      if (current !== null) {
        if (current.ref !== workInProgress.ref) workInProgress.flags |= Ref;
      } else if (workInProgress.ref !== null) {
        workInProgress.flags |= Ref;
      }
      bubbleProperties(workInProgress);
      return null;
    default:
      bubbleProperties(workInProgress);
      return null;
  }
}

function bubbleProperties(completedWork: Fiber): void {
  let subtreeFlags = NoFlags;
  let newChildLanes = NoLanes;
  let child = completedWork.child;
  while (child !== null) {
    subtreeFlags |= child.subtreeFlags;
    subtreeFlags |= child.flags;
    newChildLanes = mergeLanes(newChildLanes, child.childLanes);
    newChildLanes = mergeLanes(newChildLanes, child.lanes);
    child = child.sibling;
  }
  completedWork.subtreeFlags |= subtreeFlags;
  completedWork.childLanes = newChildLanes;
}

function appendAllChildren(parent: any, workInProgress: Fiber): void {
  let node: Fiber | null = workInProgress.child;
  while (node !== null) {
    if (node.tag === HostComponent || node.tag === HostText) {
      hc().appendInitialChild(parent, node.stateNode);
    } else if (node.child !== null) {
      node = node.child;
      continue;
    }
    if (node === workInProgress) return;
    while (node.sibling === null) {
      if (node.return === null || node.return === workInProgress) return;
      node = node.return;
    }
    node.sibling.return = node.return;
    node = node.sibling;
  }
}

// ---------------------------------------------------------------------------
// commit phase
// ---------------------------------------------------------------------------
function commitRoot(root: FiberRootNode, finishedWork: Fiber): void {
  commitBeforeMutationEffects(finishedWork);
  commitMutationEffects(finishedWork, root);
  commitLayoutEffects(finishedWork);
  commitPassiveEffects(finishedWork);
  // finalize root double-buffer
  const prevCurrent = root.current;
  root.current = finishedWork;
  finishedWork.alternate = prevCurrent;
  workInProgressRoot = null;
  workInProgressRootRenderLanes = NoLanes;
  resetHooksState();
}

// before-mutation: getSnapshotBeforeUpdate captures a DOM snapshot which is
// then passed to componentDidUpdate in the layout phase.
function commitBeforeMutationEffects(fiber: Fiber): void {
  if (fiber.tag === ClassComponent && (fiber.flags & Snapshot) !== 0) {
    const instance = fiber.stateNode;
    const snapshot = instance.getSnapshotBeforeUpdate((fiber as any)._prevProps, (fiber as any)._prevState);
    (fiber as any)._snapshot = snapshot;
  }
  const child = fiber.child;
  if (child !== null) commitBeforeMutationEffects(child);
  const sibling = fiber.sibling;
  if (sibling !== null) commitBeforeMutationEffects(sibling);
}

function commitMutationEffects(fiber: Fiber, root: FiberRootNode): void {
  if (fiber.deletions) {
    for (const del of fiber.deletions) commitDeletion(del);
    fiber.deletions = null;
  }
  const child = fiber.child;
  if (child !== null) commitMutationEffects(child, root);
  const flags = fiber.flags;
  if (flags & Placement) {
    commitPlacement(fiber);
    fiber.flags &= ~Placement;
  }
  if (fiber.tag === HostText) {
    if (flags & Update) {
      const oldText = fiber.alternate ? (fiber.alternate.memoizedProps as string) : (fiber.memoizedProps as string);
      hc().commitTextUpdate(fiber.stateNode, oldText, fiber.memoizedProps as string);
    }
  } else if (fiber.tag === HostComponent) {
    if (flags & Update) {
      const updatePayload = fiber.updateQueue;
      if (updatePayload != null) {
        hc().commitUpdate(
          fiber.stateNode, updatePayload, fiber.type,
          fiber.alternate ? fiber.alternate.memoizedProps : null,
          fiber.memoizedProps, fiber,
        );
      }
    } else if (needsControlledRestore(fiber.type, fiber.memoizedProps)) {
      // No prop diff, but the element is controlled (value/checked prop set).
      // Force the DOM back to the controlled value so user input can never
      // make a controlled component drift out of sync (React's contract).
      hc().commitUpdate(
        fiber.stateNode, [], fiber.type,
        fiber.alternate ? fiber.alternate.memoizedProps : null,
        fiber.memoizedProps, fiber,
      );
    }
    // Ref changed (or the previous fiber had one) → detach the OLD ref in
    // mutation; the new ref is attached in the layout phase.
    if (flags & Ref && fiber.alternate !== null) commitDetachRef(fiber.alternate);
  } else if (fiber.tag === ClassComponent) {
    if (flags & Ref && fiber.alternate !== null) commitDetachRef(fiber.alternate);
  }
  const sibling = fiber.sibling;
  if (sibling !== null) commitMutationEffects(sibling, root);
}

function commitLayoutEffects(fiber: Fiber): void {
  if ((fiber.tag === HostComponent || fiber.tag === ClassComponent) && fiber.flags & Ref) {
    commitAttachRef(fiber);
  }
  if (fiber.tag === ClassComponent) {
    if (fiber.flags & Update) {
      const instance = fiber.stateNode;
      if (fiber.alternate === null) {
        if (typeof instance.componentDidMount === 'function') instance.componentDidMount();
      } else if (typeof instance.componentDidUpdate === 'function') {
        instance.componentDidUpdate((fiber as any)._prevProps, (fiber as any)._prevState, (fiber as any)._snapshot);
      }
    }
    // setState callbacks fire after the commit (React's commitUpdateQueue).
    const updateQueue = fiber.updateQueue;
    if (updateQueue && updateQueue.callbacks && updateQueue.callbacks.length) {
      const callbacks = updateQueue.callbacks;
      updateQueue.callbacks = [];
      for (const cb of callbacks) cb.call(fiber.stateNode);
    }
  }
  if (isHooksFiber(fiber) && fiber.updateQueue && fiber.updateQueue.lastEffect) {
    runHookEffectList(fiber.updateQueue.lastEffect, HookLayout);
  }
  const child = fiber.child;
  if (child !== null) commitLayoutEffects(child);
  const sibling = fiber.sibling;
  if (sibling !== null) commitLayoutEffects(sibling);
}

function commitPassiveEffects(fiber: Fiber): void {
  if (isHooksFiber(fiber) && (fiber.flags & Passive) !== 0 && fiber.updateQueue && fiber.updateQueue.lastEffect) {
    runHookEffectList(fiber.updateQueue.lastEffect, HookPassive);
  }
  const child = fiber.child;
  if (child !== null) commitPassiveEffects(child);
  const sibling = fiber.sibling;
  if (sibling !== null) commitPassiveEffects(sibling);
}

function isHooksFiber(fiber: Fiber): boolean {
  return fiber.tag === FunctionComponent || fiber.tag === ForwardRef || fiber.tag === SimpleMemoComponent;
}

// A host element is "controlled" when React owns its user-visible value: the
// caller passes a value prop (input/textarea/select) or checked prop
// (checkbox/radio). Such elements must always mirror props.value/checked.
function needsControlledRestore(type: string, props: Record<string, any>): boolean {
  if (props == null) return false;
  if (type === 'input' || type === 'textarea' || type === 'select') {
    return props.value != null;
  }
  return false;
}

function runHookEffectList(lastEffect: any, typeTag: number): void {
  const first = lastEffect.next;
  let effect = first;
  do {
    if ((effect.tag & HookHasEffect) && (effect.tag & typeTag)) {
      if (effect.destroy) {
        const destroy = effect.destroy;
        effect.destroy = null;
        destroy();
      }
      const createResult = effect.create();
      effect.destroy = typeof createResult === 'function' ? createResult : null;
    }
    effect = effect.next;
  } while (effect !== first);
}

function commitDetachRef(fiber: Fiber): void {
  const ref = fiber.ref;
  if (ref !== null) {
    // A function ref that returned a cleanup on attach must have it invoked
    // before it is detached (React 19 ref-cleanup semantics).
    if (fiber.refCleanup) {
      const cleanup = fiber.refCleanup;
      fiber.refCleanup = null;
      cleanup();
    }
    if (typeof ref === 'function') {
      const cleanup = ref(null);
      if (typeof cleanup === 'function') cleanup();
    } else if (ref && typeof ref === 'object' && 'current' in ref) {
      ref.current = null;
    }
  }
}
function commitAttachRef(fiber: Fiber): void {
  const ref = fiber.ref;
  if (ref !== null) {
    const instance = fiber.stateNode;
    if (typeof ref === 'function') {
      const cleanup = ref(instance);
      if (typeof cleanup === 'function') fiber.refCleanup = cleanup;
    } else if (ref && typeof ref === 'object' && 'current' in ref) {
      ref.current = instance;
    }
  }
}

function getHostParent(fiber: Fiber): Fiber {
  let parent = fiber.return;
  while (parent !== null) {
    if (parent.tag === HostComponent || parent.tag === HostRoot) return parent;
    parent = parent.return;
  }
  throw new Error('@my/react: Unable to find host parent.');
}

function getHostSibling(fiber: Fiber): any {
  let node: Fiber | null = fiber;
  siblings: while (true) {
    while (node.sibling === null) {
      if (node.return === null || isHostParent(node.return)) return null;
      node = node.return;
    }
    node = node.sibling;
    while (node.tag !== HostComponent && node.tag !== HostText) {
      if (node.flags & Placement) {
        continue siblings;
      }
      if (node.child === null) {
        continue siblings;
      } else {
        node.child.return = node;
        node = node.child;
      }
    }
    if (!(node.flags & Placement)) return node.stateNode;
  }
}

function isHostParent(fiber: Fiber): boolean {
  return fiber.tag === HostComponent || fiber.tag === HostRoot;
}

function collectHostNodes(node: Fiber, out: Fiber[]): void {
  if (node.tag === HostComponent || node.tag === HostText) {
    // A host node carries its entire DOM subtree already (built via
    // appendAllChildren). Do not descend into it — the placement just moves
    // the top host node itself.
    out.push(node);
    return;
  }
  let child = node.child;
  while (child !== null) {
    collectHostNodes(child, out);
    child = child.sibling;
  }
}

function commitPlacement(finishedWork: Fiber): void {
  const parentFiber = getHostParent(finishedWork);
  const hostParentIsContainer = parentFiber.tag === HostRoot;
  // For HostRoot the host parent is the DOM container (containerInfo), not the
  // FiberRootNode stored on stateNode.
  const parent = hostParentIsContainer ? parentFiber.stateNode.containerInfo : parentFiber.stateNode;
  const before = getHostSibling(finishedWork);
  const nodes: Fiber[] = [];
  collectHostNodes(finishedWork, nodes);
  for (const node of nodes) {
    if (hostParentIsContainer) {
      if (before != null) hc().insertInContainerBefore(parent, node.stateNode, before);
      else hc().appendChildToContainer(parent, node.stateNode);
    } else {
      if (before != null) hc().insertBefore(parent, node.stateNode, before);
      else hc().appendChild(parent, node.stateNode);
    }
  }
}

// Recursively runs unmount effects on a deleted subtree: componentWillUnmount
// for class components and ref detach (incl. function-ref cleanups) for any
// fiber carrying a ref. Host nodes are removed separately by the caller.
function commitDeletionEffectsOnFiber(fiber: Fiber): void {
  if (fiber.tag === ClassComponent) {
    const instance = fiber.stateNode;
    if (instance != null && typeof instance.componentWillUnmount === 'function') {
      instance.componentWillUnmount();
    }
  }
  if (fiber.ref !== null) {
    commitDetachRef(fiber);
  }
  const child = fiber.child;
  if (child !== null) commitDeletionEffectsOnFiber(child);
  const sibling = fiber.sibling;
  if (sibling !== null) commitDeletionEffectsOnFiber(sibling);
}

function commitDeletion(fiber: Fiber): void {
  commitDeletionEffectsOnFiber(fiber);
  const parentFiber = getHostParent(fiber);
  const hostParentIsContainer = parentFiber.tag === HostRoot;
  const parent = hostParentIsContainer ? parentFiber.stateNode.containerInfo : parentFiber.stateNode;
  const nodes: Fiber[] = [];
  collectHostNodes(fiber, nodes);
  for (const node of nodes) {
    if (hostParentIsContainer) hc().removeChildFromContainer(parent, node.stateNode);
    else hc().removeChild(parent, node.stateNode);
  }
}

// ---------------------------------------------------------------------------
// bridge wiring + exports
// ---------------------------------------------------------------------------
export function initReconciler(): void {
  setBridge({
    scheduleUpdateOnFiber: scheduleUpdateOnFiber as any,
    renderLanes: 0,
    getNextLaneForTransitions: () => getNextTransitionLane(),
  });
}

export { createWorkInProgress };