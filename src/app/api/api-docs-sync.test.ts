import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * API 명세 동기화 테스트 — docs/api/API-명세서.md 가 실제 Route Handler 와 같은지 확인한다.
 *
 * 보장:
 * - 모든 핸들러가 총괄표에 한 줄씩 있고, 없는 핸들러는 총괄표에 없다
 * - 총괄표의 모든 줄에 상세 절(### METHOD 경로)이 있다
 *
 * 새 라우트를 추가하면 명세를 고치기 전까지 이 테스트가 실패한다.
 */

const API_DOC_PATH = resolve(process.cwd(), "docs/api/API-명세서.md");

const HANDLER_EXPORT = /export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g;
const TABLE_ROW = /^\| (GET|POST|PUT|PATCH|DELETE) \| `(\/api\/[^`]+)` \|/gm;
const DETAIL_HEADING = /^### (GET|POST|PUT|PATCH|DELETE) (\/api\/\S+)/gm;

const routeSources = import.meta.glob("./**/route.ts", {
    query: "?raw",
    import: "default",
    eager: true,
}) as Record<string, string>;

/** ./agents/suggestions/[id]/route.ts → /api/agents/suggestions/{id} */
function toApiPath(routeFile: string) {
    const segments = routeFile.slice(2, -"/route.ts".length);
    return `/api/${segments}`.replace(/\[([^\]]+)\]/g, "{$1}");
}

function actualHandlers() {
    return Object.entries(routeSources)
        .flatMap(([file, source]) =>
            [...source.matchAll(HANDLER_EXPORT)].map(([, method]) => `${method} ${toApiPath(file)}`),
        )
        .sort();
}

function documented(pattern: RegExp) {
    const doc = readFileSync(API_DOC_PATH, "utf8");
    return [...doc.matchAll(pattern)].map(([, method, path]) => `${method} ${path}`).sort();
}

describe("API 명세 동기화", () => {
    it("검사 대상 핸들러를 찾는다", () => {
        expect(actualHandlers().length).toBeGreaterThan(70);
    });

    it("총괄표가 실제 핸들러와 일치한다", () => {
        expect(documented(TABLE_ROW)).toEqual(actualHandlers());
    });

    it("총괄표의 모든 핸들러에 상세 절이 있다", () => {
        expect(documented(DETAIL_HEADING)).toEqual(documented(TABLE_ROW));
    });
});
