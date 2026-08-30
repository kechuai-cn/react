// @my/react-dom/client — createRoot / hydrateRoot.
import {
  createFiberRoot,
  updateContainer,
  setContainerRoot,
  initReconciler,
  installHostConfig,
  type FiberRootNode,
} from '@my/react-reconciler';
import { ReactDOMHostConfig } from '../hostConfig.js';
import { listenToAllSupportedEvents } from '../events.js';

let initialized = false;
function ensureInitialized(): void {
  if (initialized) return;
  initialized = true;
  initReconciler();
  installHostConfig(ReactDOMHostConfig);
}

function isValidContainer(node: any): boolean {
  return (
    !!node &&
    (node.nodeType === 1 || // ELEMENT_NODE
      node.nodeType === 9 || // DOCUMENT_NODE
      node.nodeType === 11) // DOCUMENT_FRAGMENT_NODE
  );
}

export type Root = {
  render(children: any): void;
  unmount(): void;
  _internalRoot: FiberRootNode;
};

function createRootImpl(container: any, options?: any): Root {
  if (!isValidContainer(container)) {
    throw new Error('@my/react-dom: createRoot(): Target container is not a DOM element.');
  }
  ensureInitialized();
  const existingRoot = container.__myRoot as FiberRootNode | undefined;
  if (existingRoot) {
    return new ReactDOMRoot(existingRoot);
  }
  const root = createFiberRoot(container, 1, true);
  setContainerRoot(container, root);
  container.textContent = '';
  listenToAllSupportedEvents(container);
  return new ReactDOMRoot(root);
}

class ReactDOMRoot {
  _internalRoot: FiberRootNode;
  constructor(internalRoot: FiberRootNode) {
    this._internalRoot = internalRoot;
  }
  render(children: any): void {
    const root = this._internalRoot;
    updateContainer(children, root.containerInfo, null, undefined);
  }
  unmount(): void {
    const root = this._internalRoot;
    updateContainer(null, root.containerInfo, null, undefined);
  }
}

export function createRoot(container: any, options?: any): Root {
  return createRootImpl(container, options);
}

export function hydrateRoot(container: any, initialChildren?: any, options?: any): Root {
  if (!isValidContainer(container)) {
    throw new Error('@my/react-dom: hydrateRoot(): Target container is not a DOM element.');
  }
  ensureInitialized();
  const root = createFiberRoot(container, 1, true);
  setContainerRoot(container, root);
  if (initialChildren != null) {
    updateContainer(initialChildren, container, null, undefined);
  }
  listenToAllSupportedEvents(container);
  return new ReactDOMRoot(root);
}