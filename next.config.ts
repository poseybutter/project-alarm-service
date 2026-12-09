import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { EMBED_PATH_PREFIX } from "./src/shared/server/csp";

const projectRoot = dirname(fileURLToPath(import.meta.url));

/**
 * 보안 응답 헤더.
 * - 모든 경로에 적용. MIME 스니핑·과도한 referrer 노출·미사용 브라우저 기능 차단.
 * - 클릭재킹 방지(X-Frame-Options)는 노션 임베드 경로를 뺀 나머지에 따로 붙인다 (frameHeaders).
 * - CSP는 요청마다 nonce 가 필요해 src/proxy.ts 에서 붙인다.
 */
const securityHeaders = [
    // MIME 타입 스니핑 차단
    { key: "X-Content-Type-Options", value: "nosniff" },
    // referrer 정보 최소 노출
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // 미사용 브라우저 기능 비활성화
    {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
    },
    // HTTPS 강제 (HTTP에서는 브라우저가 자동 무시 → 개발 환경 안전)
    {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
    },
];

/**
 * iframe 임베드 차단 — 노션 임베드 경로(EMBED_PATH_PREFIX)만 뺀다 (docs/adr/리포트-노션-임베드.md).
 * X-Frame-Options 는 허용 출처 목록을 지원하지 않아, 임베드 경로는 CSP frame-ancestors(src/proxy.ts)로만 제한한다.
 */
/** "/embed/" → "embed" */
const embedSegment = EMBED_PATH_PREFIX.slice(1, -1);
const frameHeaders = [
    {
        // 클릭재킹 방지 — 자기 사이트를 포함해 iframe 임베드 전면 차단 (CSP frame-ancestors 'none' 과 동일)
        source: `/((?!${embedSegment}/).*)`,
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
    },
    {
        // 임베드 페이지: 토큰이 든 주소가 referrer 로 새지 않게, 검색 엔진 색인 금지
        source: `/${embedSegment}/:path*`,
        headers: [
            { key: "Referrer-Policy", value: "no-referrer" },
            { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
    },
];

/**
 * 아바타는 Supabase Storage(public/avatars)에서 서빙된다.
 * next/image 최적화를 허용할 원격 호스트 — env 미설정(로컬 스크립트 등) 시 빈 목록.
 */
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const remotePatterns = supabaseUrl
    ? [
          {
              protocol: "https" as const,
              hostname: new URL(supabaseUrl).hostname,
              pathname: "/storage/v1/object/public/**",
          },
      ]
    : [];

const nextConfig: NextConfig = {
    allowedDevOrigins: ["localhost:3000", "127.0.0.1:3000"],
    images: {
        remotePatterns,
    },
    turbopack: {
        root: projectRoot,
    },
    experimental: {
        // Next.js 16.3 dev server expects this object to exist while rendering.
        instantInsights: { validationLevel: "warning" },
    },
    async redirects() {
        return [
            {
                source: "/",
                destination: "/home",
                permanent: false,
            },
        ];
    },
    async headers() {
        if (process.env.NODE_ENV !== "production") {
            return [];
        }

        return [
            {
                source: "/:path*",
                headers: securityHeaders,
            },
            // securityHeaders 뒤에 둬야 같은 키(Referrer-Policy)를 덮어쓴다
            ...frameHeaders,
        ];
    },
};

export default nextConfig;
