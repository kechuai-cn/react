// @my/react-dom — createPortal. Returns a ReactPortal descriptor. Full portal
// rendering (HostPortal fiber, container mount) is wired in a later milestone;
// the object carries the exact shape React produces so it composes safely.

import { REACT_PORTAL_TYPE } from '@my/shared';

export function createPortal(
  children: any,
  containerInfo: any,
  implementation: any = null,
  key: string | null | undefined = null,
): any {
  return {
    $$typeof: REACT_PORTAL_TYPE,
    key: key == null ? null : '' + key,
    children,
    containerInfo,
    implementation,
  };
}