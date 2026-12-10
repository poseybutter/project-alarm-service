import { describe, expect, it } from "vitest";
import { buildCsp, createNonce, CSP_HEADER, EMBED_FRAME_ANCESTORS } from "./csp";

function directives(csp: string) {
    return Object.fromEntries(
        csp.split("; ").map((d) => {
            const [name, ...values] = d.split(" ");
            return [name, values.join(" ")];
        }),
    );
}

const SUPABASE_URL = "https://abc.supabase.co";

describe("createNonce", () => {
    it("요청마다 다른 128bit base64 값을 만든다", () => {
        const a = createNonce();
        const b = createNonce();
        expect(a).not.toBe(b);
        expect(Buffer.from(a, "base64")).toHaveLength(16);
    });
});

describe("CSP_HEADER", () => {
    it("차단 모드 헤더를 쓴다 (Report-Only 아님)", () => {
        expect(CSP_HEADER).toBe("Content-Security-Policy");
    });
});

describe("buildCsp", () => {
    it("운영: nonce·strict-dynamic 만 허용하고 unsafe-inline·unsafe-eval 을 넣지 않는다", () => {
        const d = directives(buildCsp({ nonce: "N", isDev: false, supabaseUrl: SUPABASE_URL }));
        expect(d["script-src"]).toBe("'self' 'nonce-N' 'strict-dynamic'");
        expect(d["upgrade-insecure-requests"]).toBe("");
    });

    it("개발: unsafe-eval 을 더하고 https 업그레이드는 하지 않는다", () => {
        const d = directives(buildCsp({ nonce: "N", isDev: true, supabaseUrl: SUPABASE_URL }));
        expect(d["script-src"]).toContain("'unsafe-eval'");
        expect(d).not.toHaveProperty("upgrade-insecure-requests");
    });

    it("외부 연결은 Supabase·Sheets API·GIS 경로만, 이미지는 Supabase origin 만 허용한다 (와일드카드 https: 없음)", () => {
        const d = directives(buildCsp({ nonce: "N", isDev: false, supabaseUrl: `${SUPABASE_URL}/rest/v1` }));
        expect(d["connect-src"]).toBe(
            "'self' https://abc.supabase.co wss://abc.supabase.co https://sheets.googleapis.com https://accounts.google.com/gsi/",
        );
        expect(d["img-src"]).toBe("'self' data: blob: https://abc.supabase.co");
    });

    it("iframe 출처는 GIS 경로만 허용한다 (구글 시트 내보내기)", () => {
        const d = directives(buildCsp({ nonce: "N", isDev: false, supabaseUrl: SUPABASE_URL }));
        expect(d["frame-src"]).toBe("https://accounts.google.com/gsi/");
        expect(d["script-src"]).not.toContain("google");
    });

    it("iframe 임베드는 기본 차단하고, 임베드 경로만 노션 출처를 허용한다", () => {
        const base = directives(buildCsp({ nonce: "N", isDev: false, supabaseUrl: SUPABASE_URL }));
        expect(base["frame-ancestors"]).toBe("'none'");
        const embed = directives(buildCsp({ nonce: "N", isDev: false, supabaseUrl: SUPABASE_URL, embed: true }));
        expect(embed["frame-ancestors"]).toBe("https://app.notion.com");
        expect(EMBED_FRAME_ANCESTORS).not.toContain("*");
    });

    it("Web Worker 는 자기 출처와 blob 만 허용한다 (canvas-confetti)", () => {
        const d = directives(buildCsp({ nonce: "N", isDev: false, supabaseUrl: SUPABASE_URL }));
        expect(d["worker-src"]).toBe("'self' blob:");
    });

    it("Supabase URL 이 없거나 잘못되면 자기 출처만 허용한다", () => {
        for (const supabaseUrl of [undefined, "not a url"]) {
            const d = directives(buildCsp({ nonce: "N", isDev: false, supabaseUrl }));
            expect(d["connect-src"]).toBe("'self' https://sheets.googleapis.com https://accounts.google.com/gsi/");
            expect(d["img-src"]).toBe("'self' data: blob:");
        }
    });

    it("iframe 임베드·플러그인·base 변경을 막고 위반 보고 경로를 지정한다", () => {
        const d = directives(buildCsp({ nonce: "N", isDev: false, supabaseUrl: SUPABASE_URL }));
        expect(d["frame-ancestors"]).toBe("'none'");
        expect(d["object-src"]).toBe("'none'");
        expect(d["base-uri"]).toBe("'self'");
        expect(d["report-uri"]).toBe("/api/csp-report");
    });
});
