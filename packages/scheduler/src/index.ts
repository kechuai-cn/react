// @my/scheduler — cooperative, priority-based task scheduler.
// Zero runtime dependencies. Uses MessageChannel with a setTimeout fallback.

export const NoPriority = 0;
export const ImmediatePriority = 1;
export const UserBlockingPriority = 2;
export const NormalPriority = 3;
export const LowPriority = 4;
export const IdlePriority = 5;

export type PriorityLevel = number;

const maxSigned31BitInt = 0x7fffffff;
// A task yields when it has been running for this many milliseconds.
const frameYieldMs = 5;
let taskIdCounter = 1;

export type Task = {
  id: number;
  callback: ((didTimeout: boolean) => void) | null;
  priorityLevel: PriorityLevel;
  startTime: number;
  expirationTime: number;
  sortIndex: number;
};

let currentTask: Task | null = null;
let currentPriorityLevel: PriorityLevel = NormalPriority;
let isPerformingWork = false;
let isHostCallbackScheduled = false;
let scheduledHostCallback: (() => void) | null = null;
let currentEventStartTime = 0;
let startTime = -1;

const taskQueue: Task[] = []; // min-heap by expirationTime
let hasPerf = typeof performance !== 'undefined';

// Synchronous (ImmediatePriority) callbacks run inline on flushSyncCallbackQueue
// instead of waiting for the async host callback (mirrors React's syncQueue).
const syncQueue: Array<() => void> = [];
let isFlushingSyncQueue = false;

export function getCurrentPriorityLevel(): PriorityLevel {
  return currentPriorityLevel;
}

// ---------- min-heap helpers ----------
function push(heap: Task[], node: Task): void {
  const index = heap.length;
  heap.push(node);
  siftUp(heap, node, index);
}
function peek(heap: Task[]): Task | null {
  return heap.length === 0 ? null : heap[0];
}
function pop(heap: Task[]): Task | null {
  if (heap.length === 0) return null;
  const first = heap[0];
  const last = heap.pop()!;
  if (last !== first) {
    heap[0] = last;
    siftDown(heap, last, 0);
  }
  return first;
}
function siftUp(heap: Task[], node: Task, i: number): void {
  let index = i;
  while (index > 0) {
    const parentIndex = (index - 1) >>> 1;
    const parent = heap[parentIndex];
    if (compare(parent, node) > 0) {
      heap[parentIndex] = node;
      heap[index] = parent;
      index = parentIndex;
    } else {
      return;
    }
  }
}
function siftDown(heap: Task[], node: Task, i: number): void {
  let index = i;
  const length = heap.length;
  const halfLength = length >>> 1;
  while (index < halfLength) {
    const leftIndex = (index + 1) * 2 - 1;
    const left = heap[leftIndex];
    const rightIndex = leftIndex + 1;
    const right = rightIndex < length ? heap[rightIndex] : null;
    if (compare(left, node) < 0) {
      if (right !== null && compare(right, left) < 0) {
        heap[index] = right;
        heap[rightIndex] = node;
        index = rightIndex;
      } else {
        heap[index] = left;
        heap[leftIndex] = node;
        index = leftIndex;
      }
    } else if (right !== null && compare(right, node) < 0) {
      heap[index] = right;
      heap[rightIndex] = node;
      index = rightIndex;
    } else {
      return;
    }
  }
}
function compare(a: Task, b: Task): number {
  const diff = a.sortIndex - b.sortIndex;
  if (diff !== 0) return diff;
  return a.id - b.id;
}

// ---------- time ----------
function now(): number {
  if (hasPerf) return performance.now();
  return Date.now();
}

function shouldYieldToHost(): boolean {
  if (currentEventStartTime === 0) return false;
  const timeElapsed = now() - currentEventStartTime;
  if (timeElapsed >= 0 && timeElapsed < frameYieldMs) return false;
  return true;
}

export function shouldYield(): boolean {
  return currentTask !== null && shouldYieldToHost();
}

function requestExitScheduling(): void {
  const callback = scheduledHostCallback;
  scheduledHostCallback = null;
  // Re-arm the message loop before running the callback so that work scheduled
  // *during* the flush (e.g. the next transition lane) posts a fresh message
  // instead of being lost after the first asynchronous flush.
  isHostCallbackScheduled = false;
  if (callback) callback();
}

// ---------- host callback flushing ----------
function flushHostCallback(): void {
  isPerformingWork = true;
  try {
    const currentTime = now();
    startTime = currentTime;
    // Each message-delivered flush is a fresh time slice: without resetting
    // this, a stale start time from an earlier flush makes shouldYieldToHost()
    // return true immediately and the queued task is never executed.
    currentEventStartTime = 0;
    requestHostCallbackFlush(currentTime);
  } finally {
    isPerformingWork = false;
  }
}

function requestHostCallbackFlush(currentTime: number): void {
  while (true) {
    startTime = currentTime;
    const currentTaskToRun = peek(taskQueue);
    if (currentTaskToRun === null) break;
    // Did we hit the time slice and the task isn't expired?
    if (
      currentEventStartTime !== 0 &&
      currentTaskToRun.startTime <= currentTime &&
      shouldYieldToHost() &&
      currentTaskToRun.expirationTime > currentTime
    ) {
      break;
    }
    pop(taskQueue);
    // ---- run task ----
    currentEventStartTime = now();
    const callback = currentTaskToRun.callback;
    currentTask = currentTaskToRun;
    if (typeof callback === 'function') {
      try {
        const didTimeout = currentTime >= currentTaskToRun.expirationTime;
        callback(didTimeout);
      } catch (e) {
        setTimeout(() => {
          throw e;
        }, 0);
      }
    }
    currentTask = null;
    if (peek(taskQueue) === null) break;
    currentTime = now();
  }
}

// ---------- message channel host ----------
let channel: MessageChannel | null = null;
let channelPort2: any = null;
let useTimeoutFallback = false;
function schedulePerformWork(): void {
  if (scheduledHostCallback === null) return;
  if (channel === null) {
    if (typeof MessageChannel === 'function') {
      channel = new MessageChannel();
      channelPort2 = channel.port2;
      channel.port1.onmessage = () => {
        // The port stays alive across flushes: each message drains whatever
        // host callback is currently armed (scheduledHostCallback), so work
        // scheduled during a flush is picked up by the next posted message.
        if (scheduledHostCallback !== null) requestExitScheduling();
      };
    } else {
      useTimeoutFallback = true;
    }
  }
  if (!useTimeoutFallback) {
    channelPort2.postMessage(null);
  } else {
    setTimeout(performHostWorkFallback, 0);
  }
}
function performHostWorkFallback(): void {
  if (scheduledHostCallback !== null) requestExitScheduling();
}

function requestHostCallback(callback: () => void): void {
  scheduledHostCallback = callback;
  if (!isHostCallbackScheduled) {
    // No port message in flight yet — arm one. A message already pending will
    // pick up this (latest) callback when it fires.
    isHostCallbackScheduled = true;
    schedulePerformWork();
  }
}

// ---------- public API ----------
export function scheduleCallback(
  priorityLevel: PriorityLevel,
  callback: () => void,
  options?: { delay?: number },
): Task {
  // ImmediatePriority callbacks run inline from flushSyncCallbackQueue.
  if (priorityLevel === ImmediatePriority) {
    syncQueue.push(callback);
    return { id: -1, callback, priorityLevel, startTime: 0, expirationTime: 0, sortIndex: 0 };
  }
  let start = now();
  if (options && typeof options.delay === 'number' && options.delay > 0) {
    start += options.delay;
  }
  const timeout = timeoutForPriorityLevel(priorityLevel);
  const expirationTime = start + timeout;
  const newTask: Task = {
    id: taskIdCounter++,
    callback,
    priorityLevel,
    startTime: start,
    expirationTime,
    sortIndex: start > now() ? start : expirationTime,
  };
  push(taskQueue, newTask);
  if (isHostCallbackScheduled === false) {
    requestHostCallback(flushHostCallback);
  }
  return newTask;
}

export function cancelCallback(task: Task | null): void {
  if (task) task.callback = null;
}

export function flushSyncCallbackQueue(): void {
  if (!isFlushingSyncQueue && syncQueue.length !== 0) {
    isFlushingSyncQueue = true;
    let i = 0;
    try {
      const queue = syncQueue;
      while (i < queue.length) {
        const callback = queue[i++];
        if (typeof callback === 'function') callback();
      }
      syncQueue.length = 0;
    } finally {
      isFlushingSyncQueue = false;
    }
  }
}

function timeoutForPriorityLevel(priorityLevel: PriorityLevel): number {
  switch (priorityLevel) {
    case ImmediatePriority:
      return -1;
    case UserBlockingPriority:
      return 250;
    case LowPriority:
      return 10000;
    case IdlePriority:
      return maxSigned31BitInt;
    case NormalPriority:
    default:
      return 5000;
  }
}

// Testing/cleanup helpers only used by @my packages.
export const SchedulerTesting = {
  resetGlobalState(): void {
    taskQueue.length = 0;
    syncQueue.length = 0;
    currentTask = null;
    isHostCallbackScheduled = false;
    scheduledHostCallback = null;
    currentEventStartTime = 0;
  },
};