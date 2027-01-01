/**
 * Gemeinsame Test-Helpers für Unit-Tests unter `tests/`.
 */

export function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(String(k), String(v));
    },
    removeItem(k) {
      map.delete(String(k));
    },
    dump() {
      return Object.fromEntries(map.entries());
    }
  };
}

export function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      const next = force === undefined ? !set.has(c) : Boolean(force);
      if (next) set.add(c);
      else set.delete(c);
      return next;
    },
    contains: (c) => set.has(c)
  };
}

export function makeEl(tag = 'div', initialClasses = []) {
  const listeners = new Map();
  const attrs = new Map();
  const styles = new Map();
  const children = [];
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    disabled: false,
    textContent: '',
    innerHTML: '',
    dataset: {},
    children,
    classList: makeClassList(initialClasses),
    style: {
      setProperty: (k, v) => styles.set(k, String(v)),
      removeProperty: (k) => styles.delete(k),
      getPropertyValue: (k) => styles.get(k) || ''
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    dispatch(type, extra = {}) {
      const ev = { target: el, stopPropagation() {}, preventDefault() {}, ...extra };
      for (const fn of [...(listeners.get(type) || [])]) fn(ev);
    },
    click() {
      el.dispatch('click');
    },
    focus() {},
    querySelector: () => null,
    querySelectorAll: () => []
  };
  return el;
}
