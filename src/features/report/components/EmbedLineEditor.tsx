"use client";

import { useEffect, useRef } from "react";
// @tiptap/core·extension-document 은 직접 의존성이 아니라 @tiptap/react 가 다시 내보내는 것을 쓴다
import { EditorContent, Extension, Mark, Node, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import { normalizeRuns, type RunFlag, type TextRun } from "@/features/report/embedStyles";

/**
 * 임베드 편집기 한 줄 — 미리보기 자리에서 바로 고친다 (노션·워드처럼).
 * 드래그하면 위에 B·I·U·S·숨김 툴바, 단축키 Ctrl/⌘+B·I·U, Ctrl/⌘+Shift+S(취소선)·Shift+H(숨김).
 * Enter 는 아래에 새 줄, 빈 줄에서 Backspace 는 줄 지우기, Esc·바깥 클릭은 편집 끝.
 * 저장 형식은 글자 조각(TextRun) — HTML 은 저장하지 않는다.
 */

/** 고른 글자를 노션에서 뺀다 — 편집기에는 흐린 점선으로 남는다 */
const HiddenMark = Mark.create({
    name: "embedHidden",
    parseHTML: () => [{ tag: "span[data-embed-hidden]" }],
    renderHTML: () => ["span", { "data-embed-hidden": "", class: "embed-hidden" }, 0],
    addKeyboardShortcuts() {
        return { "Mod-Shift-h": () => this.editor.commands.toggleMark(this.name) };
    },
});

/** 한 줄만 — 문단 하나 */
const SingleLineDocument = Node.create({ name: "doc", topNode: true, content: "paragraph" });

const MARK_OF: Record<RunFlag, string> = { b: "bold", i: "italic", u: "underline", s: "strike", h: "embedHidden" };

export function runsToDoc(runs: TextRun[]): JSONContent {
    const content = runs
        .filter((r) => r.t)
        .map((r) => ({
            type: "text",
            text: r.t,
            marks: (Object.keys(MARK_OF) as RunFlag[]).filter((f) => r[f]).map((f) => ({ type: MARK_OF[f] })),
        }));
    return { type: "doc", content: [{ type: "paragraph", ...(content.length ? { content } : {}) }] };
}

export function docToRuns(doc: JSONContent): TextRun[] {
    const nodes = doc.content?.[0]?.content ?? [];
    return normalizeRuns(
        nodes
            .filter((n) => n.type === "text" && n.text)
            .map((n) => {
                const marks = new Set((n.marks ?? []).map((m) => m.type));
                const run: TextRun = { t: n.text ?? "" };
                for (const f of Object.keys(MARK_OF) as RunFlag[]) if (marks.has(MARK_OF[f])) run[f] = true;
                return run;
            }),
    );
}

export default function EmbedLineEditor({
    initialRuns,
    ariaLabel,
    onCommit,
    onEnter,
    onDeleteEmpty,
}: {
    initialRuns: TextRun[];
    ariaLabel: string;
    /** 편집을 끝낼 때 (Esc·바깥 클릭) */
    onCommit: (runs: TextRun[]) => void;
    /** Enter — 지금 줄을 저장하고 아래에 새 줄 */
    onEnter: (runs: TextRun[]) => void;
    /** 빈 줄에서 Backspace (추가 줄만) */
    onDeleteEmpty?: () => void;
}) {
    // 최신 콜백 — 에디터는 한 번만 만든다
    const handlers = useRef({ onCommit, onEnter, onDeleteEmpty });
    useEffect(() => {
        handlers.current = { onCommit, onEnter, onDeleteEmpty };
    });
    const finished = useRef(false);

    const editor = useEditor({
        immediatelyRender: false,
        autofocus: "end",
        extensions: [
            StarterKit.configure({
                document: false,
                heading: false,
                blockquote: false,
                bulletList: false,
                orderedList: false,
                listItem: false,
                listKeymap: false,
                code: false,
                codeBlock: false,
                horizontalRule: false,
                hardBreak: false,
                link: false,
                dropcursor: false,
                gapcursor: false,
                trailingNode: false,
            }),
            SingleLineDocument,
            HiddenMark,
            Extension.create({
                name: "embedLineKeys",
                addKeyboardShortcuts() {
                    return {
                        Enter: () => {
                            finish(this.editor, "enter");
                            return true;
                        },
                        Escape: () => {
                            finish(this.editor, "commit");
                            return true;
                        },
                        Backspace: () => {
                            if (!this.editor.isEmpty || !handlers.current.onDeleteEmpty) return false;
                            finished.current = true;
                            handlers.current.onDeleteEmpty();
                            return true;
                        },
                    };
                },
            }),
        ],
        content: runsToDoc(initialRuns),
        editorProps: {
            attributes: {
                "aria-label": ariaLabel,
                class: "embed-line-editor min-w-0 rounded-md bg-blue-50/60 px-1 outline-none ring-2 ring-blue-300",
            },
        },
        onBlur: ({ editor: ed, event }) => {
            // 툴바 버튼을 누르는 중이면 편집을 끝내지 않는다
            const next = (event as FocusEvent).relatedTarget as HTMLElement | null;
            if (next?.closest("[data-embed-toolbar]")) return;
            finish(ed, "commit");
        },
    });

    function finish(ed: Editor, kind: "commit" | "enter") {
        if (finished.current) return;
        finished.current = true;
        const runs = docToRuns(ed.getJSON());
        if (kind === "enter") handlers.current.onEnter(runs);
        else handlers.current.onCommit(runs);
    }

    if (!editor) return null;
    return (
        <>
            <BubbleMenu editor={editor} options={{ placement: "top", offset: 8 }}>
                <Toolbar editor={editor} />
            </BubbleMenu>
            <EditorContent editor={editor} />
        </>
    );
}

const TOOLS: { mark: string; label: string; title: string; className: string }[] = [
    { mark: "bold", label: "B", title: "굵게 (Ctrl/⌘+B)", className: "font-bold" },
    { mark: "italic", label: "I", title: "기울임 (Ctrl/⌘+I)", className: "italic font-serif" },
    { mark: "underline", label: "U", title: "밑줄 (Ctrl/⌘+U)", className: "underline" },
    { mark: "strike", label: "S", title: "취소선 (Ctrl/⌘+Shift+S)", className: "line-through" },
];

/** 드래그 툴바 — 고른 글자에만 적용 */
function Toolbar({ editor }: { editor: Editor }) {
    const hiddenOn = editor.isActive("embedHidden");
    return (
        <div
            data-embed-toolbar=""
            role="toolbar"
            aria-label="글자 서식"
            className="flex items-center gap-0.5 rounded-xl bg-gray-900 p-1 text-white shadow-xl"
            // 누르는 순간 선택이 풀리지 않게
            onMouseDown={(e) => e.preventDefault()}
        >
            {TOOLS.map((tool) => {
                const on = editor.isActive(tool.mark);
                return (
                    <button
                        key={tool.mark}
                        type="button"
                        title={tool.title}
                        aria-label={tool.title}
                        aria-pressed={on}
                        onClick={() => editor.chain().focus().toggleMark(tool.mark).run()}
                        className={`grid h-8 w-8 place-items-center rounded-lg text-[15px] ${tool.className} ${on ? "bg-white text-gray-900" : "hover:bg-white/15"}`}
                    >
                        {tool.label}
                    </button>
                );
            })}
            <span className="mx-1 h-5 w-px bg-white/20" aria-hidden />
            <button
                type="button"
                title="노션에서 숨김 (Ctrl/⌘+Shift+H)"
                aria-label="노션에서 숨김 (Ctrl/⌘+Shift+H)"
                aria-pressed={hiddenOn}
                onClick={() => editor.chain().focus().toggleMark("embedHidden").run()}
                className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold ${hiddenOn ? "bg-white text-gray-900" : "hover:bg-white/15"}`}
            >
                <i className={hiddenOn ? "ri-eye-off-line" : "ri-eye-line"} aria-hidden />
                숨김
            </button>
        </div>
    );
}
