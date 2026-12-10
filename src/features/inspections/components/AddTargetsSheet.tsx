"use client";

import { useState } from "react";
import type { Project } from "@/shared/types";
import { getProjectMembers } from "@/shared/utils/utils";
import BottomSheet from "./BottomSheet";

/** 점검 대상 추가 — 아직 대상이 아닌 프로젝트를 검색·담당자로 골라 한 번에 추가 */
export default function AddTargetsSheet({
    inspectionName,
    projects,
    targetProjectIds,
    members,
    busy,
    onAdd,
    onClose,
}: {
    inspectionName: string;
    /** 보관 제외 팀 프로젝트 */
    projects: Project[];
    targetProjectIds: Set<number>;
    members: string[];
    busy: boolean;
    onAdd: (projectIds: number[]) => void;
    onClose: () => void;
}) {
    const [query, setQuery] = useState("");
    const [member, setMember] = useState("");
    const [selected, setSelected] = useState<Set<number>>(() => new Set());

    const candidates = projects.filter((p) => !targetProjectIds.has(p.id));
    const q = query.trim().toLowerCase();
    const visible = candidates.filter(
        (p) => (!q || p.name.toLowerCase().includes(q)) && (!member || getProjectMembers(p).includes(member)),
    );
    const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.id));

    function toggle(id: number) {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    function toggleAllVisible() {
        setSelected((prev) => {
            const next = new Set(prev);
            for (const p of visible) {
                if (allVisibleSelected) next.delete(p.id);
                else next.add(p.id);
            }
            return next;
        });
    }

    return (
        <BottomSheet
            title="점검 대상 추가"
            subtitle={inspectionName}
            onClose={onClose}
            footer={
                <button
                    type="button"
                    disabled={busy || selected.size === 0}
                    onClick={() => onAdd([...selected])}
                    className="w-full rounded-xl bg-stone-800 py-3 text-sm font-bold text-white disabled:opacity-40"
                >
                    {busy ? "추가 중…" : selected.size > 0 ? `${selected.size}개 추가` : "추가할 프로젝트를 골라 주세요"}
                </button>
            }
        >
            <div className="sticky top-0 z-10 -mx-5 space-y-2 bg-white px-5 pb-3">
                <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="프로젝트 이름 검색"
                    aria-label="프로젝트 이름 검색"
                    className="w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm"
                />
                <div className="flex gap-2">
                    <select
                        value={member}
                        onChange={(e) => setMember(e.target.value)}
                        aria-label="담당자"
                        className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                    >
                        <option value="">담당자 전체</option>
                        {members.map((m) => (
                            <option key={m} value={m}>{m}</option>
                        ))}
                    </select>
                    <button
                        type="button"
                        disabled={visible.length === 0}
                        onClick={toggleAllVisible}
                        className="shrink-0 rounded-xl bg-stone-100 px-3 py-2 text-sm font-medium text-stone-600 hover:bg-stone-200 disabled:opacity-40"
                    >
                        {allVisibleSelected ? "모두 해제" : `보이는 ${visible.length}개 선택`}
                    </button>
                </div>
            </div>
            {candidates.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-400">모든 프로젝트가 이미 대상이에요</p>
            ) : visible.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-400">조건에 맞는 프로젝트가 없어요</p>
            ) : (
                <ul className="divide-y divide-stone-100">
                    {visible.map((p) => {
                        const checked = selected.has(p.id);
                        const projMembers = getProjectMembers(p);
                        return (
                            <li key={p.id}>
                                <label className="flex cursor-pointer items-center gap-3 py-3">
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggle(p.id)}
                                        className="h-5 w-5 shrink-0 accent-amber-500"
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium text-stone-800">{p.name}</span>
                                        <span className="block truncate text-xs text-stone-500">
                                            {[p.language, projMembers.join(", ")].filter(Boolean).join(" · ") || "담당자 없음"}
                                        </span>
                                    </span>
                                </label>
                            </li>
                        );
                    })}
                </ul>
            )}
        </BottomSheet>
    );
}
