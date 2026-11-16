import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * ERD 동기화 테스트 — db/ 에서 만든 테이블이 docs/erd/도메인-및-DB-설계.md 목록에 있는지 확인한다.
 *
 * db/ 는 V11 부터 있어 문서의 일부 테이블은 SQL 에서 찾을 수 없다. 그래서 일치가 아니라
 * "SQL 에서 만들고 지우지 않은 테이블은 문서에 있다" 만 보장한다.
 */

const DB_DIR = resolve(process.cwd(), "db");
const ERD_PATH = resolve(process.cwd(), "docs/erd/도메인-및-DB-설계.md");

// private.* 같은 다른 스키마는 제외 — 이름 뒤에 . 이 오면 스키마이므로 매치하지 않는다
const CREATE_TABLE = /create\s+table(?:\s+if\s+not\s+exists)?\s+(?:public\.)?(?!if\s)([a-z_]+)\b(?!\.)/gi;
const DROP_TABLE = /drop\s+table(?:\s+if\s+exists)?\s+(?:public\.)?([a-z_]+)/gi;
const TABLE_LIST_ROW = /^\| `([a-z_]+)` \|/gm;

function migrationSql() {
    return readdirSync(DB_DIR)
        .filter((file) => file.endsWith(".sql"))
        .map((file) => readFileSync(resolve(DB_DIR, file), "utf8"))
        .join("\n");
}

function names(pattern: RegExp, text: string) {
    return new Set([...text.matchAll(pattern)].map(([, name]) => name.toLowerCase()));
}

describe("ERD 동기화", () => {
    it("db/ 에서 만든 테이블이 ERD 목록에 있다", () => {
        const sql = migrationSql();
        const dropped = names(DROP_TABLE, sql);
        const created = [...names(CREATE_TABLE, sql)].filter((name) => !dropped.has(name));
        expect(created.length).toBeGreaterThan(30);

        const documented = names(TABLE_LIST_ROW, readFileSync(ERD_PATH, "utf8"));
        expect(created.filter((name) => !documented.has(name)).sort()).toEqual([]);
    });
});
