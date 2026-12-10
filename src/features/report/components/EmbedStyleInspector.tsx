"use client";

import { useRef, useState } from "react";
import {
    EMOJI_PALETTE,
    EXTRA_LINES_MAX,
    EXTRA_LINE_MAX_LENGTH,
    PROJECT_BADGE_LABEL,
    isSingleEmoji,
    toggleBoldSelection,
    type EmbedStyles,
    type ExtraLine,
    type LineStyle,
    type ProjectBadge,
    type ProjectStyle,
    type SectionStyle,
} from "@/features/report/embedStyles";
import type { StyleTarget } from "./EmbedReportView";

const KIND_LABEL: Record<StyleTarget["kind"], string> = { project: "프로젝트", line: "업무 줄", section: "칸" };

/** 고른 항목의 꾸밈 — 프로젝트(배지·굵게·이모지·토글·줄 추가) · 줄(굵게·숨기기·이모지) · 칸(토글) */
export default function EmbedStyleInspector({
    target,
    styles,
    onChange,
    onClose,
}: {
    target: StyleTarget;
    styles: EmbedStyles;
    onChange: (next: ProjectStyle | LineStyle | SectionStyle) => void;
    onClose: () => void;
}) {
    const current =
        target.kind === "project"
            ? (styles.projects?.[target.key] ?? {})
            : target.kind === "line"
              ? (styles.lines?.[target.key] ?? {})
              : (styles.sections?.[target.key] ?? {});

    return (
        <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-xs font-semibold text-blue-600">{KIND_LABEL[target.kind]}</p>
                    <p className="truncate text-[15px] font-bold text-gray-900">{target.label}</p>
                </div>
                <button type="button" onClick={onClose} className="shrink-0 rounded-lg px-2 py-1 text-sm text-gray-500 hover:bg-gray-100">
                    선택 해제
                </button>
            </div>

            {target.kind === "project" && (
                <Row label="배지">
                    <Segmented
                        value={(current as ProjectStyle).badge ?? ""}
                        options={[
                            { value: "", label: "없음" },
                            ...(Object.keys(PROJECT_BADGE_LABEL) as ProjectBadge[]).map((b) => ({ value: b, label: PROJECT_BADGE_LABEL[b] })),
                        ]}
                        onChange={(v) => onChange({ ...current, badge: (v || undefined) as ProjectBadge | undefined })}
                    />
                </Row>
            )}

            {target.kind === "project" && (
                <Row label="굵게">
                    <Switch checked={Boolean((current as ProjectStyle).bold)} onChange={(on) => onChange({ ...current, bold: on || undefined })} />
                </Row>
            )}

            {target.kind === "line" && (
                <>
                    <Row label="글자">
                        <div className="space-y-1">
                            <BoldableInput
                                value={(current as LineStyle).text ?? target.label}
                                ariaLabel="노션에 보일 글자"
                                onChange={(text) => onChange({ ...current, text: text.trim() && text !== target.label ? text : undefined })}
                            />
                            {(current as LineStyle).text !== undefined && (
                                <button
                                    type="button"
                                    onClick={() => onChange({ ...current, text: undefined })}
                                    className="text-xs font-semibold text-gray-500 underline-offset-2 hover:underline"
                                >
                                    업무 원본 글자로 되돌리기
                                </button>
                            )}
                        </div>
                    </Row>
                    <Row label="굵게">
                        <Switch checked={Boolean((current as LineStyle).bold)} onChange={(on) => onChange({ ...current, bold: on || undefined })} />
                    </Row>
                    <Row label="숨기기">
                        <Switch
                            checked={Boolean((current as LineStyle).hidden)}
                            onChange={(on) => onChange({ ...current, hidden: on || undefined })}
                        />
                    </Row>
                </>
            )}

            {target.kind !== "section" && (
                <Row label="이모지">
                    <EmojiPicker
                        value={(current as ProjectStyle | LineStyle).emoji ?? ""}
                        onChange={(emoji) => onChange({ ...current, emoji: emoji || undefined })}
                    />
                </Row>
            )}

            {target.kind !== "line" && (
                <Row label="토글">
                    <Switch
                        checked={Boolean((current as ProjectStyle | SectionStyle).toggle)}
                        onChange={(on) => onChange({ ...current, toggle: on || undefined })}
                    />
                </Row>
            )}

            {target.kind === "project" && (
                <ExtraLinesEditor
                    lines={(current as ProjectStyle).extra ?? []}
                    onChange={(extra) => onChange({ ...current, extra: extra.length ? extra : undefined })}
                />
            )}
        </div>
    );
}

/** 직접 넣는 줄 — 보고용으로 팀장이 불릿을 더하거나 뺀다 (업무 원본은 그대로) */
function ExtraLinesEditor({ lines, onChange }: { lines: ExtraLine[]; onChange: (lines: ExtraLine[]) => void }) {
    const [draft, setDraft] = useState("");
    const full = lines.length >= EXTRA_LINES_MAX;

    function add() {
        const text = draft.trim();
        if (!text || full) return;
        onChange([...lines, { text: text.slice(0, EXTRA_LINE_MAX_LENGTH) }]);
        setDraft("");
    }

    function update(index: number, next: ExtraLine) {
        onChange(lines.map((l, i) => (i === index ? next : l)));
    }

    return (
        <div className="space-y-2 border-t border-blue-100 pt-3">
            <p className="text-sm font-semibold text-gray-600">
                줄 추가 <span className="font-normal text-gray-400">· 노션에만 보여요 ({lines.length}/{EXTRA_LINES_MAX})</span>
            </p>
            {lines.length > 0 && (
                <ul className="space-y-1.5">
                    {lines.map((line, i) => (
                        <li key={i} className="flex items-center gap-1.5">
                            <span className="h-1 w-1 shrink-0 rounded-full bg-gray-400" aria-hidden />
                            <div className="min-w-0 flex-1">
                                <BoldableInput
                                    value={line.text}
                                    ariaLabel={`추가 줄 ${i + 1}`}
                                    lineBold={Boolean(line.bold)}
                                    onToggleLineBold={() => update(i, line.bold ? { text: line.text } : { ...line, bold: true })}
                                    onChange={(text) => update(i, { ...line, text })}
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => onChange(lines.filter((_, j) => j !== i))}
                                aria-label={`추가 줄 ${i + 1} 삭제`}
                                className="h-9 shrink-0 rounded-lg px-2.5 text-sm text-red-600 hover:bg-red-50"
                            >
                                삭제
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <div className="flex items-center gap-1.5">
                <input
                    value={draft}
                    maxLength={EXTRA_LINE_MAX_LENGTH}
                    disabled={full}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) add(); }}
                    placeholder={full ? "더 넣을 수 없어요" : "보고용으로 넣을 내용 (Enter 로 추가)"}
                    aria-label="새 줄"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2.5 text-sm disabled:bg-gray-50"
                />
                <button
                    type="button"
                    onClick={add}
                    disabled={!draft.trim() || full}
                    className="h-9 shrink-0 rounded-lg bg-gray-900 px-3 text-sm font-semibold text-white disabled:opacity-40"
                >
                    추가
                </button>
            </div>
            <p className="text-xs text-gray-400">단어를 드래그해 고른 뒤 B 를 누르면 그 단어만 굵게 돼요. 고르지 않고 누르면 줄 전체가 굵게 돼요.</p>
        </div>
    );
}

/**
 * B 버튼이 붙은 한 줄 입력 — 고른 글자가 있으면 그 부분만 `**굵게**`, 없으면 줄 전체 굵게(onToggleLineBold).
 * 줄 전체 굵게를 받지 않는 입력(업무 줄 글자)은 고른 글자만 굵게 한다.
 */
function BoldableInput({
    value,
    ariaLabel,
    onChange,
    lineBold,
    onToggleLineBold,
}: {
    value: string;
    ariaLabel: string;
    onChange: (value: string) => void;
    lineBold?: boolean;
    onToggleLineBold?: () => void;
}) {
    const ref = useRef<HTMLInputElement>(null);

    function bold() {
        const input = ref.current;
        if (!input) return;
        const next = toggleBoldSelection(value, input.selectionStart ?? 0, input.selectionEnd ?? 0);
        if (!next) {
            onToggleLineBold?.();
            return;
        }
        if (next.value.length > EXTRA_LINE_MAX_LENGTH) return;
        onChange(next.value);
        // 굵게 뒤에도 같은 글자를 고른 채로 둔다
        requestAnimationFrame(() => {
            input.focus();
            input.setSelectionRange(next.start, next.end);
        });
    }

    return (
        <div className="flex items-center gap-1.5">
            <input
                ref={ref}
                value={value}
                maxLength={EXTRA_LINE_MAX_LENGTH}
                onChange={(e) => onChange(e.target.value)}
                aria-label={ariaLabel}
                className={`h-9 min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2.5 text-sm ${lineBold ? "font-semibold" : ""}`}
            />
            <button
                type="button"
                // 누르는 순간 입력칸 선택이 풀리지 않게
                onMouseDown={(e) => e.preventDefault()}
                onClick={bold}
                aria-pressed={lineBold}
                title="고른 글자 굵게"
                aria-label="굵게"
                className={`h-9 w-9 shrink-0 rounded-lg text-sm font-bold ${lineBold ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
            >
                B
            </button>
        </div>
    );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="w-24 shrink-0 text-sm font-semibold text-gray-600">{label}</span>
            <div className="min-w-0 flex-1">{children}</div>
        </div>
    );
}

function Segmented({
    value,
    options,
    onChange,
}: {
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
}) {
    return (
        <div className="inline-flex rounded-xl bg-gray-100 p-1">
            {options.map((o) => (
                <button
                    key={o.value || "none"}
                    type="button"
                    aria-pressed={value === o.value}
                    onClick={() => onChange(o.value)}
                    className={`h-8 rounded-lg px-3.5 text-sm font-semibold transition-all ${
                        value === o.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"
                    }`}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

function Switch({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={() => onChange(!checked)}
            className={`relative h-7 w-12 rounded-full transition-colors ${checked ? "bg-blue-600" : "bg-gray-300"}`}
        >
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? "left-[1.375rem]" : "left-0.5"}`} />
        </button>
    );
}

function EmojiPicker({ value, onChange }: { value: string; onChange: (emoji: string) => void }) {
    const [custom, setCustom] = useState("");
    const [error, setError] = useState("");
    const isPaletteValue = (EMOJI_PALETTE as readonly string[]).includes(value);

    function applyCustom() {
        const trimmed = custom.trim();
        if (!isSingleEmoji(trimmed)) return setError("이모지 한 글자만 넣을 수 있어요");
        setError("");
        setCustom("");
        onChange(trimmed);
    }

    return (
        <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
                <button
                    type="button"
                    aria-pressed={!value}
                    onClick={() => onChange("")}
                    className={`h-9 rounded-lg px-2.5 text-sm font-medium ${!value ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
                >
                    없음
                </button>
                {EMOJI_PALETTE.map((e) => (
                    <button
                        key={e}
                        type="button"
                        aria-pressed={value === e}
                        aria-label={`이모지 ${e}`}
                        onClick={() => onChange(e)}
                        className={`h-9 w-9 rounded-lg text-lg ${value === e ? "bg-blue-100 ring-2 ring-blue-500" : "bg-gray-100 hover:bg-gray-200"}`}
                    >
                        {e}
                    </button>
                ))}
                {value && !isPaletteValue && (
                    <span className="grid h-9 w-9 place-items-center rounded-lg bg-blue-100 text-lg ring-2 ring-blue-500" title="직접 넣은 이모지">
                        {value}
                    </span>
                )}
            </div>
            <div className="flex items-center gap-1.5">
                <input
                    value={custom}
                    onChange={(e) => { setCustom(e.target.value); setError(""); }}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) applyCustom(); }}
                    placeholder="직접 넣기 (1개)"
                    aria-label="이모지 직접 넣기"
                    className="h-9 w-36 rounded-lg border border-gray-200 px-2.5 text-sm"
                />
                <button type="button" onClick={applyCustom} disabled={!custom.trim()} className="h-9 rounded-lg bg-gray-100 px-3 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-40">
                    적용
                </button>
                {error && <span className="text-xs text-red-600">{error}</span>}
            </div>
        </div>
    );
}
