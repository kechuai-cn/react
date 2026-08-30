// @my/react-dom — delegated synthetic-event system.
// One capture + one bubble listener is attached per event type on each root
// container (delegation). On dispatch we walk the target's ancestor chain
// reading handlers off the stored props (`node.__reactProps`), honoring capture
// then bubble phases, and wrapping the native event in a SyntheticEvent that
// supports React semantics: stopPropagation (React-internal), preventDefault,
// target / currentTarget / nativeEvent. All handler invocations run inside
// batchedUpdates so setState calls inside a handler commit exactly once.
import { batchedUpdates, dispatchFormAction } from '@my/react-reconciler';

const BUBBLING_EVENTS: string[] = [
  'click', 'dblclick', 'change', 'input', 'submit', 'keydown', 'keyup',
  'keypress', 'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout',
  'focusin', 'focusout', 'wheel', 'touchstart', 'touchend',
  'touchmove', 'contextmenu',
];

// capture-only phases (focus/blur don't bubble)
const CAPTURE_ONLY_EVENTS: string[] = ['focus', 'blur', 'scroll'];

interface ReactDomNode extends Element {
  __reactProps?: Record<string, any>;
}
interface ReactContainer extends Element {
  __myReactEvents?: Set<string>;
}

function capitalize(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

// Map a native event type to its React prop name (e.g. click -> onClick).
function getEventPropName(nativeType: string): string {
  if (nativeType === 'focusin') return 'onFocus';
  if (nativeType === 'focusout') return 'onBlur';
  // React's onChange synthetic event fires on the native 'input' event for
  // text-like fields and on 'change' for checkbox/radio/select; both map to
  // the onChange prop so a controlled component's handler actually runs.
  if (nativeType === 'input' || nativeType === 'change') return 'onChange';
  return 'on' + capitalize(nativeType);
}

// Elements whose value changes are reported only via the native 'change'
// event (checkbox/radio/select). Their native 'input' event must be ignored so
// a real browser (which fires input + change together) doesn't double-dispatch
// onChange.
function isChangeOnlyEventTarget(target: any): boolean {
  if (target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    const t = target.type;
    return t === 'checkbox' || t === 'radio';
  }
  return false;
}

// ---- SyntheticEvent ----
// stopPropagation() only stops React-internal propagation (matching React's
// synthetic semantics). The flag is also stashed on the native event so a
// capture-phase stop also suppresses our own bubble-phase handlers for the same
// native dispatch (the two phases are separate delegated listeners).
const PROP_STOPPED = '__myReactPropagationStopped';

function makeSyntheticEvent(nativeEvent: any, currentTarget: any): any {
  let propagationStopped = false;
  const synthetic: any = {
    nativeEvent,
    type: nativeEvent.type,
    target: nativeEvent.target,
    currentTarget,
    bubbles: nativeEvent.bubbles,
    cancelable: nativeEvent.cancelable,
    get defaultPrevented() {
      return nativeEvent.defaultPrevented;
    },
    isDefaultPrevented() {
      return nativeEvent.defaultPrevented;
    },
    isPropagationStopped() {
      return propagationStopped;
    },
    preventDefault() {
      // Native preventDefault flips nativeEvent.defaultPrevented for cancelable
      // events (defaultPrevented is a read-only getter, so never assign it).
      nativeEvent.preventDefault();
    },
    stopPropagation() {
      propagationStopped = true;
      if (nativeEvent && typeof nativeEvent === 'object') {
        nativeEvent[PROP_STOPPED] = true;
      }
    },
    persist() {},
  };
  // Copy the commonly-used native fields so handlers can read them directly.
  const COPY_FIELDS = [
    'keyCode', 'which', 'button', 'buttons', 'detail', 'ctrlKey', 'shiftKey',
    'altKey', 'metaKey', 'clientX', 'clientY', 'pageX', 'pageY', 'key', 'code',
    'dataTransfer', 'relatedTarget',
  ];
  for (const k of COPY_FIELDS) {
    if (k in nativeEvent) synthetic[k] = nativeEvent[k];
  }
  return synthetic;
}

function invokeHandler(handler: any, ev: any): void {
  if (typeof handler === 'function') {
    try {
      batchedUpdates(() => handler(ev));
    } catch (e) {
      setTimeout(() => {
        throw e;
      }, 0);
    }
  }
}

function makeBubbleListener(type: string) {
  const eventName = getEventPropName(type);
  return function (ev: Event) {
    if ((ev as any)[PROP_STOPPED]) return;
    if (type === 'submit') dispatchFormActionIfNeeded(ev);
    if (type === 'input' && isChangeOnlyEventTarget(ev.target)) return;
    const synthetic = makeSyntheticEvent(ev, ev.target);
    let node: ReactDomNode | null = ev.target as ReactDomNode;
    while (node) {
      const props = node.__reactProps;
      if (props) {
        const handler = props[eventName];
        if (handler) {
          synthetic.currentTarget = node;
          invokeHandler(handler, synthetic);
          if (synthetic.isPropagationStopped()) break;
        }
      }
      if (node.parentElement) {
        node = node.parentElement as ReactDomNode;
      } else {
        node = null;
      }
    }
  };
}

function makeCaptureListener(type: string) {
  const captureEventName = getEventPropName(type) + 'Capture';
  return function (ev: Event) {
    if ((ev as any)[PROP_STOPPED]) return;
    const synthetic = makeSyntheticEvent(ev, ev.currentTarget);
    // Build the root -> target ancestor chain (capture runs top-down).
    const chain: ReactDomNode[] = [];
    let node: ReactDomNode | null = ev.target as ReactDomNode;
    while (node && node !== ev.currentTarget) {
      chain.unshift(node);
      node = node.parentElement as ReactDomNode | null;
    }
    chain.unshift(ev.currentTarget as ReactDomNode);
    for (const n of chain) {
      const props = n.__reactProps;
      if (props) {
        const handler = props[captureEventName];
        if (handler) {
          synthetic.currentTarget = n;
          invokeHandler(handler, synthetic);
          if (synthetic.isPropagationStopped()) break;
        }
      }
    }
  };
}

// When a <form action={fn}> receives a submit, React intercepts the native
// navigation and runs the function action inside a transition, carrying the
// serialized form data so useActionState's action receives (state, formData).
function dispatchFormActionIfNeeded(ev: Event): void {
  const target = ev.target as any;
  if (!(target instanceof HTMLFormElement)) return;
  const props = (target as ReactDomNode).__reactProps;
  if (!props || typeof props.action !== 'function') return;
  ev.preventDefault();
  const formData = new FormData(target);
  const method = typeof target.method === 'string' ? target.method : (props.method ?? null);
  // __reactFiber holds the host fiber for this form node.
  dispatchFormAction((target as any).__reactFiber ?? null, props.action, formData, method);
}

export function listenToAllSupportedEvents(rootContainer: Element): void {
  const markers = (rootContainer as ReactContainer).__myReactEvents ?? new Set<string>();
  (rootContainer as ReactContainer).__myReactEvents = markers;

  for (const type of BUBBLING_EVENTS) {
    if (markers.has(type)) continue;
    rootContainer.addEventListener(type, makeBubbleListener(type));
    rootContainer.addEventListener(type, makeCaptureListener(type), true);
    markers.add(type);
  }
  for (const type of CAPTURE_ONLY_EVENTS) {
    if (markers.has(type)) continue;
    rootContainer.addEventListener(type, makeCaptureListener(type), true);
    markers.add(type);
  }
}
