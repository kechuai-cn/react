// Fiber flags (bitmask). Simplified set covering our render scope.
export const NoFlags = /*   */ 0b0000000000000000000000000;
export const PerformedWork = 0b0000000000000000000000001;
export const Placement = 0b0000000000000000000000010;
export const Update = 0b0000000000000000000000100;
export const Snapshot = 0b0000000000000000000001000; // class getSnapshotBeforeUpdate
export const ChildDeletion = 0b0000000000000000000010000;
export const Ref = 0b0000000000000000001000000;
export const Passive = 0b0000000000000000010000000;
export const LayoutStatic = 0b0000000000000001000000000;
export const PassiveStatic = 0b0000000000000100000000000;
export const Visibility = 0b0000000000010000000000000;
export const DidCapture = 0b0000000001000000000000000;
export const Hydrating = 0b0000000010000000000000000;

// Union of all flags that need to be examined on a child during commit's
// mutation phase.
export const MutationMask = Placement | Update | ChildDeletion | Ref | Visibility;

// Union of all flags that need to be examined for passive effects.
export const PassiveMask = Passive | ChildDeletion;

export const LayoutMask = Update | Ref;

export type Flags = number;