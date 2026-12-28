import { ArcadeButton, ArcadeChipGroup, ArcadeCombobox, ArcadePanel, ArcadeSelect } from "@/components/arcade";
import { TASK_PRIORITY_OPTIONS } from "@/shared/constants";
import { TASKS_COPY } from "../../content/tasksCopy";
import { filterChoices } from "../../model/taskForm";
import { EMPTY_FILTERS, type TaskBoardFilters, type TaskBoardView } from "../../model/taskBoard";

const COPY = TASKS_COPY.filters;

/** 제목·건수·새 업무 + 담당자·프로젝트·우선순위 필터 + 보기 전환. 적용 중인 필터는 칩으로 보이고 하나씩 지운다 */
export function TaskFilterPanel({
    total,
    canWrite,
    onAdd,
    members,
    projects,
    filters,
    onFilters,
    view,
    onView,
}: {
    total: number;
    canWrite: boolean;
    onAdd: () => void;
    members: readonly { name: string; count: number }[];
    projects: readonly string[];
    filters: TaskBoardFilters;
    onFilters: (filters: TaskBoardFilters) => void;
    view: TaskBoardView;
    onView: (view: TaskBoardView) => void;
}) {
    const set = (patch: Partial<TaskBoardFilters>) => onFilters({ ...filters, ...patch });
    const applied = [
        { key: "member" as const, label: COPY.member, value: filters.member },
        { key: "project" as const, label: COPY.project, value: filters.project },
        { key: "priority" as const, label: COPY.priority, value: filters.priority },
    ].filter((f) => f.value);

    return (
        <ArcadePanel
            title={TASKS_COPY.panel.title}
            icon={TASKS_COPY.panel.icon}
            meta={TASKS_COPY.panel.count(total)}
            actions={
                canWrite && (
                    <ArcadeButton variant="primary" onClick={onAdd}>
                        {TASKS_COPY.panel.add}
                    </ArcadeButton>
                )
            }
        >
            <div className="arc-tasks-filters">
                <label>
                    <span>{COPY.member}</span>
                    <ArcadeSelect
                        value={filters.member}
                        options={[{ value: "", label: COPY.allMembers }, ...members.map((m) => ({ value: m.name, label: COPY.memberOption(m.name, m.count) }))]}
                        onChange={(event) => set({ member: event.target.value })}
                    />
                </label>
                <label>
                    <span>{COPY.project}</span>
                    <ArcadeCombobox
                        value={filters.project}
                        onChange={(project) => set({ project })}
                        options={projects}
                        filter={filterChoices}
                        placeholder={COPY.allProjects}
                        emptyText={COPY.noProject}
                    />
                </label>
                <label>
                    <span>{COPY.priority}</span>
                    <ArcadeSelect
                        value={filters.priority}
                        options={[{ value: "", label: COPY.allPriorities }, ...TASK_PRIORITY_OPTIONS.map((value) => ({ value }))]}
                        onChange={(event) => set({ priority: event.target.value })}
                    />
                </label>
                <div>
                    <span aria-hidden="true">{COPY.view}</span>
                    <ArcadeChipGroup
                        label={COPY.view}
                        options={[
                            { value: "simple", label: COPY.simple },
                            { value: "detail", label: COPY.detail },
                        ]}
                        value={view}
                        onChange={(next) => onView(next as TaskBoardView)}
                    />
                </div>
            </div>
            {applied.length > 0 && (
                <div className="arc-tasks-applied">
                    <span>{COPY.applied}</span>
                    {applied.map((f) => (
                        <button key={f.key} type="button" className="arc-chip" aria-label={COPY.remove(f.label)} onClick={() => set({ [f.key]: "" })}>
                            {f.label}: {f.value} <span aria-hidden="true">×</span>
                        </button>
                    ))}
                    <button type="button" className="arc-tasks-reset" onClick={() => onFilters(EMPTY_FILTERS)}>
                        {COPY.reset}
                    </button>
                </div>
            )}
        </ArcadePanel>
    );
}
