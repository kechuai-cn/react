// @my/react-reconciler — public entry.
// Host-agnostic Fiber renderer. Hosts (e.g. @my/react-dom) install a HostConfig
// and drive updates through updateContainer / scheduleUpdateOnFiber.

export {
  updateContainer,
  scheduleUpdateOnFiber,
  setContainerRoot,
  initReconciler,
  performSyncWorkOnRoot,
  batchedUpdates,
  flushSync,
} from './ReactFiberWorkLoop.js';

export {
  createFiberRoot,
  FiberRootNode,
  createUpdateQueue,
  enqueueUpdate,
  processUpdateQueue,
  drainRootCallback,
} from './ReactFiberRoot.js';

export {
  installHostConfig,
  getHostConfig,
  type HostConfig,
  type Instance,
  type TextInstance,
  type Container,
  type PublicInstance,
} from './ReactFiberHostConfig.js';

// Fiber types & builders (exposed for tooling / custom hosts).
export {
  createFiber,
  createHostRootFiber,
  createWorkInProgress,
  type Fiber,
  type Update,
  ConcurrentRoot,
} from './ReactFiber.js';

export type {
  Lanes,
  Lane,
} from './ReactLanes.js';
export { SyncLane, DefaultLane, NoLanes, NoLane } from './ReactLanes.js';

// Form Actions (M10): dispatch a <form action> and the context drivers behind
// useFormStatus / useActionState pending state.
export { dispatchFormAction, HostTransitionContext } from './ReactFiberHooks.js';

// work tags / flags (useful for custom renderers or DevTools shims).
export * from './ReactWorkTags.js';
export * from './ReactFiberFlags.js';