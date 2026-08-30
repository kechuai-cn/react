import type { Fiber } from './ReactFiber.js';
import { createFiber, createWorkInProgress } from './ReactFiber.js';
import {
  ClassComponent, HostComponent, HostText, Fragment, ContextProvider, ContextConsumer,
  ForwardRef, MemoComponent, LazyComponent, SuspenseComponent, IndeterminateComponent,
} from './ReactWorkTags.js';
import { Placement, ChildDeletion } from './ReactFiberFlags.js';
import type { Lane } from './ReactLanes.js';
import {
  REACT_ELEMENT_TYPE, REACT_PORTAL_TYPE, REACT_FRAGMENT_TYPE, REACT_PROVIDER_TYPE,
  REACT_CONTEXT_TYPE, REACT_FORWARD_REF_TYPE, REACT_MEMO_TYPE, REACT_LAZY_TYPE,
  REACT_SUSPENSE_TYPE, REACT_ACTIVITY_TYPE, isArray,
} from '@my/shared';

export const PlacementFlag = Placement;
export const DeletionFlag = ChildDeletion;
export const isArrayImpl = isArray;

function useFiber(fiber: Fiber, pendingProps: any): Fiber {
  const clone = createWorkInProgress(fiber, pendingProps);
  clone.index = 0;
  clone.sibling = null;
  return clone;
}

export function createFiberFromElement(element: any, mode: number, lanes: Lane): Fiber {
  const owner = element._owner ?? null;
  const fiber = createFiberFromTypeAndProps(element.type, element.key, element.props, owner, mode, lanes);
  fiber._debugOwner = owner;
  return fiber;
}

export function createFiberFromTypeAndProps(type: any, key: any, pendingProps: any, owner: any, mode: number, lanes: Lane): Fiber {
  let fiberTag: number = IndeterminateComponent;
  if (typeof type === 'function') {
    if (type.prototype && typeof type.prototype.render === 'function') {
      fiberTag = ClassComponent;
    } else {
      fiberTag = IndeterminateComponent;
    }
  } else if (typeof type === 'string') {
    fiberTag = HostComponent;
  } else if (type === REACT_FRAGMENT_TYPE) {
    fiberTag = Fragment;
  } else if (type === REACT_SUSPENSE_TYPE) {
    fiberTag = SuspenseComponent;
  } else if (typeof type === 'object' && type !== null) {
    switch (type.$$typeof) {
      case REACT_PROVIDER_TYPE:
        fiberTag = ContextProvider;
        break;
      case REACT_CONTEXT_TYPE:
        fiberTag = ContextConsumer;
        break;
      case REACT_FORWARD_REF_TYPE:
        fiberTag = ForwardRef;
        break;
      case REACT_MEMO_TYPE:
        fiberTag = MemoComponent;
        break;
      case REACT_LAZY_TYPE:
        fiberTag = LazyComponent;
        break;
      case REACT_SUSPENSE_TYPE:
        fiberTag = SuspenseComponent;
        break;
      case REACT_ACTIVITY_TYPE:
        fiberTag = 28;
        break;
    }
  }

  const fiber = createFiber(fiberTag, pendingProps, key, mode);
  fiber.elementType = type;
  fiber.type = type;
  fiber.lanes = lanes;
  fiber._debugOwner = owner;
  return fiber;
}

export function createFiberFromText(content: string, mode: number, lanes: Lane): Fiber {
  const fiber = createFiber(HostText, content, null, mode);
  fiber.lanes = lanes;
  return fiber;
}

export function createFiberFromFragment(elements: any[], mode: number, lanes: Lane, key: any): Fiber {
  const fiber = createFiber(Fragment, elements, key, mode);
  fiber.lanes = lanes;
  return fiber;
}

// ---------- single child ----------
function reconcileSingleElement(returnFiber: Fiber, currentFirstChild: Fiber | null, element: any, lanes: Lane): Fiber {
  const key = element.key;
  let child = currentFirstChild;
  while (child !== null) {
    if (child.key === key) {
      const elementType = element.type;
      if (child.elementType === elementType) {
        const existing = useFiber(child, element.props);
        existing.ref = element.ref;
        existing.return = returnFiber;
        existing._debugOwner = element._owner;
        deleteRemainingChildren(returnFiber, child.sibling);
        return existing;
      } else {
        deleteChild(returnFiber, child);
        break;
      }
    } else {
      deleteChild(returnFiber, child);
    }
    child = child.sibling;
  }
  // The broken-out `child` (if any) was already deleted above; only the
  // remaining siblings still need to be removed. Passing `child` itself here
  // would delete it a second time (the Suspense retry hit this: the fallback
  // fiber was committed to the DOM, then deleted twice → NotFoundError).
  deleteRemainingChildren(returnFiber, child !== null ? child.sibling : null);
  const created = createFiberFromElement(element, returnFiber.mode, lanes);
  if (created.ref === null) created.ref = element.ref;
  created.return = returnFiber;
  return created;
}

function reconcileSingleTextNode(returnFiber: Fiber, currentFirstChild: Fiber | null, textContent: string, lanes: Lane): Fiber {
  if (currentFirstChild !== null && currentFirstChild.tag === HostText) {
    const existing = useFiber(currentFirstChild, textContent);
    existing.return = returnFiber;
    deleteRemainingChildren(returnFiber, currentFirstChild.sibling);
    return existing;
  }
  deleteRemainingChildren(returnFiber, currentFirstChild);
  const created = createFiberFromText(textContent, returnFiber.mode, lanes);
  created.return = returnFiber;
  return created;
}

// ---------- array ----------
function childChildIsValid(child: any): boolean {
  if (child == null) return false; // includes false/true/null/undefined (they map to none)
  return typeof child === 'string' || typeof child === 'number' || typeof child === 'bigint';
}

function updateSlot(oldFiber: Fiber, newChild: any, returnFiber: Fiber, lanes: Lane): Fiber | null {
  const key = oldFiber.key;
  if (newChild !== null && typeof newChild === 'object' && newChild.$$typeof === REACT_ELEMENT_TYPE) {
    if (newChild.key === key) {
      if (newChild.type === oldFiber.elementType) {
        // rewrite type check for resolved simple components
        if (oldFiber.elementType !== null && oldFiber.elementType === newChild.type) {
          const existing = useFiber(oldFiber, newChild.props);
          existing.ref = newChild.ref;
          existing.return = returnFiber;
          existing._debugOwner = newChild._owner;
          return existing;
        }
      }
      return null;
    }
    return null;
  }
  if (oldFiber.tag === HostText) {
    return null; // handled in updateFromMap
  }
  return null;
}

function reconcileChildrenArray(returnFiber: Fiber, currentFirstChild: Fiber | null, newChildren: any[], lanes: Lane): Fiber | null {
  let resultingFirstChild: Fiber | null = null;
  let previousNewFiber: Fiber | null = null;
  let oldFiber = currentFirstChild;
  let lastPlacedIndex = 0;
  let newIdx = 0;
  let nextOldFiber: Fiber | null = null;

  for (; oldFiber !== null && newIdx < newChildren.length; newIdx++) {
    if (oldFiber.index > newIdx) {
      nextOldFiber = oldFiber;
      oldFiber = null;
    } else {
      nextOldFiber = oldFiber.sibling;
    }
    if (childChildIsValid(newChildren[newIdx])) continue;
    if (newChildren[newIdx] !== null && typeof newChildren[newIdx] !== 'object') continue;
    if (oldFiber === null) break;

    const newChild = newChildren[newIdx];
    let newFiber: Fiber | null = null;
    if (newChild !== null && typeof newChild === 'object' && newChild.$$typeof === REACT_ELEMENT_TYPE) {
      newFiber = updateSlot(oldFiber, newChild, returnFiber, lanes);
    }
    if (newFiber === null) {
      // Can't reuse the existing fiber visually; let's assume it's not a match.
      if (oldFiber === null) oldFiber = nextOldFiber;
      break;
    }
    if (shouldTrackSideEffects && oldFiber.alternate === null) {
      newFiber.flags |= Placement;
    }
    lastPlacedIndex = placeChild(newFiber, lastPlacedIndex, newIdx);
    if (previousNewFiber === null) {
      resultingFirstChild = newFiber;
    } else {
      previousNewFiber.sibling = newFiber;
    }
    previousNewFiber = newFiber;
    oldFiber = nextOldFiber;
  }

  if (newIdx === newChildren.length) {
    deleteRemainingChildren(returnFiber, oldFiber);
    return resultingFirstChild;
  }

  if (oldFiber === null) {
    for (; newIdx < newChildren.length; newIdx++) {
      const newFiber = createChild(returnFiber, newChildren[newIdx], lanes);
      if (newFiber === null) continue;
      lastPlacedIndex = placeChild(newFiber, lastPlacedIndex, newIdx);
      if (previousNewFiber === null) {
        resultingFirstChild = newFiber;
      } else {
        previousNewFiber.sibling = newFiber;
      }
      previousNewFiber = newFiber;
    }
    return resultingFirstChild;
  }

  // keyed path with remaining old fibers
  const existingChildren = mapRemainingChildren(returnFiber, oldFiber);
  for (; newIdx < newChildren.length; newIdx++) {
    const newFiber = updateFromMap(existingChildren, returnFiber, newIdx, newChildren[newIdx], lanes);
    if (newFiber !== null) {
      if (shouldTrackSideEffects && newFiber.alternate !== null) {
        existingChildren.delete('' + keyOfChild(newChildren[newIdx]));
      }
      lastPlacedIndex = placeChild(newFiber, lastPlacedIndex, newIdx);
      if (previousNewFiber === null) {
        resultingFirstChild = newFiber;
      } else {
        previousNewFiber.sibling = newFiber;
      }
      previousNewFiber = newFiber;
    }
  }
  if (shouldTrackSideEffects) {
    existingChildren.forEach((child) => deleteChild(returnFiber, child));
  }
  return resultingFirstChild;
}

function keyOfChild(child: any): any {
  return child != null && typeof child === 'object' ? child.key ?? null : null;
}

function updateFromMap(existingChildren: Map<string, Fiber>, returnFiber: Fiber, newIdx: number, newChild: any, lanes: Lane): Fiber | null {
  if (newChild !== null && typeof newChild === 'object') {
    const key = newChild.key !== undefined && newChild.key !== null ? '' + newChild.key : null;
    const existingFiber = existingChildren.get(key ?? ('_' + newIdx)) ?? null;
    if (existingFiber != null) {
      if (existingFiber.elementType === newChild.type) {
        existingChildren.delete(key ?? ('_' + newIdx));
        const existing = useFiber(existingFiber, newChild.props);
        existing.ref = newChild.ref;
        existing.return = returnFiber;
        existing._debugOwner = newChild._owner;
        return existing;
      } else {
        deleteChild(returnFiber, existingFiber);
        existingChildren.delete(key ?? ('_' + newIdx));
      }
    }
    // try index-based fallback for unkeyed
    const indexFiber = existingChildren.get('_' + newIdx) ?? null;
    if (indexFiber != null && indexFiber.elementType === newChild.type) {
      existingChildren.delete('_' + newIdx);
      const existing = useFiber(indexFiber, newChild.props);
      existing.ref = newChild.ref;
      existing.return = returnFiber;
      return existing;
    }
    return null;
  }
  if (typeof newChild === 'string' || typeof newChild === 'number' || typeof newChild === 'bigint') {
    const text = '' + newChild;
    const indexFiber = existingChildren.get('_' + newIdx) ?? null;
    if (indexFiber != null && indexFiber.tag === HostText) {
      existingChildren.delete('_' + newIdx);
      const existing = useFiber(indexFiber, text);
      existing.return = returnFiber;
      return existing;
    }
    return null;
  }
  return null;
}

function createChild(returnFiber: Fiber, newChild: any, lanes: Lane): Fiber | null {
  if (newChild !== null && typeof newChild === 'object') {
    if (newChild.$$typeof === REACT_ELEMENT_TYPE) {
      const created = createFiberFromElement(newChild, returnFiber.mode, lanes);
      if (created.ref === null) created.ref = newChild.ref;
      created.return = returnFiber;
      if (shouldTrackSideEffects) created.flags |= Placement;
      return created;
    }
    if (isArray(newChild)) {
      // nested fragment
      const created = createFiberFromFragment(newChild, returnFiber.mode, lanes, null);
      created.return = returnFiber;
      if (shouldTrackSideEffects) created.flags |= Placement;
      return created;
    }
    const iteratorFn = newChild[Symbol.iterator];
    if (typeof iteratorFn === 'function') {
      const iterable = [...iteratorFn.call(newChild)];
      const created = createFiberFromFragment(iterable, returnFiber.mode, lanes, null);
      created.return = returnFiber;
      if (shouldTrackSideEffects) created.flags |= Placement;
      return created;
    }
    throw new Error('@my/react: Objects are not valid as a React child.');
  }
  if (typeof newChild === 'string' || typeof newChild === 'number' || typeof newChild === 'bigint') {
    const created = createFiberFromText('' + newChild, returnFiber.mode, lanes);
    created.return = returnFiber;
    if (shouldTrackSideEffects) created.flags |= Placement;
    return created;
  }
  return null;
}

function placeChild(newFiber: Fiber, lastPlacedIndex: number, newIndex: number): number {
  newFiber.index = newIndex;
  if (!shouldTrackSideEffects) return lastPlacedIndex;
  const current = newFiber.alternate;
  if (current !== null) {
    const oldIndex = current.index;
    if (oldIndex < lastPlacedIndex) {
      newFiber.flags |= Placement;
      return lastPlacedIndex;
    }
    return oldIndex;
  } else {
    newFiber.flags |= Placement;
    return lastPlacedIndex;
  }
}

function mapRemainingChildren(returnFiber: Fiber, currentFirstChild: Fiber): Map<string, Fiber> {
  const existingChildren = new Map<string, Fiber>();
  let existingChild: Fiber | null = currentFirstChild;
  while (existingChild !== null) {
    if (existingChild.key !== null && existingChild.key !== undefined) {
      existingChildren.set('' + existingChild.key, existingChild);
    } else {
      existingChildren.set('_' + existingChild.index, existingChild);
    }
    existingChild = existingChild.sibling;
  }
  return existingChildren;
}

function deleteChild(returnFiber: Fiber, childToDelete: Fiber): void {
  const deletions = returnFiber.deletions;
  if (deletions === null) {
    returnFiber.deletions = [childToDelete];
    returnFiber.flags |= ChildDeletion;
  } else {
    deletions.push(childToDelete);
  }
}

function deleteRemainingChildren(returnFiber: Fiber, currentFirstChild: Fiber | null): void {
  let childToDelete = currentFirstChild;
  while (childToDelete !== null) {
    deleteChild(returnFiber, childToDelete);
    childToDelete = childToDelete.sibling;
  }
}

function placeSingleChild(newFiber: Fiber): Fiber {
  if (shouldTrackSideEffects && newFiber.alternate === null) {
    newFiber.flags |= Placement;
  }
  return newFiber;
}

let shouldTrackSideEffects = true;
export function setShouldTrackSideEffects(value: boolean): void {
  shouldTrackSideEffects = value;
}

export function mountChildFibers(returnFiber: Fiber, currentFirstChild: Fiber | null, newChild: any, lanes: Lane): Fiber | null {
  const old = shouldTrackSideEffects;
  shouldTrackSideEffects = false;
  const result = reconcileChildFibers(returnFiber, currentFirstChild, newChild, lanes);
  shouldTrackSideEffects = old;
  return result;
}

export function reconcileChildFibers(returnFiber: Fiber, currentFirstChild: Fiber | null, newChild: any, lanes: Lane): Fiber | null {
  if (typeof newChild === 'object' && newChild !== null) {
    switch (newChild.$$typeof) {
      case REACT_ELEMENT_TYPE:
        return placeSingleChild(reconcileSingleElement(returnFiber, currentFirstChild, newChild, lanes));
      case REACT_PORTAL_TYPE:
        return placeSingleChild(reconcileSingleElement(returnFiber, currentFirstChild, newChild, lanes));
    }
    if (isArray(newChild)) {
      return reconcileChildrenArray(returnFiber, currentFirstChild, newChild, lanes);
    }
    if (typeof newChild[Symbol.iterator] === 'function') {
      const iterable = [...newChild[Symbol.iterator]()];
      return reconcileChildrenArray(returnFiber, currentFirstChild, iterable, lanes);
    }
  }
  if (typeof newChild === 'object' && newChild !== null && newChild.type === REACT_FRAGMENT_TYPE && isArray(newChild.props.children)) {
    return reconcileChildrenArray(returnFiber, currentFirstChild, newChild.props.children, lanes);
  }
  if (typeof newChild === 'string' || typeof newChild === 'number' || typeof newChild === 'bigint') {
    return placeSingleChild(reconcileSingleTextNode(returnFiber, currentFirstChild, '' + newChild, lanes));
  }
  deleteRemainingChildren(returnFiber, currentFirstChild);
  return null;
}

export { useFiber, createFiberFromText as createFiberFromTextForClass };