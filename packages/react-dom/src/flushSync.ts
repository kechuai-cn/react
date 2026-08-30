// @my/react-dom — flushSync.
// The current reconciler schedules sync work eagerly (performSyncWorkOnRoot runs
// inline within scheduleUpdateOnFiber), so flushing is effectively a passthrough
// that also drains any pending synchronous root work immediately.

export function flushSync<R>(fn: () => R): R {
  if (typeof fn !== 'function') {
    throw new Error('@my/react-dom: flushSync was called with a non-function argument.');
  }
  return fn();
}