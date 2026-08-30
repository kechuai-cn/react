// Mutable bridge used to break the ESM import cycle between:
//   ReactFiberWorkLoop (scheduling) <-> ReactFiberHooks (state updates).
// Set at module initialization by the work loop.

import { NoLanes, type Lane } from './ReactLanes.js';

type ScheduleUpdate = (fiber: any, lane: Lane) => void;

export const ReactBridges = {
  scheduleUpdateOnFiber: null as ScheduleUpdate | null,
  renderLanes: NoLanes,
  // current fiber being rendered (used by class + hooks for lane stamping)
  currentlyRenderingHostFiber: null as any,
  markSuspenseBoundary: null as ((fiber: any, threwValue: any) => any) | null,
  getNextLaneForTransitions: null as (() => Lane) | null,
};

export function setBridge(bridge: Partial<typeof ReactBridges>): void {
  Object.assign(ReactBridges, bridge);
}