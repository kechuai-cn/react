// @my/react-reconciler — context reading + change propagation.
// Provider values are carried via context._currentValue while rendering
// (pushed on begin, popped on complete). Fibers that *read* a context record
// the dependency on fiber.dependencies so that a Provider whose value changed
// can locate and re-render them (propagateContextChange).
//
// This mirrors React's ReactFiberNewContext: dependencies are recorded during
// render and copied between current/alternate by createWorkInProgress.

import type { Fiber } from './ReactFiber.js';
import { mergeLanes, type Lane } from './ReactLanes.js';
import { REACT_PROVIDER_TYPE, REACT_CONTEXT_TYPE } from '@my/shared';

// The fiber currently being rendered; readContext records dependencies on it.
let currentlyRenderingFiber: Fiber | null = null;

// Stack of provider values (LIFO, matching provider nesting). Providers push
// on begin, pop on complete/commit.
const providerStack: Array<{ context: any; prevValue: any }> = [];

export function prepareToReadContext(workInProgress: Fiber): void {
  currentlyRenderingFiber = workInProgress;
}

function getDependencies(fiber: Fiber): { contexts: any[] } {
  if (fiber.dependencies === null || fiber.dependencies === undefined || !fiber.dependencies.contexts) {
    fiber.dependencies = { contexts: [] };
  }
  return fiber.dependencies;
}

// Record that `fiber` reads `context` so Provider changes can find it later.
export function recordContextDependency(fiber: Fiber, context: any): void {
  const deps = getDependencies(fiber);
  if (!deps.contexts.includes(context)) deps.contexts.push(context);
}

export function readContext<T>(context: any): T {
  if (currentlyRenderingFiber !== null) {
    recordContextDependency(currentlyRenderingFiber, context);
  }
  return context._currentValue as T;
}

export function popAndConsumeContext(fiber: Fiber): void {
  currentlyRenderingFiber = null;
}

export function pushProvider(fiber: Fiber, context: any, nextValue: any): void {
  providerStack.push({ context, prevValue: context._currentValue });
  context._currentValue = nextValue as any;
}

export function popProvider(context: any, fiber: Fiber): void {
  const entry = providerStack.pop();
  if (entry) {
    // Restore the previous value (React restores exactly one level; the stack
    // is guaranteed to be balanced for correctly nested providers).
    context._currentValue = entry.prevValue;
  }
}

export function resetContextStack(): void {
  providerStack.length = 0;
  currentlyRenderingFiber = null;
}

// ---------------------------------------------------------------------------
// change propagation
// ---------------------------------------------------------------------------

// Bubbles `changedLanes` up the return path (childLanes) so ancestors' bailout
// checks (`bailoutOnAlreadyFinishedWork`) don't skip the marked subtree.
function bubbleContextWorkOnParentPath(fiber: Fiber, changedLanes: Lane, stopAt: Fiber): void {
  let node: Fiber | null = fiber.return;
  while (node !== null && node !== stopAt) {
    node.childLanes = mergeLanes(node.childLanes, changedLanes);
    node = node.return;
  }
  if (node === stopAt) {
    stopAt.childLanes = mergeLanes(stopAt.childLanes, changedLanes);
  }
}

// Marks every fiber below `workInProgress` (the Provider) that depends on
// `context` as needing an update at `changedLanes`, so the current render does
// not bail out on them and they re-read the new provider value.
export function propagateContextChange(workInProgress: Fiber, context: any, changedLanes: Lane): void {
  let fiber: Fiber | null = workInProgress.child;
  if (fiber !== null) {
    fiber.return = workInProgress;
  }
  while (fiber !== null) {
    let nextFiber: Fiber | null;
    const deps = fiber.dependencies;
    if (deps !== null && deps !== undefined && deps.contexts !== null && deps.contexts !== undefined) {
      nextFiber = fiber.child;
      const contexts = deps.contexts;
      let matched = false;
      for (let i = 0; i < contexts.length; i++) {
        if (contexts[i] === context) {
          matched = true;
          break;
        }
      }
      if (matched) {
        fiber.lanes = mergeLanes(fiber.lanes, changedLanes);
        if (fiber.alternate !== null) fiber.alternate.lanes = mergeLanes(fiber.alternate.lanes, changedLanes);
        bubbleContextWorkOnParentPath(fiber, changedLanes, workInProgress);
      }
    } else {
      nextFiber = fiber.child;
    }
    if (nextFiber !== null) {
      nextFiber.return = fiber;
    } else {
      // No child — climb to the next sibling, stopping at the provider root.
      nextFiber = fiber;
      while (nextFiber !== null) {
        if (nextFiber === workInProgress) {
          nextFiber = null;
          break;
        }
        const sibling = nextFiber.sibling;
        if (sibling !== null) {
          sibling.return = nextFiber.return;
          nextFiber = sibling;
          break;
        }
        nextFiber = nextFiber.return;
      }
    }
    fiber = nextFiber;
  }
}

export { REACT_PROVIDER_TYPE, REACT_CONTEXT_TYPE };
