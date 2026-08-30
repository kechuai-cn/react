import type { RefObject } from '@my/shared';

export function createRef<T = any>(): RefObject<T> {
  const refObject: RefObject<T> = { current: null };
  return refObject;
}