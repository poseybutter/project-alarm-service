import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import "@sun-typeface/suit/fonts/variable/woff2/SUIT-Variable.css";
// CDN 렌더 블로킹·장애 전파를 피하려고 self-host 한다 (기존 jsdelivr remixicon@4.0.0 과 동일 버전)
import "remixicon/fonts/remixicon.css";
// next/font/google 은 빌드 시 Google Fonts 를 내려받아 네트워크 장애가 빌드 실패로 번진다 → self-host
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import "@fontsource/press-start-2p/latin-400.css";
import "./globals.css";
import Nav from "@/components/Nav";
import PageTransition from "@/components/PageTransition";
import { AuthProvider } from "@/components/AuthProvider";
import QueryProvider from "@/components/QueryProvider";
import AccessibilityMissionPopup from "@/components/AccessibilityMissionPopup";
import QuestPet from "@/features/quests/components/QuestPet";

/** 배포 후 아이콘·앱 이름이 폰에 안 바뀌면 숫자만 올려서 캐시 무효화 (manifest URL 에도 붙는다) */
const ICON_CACHE = "v=3";

/**
 * 서비스 이름 — 여러 팀이 쓰므로 특정 팀 이름을 넣지 않는다.
 * 카카오톡 등 링크 미리보기는 로그인 없이 읽어 가므로 팀을 알 수 없다.
 * public/manifest.json 의 name·short_name·description 과 같게 유지한다.
 */
const APP_NAME = "빵빵이 · Project Alarm Service";
const APP_SHORT_NAME = "빵빵이";
const APP_DESCRIPTION = "팀 업무·리포트·알림을 한곳에서 관리하는 앱";

export const metadata: Metadata = {
    title: APP_NAME,
    description: APP_DESCRIPTION,
    manifest: `/manifest.json?${ICON_CACHE}`,
    icons: {
        icon: [
            {
                url: `/icons/app-icon-256.png?${ICON_CACHE}`,
                sizes: "256x256",
                type: "image/png",
            },
            {
                url: `/icons/app-icon-512.png?${ICON_CACHE}`,
                sizes: "512x512",
                type: "image/png",
            },
        ],
        /** iOS 홈 화면은 180×180이 일반적 (192 PNG 없음 → app-icon-180 사용) */
        apple: `/icons/app-icon-180.png?${ICON_CACHE}`,
    },
    appleWebApp: {
        capable: true,
        statusBarStyle: "default",
        title: APP_SHORT_NAME,
    },
    formatDetection: {
        telephone: false,
    },
    openGraph: {
        type: "website",
        title: APP_NAME,
        description: APP_DESCRIPTION,
    },
};

export const viewport: Viewport = {
    themeColor: "#ff6600",
    colorScheme: "light",
    width: "device-width",
    initialScale: 1,
    userScalable: true,
};

export default async function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    // CSP nonce 는 요청마다 proxy.ts 가 만든다 — 정적 프리렌더 HTML 에는 nonce 를 붙일 수 없어
    // 모든 페이지를 요청 시점에 렌더링한다
    await connection();
    return (
        <html lang="ko">
            <head>
                {/* metadata.icons 외에 sizes·캐시 무효화용 (모바일 PWA 아이콘 갱신) */}
                <link
                    rel="apple-touch-icon"
                    sizes="180x180"
                    href={`/icons/app-icon-180.png?${ICON_CACHE}`}
                />
                <meta name="apple-mobile-web-app-capable" content="yes" />
                <meta
                    name="apple-mobile-web-app-status-bar-style"
                    content="default"
                />
                <meta name="apple-mobile-web-app-title" content={APP_SHORT_NAME} />
            </head>
            <body className="bg-[#f7f6f3] overflow-x-hidden">
                <QueryProvider>
                    <AuthProvider>
                        <PageTransition>{children}</PageTransition>
                        <AccessibilityMissionPopup />
                        <Nav />
                        <QuestPet />
                    </AuthProvider>
                </QueryProvider>
            </body>
        </html>
    );
}
