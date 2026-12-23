import "@testing-library/jest-dom/vitest";
import { beforeEach } from "vitest";

/**
 * Node 25+ 의 내장 localStorage 는 --localstorage-file 없이는 비어 있어(undefined) jsdom 의 저장소를 가린다.
 * 없을 때만 메모리 저장소로 채우고, 테스트마다 비운다.
 */
class MemoryStorage implements Storage {
    #items = new Map<string, string>();
    get length() {
        return this.#items.size;
    }
    clear() {
        this.#items.clear();
    }
    getItem(key: string) {
        return this.#items.get(key) ?? null;
    }
    key(index: number) {
        return [...this.#items.keys()][index] ?? null;
    }
    removeItem(key: string) {
        this.#items.delete(key);
    }
    setItem(key: string, value: string) {
        this.#items.set(key, String(value));
    }
}

for (const name of ["localStorage", "sessionStorage"] as const) {
    if (typeof globalThis[name] === "undefined") {
        Object.defineProperty(globalThis, name, { value: new MemoryStorage(), configurable: true, writable: true });
    }
}

beforeEach(() => {
    globalThis.localStorage.clear();
    globalThis.sessionStorage.clear();
});
