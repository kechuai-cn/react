// @my/react-dom — DOM HostConfig implementation installed into the reconciler.
import type { HostConfig } from '@my/react-reconciler';
import {
  shouldSetTextContent,
  setInitialProperties,
  diffProperties,
  updateProperties,
  setTextContent,
  setValueForProperty,
} from './DOMPropertyOperations.js';

function getRootHostContext(rootContainer: any) {
  return { namespace: rootContainer.namespaceURI ?? 'http://www.w3.org/1999/xhtml' };
}

function getChildHostContext(parentHostContext: any, type: string, rootContainer: any) {
  return parentHostContext;
}

function createElement(type: string, props: Record<string, any>, rootContainer: any, hostContext: any, internalInstanceHandle: any) {
  const ns = hostContext?.namespace;
  const isSvg = type === 'svg' || (ns === 'http://www.w3.org/2000/svg');
  const domElement = isSvg
    ? (rootContainer.ownerDocument || document).createElementNS('http://www.w3.org/2000/svg', type)
    : (rootContainer.ownerDocument || document).createElement(type);
  (domElement as any).__reactFiber = internalInstanceHandle;
  (domElement as any).__reactProps = props;
  return domElement;
}

function createTextInstance(text: string, rootContainer: any, hostContext: any, internalInstanceHandle: any) {
  const textNode = (rootContainer.ownerDocument || document).createTextNode(text);
  (textNode as any).__reactFiber = internalInstanceHandle;
  return textNode;
}

function appendInitialChild(parentInstance: any, child: any): void {
  parentInstance.appendChild(child);
}

function finalizeInitialChildren(domElement: any, type: string, props: Record<string, any>, rootContainer: any, hostContext: any): boolean {
  setInitialProperties(domElement, type, props);
  return false;
}

function prepareUpdate(
  domElement: any,
  type: string,
  oldProps: Record<string, any>,
  newProps: Record<string, any>,
  rootContainer: any,
  hostContext: any,
) {
  return diffProperties(domElement, type, oldProps, newProps, hostContext, hostContext);
}

function commitUpdate(
  domElement: any,
  updatePayload: any,
  type: string,
  prevProps: Record<string, any>,
  nextProps: Record<string, any>,
  internalInstanceHandle: any,
): void {
  (domElement as any).__reactProps = nextProps;
  updateProperties(domElement, updatePayload, nextProps);
  // Controlled components: the DOM value/checked is owned by props. Even when
  // the diff didn't flag a change (e.g. the user typed and the handler
  // discarded it), force the DOM back to the controlled value so a controlled
  // input can never drift out of sync (React's controlled-component contract).
  if (type === 'input' || type === 'textarea' || type === 'select') {
    if (nextProps.value != null) {
      (domElement as HTMLInputElement).value = String(nextProps.value);
    }
  }
  if (type === 'input' && nextProps.type === 'checkbox' || type === 'input' && nextProps.type === 'radio') {
    if (nextProps.checked != null) {
      (domElement as HTMLInputElement).checked = !!nextProps.checked;
    }
  }
}

function commitMount(domElement: any, type: string, props: Record<string, any>, internalInstanceHandle: any): void {
  if (props.autoFocus === true) {
    try {
      (domElement as HTMLElement).focus();
    } catch {}
  }
}

function commitTextUpdate(textInstance: any, oldText: string, newText: string): void {
  if (textInstance.nodeType === 3) {
    textInstance.nodeValue = newText;
  } else {
    textInstance.textContent = newText;
  }
}

function getPublicInstance(instance: any): any {
  return instance;
}

// ---- scheduling / time ----
function now(): number {
  return typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now();
}

function scheduleTimeout(fn: () => void, delay: number) {
  return setTimeout(fn, delay);
}
function cancelTimeout(id: any): void {
  clearTimeout(id);
}
function getCurrentEventPriority(): number {
  return 3; // NormalPriority
}
function getCurrentEventPriorityFromLane(lane: number): number {
  return 3;
}
function shouldAttemptEagerTransition(): boolean {
  return false;
}

// Suspense display helpers (unused until M8 but required by the interface).
function resetTextContent(domElement: any): void {
  setTextContent(domElement, '');
}
function hideInstance(instance: any): void {
  (instance as HTMLElement).style.display = 'none';
}
function unhideInstance(instance: any, props: Record<string, any>): void {
  const prev = props.style;
  if (prev && typeof prev === 'object' && 'display' in prev) {
    setValueForProperty(instance, 'style', prev);
  } else {
    (instance as HTMLElement).style.display = '';
  }
}
function hideTextInstance(textInstance: any): void {
  textInstance.nodeValue = '';
}
function unhideTextInstance(textInstance: any, text: string): void {
  textInstance.nodeValue = text;
}
function beforeActiveInstanceBlur(): void {}
function afterActiveInstanceBlur(): void {}

export const ReactDOMHostConfig: HostConfig = {
  supportsMutation: true,
  supportsPersistence: false,
  isPrimaryRenderer: true,
  getRootHostContext,
  getChildHostContext,
  createInstance: createElement,
  createTextInstance,
  appendInitialChild,
  finalizeInitialChildren,
  shouldSetTextContent: (type: string, props: Record<string, any>) =>
    shouldSetTextContent(props),
  appendChild(parent, child) {
    parent.appendChild(child);
  },
  insertBefore(parent, child, beforeChild) {
    parent.insertBefore(child, beforeChild);
  },
  removeChild(parent, child) {
    parent.removeChild(child);
  },
  appendChildToContainer(container, child) {
    container.appendChild(child);
  },
  insertInContainerBefore(container, child, beforeChild) {
    container.insertBefore(child, beforeChild);
  },
  removeChildFromContainer(container, child) {
    container.removeChild(child);
  },
  prepareUpdate,
  commitUpdate,
  commitMount,
  commitTextUpdate,
  getPublicInstance,
  now,
  scheduleTimeout,
  cancelTimeout,
  getCurrentEventPriority,
  getCurrentEventPriorityFromLane,
  shouldAttemptEagerTransition,
  resetTextContent,
  hideInstance,
  unhideInstance,
  hideTextInstance,
  unhideTextInstance,
  beforeActiveInstanceBlur,
  afterActiveInstanceBlur,
};