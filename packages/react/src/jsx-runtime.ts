import { REACT_FRAGMENT_TYPE } from '@my/shared';
import { jsxProd } from './ReactElement.js';

export const Fragment = REACT_FRAGMENT_TYPE as any;
export function jsx(type: any, props: any, maybeKey?: any): any {
  return jsxProd(type, props, maybeKey);
}
export { jsx as jsxs };