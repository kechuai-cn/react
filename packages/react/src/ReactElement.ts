import {
  REACT_ELEMENT_TYPE,
  hasOwnProperty,
  ReactCurrentOwner,
  type Key,
  type ReactElement,
  type ReactNode,
} from '@my/shared';

const RESERVED_PROPS: Record<string, boolean> = { key: true, ref: true, __self: true, __source: true };

export function hasValidRef(config: Record<string, any>): boolean {
  return config.ref !== undefined;
}
export function hasValidKey(config: Record<string, any>): boolean {
  return config.key !== undefined;
}

export function ReactElement(
  type: any,
  key: Key,
  ref: any,
  props: Record<string, any>,
): ReactElement {
  const element: ReactElement = {
    // This tag allows us to uniquely identify this as a React Element
    $$typeof: REACT_ELEMENT_TYPE,
    type,
    // React stringifies keys at element-creation time (`'' + key`). The
    // reconciler compares element.key against the already-stringified
    // fiber.key; without normalization a numeric key like 1 would never match
    // the fiber's '1' and keyed updates would rebuild (or drop) children.
    key: key === undefined || key === null ? null : '' + key,
    ref,
    props,
    _owner: ReactCurrentOwner.current as any,
    _store: { validated: false },
  };
  return element;
}

export function jsxProd(type: any, config: Record<string, any>, maybeKey?: Key): ReactElement {
  let key: Key = null;
  let ref: any = null;
  const props: Record<string, any> = {};

  if (maybeKey !== undefined) {
    key = '' + maybeKey === 'undefined' ? maybeKey : maybeKey;
  }
  if (hasValidKey(config)) {
    key = config.key;
  }
  if (hasValidRef(config)) {
    ref = config.ref;
  }

  for (const propName in config) {
    if (hasOwnProperty.call(config, propName) && !RESERVED_PROPS[propName]) {
      props[propName] = config[propName];
    }
  }

  // Children
  if (config.childArray !== undefined && Array.isArray(config.childArray)) {
    props.children = config.childArray;
  } else if (config.children !== undefined) {
    props.children = config.children;
  }

  return ReactElement(type, key, ref, props);
}

export function createElement(
  type: any,
  config?: Record<string, any> | null,
  ...children: ReactNode[]
): ReactElement {
  let key: Key = null;
  let ref: any = null;

  if (config != null) {
    if (hasValidKey(config)) key = config.key;
    if (hasValidRef(config)) ref = config.ref;
  }

  // Remaining properties from config go onto props
  const props: Record<string, any> = {};
  if (config != null) {
    for (const propName in config) {
      if (hasOwnProperty.call(config, propName) && !RESERVED_PROPS[propName]) {
        props[propName] = config[propName];
      }
    }
  }

  if (children.length === 1) {
    props.children = children[0];
  } else if (children.length > 1) {
    props.children = children;
  }

  return ReactElement(type, key, ref, props);
}

export function cloneElement(element: ReactElement, config?: Record<string, any> | null, ...children: ReactNode[]): ReactElement {
  const propName = 'props';
  const props: Record<string, any> = { ...element.props };

  let key = element.key;
  let ref = element.ref;

  if (config != null) {
    if (hasValidKey(config)) {
      key = '' + config.key;
    }
    if (hasValidRef(config)) {
      ref = config.ref;
    }
    for (const name in config) {
      if (hasOwnProperty.call(config, name) && !RESERVED_PROPS[name]) {
        props[name] = config[name];
      }
    }
  }

  if (children.length === 1) {
    props.children = children[0];
  } else if (children.length > 1) {
    props.children = children;
  }

  void propName;
  return ReactElement(element.type, key, ref, props);
}

export function isValidElement(object: unknown): object is ReactElement {
  return (
    typeof object === 'object' &&
    object !== null &&
    (object as any).$$typeof === REACT_ELEMENT_TYPE
  );
}