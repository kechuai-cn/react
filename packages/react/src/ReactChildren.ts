import { isArray, type ReactNode } from '@my/shared';

const SEPARATOR = '.';
const SUBSEPARATOR = ':';

function escape(key: string): string {
  const escapeRegex = /[=:]/g;
  const escaperLookup = { '=': '=0', ':': '=2' } as Record<string, string>;
  const escapedString = key.replace(escapeRegex, function (match) {
    return escaperLookup[match];
  });
  return '$' + escapedString;
}

function getComponentKey(component: any, index: number): string {
  // Do some typechecking here since we call this blindly. We want to ensure that
  // we don't consider performance properties or overflow keys as composite keys.
  if (component && typeof component === 'object' && component.key != null) {
    return escape('' + component.key);
  }
  return index.toString(36);
}

function traverseAllChildrenImpl(
  children: ReactNode,
  nameSoFar: string,
  callback: (name: string, child: any) => void,
): number {
  const type = typeof children;
  if (type === 'undefined' || type === 'boolean') {
    children = null as any;
  }
  if (children === null || type === 'string' || type === 'number' || type === 'bigint') {
    callback(nameSoFar, children);
    return 1;
  }
  if (isArray(children)) {
    let count = 0;
    for (let i = 0; i < children.length; i++) {
      const child = (children as any)[i];
      const nextName = nameSoFar + SEPARATOR + getComponentKey(child, i);
      count += traverseAllChildrenImpl(child, nextName, callback);
    }
    return count;
  }
  if (children && typeof children === 'object' && typeof (children as any).$$typeof === 'symbol') {
    callback(nameSoFar, children);
    return 1;
  }
  const iterable = children as Iterable<any>;
  if (typeof iterable[Symbol.iterator] === 'function') {
    let count = 0;
    let it = iterable[Symbol.iterator]();
    let i = 0;
    for (let step; (step = it.next()); i++) {
      if (step.done) break;
      const child = step.value;
      const nextName = nameSoFar + SUBSEPARATOR + getComponentKey(child, i);
      count += traverseAllChildrenImpl(child, nextName, callback);
    }
    return count;
  }
  throw new Error('MyReact Children: Invalid child type.');
}

function mapIntoArray(children: ReactNode, mappedArray: any[], callback: (child: any) => any, index: number): number {
  function callbackOnlyNamed(name: string, child: any) {
    const mapped = callback(child);
    if (mapped === undefined || mapped === null) return;
    const key = mapped.key;
    const newChild = { ...mapped };
    if (key == null) {
      // prefix with generated path
      if (name.startsWith('$')) {
        newChild.key = name;
      } else {
        newChild.key = '*' + name;
      }
    }
    mappedArray.push(newChild);
  }
  return traverseAllChildrenImpl(children, '', callbackOnlyNamed);
}

export function toArray(children: ReactNode | ReactNode[] | null | undefined): any[] {
  const result: any[] = [];
  mapIntoArray(children, result, (child) => child, 0);
  return result;
}

export function count(children: ReactNode | null | undefined): number {
  let count = 0;
  traverseAllChildrenImpl(children, '', () => {
    count++;
  });
  return count;
}

export function forEach(children: ReactNode, fn: (child: any, index: number) => void): void {
  let index = 0;
  traverseAllChildrenImpl(children, '', (name, child) => {
    fn(child, index++);
  });
}

export function map(children: ReactNode, fn: (child: any, index: number) => any): any[] {
  const result: any[] = [];
  let index = 0;
  function wrapped(child: any) {
    const mapped = fn(child, index++);
    if (mapped == null) return;
    result.push(mapped);
  }
  traverseAllChildrenImpl(children, '', (name, child) => wrapped(child));
  return result;
}

export function only(child: ReactNode): any {
  let result: any = null;
  traverseAllChildrenImpl(child, '', (name, c) => {
    if (c == null) return;
    if (result !== null) throw new Error('MyReact Children.only: More than one child.');
    result = c;
  });
  if (result === null) throw new Error('MyReact Children.only: Expected to receive a single child.');
  return result;
}

export const Children = { map, forEach, count, toArray, only };