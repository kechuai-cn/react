// Simplified lanes: a single priority value where a lower "lane" is more
// urgent. We use a small bitmask so multiple pending priorities can coexist,
// but keep it intentionally small for readability.
export const NoLanes = 0b0000000;
export const NoLane = 0b0000000;

// Urgent/blocking lane — discrete events and sync updates.
export const SyncLane = 0b0000001;
// Default urgent lane — most state updates.
export const DefaultLane = 0b0000010;
// Concurrent (low priority) transition lanes.
export const TransitionLane1 = 0b0000100;
export const TransitionLane2 = 0b0001000;
export const TransitionLane3 = 0b0010000;
// Idle lane.
export const IdleLane = 0b0100000;
export const OffscreenLane = 0b1000000;

export type Lanes = number;
export type Lane = number;

export const TotalLanes = 31;

// All transition lanes combined (low priority, deferrable work).
export const TransitionLanes = TransitionLane1 | TransitionLane2 | TransitionLane3;

let nextTransitionLaneIndex = 0;
// Allocates transition lanes round-robin so independent transitions don't
// share a single lane (mirrors React's claimNextTransitionLane).
export function getNextTransitionLane(): Lane {
  const lanes = [TransitionLane1, TransitionLane2, TransitionLane3];
  const lane = lanes[nextTransitionLaneIndex % lanes.length];
  nextTransitionLaneIndex = (nextTransitionLaneIndex + 1) % lanes.length;
  return lane;
}

export function isTransitionLane(lane: Lane): boolean {
  return (lane & TransitionLanes) !== 0;
}

export function getHighestPriorityLane(lanes: Lanes): Lane {
  return lanes & -lanes;
}

export function includesSomeLanes(a: Lanes | null | undefined, b: Lanes | null | undefined): boolean {
  return a != null && b != null && (a & b) !== 0;
}

export function includesBlockingLane(lane: Lane): boolean {
  return (lane & (SyncLane | DefaultLane)) !== 0;
}

export function getNextLanes(root: any): Lane {
  const pendingLanes = root.pendingLanes;
  if (pendingLanes === NoLanes) return NoLane;
  return getHighestPriorityLane(pendingLanes);
}

export function mergeLanes(a: Lanes | null | undefined, b: Lanes | null | undefined): Lanes {
  return (a ?? NoLane) | (b ?? NoLane);
}

export function includesSomeLaneForRender(a: Lanes, b: Lanes): boolean {
  return (a & b) !== 0;
}

export function markRootUpdated(root: any, updateLane: Lane): void {
  root.pendingLanes |= updateLane;
}