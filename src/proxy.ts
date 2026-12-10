import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, createNonce, CSP_HEADER, EMBED_PATH_PREFIX } from "@/shared/server/csp";

/**
 * 페이지 요청마다 nonce 를 만들고 CSP 헤더를 붙인다.
 * 요청 헤더에도 같은 CSP 를 실어 Next.js 가 렌더링 중 프레임워크 스크립트에 nonce 를 붙이게 한다.
 * nonce 는 요청 시점에만 만들 수 있으므로 루트 레이아웃이 동적 렌더링을 강제한다 (app/layout.tsx).
 */
export function proxy(request: NextRequest) {
    const nonce = createNonce();
    const csp = buildCsp({
        nonce,
        isDev: process.env.NODE_ENV === "development",
        supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
        embed: request.nextUrl.pathname.startsWith(EMBED_PATH_PREFIX),
    });

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set(CSP_HEADER, csp);

    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set(CSP_HEADER, csp);
    return response;
}

export const config = {
    matcher: [
        /*
         * HTML 문서에만 적용한다. 제외: API, 정적 파일, 이미지 최적화, public 의 확장자 있는 파일,
         * next/link 프리패치 (문서를 렌더링하지 않으므로 CSP 불필요)
         */
        {
            source: "/((?!api|_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)",
            missing: [
                { type: "header", key: "next-router-prefetch" },
                { type: "header", key: "purpose", value: "prefetch" },
            ],
        },
    ],
};
