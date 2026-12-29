"use client";

import { useId, useState } from "react";
import { ArcadeButton, ArcadeChipGroup, ArcadeCombobox, ArcadeForm, ArcadeFormRow, ArcadeModal, ArcadeSwitch } from "@/components/arcade";
import type { Project, Task } from "@/shared/types";
import { TASK_PRIORITY_OPTIONS, TASK_STATUS_OPTIONS, TASK_TYPE_OPTIONS } from "@/shared/constants";
import { TASK_EDITOR_COPY } from "../../content/taskEditorCopy";
import { TASK_MESSAGES } from "../../content/taskMessages";
import { taskStatusKey, taskTypeKey } from "../../content/taskStyleKeys";
import {
    applyItemsChange,
    canEnableTeamCalendar,
    filterChoices,
    findProject,
    newTaskForm,
    projectChoices,
    taskToForm,
    validateTaskForm,
    type ProjectScope,
    type TaskFormErrors,
    type TaskFormValues,
} from "../../model/taskForm";
import { TaskItemsEditor } from "./TaskItemsEditor";

const COPY = TASK_EDITOR_COPY;
const TYPE_OPTIONS = TASK_TYPE_OPTIONS.map((value) => ({ value }));
const STATUS_OPTIONS = TASK_STATUS_OPTIONS.map((value) => ({ value }));
const PRIORITY_OPTIONS = TASK_PRIORITY_OPTIONS.map((value) => ({ value }));

export type TaskEditorProjects = { state: "loading" | "error" | "ready"; list: readonly Project[]; retry: () => void };
export type TaskEditorSubmitResult = { ok: true } | { ok: false; message: string };

/** 고치는 업무, 또는 새 업무의 담당자 후보 */
type TaskEditorTarget =
    | { task: Task; create?: never }
    | { task?: never; create: { members: readonly string[]; defaultMember: string } };

/**
 * 업무 수정·새 업무 창 (개편) — 시안 「업무 수정」. 폼 상태만 다루고 저장·삭제는 받는다 (실제 연결 TaskEditorDialog, 견본은 메모리).
 * 규칙(검증·저장 내용·프로젝트 목록·줄 조작·자동 기간)은 taskForm. 오류는 칸 아래 문구와 창 안 알림으로 보여 준다.
 */
export function TaskEditor({
    task,
    create,
    projects,
    onSubmit,
    onDelete,
    onClose,
}: TaskEditorTarget & {
    projects: TaskEditorProjects;
    onSubmit: (form: TaskFormValues, projectId: number) => Promise<TaskEditorSubmitResult>;
    /** 확인 창은 부르는 쪽이 띄운다. 지웠으면 true */
    onDelete?: () => Promise<boolean>;
    onClose: () => void;
}) {
    const [form, setForm] = useState<TaskFormValues>(() => (task ? taskToForm(task) : newTaskForm(create.defaultMember)));
    const [scope, setScope] = useState<ProjectScope>("mine");
    const [errors, setErrors] = useState<TaskFormErrors>({});
    const [calendarHint, setCalendarHint] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const ids = { member: useId(), memberErr: useId(), typeErr: useId(), project: useId(), projectErr: useId(), type: useId(), status: useId(), prio: useId(), items: useId(), period: useId(), periodErr: useId(), flags: useId(), calendarErr: useId() };

    const choices = projectChoices(projects.list, scope, form.member);
    const set = (patch: Partial<TaskFormValues>) => setForm((f) => ({ ...f, ...patch }));

    async function save() {
        if (saving || projects.state !== "ready") return;
        const found = validateTaskForm(form, projects.list, { creating: Boolean(create) });
        setErrors(found);
        if (Object.keys(found).length > 0) return;
        setSaving(true);
        setSubmitError(null);
        try {
            const result = await onSubmit(form, findProject(projects.list, form.proj)!.id);
            if (!result.ok) setSubmitError(result.message);
        } catch {
            // 저장 중에는 닫을 수 없으므로 예외가 나도 잠금을 푼다
            setSubmitError(create ? TASK_MESSAGES.createFailed : TASK_MESSAGES.saveFailed);
        } finally {
            setSaving(false);
        }
    }

    // 저장 중에는 닫지 않는다 — 실패를 놓치거나, 갱신 전 값으로 다시 열어 덮어쓰지 않게
    function close() {
        if (!saving) onClose();
    }

    function toggleCalendar(next: boolean) {
        if (next && !canEnableTeamCalendar(form)) {
            setCalendarHint(true);
            return;
        }
        setCalendarHint(false);
        set({ showOnTeamCalendar: next });
    }

    const footer = (
        <>
            {onDelete && (
                <ArcadeButton variant="danger" icon="delete" onClick={() => void onDelete()} disabled={saving}>
                    {COPY.actions.delete}
                </ArcadeButton>
            )}
            <ArcadeButton onClick={close} disabled={saving} style={{ marginLeft: "auto" }}>
                {COPY.actions.cancel}
            </ArcadeButton>
            <ArcadeButton variant="primary" onClick={() => void save()} disabled={saving || projects.state !== "ready"}>
                {create ? (saving ? COPY.actions.creating : COPY.actions.create) : saving ? COPY.actions.saving : COPY.actions.save}
            </ArcadeButton>
        </>
    );

    return (
        <ArcadeModal open onClose={close} closeDisabled={saving} title={create ? COPY.createTitle : COPY.title} headExtra={<span aria-hidden="true">{COPY.icon}</span>} footer={footer}>
            {submitError && (
                <p role="alert" className="arc-editor-alert">
                    {submitError}
                </p>
            )}
            <ArcadeForm onSubmit={(event) => event.preventDefault()}>
                {create && (
                    <ArcadeFormRow
                        label={<span id={ids.member}>{COPY.fields.member}</span>}
                        required
                        error={errors.member ? COPY.errors[errors.member] : undefined}
                        errorId={ids.memberErr}
                    >
                        <ArcadeChipGroup
                            labelledBy={ids.member}
                            options={create.members.map((value) => ({ value }))}
                            value={form.member}
                            onChange={(member) => {
                                if (member === form.member) return;
                                // 담당자가 바뀌면 프로젝트를 다시 고른다
                                setScope("mine");
                                set({ member, proj: "" });
                                setErrors((e) => ({ ...e, member: undefined }));
                            }}
                        />
                    </ArcadeFormRow>
                )}

                <ArcadeFormRow
                    label={COPY.fields.project.label}
                    htmlFor={ids.project}
                    required
                    help={COPY.fields.project.help}
                    error={errors.proj ? COPY.errors[errors.proj] : undefined}
                    errorId={ids.projectErr}
                >
                    <div className="arc-editor-stack">
                        <ArcadeChipGroup
                            label={COPY.fields.projectScope.label}
                            options={[
                                { value: "mine", label: COPY.fields.projectScope.mine },
                                { value: "all", label: COPY.fields.projectScope.all },
                            ]}
                            value={scope}
                            onChange={(v) => setScope(v as ProjectScope)}
                        />
                        {projects.state === "error" ? (
                            <div role="alert" className="arc-editor-inline-error">
                                {COPY.projectsError.text}
                                <ArcadeButton onClick={projects.retry}>{COPY.projectsError.retry}</ArcadeButton>
                            </div>
                        ) : (
                            <ArcadeCombobox
                                id={ids.project}
                                value={form.proj}
                                onChange={(proj) => {
                                    set({ proj });
                                    setErrors((e) => ({ ...e, proj: undefined }));
                                }}
                                options={choices}
                                filter={filterChoices}
                                placeholder={COPY.fields.project.placeholder}
                                emptyText={COPY.fields.project.empty}
                                invalid={Boolean(errors.proj)}
                                describedBy={errors.proj ? ids.projectErr : undefined}
                                disabled={projects.state === "loading"}
                            />
                        )}
                    </div>
                </ArcadeFormRow>

                <ArcadeFormRow
                    label={<span id={ids.type}>{COPY.fields.type}</span>}
                    required={Boolean(create)}
                    error={errors.type ? COPY.errors[errors.type] : undefined}
                    errorId={ids.typeErr}
                >
                    <ArcadeChipGroup
                        labelledBy={ids.type}
                        options={TYPE_OPTIONS}
                        value={form.type}
                        onChange={(type) => {
                            set({ type });
                            setErrors((e) => ({ ...e, type: undefined }));
                        }}
                        renderMark={(v) => <span aria-hidden="true" className="arc-editor-dot" data-type={taskTypeKey(v)} />}
                    />
                </ArcadeFormRow>

                {!create && (
                    <ArcadeFormRow label={<span id={ids.status}>{COPY.fields.status}</span>}>
                        <ArcadeChipGroup
                            labelledBy={ids.status}
                            options={STATUS_OPTIONS}
                            value={form.status}
                            onChange={(status) => set({ status })}
                            renderMark={(v) => <span aria-hidden="true" className="arc-editor-dot" data-status={taskStatusKey(v)} />}
                        />
                    </ArcadeFormRow>
                )}

                <ArcadeFormRow label={<span id={ids.prio}>{COPY.fields.priority}</span>}>
                    <ArcadeChipGroup labelledBy={ids.prio} options={PRIORITY_OPTIONS} value={form.priority} onChange={(priority) => set({ priority })} />
                </ArcadeFormRow>

                <ArcadeFormRow label={<span id={ids.items}>{COPY.fields.items.label}</span>} help={COPY.fields.items.help}>
                    <TaskItemsEditor items={form.items} labelledBy={ids.items} onChange={(items) => setForm((f) => applyItemsChange(f, items))} />
                </ArcadeFormRow>

                <ArcadeFormRow
                    label={<span id={ids.period}>{COPY.fields.period.label}</span>}
                    required
                    help={COPY.fields.period.help}
                    error={errors.period ? COPY.errors[errors.period] : undefined}
                    errorId={ids.periodErr}
                >
                    <div className="arc-editor-period" role="group" aria-labelledby={ids.period}>
                        <input
                            type="date"
                            className="arc-input"
                            aria-label={COPY.fields.period.start}
                            aria-invalid={Boolean(errors.period) || undefined}
                            aria-describedby={errors.period ? ids.periodErr : undefined}
                            value={form.start ?? ""}
                            max={form.end ?? undefined}
                            onChange={(event) => {
                                set({ start: event.target.value || null });
                                setErrors((e) => ({ ...e, period: undefined }));
                            }}
                        />
                        <span aria-hidden="true">~</span>
                        <input
                            type="date"
                            className="arc-input"
                            aria-label={COPY.fields.period.end}
                            aria-invalid={Boolean(errors.period) || undefined}
                            aria-describedby={errors.period ? ids.periodErr : undefined}
                            value={form.end ?? ""}
                            min={form.start ?? undefined}
                            onChange={(event) => {
                                set({ end: event.target.value || null });
                                setErrors((e) => ({ ...e, period: undefined }));
                            }}
                        />
                    </div>
                </ArcadeFormRow>

                <ArcadeFormRow
                    label={<span id={ids.flags}>{COPY.fields.flags}</span>}
                    error={calendarHint ? COPY.errors.calendarNeedsPeriod : undefined}
                    errorId={ids.calendarErr}
                >
                    <div className="arc-editor-stack" role="group" aria-labelledby={ids.flags}>
                        <ArcadeSwitch checked={form.isPlan} onChange={(isPlan) => set({ isPlan })} label={COPY.flags.plan.label} help={COPY.flags.plan.help} />
                        <ArcadeSwitch
                            checked={form.isStarred}
                            onChange={(isStarred) => set({ isStarred })}
                            label={
                                <>
                                    <span aria-hidden="true">{COPY.flags.starred.icon} </span>
                                    {COPY.flags.starred.label}
                                </>
                            }
                            help={COPY.flags.starred.help}
                        />
                        {/* 새 업무는 항상 팀 캘린더에 올린다 */}
                        {!create && <ArcadeSwitch checked={form.showOnTeamCalendar} onChange={toggleCalendar} label={COPY.flags.calendar.label} help={COPY.flags.calendar.help} />}
                    </div>
                </ArcadeFormRow>
            </ArcadeForm>
        </ArcadeModal>
    );
}
