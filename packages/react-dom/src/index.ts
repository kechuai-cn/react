// @my/react-dom — public API (client-only subset for now; SSR in later milestones).
import { ReactSharedInternals } from '@my/shared';
export { createRoot, hydrateRoot } from './client/index.js';
export type { Root } from './client/index.js';

export { flushSync } from './flushSync.js';
export { createPortal } from './createPortal.js';

export * as client from './client/index.js';

export const version = '19.2.4';

// ---- Form Actions (M10) ----

// useFormStatus() reads the parent form's pending transition state from
// HostTransitionContext (exposed on the hook dispatcher as useHostTransitionStatus).
export function useFormStatus(): {
  pending: boolean;
  data: FormData | null;
  method: 'get' | 'post' | 'dialog' | null;
  action: ((payload: FormData) => void | Promise<void>) | null;
} {
  const dispatch = ReactSharedInternals.H as any;
  const status = dispatch != null && typeof dispatch.useHostTransitionStatus === 'function'
    ? dispatch.useHostTransitionStatus()
    : null;
  if (status != null && status.isPending != null) {
    return {
      pending: !!status.isPending,
      data: status.data ?? null,
      method: status.method ?? null,
      action: status.action ?? null,
    };
  }
  return { pending: false, data: null, method: null, action: null };
}

// requestFormReset(form) requests that the given <form> be reset to its initial
// field values (React Form State reset). Client-side this resets the DOM form.
export function requestFormReset(form: HTMLFormElement | null): void {
  if (form != null && typeof (form as any).reset === 'function') {
    (form as HTMLFormElement).reset();
  }
}