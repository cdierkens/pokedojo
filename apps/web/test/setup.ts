import "@testing-library/jest-dom";

// Node 26 defines a global localStorage getter that returns undefined without
// --localstorage-file. Vitest's jsdom population skips localStorage because it
// already exists on globalThis, so window.localStorage would otherwise be
// undefined in tests. Provide an in-memory Storage shim for the jsdom tests.
const storage = new Map<string, string>();

const localStorageShim: Storage = {
  clear() {
    storage.clear();
  },
  getItem(key) {
    return storage.get(key) ?? null;
  },
  key(index) {
    return Array.from(storage.keys())[index] ?? null;
  },
  get length() {
    return storage.size;
  },
  removeItem(key) {
    storage.delete(key);
  },
  setItem(key, value) {
    storage.set(key, String(value));
  },
};

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: localStorageShim,
});
