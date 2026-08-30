import { REACT_FORWARD_REF_TYPE, type ReactNode } from '@my/shared';

export function forwardRef<Props, T>(
  render: (props: Props, ref: T) => ReactNode,
): {
  $$typeof: symbol;
  render: (props: Props, ref: T) => ReactNode;
  displayName?: string;
} {
  return {
    $$typeof: REACT_FORWARD_REF_TYPE,
    render,
  };
}