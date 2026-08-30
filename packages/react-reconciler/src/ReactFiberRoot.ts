import { createHostRootFiber, type Fiber, type Update } from './ReactFiber.js';
import { NoLanes, type Lanes, type Lane } from './ReactLanes.js';
import type { Task } from '@my/scheduler';

export class FiberRootNode {
  tag: number;
  containerInfo: any;
  pendingChildren: any = null;
  current: Fiber;
  finishedWork: Fiber | null = null;
  pendingLanes: Lanes = NoLanes;
  finishedLanes: Lanes = NoLanes;
  callbackNode: Task | null = null;
  callbackPriority: Lane = NoLanes;
  suspendedLanes: Lanes = NoLanes;
  pingedLanes: Lanes = NoLanes;
  hydrationIsPending = false;
  callbacks: Array<() => void> = [];
  transition = null;

  constructor(containerInfo: any, tag: number) {
    this.tag = tag;
    this.containerInfo = containerInfo;
    this.current = null as unknown as Fiber;
  }
}

export function createFiberRoot(containerInfo: any, tag: number, isConcurrent: boolean): FiberRootNode {
  const root = new FiberRootNode(containerInfo, tag);
  const uninitializedFiber = createHostRootFiber(tag, isConcurrent);
  root.current = uninitializedFiber;
  uninitializedFiber.stateNode = root;
  return root;
}

// ---- update queue ----
// updateQueue.shape: { baseState, firstBaseUpdate, lastBaseUpdate,
//                      shared: { pending }, callbacks }
// Used by HostRoot (to carry the element) and ClassComponent (to carry state).
// Updates whose lane isn't part of the current render are carried over in
// firstBaseUpdate/lastBaseUpdate (React's base-queue carry-forward).

export function createUpdateQueue(fiber: Fiber, baseState: any): void {
  fiber.updateQueue = {
    baseState,
    firstBaseUpdate: null as Update | null,
    lastBaseUpdate: null as Update | null,
    shared: { pending: null as Update | null },
    callbacks: [] as Array<() => void>,
  } as any;
}

export function enqueueUpdate(
  fiber: Fiber,
  lane: Lane,
  tag: number,
  payload: any,
  callback: (() => void) | null,
): Update {
  if (!fiber.updateQueue) {
    createUpdateQueue(fiber, fiber.memoizedState ?? null);
  }
  const update: Update = { lane, tag, payload, callback, next: null };
  const shared = fiber.updateQueue.shared;
  if (shared.pending === null) {
    update.next = update;
  } else {
    update.next = shared.pending.next;
    shared.pending.next = update;
  }
  shared.pending = update;
  return update;
}

// Processes queued updates for `lan`, returning the new state. Does NOT write
// fiber.memoizedState (callers in class-commit or hooks do that). Updates that
// are not scheduled for `lan` are carried over to the next render.
export function processUpdateQueue(fiber: Fiber, lan: Lane, initialBaseState: any): { state: any; callbacks: Array<() => void> } {
  const q = fiber.updateQueue;
  let state = q.baseState != null ? q.baseState : initialBaseState;
  const shared = q.shared;
  const pending = shared.pending;
  const callbacks: Array<() => void> = [];

  // Merge newly pending (circular) updates into the base-update list.
  let firstBaseUpdate = q.firstBaseUpdate;
  let lastBaseUpdate = q.lastBaseUpdate;
  if (pending !== null) {
    const pendingFirst = pending.next;
    const pendingLast = pending;
    if (firstBaseUpdate === null) {
      firstBaseUpdate = pendingFirst;
      lastBaseUpdate = pendingLast;
    } else {
      lastBaseUpdate!.next = pendingFirst;
      lastBaseUpdate = pendingLast;
    }
    lastBaseUpdate.next = null; // break circularity
    shared.pending = null;
  }

  let update = firstBaseUpdate;
  let newState = state;
  let newBaseState = state;
  let newFirstBaseUpdate: Update | null = null;
  let newLastBaseUpdate: Update | null = null;
  let guards = 0;
  while (update !== null && guards < 1000) {
    const updateLane = update.lane;
    const isIncluded = updateLane === NoLanes || (lan & updateLane) !== 0;
    if (!isIncluded) {
      // Priority insufficient for this render — carry the update forward.
      const clone: Update = { ...update, next: null };
      if (newLastBaseUpdate === null) {
        newFirstBaseUpdate = clone;
        newLastBaseUpdate = clone;
        newBaseState = newState;
      } else {
        newLastBaseUpdate.next = clone;
        newLastBaseUpdate = clone;
      }
    } else {
      if (newLastBaseUpdate !== null) {
        // A previous update was skipped; keep this one for the next render too.
        const clone: Update = { ...update, next: null };
        newLastBaseUpdate.next = clone;
        newLastBaseUpdate = clone;
      }
      if (update.tag === 0) {
        // UpdateState
        const payload = update.payload;
        if (typeof payload === 'function') {
          newState = payload(newState);
        } else if (payload !== null && typeof payload === 'object') {
          newState = { ...newState, ...payload };
        } else {
          newState = { ...newState };
        }
      } else if (update.tag === 2) {
        // ReplaceState
        newState = update.payload;
      }
      // tag 1 = ForceUpdate: no state change.
      if (newLastBaseUpdate === null) {
        // No updates were skipped before this one: the base state advances
        // with the applied update (React's processUpdateQueue). Without this,
        // baseState never moves past the initial value, so a later functional
        // updater chains off a stale base instead of the latest state.
        newBaseState = newState;
      }
      if (update.callback != null) callbacks.push(update.callback);
    }
    guards++;
    update = update.next;
  }

  q.baseState = newBaseState;
  q.firstBaseUpdate = newFirstBaseUpdate;
  q.lastBaseUpdate = newLastBaseUpdate;
  if (callbacks.length > 0) q.callbacks.push(...callbacks);
  return { state: newState, callbacks };
}

export function drainRootCallback(root: FiberRootNode): void {
  const callbacks = root.callbacks;
  root.callbacks = [];
  for (const cb of callbacks) cb();
}