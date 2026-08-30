import {
  REACT_LAZY_TYPE,
  REACT_MEMO_TYPE,
  isDEV,
  type ReactNode,
  type Context,
} from '@my/shared';

export function memo<Props>(
  type: any,
  compare?: (oldProps: Props, newProps: Props) => boolean,
) {
  const elementType: any = {
    $$typeof: REACT_MEMO_TYPE,
    type,
    compare: compare === undefined ? null : compare,
    displayName: undefined,
  };
  if (isDEV) {
    elementType.displayName =
      typeof type === 'function' ? type.displayName || type.name || 'Component' : 'Memo';
  }
  return elementType;
}

export function lazy<T>(ctor: () => Promise<{ default: T }>) {
  const payload = {
    // -1: not started, 0: pending, 1: resolved, 2: rejected
    _status: -1 as number,
    _result: ctor as unknown,
    _error: undefined as unknown,
  };
  const lazyType = {
    $$typeof: REACT_LAZY_TYPE,
    _payload: payload,
    _init: lazyInitializer,
  };
  return lazyType;
}

function lazyInitializer(payload: any): any {
  if (payload._status === -1) {
    const ctor = payload._result;
    const thenable = ctor();
    // Non-module path: unwrap default.
    const unwrapped = (value: any) => (value && value.default !== undefined ? value.default : value);
    payload._status = 0;
    payload._result = thenable;
    thenable.then((resolved: any) => {
      payload._status = 1;
      payload._result = unwrapped(resolved);
    }).catch((error: unknown) => {
      payload._status = 2;
      payload._error = error;
    });
  }
  if (payload._status === 1) return payload._result;
  if (payload._status === 2) throw payload._error;
  // still pending -> suspend on the thenable
  throw payload._result;
}