// @my/react-dom — property / attribute mapping between Fiber props and the DOM.
// Heavily simplified from ReactDOM's DOMPropertyOperations but behavior-aligned
// for the common cases: children text, className, htmlFor, style, attributes,
// event props, ref, key, dangerouslySetInnerHTML, boolean/aria/data attributes.

export function isEventProp(name: string): boolean {
  return name.length > 2 && name[0] === 'o' && name[1] === 'n';
}

export function shouldSetTextContent(props: Record<string, any>): boolean {
  const children = props.children;
  return props.dangerouslySetInnerHTML == null &&
    typeof children === 'string' ||
    props.dangerouslySetInnerHTML == null &&
    typeof children === 'number';
}

const IS_CUSTOM_PROP_TEST =
  /^[a-z]|-[a-z]|^[a-z]$/.test.bind(/^[a-z]|-[a-z]|^[a-z]$/);

// Props that map onto special DOM properties rather than attributes.
const hasOwn = Object.prototype.hasOwnProperty;
const DOM_PROPERTY = new Set([
  'className', 'htmlFor', 'id', 'value', 'checked', 'selected', 'disabled',
  'readOnly', 'tabIndex', 'title', 'name', 'type', 'href', 'src', 'alt',
  'placeholder', 'maxLength', 'min', 'max', 'style', 'textContent',
  'hidden', 'autofocus', 'defaultValue', 'defaultChecked', 'multiple',
]);

function camelToDash(name: string): string {
  return name.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
}

export function setValueForProperty(node: Element, name: string, value: any): void {
  if (name === 'style') {
    setValueForStyles(node as HTMLElement, value);
    return;
  }
  // A function-valued action / formAction is a React Form Action, not a DOM
  // attribute — the submit handler reads it off the node's props instead.
  if ((name === 'action' || name === 'formAction') && typeof value === 'function') {
    return;
  }
  if (value == null) {
    // remove
    if (hasOwn.call(DOM_PROPERTY, name)) {
      (node as any)[name] = undefined;
    } else {
      node.removeAttribute(name);
    }
    return;
  }
  if (name === 'className') {
    node.setAttribute('class', value);
    return;
  }
  if (name === 'htmlFor') {
    node.setAttribute('for', value);
    return;
  }
  if (name === 'dangerouslySetInnerHTML') {
    if (value.__html != null) {
      (node as HTMLElement).innerHTML = String(value.__html);
    }
    return;
  }
  if (name === 'children') {
    return; // handled via text content
  }
  if (isEventProp(name)) {
    return; // delegated events
  }
  const lower = name.toLowerCase();
  if (name === 'value') {
    (node as any).value = value;
    return;
  }
  if (typeof value === 'boolean') {
    if (value) {
      node.setAttribute(name, '');
    } else {
      node.removeAttribute(name);
    }
    return;
  }
  // ARIA / data attributes always go through setAttribute.
  if (name.startsWith('aria-') || name.startsWith('data-')) {
    node.setAttribute(name, typeof value === 'string' ? value : String(value));
    return;
  }
  if (DOM_PROPERTY.has(name)) {
    (node as any)[name] = value;
  } else {
    // kebab-case fallback for hyphens/words
    node.setAttribute(camelToDash(name), String(value));
  }
}

function isUnitlessNumber(name: string): boolean {
  return /^(animationIterationCount|borderImageOutset|borderImageSlice|borderImageWidth|boxFlex|boxFlexGroup|boxOrdinalGroup|columnCount|columns|flex|flexGrow|flexPositive|flexShrink|flexNegative|flexOrder|gridArea|gridRow|gridRowEnd|gridRowSpan|gridRowStart|gridColumn|gridColumnEnd|gridColumnSpan|gridColumnStart|fontWeight|lineClamp|lineHeight|opacity|order|orphans|tabSize|widows|zIndex|zoom|fillOpacity|floodOpacity|stopOpacity|strokeDasharray|strokeDashoffset|strokeMiterlimit|strokeOpacity|strokeWidth)$/.test(
    name,
  );
}

function setValueForStyles(node: HTMLElement, style: any): void {
  node.style.cssText = '';
  if (style == null || typeof style !== 'object') return;
  for (const key of Object.keys(style)) {
    const value = style[key];
    if (value == null) continue;
    const name = key.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
    let v = value;
    if (typeof v === 'number' && !isUnitlessNumber(name)) {
      v = v + 'px';
    }
    (node.style as any)[key] = v;
  }
}

// ---- update (diff) representation: { propRoot: {name: value}, ... } ----
// We use an array of [name, value] pairs; a name with `null` value means remove.
export type UpdatePayload = Array<[string, any]>;

export function diffProperties(
  node: Element,
  type: string,
  prevProps: Record<string, any> | null,
  nextProps: Record<string, any>,
  prevHostContext?: any,
  nextHostContext?: any,
): UpdatePayload | null {
  const updatePayload: UpdatePayload = [];

  // Gather keys from both props to catch removals.
  const keys = new Set<string>();
  if (prevProps) for (const k of Object.keys(prevProps)) keys.add(k);
  for (const k of Object.keys(nextProps)) keys.add(k);

  for (const name of keys) {
    if (name === 'children' || name === 'ref' || name === 'key') {
      // children is rendered as HostText fibers by the reconciler, not as a
      // property; ref/key are handled elsewhere.
      continue;
    }
    if (isEventProp(name)) {
      const prevHandler = prevProps ? prevProps[name] : undefined;
      if (prevHandler !== nextProps[name]) {
        if (prevHandler !== undefined) updatePayload.push([name, null]);
        if (nextProps[name] !== undefined) updatePayload.push([name, nextProps[name]]);
      }
      continue;
    }
    const prevValue = prevProps ? prevProps[name] : undefined;
    const nextValue = nextProps[name];
    if (Object.is(prevValue, nextValue)) continue;
    // Function-valued form actions (action / formAction) are read from node
    // props by the submit handler, never written to the DOM — skip the diff.
    if ((name === 'action' || name === 'formAction') && typeof nextValue === 'function') continue;
    updatePayload.push([name, nextValue]);
  }

  return updatePayload.length === 0 ? null : updatePayload;
}

export function updateProperties(node: Element, updatePayload: UpdatePayload, props: Record<string, any>): void {
  for (const [name, value] of updatePayload) {
    if (name === 'children') continue;
    if (isEventProp(name)) {
      // Handlers are read from node props at event time; store latest props.
      continue;
    }
    setValueForProperty(node, name, value);
  }
}

export function updatePropsWithPayload(node: Element, updatePayload: UpdatePayload, prevProps: any, nextProps: any): void {
  updateProperties(node, updatePayload, nextProps);
}

export function setInitialProperties(node: Element, type: string, props: Record<string, any>): void {
  // Text children are rendered as HostText nodes by the reconciler, so we do
  // NOT set textContent here (avoids double-rendering the same text).
  for (const name of Object.keys(props)) {
    if (name === 'children' || name === 'ref' || name === 'key') continue;
    if (isEventProp(name)) continue;
    setValueForProperty(node, name, props[name]);
  }
}

export function setTextContent(node: Element, text: any): void {
  if (text == null) {
    node.textContent = '';
  } else {
    node.textContent = String(text);
  }
}