"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import { findTeamMemberId } from "@/shared/utils/utils";
import { createTask } from "../../api/taskCommands";
import { TASK_MESSAGES } from "../../content/taskMessages";
import { useTaskProjects } from "../../hooks/useTaskProjects";
import { TaskEditor } from "./TaskEditor";
import type { TaskSavedOutcome } from "./TaskEditorDialog";

/**
 * 새 업무 창 실제 연결 — 담당자 후보·팀 프로젝트와 등록 명령(taskCommands.createTask)을 TaskEditor 에 잇는다.
 * 읽기 전용(viewer·게스트)에게는 열지 않는다. 담당자 후보는 뷰어를 빼고, 팀 관리자가 아니면 본인만.
 */
export function TaskCreateDialog({ onCreated, onClose }: { onCreated: (outcome: TaskSavedOutcome) => void; onClose: () => void }) {
    const { teamId, canWrite, member, role, assignableMemberOptions } = useAuth();
    const projects = useTaskProjects(teamId);
    // 등록 중에 창이 사라지면(팀 전환 등) 늦게 끝난 등록이 새 창을 닫지 않게 한다
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    if (!canWrite || !teamId) return null;

    const members = assignableMemberOptions.map((o) => o.name).filter((name) => role === "admin" || name === member);

    return (
        <TaskEditor
            create={{ members, defaultMember: member && members.includes(member) ? member : (members[0] ?? "") }}
            projects={{
                state: projects.data ? "ready" : projects.isError ? "error" : "loading",
                list: projects.data ?? [],
                retry: () => void projects.refetch(),
            }}
            onSubmit={async (form, projectId) => {
                // 창을 연 뒤 팀원 목록이 바뀌었을 수 있다
                if (!members.includes(form.member)) return { ok: false, message: TASK_MESSAGES.memberGone };
                const created = (warnings: string[]) => onCreated({ warnings, levelUp: false, newLevel: null });
                // 캘린더 결과는 창을 닫은 뒤에 온다 — 그때 다시 불러오고 실패를 알린다
                const result = await createTask(form, projectId, { teamId, playerId: findTeamMemberId(assignableMemberOptions, form.member) }, created);
                if (!result.ok) return result;
                created(result.warnings);
                if (mounted.current) onClose();
                return { ok: true };
            }}
            onClose={onClose}
        />
    );
}
