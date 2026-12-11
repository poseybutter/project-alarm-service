"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/infrastructure/supabase/client";
import {
    buildAccessibilityInboxItems,
    buildReportInboxItem,
    sortInboxItems,
    type InboxItem,
} from "@/shared/inboxRules";
import { seoulToday } from "@/shared/reportPeriod";
import type { Accessibility } from "@/shared/types";

/**
 * 헤더 벨 「확인할 일」 — 규칙은 src/shared/inboxRules.ts
 * 접근성은 관리 화면에서 고쳐야 하므로 쓰기 권한·관리·접근성 모듈이 있을 때만,
 * 리포트 정리는 리포트 모듈이 있고 쓰기 권한이 있을 때만 담는다.
 */
export function useInbox() {
    const { member, role, teamId, loading, modules, canWrite, reportStartDow, reportEndDow } = useAuth();
    const [rows, setRows] = useState<{ teamId: string; items: Accessibility[] } | null>(null);
    // 날짜가 바뀌면(자정·창 다시 보기) 다시 계산한다
    const [now, setNow] = useState(() => Date.now());

    const isGuest = member === "GUEST" || role === "guest";
    const isAdmin = role === "admin";
    const accessibilityOn =
        !loading && !isGuest && canWrite && !!member && !!teamId && modules.has("manage") && modules.has("accessibility");
    const reportOn = !loading && !isGuest && canWrite && !!teamId && modules.has("report");

    const load = useCallback(async () => {
        if (!accessibilityOn || !teamId) return;
        let query = supabase
            .from("accessibility")
            .select("*")
            .eq("team_id", teamId)
            .in("inspection_status", ["신청필요", "취득·갱신완료"]);
        if (!isAdmin) query = query.eq("member", member);
        const { data, error } = await query;
        if (error) {
            console.warn("[useInbox] 접근성 조회 실패:", error.message);
            return;
        }
        setRows({ teamId, items: (data ?? []) as Accessibility[] });
    }, [accessibilityOn, isAdmin, member, teamId]);

    useEffect(() => {
        void (async () => {
            await load();
        })();
    }, [load]);

    useEffect(() => {
        function refresh() {
            setNow(Date.now());
            void load();
        }
        function onVisible() {
            if (document.visibilityState === "visible") refresh();
        }
        window.addEventListener("accessibility:changed", refresh);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            window.removeEventListener("accessibility:changed", refresh);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [load]);

    const items: InboxItem[] = useMemo(() => {
        const today = seoulToday(new Date(now));
        const list: InboxItem[] = [];
        if (accessibilityOn && rows && rows.teamId === teamId && member) {
            list.push(
                ...buildAccessibilityInboxItems({ rows: rows.items, member, includeTeam: isAdmin, today }),
            );
        }
        if (reportOn) {
            const report = buildReportInboxItem({ today, reportStartDow, reportEndDow });
            if (report) list.push(report);
        }
        return sortInboxItems(list);
    }, [accessibilityOn, isAdmin, member, now, reportEndDow, reportOn, reportStartDow, rows, teamId]);

    return { items, isAdmin, refresh: load };
}
