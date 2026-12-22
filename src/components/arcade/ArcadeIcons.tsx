/** 더보기 메뉴·버튼용 32×32 선 아이콘 (참고 블로그 댓글 버튼과 같은 모양) */

const PATHS = {
    write: (
        <>
            <polygon points="8.4,28 4,28 4,23.6 21.5,6.1 22.9,7.5 6,24.4 6,26 7.6,26 24.5,9.1 25.9,10.5" />
            <path d="M27.4,9L23,4.6l0.7-0.7c1.2-1.2,3.2-1.2,4.4,0c1.2,1.2,1.2,3.2,0,4.4L27.4,9z" />
        </>
    ),
    more: (
        <path d="M9,16c0,1.4-1.1,2.5-2.5,2.5S4,17.4,4,16s1.1-2.5,2.5-2.5S9,14.6,9,16z M18.5,16c0,1.4-1.1,2.5-2.5,2.5s-2.5-1.1-2.5-2.5 s1.1-2.5,2.5-2.5S18.5,14.6,18.5,16z M28,16c0,1.4-1.1,2.5-2.5,2.5S23,17.4,23,16s1.1-2.5,2.5-2.5S28,14.6,28,16z" />
    ),
    close: (
        <polygon points="26.7,6.7 25.3,5.3 16,14.6 6.7,5.3 5.3,6.7 14.6,16 5.3,25.3 6.7,26.7 16,17.4 25.3,26.7 26.7,25.3 17.4,16" />
    ),
    delete: (
        <path d="M23.9,30H8.1l-2-22H4V6h6V5c0-1.7,1.3-3,3-3h6c1.7,0,3,1.3,3,3v1h6v2h-2.1L23.9,30z M9.9,28h12.2l1.8-20H8.1L9.9,28z M12,6 h8V5c0-0.6-0.4-1-1-1h-6c-0.6,0-1,0.4-1,1V6z M19,25h-2V11h2V25z M15,25h-2V11h2V25z" />
    ),
    archive: (
        <path d="M4,5h24v7h-2v15H6V12H4V5z M6,7v3h20V7H6z M8,12v13h16V12H8z M12,15h8v2h-8V15z" />
    ),
} as const;

export type ArcadeIconName = keyof typeof PATHS;

export function ArcadeIcon({
    name,
    size = 24,
    className,
}: {
    name: ArcadeIconName;
    size?: number;
    className?: string;
}) {
    return (
        <svg
            aria-hidden="true"
            focusable="false"
            viewBox="0 0 32 32"
            width={size}
            height={size}
            fill="currentColor"
            className={className}
        >
            {PATHS[name]}
        </svg>
    );
}
