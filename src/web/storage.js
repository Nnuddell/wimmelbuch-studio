export const DEV_STORAGE_PREFIX = 'dev:';

export function detectStorageChannel(doc = typeof document !== 'undefined' ? document : null) {
  try {
    const raw = doc?.querySelector?.('meta[name="wimmelbuch-channel"]')?.getAttribute?.('content') || '';
    const ch = String(raw).trim().toLowerCase();
    if (ch === 'dev') return 'dev';
    if (ch === 'prod') return 'prod';
    return 'default';
  } catch {
    return 'default';
  }
}

export function createChannelStorage({
  rawStorage = typeof localStorage !== 'undefined' ? localStorage : null,
  channel = detectStorageChannel(),
  devPrefix = DEV_STORAGE_PREFIX
} = {}) {
  const isDev = channel === 'dev';
  const prefix = isDev ? devPrefix : '';

  function toRawKey(logicalKey) {
    const k = String(logicalKey ?? '');
    if (!isDev) return k;
    return k.startsWith(prefix) ? k : `${prefix}${k}`;
  }

  function keys() {
    if (!rawStorage) return [];
    const out = [];
    const len = Number(rawStorage.length) || 0;
    for (let i = 0; i < len; i += 1) {
      const rawKey = rawStorage.key(i);
      if (typeof rawKey !== 'string') continue;
      if (isDev) {
        if (rawKey.startsWith(prefix)) {
          out.push(rawKey.slice(prefix.length));
        }
      } else if (!rawKey.startsWith(devPrefix)) {
        out.push(rawKey);
      }
    }
    return out;
  }

  function getItem(logicalKey) {
    if (!rawStorage) return null;
    const k = String(logicalKey ?? '');
    if (!isDev && k.startsWith(devPrefix)) return null;
    return rawStorage.getItem(toRawKey(k));
  }

  function setItem(logicalKey, value) {
    if (!rawStorage) return;
    const k = String(logicalKey ?? '');
    if (!isDev && k.startsWith(devPrefix)) return;
    rawStorage.setItem(toRawKey(k), String(value));
  }

  function removeItem(logicalKey) {
    if (!rawStorage) return;
    const k = String(logicalKey ?? '');
    if (!isDev && k.startsWith(devPrefix)) return;
    rawStorage.removeItem(toRawKey(k));
  }

  function key(index) {
    const list = keys();
    return index >= 0 && index < list.length ? list[index] : null;
  }

  function snapshot() {
    const out = {};
    for (const k of keys()) {
      const val = getItem(k);
      if (val !== null) out[k] = val;
    }
    return out;
  }

  return {
    get length() {
      return keys().length;
    },
    keys,
    key,
    getItem,
    setItem,
    removeItem,
    snapshot,
    toRawKey,
    channel,
    prefix,
    isDev
  };
}

let cachedLocal = null;
let cachedSession = null;

export function getAppStorage() {
  if (!cachedLocal) {
    let raw = null;
    try {
      raw = typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
      raw = null;
    }
    cachedLocal = createChannelStorage({ rawStorage: raw, channel: detectStorageChannel() });
  }
  return cachedLocal;
}

export function getAppSessionStorage() {
  if (!cachedSession) {
    let raw = null;
    try {
      raw = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
    } catch {
      raw = null;
    }
    cachedSession = createChannelStorage({ rawStorage: raw, channel: detectStorageChannel() });
  }
  return cachedSession;
}

export function resetAppStorageForTests() {
  cachedLocal = null;
  cachedSession = null;
}
