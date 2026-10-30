import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/infrastructure/supabase/server", () => ({
    createServiceSupabaseClient: vi.fn(),
}));

import { POST } from "./route";

let ipSeq = 0;

function reportRequest(body: string, ip = `10.0.0.${++ipSeq}`) {
    return new NextRequest("http://localhost/api/csp-report", {
        method: "POST",
        headers: { "content-type": "application/csp-report", "x-real-ip": ip },
        body,
    });
}

const VALID_REPORT = JSON.stringify({
    "csp-report": {
        "document-uri": "https://app.example.com/manage?token=secret#x",
        "effective-directive": "script-src-elem",
        "blocked-uri": "https://evil.example.com/x.js?k=v",
        disposition: "report",
    },
});

describe("POST /api/csp-report", () => {
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        warn.mockRestore();
    });

    it("보고를 받으면 204 를 주고 쿼리·해시를 뺀 URL 만 로그에 남긴다", async () => {
        const res = await POST(reportRequest(VALID_REPORT));
        expect(res.status).toBe(204);
        expect(warn).toHaveBeenCalledWith("[csp-report]", {
            directive: "script-src-elem",
            blocked: "https://evil.example.com/x.js",
            document: "https://app.example.com/manage",
            source: undefined,
            line: undefined,
            disposition: "report",
        });
    });

    it("8KB 를 넘는 본문은 413 으로 거부한다", async () => {
        const res = await POST(reportRequest("x".repeat(8 * 1024 + 1)));
        expect(res.status).toBe(413);
        expect(warn).not.toHaveBeenCalled();
    });

    it("JSON 이 아니거나 csp-report 가 없으면 400", async () => {
        expect((await POST(reportRequest("not json"))).status).toBe(400);
        expect((await POST(reportRequest(JSON.stringify({ other: 1 })))).status).toBe(400);
    });

    it("같은 IP 가 1분에 30회를 넘기면 429", async () => {
        const ip = "192.0.2.1";
        for (let i = 0; i < 30; i += 1) {
            expect((await POST(reportRequest(VALID_REPORT, ip))).status).toBe(204);
        }
        const res = await POST(reportRequest(VALID_REPORT, ip));
        expect(res.status).toBe(429);
        expect(res.headers.get("Retry-After")).toBeTruthy();
    });
});
