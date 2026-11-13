"use client";

import { useAuth } from "@/components/AuthProvider";
import type { ModuleKey } from "@/features/team-context/types";

/**
 * 팀에서는 꺼졌지만 앱 마스터(db/V89)라서 보이는 기능 표시 — 팀원에게는 보이지 않는 화면임을 알린다.
 * 해당 모듈이 마스터 전용이 아니면 아무것도 그리지 않는다.
 */
export default function MasterOnlyBadge({ module }: { module: ModuleKey }) {
    const { masterOnlyModules } = useAuth();
    if (!masterOnlyModules.has(module)) return null;
    return (
        <span
            className="ml-1 inline-flex items-center rounded bg-violet-100 px-1 py-px text-[9px] font-bold leading-none text-violet-700 align-middle"
            title="마스터 전용 — 이 팀에서는 꺼진 기능이라 팀원에게는 보이지 않아요"
        >
            M
        </span>
    );
}
