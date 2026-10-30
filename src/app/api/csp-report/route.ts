import { type NextRequest } from "next/server";
import {
    consumeRateLimit,
    rateLimitResponse,
    requestRateLimitKey,
} from "@/shared/server/rateLimit";

/** 브라우저 CSP 위반 보고 하나의 최대 크기 — 정상 보고는 1KB 안팎 */
const MAX_BODY_BYTES = 8 * 1024;

type CspReportBody = {
    "csp-report"?: Record<string, unknown>;
};

/** 쿼리·해시를 떼어 토큰 같은 값이 로그에 남지 않게 한다 */
function stripUrl(value: unknown) {
    if (typeof value !== "string") return undefined;
    try {
        const url = new URL(value);
        return `${url.origin}${url.pathname}`;
    } catch {
        // "inline", "eval", "data" 같은 키워드는 URL 이 아니다
        return value.slice(0, 100);
    }
}

function pickString(value: unknown) {
    return typeof value === "string" ? value.slice(0, 200) : undefined;
}

/**
 * POST — CSP 위반 보고 수집 (report-uri).
 * 브라우저가 로그인 여부와 무관하게 보내므로 인증하지 않는다. 대신 크기·횟수를 제한하고
 * 필요한 필드만 골라 Vercel 로그에 남긴다 (DB 에 쓰지 않음).
 */
export async function POST(req: NextRequest) {
    // 보고는 익명이라 IP 단위로 센다. 공유 카운터(DB)는 익명 트래픽으로 부하를 주지 않도록 쓰지 않는다
    const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const rl = consumeRateLimit(requestRateLimitKey(req, "csp-report", ip ?? "unknown"), {
        limit: 30,
        windowMs: 60 * 1000,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const declaredLength = Number(req.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_BODY_BYTES) return new Response(null, { status: 413 });

    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return new Response(null, { status: 413 });

    let body: CspReportBody;
    try {
        body = JSON.parse(text) as CspReportBody;
    } catch {
        return new Response(null, { status: 400 });
    }

    const report = body?.["csp-report"];
    if (!report || typeof report !== "object") return new Response(null, { status: 400 });

    console.warn("[csp-report]", {
        directive: pickString(report["effective-directive"] ?? report["violated-directive"]),
        blocked: stripUrl(report["blocked-uri"]),
        document: stripUrl(report["document-uri"]),
        source: stripUrl(report["source-file"]),
        line: typeof report["line-number"] === "number" ? report["line-number"] : undefined,
        disposition: pickString(report.disposition),
    });

    return new Response(null, { status: 204 });
}
