// Abstract host configuration that a concrete host renderer (e.g. @my/react-dom)
// provides. The reconciler is host-agnostic and calls only through this bridge.

export type Instance = any;
export type TextInstance = any;
export type Container = any;
export type HostContext = any;
export type PublicInstance = any;
export type UpdatePayload = any;
export type ChildSet = any;
export type TimeoutHandle = any;

export interface HostConfig {
  supportsMutation: true;
  supportsPersistence: false;
  isPrimaryRenderer: boolean;
  // context
  getRootHostContext(rootContainer: Container): HostContext;
  getChildHostContext(
    parentContext: HostContext,
    type: string,
    rootContainer: Container,
  ): HostContext;
  // instantiations
  createInstance(
    type: string,
    props: Record<string, any>,
    rootContainer: Container,
    hostContext: HostContext,
    internalInstanceHandle: any,
  ): Instance;
  createTextInstance(
    text: string,
    rootContainer: Container,
    hostContext: HostContext,
    internalInstanceHandle: any,
  ): TextInstance;
  appendInitialChild(parentInstance: Instance, child: Instance | TextInstance): void;
  finalizeInitialChildren(
    parentInstance: Instance,
    type: string,
    props: Record<string, any>,
    rootContainer: Container,
    hostContext: HostContext,
  ): boolean;
  shouldSetTextContent(type: string, props: Record<string, any>): boolean;
  appendChild(parentInstance: Instance, child: Instance | TextInstance): void;
  insertBefore(parentInstance: Instance, child: Instance | TextInstance, beforeChild: Instance | TextInstance): void;
  removeChild(parentInstance: Instance, child: Instance | TextInstance): void;
  appendChildToContainer(container: Container, child: Instance | TextInstance): void;
  insertInContainerBefore(container: Container, child: Instance | TextInstance, beforeChild: Instance | TextInstance): void;
  removeChildFromContainer(container: Container, child: Instance | TextInstance): void;
  prepareUpdate(
    instance: Instance,
    type: string,
    oldProps: Record<string, any>,
    newProps: Record<string, any>,
    rootContainer: Container,
    hostContext: HostContext,
  ): UpdatePayload | null;
  commitUpdate(
    instance: Instance,
    updatePayload: UpdatePayload,
    type: string,
    prevProps: Record<string, any>,
    nextProps: Record<string, any>,
    internalInstanceHandle: any,
  ): void;
  commitMount(instance: Instance, type: string, props: Record<string, any>, internalInstanceHandle: any): void;
  commitTextUpdate(textInstance: TextInstance, oldText: string, newText: string): void;
  getPublicInstance(instance: Instance | TextInstance): PublicInstance;
  // scheduling
  now(): number;
  scheduleTimeout(fn: () => void, delay: number): TimeoutHandle;
  cancelTimeout(id: TimeoutHandle): void;
  getCurrentEventPriority(): number;
  getCurrentEventPriorityFromLane(lane: number): number;
  shouldAttemptEagerTransition(): boolean;
  // context for suspense hiding
  resetTextContent(instance: Instance): void;
  hideInstance(instance: Instance): void;
  unhideInstance(instance: Instance, props: Record<string, any>): void;
  hideTextInstance(textInstance: TextInstance): void;
  unhideTextInstance(textInstance: TextInstance, text: string): void;
  beforeActiveInstanceBlur(): void;
  afterActiveInstanceBlur(): void;
}

let installed: HostConfig | null = null;

export function installHostConfig(config: HostConfig): void {
  installed = config;
}

export function getHostConfig(): HostConfig {
  if (!installed) {
    throw new Error('@my/react-reconciler: No host configuration installed.');
  }
  return installed;
}