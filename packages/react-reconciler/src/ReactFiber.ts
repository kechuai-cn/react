import type { WorkTag } from './ReactWorkTags.js';
import type { Flags } from './ReactFiberFlags.js';
import type { Lanes, Lane } from './ReactLanes.js';
import { HostRoot } from './ReactWorkTags.js';
import { NoFlags } from './ReactFiberFlags.js';
import { NoLanes, NoLane } from './ReactLanes.js';

export type FiberModeOfConcurrency = number;
export const ConcurrentRoot = 0b01;
export const StrictLegacyMode = 0b10;
export const StrictEffectsMode = 0b100;

export interface FiberUpdateQueueHandle {
  enqueueUpdate(update: Update): void;
  isInitialized: boolean;
}

export interface Update {
  lane: Lane;
  tag: number; // 0 UpdateState, 1 ForceUpdate, 2 ReplaceState
  payload: any;
  callback: (() => void) | null;
  next: Update | null;
  hasEagerState?: boolean;
  eagerState?: any;
}

export interface Fiber {
  tag: WorkTag;
  key: string | null;
  elementType: any;
  type: any;
  stateNode: any;
  return: Fiber | null;
  child: Fiber | null;
  sibling: Fiber | null;
  index: number;
  ref: any;
  refCleanup: (() => void) | null;
  pendingProps: any;
  memoizedProps: any;
  updateQueue: any;
  memoizedState: any;
  dependencies: any;
  mode: number;
  flags: Flags;
  subtreeFlags: Flags;
  deletions: Fiber[] | null;
  lanes: Lanes;
  childLanes: Lanes;
  alternate: Fiber | null;
  _debugOwner: any;
  _debugHookTypes: string[] | null;
  // host root container
  containerInfo: any;
  [prop: string | symbol]: any;
}

export function createFiber(
  tag: WorkTag,
  pendingProps: any,
  key: string | null | undefined,
  mode: number,
): Fiber {
  return {
    tag,
    key: key === null ? null : '' + key,
    elementType: null,
    type: null,
    stateNode: null,
    return: null,
    child: null,
    sibling: null,
    index: 0,
    ref: null,
    refCleanup: null,
    pendingProps,
    memoizedProps: null,
    updateQueue: null as any,
    memoizedState: null,
    dependencies: null,
    mode,
    flags: NoFlags,
    subtreeFlags: NoFlags,
    deletions: null,
    lanes: NoLanes,
    childLanes: NoLanes,
    alternate: null,
    _debugOwner: null,
    _debugHookTypes: null,
    containerInfo: undefined,
  } as Fiber;
}

export function createHostRootFiber(tag: number, isConcurrent: boolean): Fiber {
  let mode = isConcurrent ? ConcurrentRoot : 0;
  mode |= StrictLegacyMode; // treat as strict for prod-simple demo
  return createFiber(HostRoot, null, null, mode);
}

export function createWorkInProgress(current: Fiber, pendingProps: any): Fiber {
  let workInProgress = current.alternate;
  if (workInProgress === null) {
    workInProgress = createFiber(
      current.tag,
      pendingProps,
      current.key,
      current.mode,
    );
    workInProgress.elementType = current.elementType;
    workInProgress.type = current.type;
    workInProgress.stateNode = current.stateNode;
    workInProgress.alternate = current;
    current.alternate = workInProgress;
  } else {
    workInProgress.pendingProps = pendingProps;
    workInProgress.flags = NoFlags;
    workInProgress.subtreeFlags = NoFlags;
    workInProgress.deletions = null;
    workInProgress.type = current.type;
    workInProgress.refCleanup = null;
  }
  workInProgress.childLanes = current.childLanes;
  workInProgress.lanes = current.lanes;
  workInProgress.child = current.child;
  workInProgress.memoizedProps = current.memoizedProps;
  workInProgress.memoizedState = current.memoizedState;
  workInProgress.updateQueue = current.updateQueue;
  workInProgress.dependencies = current.dependencies;
  workInProgress.ref = current.ref;

  return workInProgress;
}