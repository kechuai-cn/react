import { REACT_FRAGMENT_TYPE } from '@my/shared';
import { jsxProd } from './ReactElement.js';

export const Fragment = REACT_FRAGMENT_TYPE as any;
export function jsxDEV(type: any, props: any, maybeKey?: any, isStaticChildren?: boolean) {
  return jsxProd(type, props, maybeKey);
}
export { jsxDEV as jsxsDEV };