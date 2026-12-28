"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

/**
 * 검색해서 고르는 입력 (콤보박스) — 글자를 치면 아래에 맞는 항목 목록, 위·아래 화살표로 옮기고 Enter 로 고른다. Esc 는 닫기.
 * 고른 값은 value/onChange, 걸러 내기는 호출한 쪽이 filter 로 넘긴다 (예: taskForm.filterChoices).
 * WAI-ARIA combobox(목록 펼침) 패턴 — aria-activedescendant 로 현재 항목을 알린다.
 */
export function ArcadeCombobox({
    id,
    value,
    onChange,
    options,
    filter,
    placeholder,
    emptyText,
    invalid = false,
    describedBy,
    disabled = false,
}: {
    id?: string;
    value: string;
    onChange: (value: string) => void;
    options: readonly string[];
    filter: (options: readonly string[], query: string) => string[];
    placeholder?: string;
    emptyText: string;
    invalid?: boolean;
    describedBy?: string;
    disabled?: boolean;
}) {
    const autoId = useId();
    const inputId = id ?? autoId;
    const listId = `${inputId}-list`;
    const [query, setQuery] = useState(value);
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const wrapRef = useRef<HTMLDivElement>(null);

    // 밖에서 값이 바뀌면(초기화·범위 전환) 입력 글자도 맞춘다 — 렌더 중 상태 조정
    const [prevValue, setPrevValue] = useState(value);
    if (prevValue !== value) {
        setPrevValue(value);
        setQuery(value);
    }

    const matches = filter(options, query === value ? "" : query);

    useEffect(() => {
        if (!open) return;
        function onPointer(event: PointerEvent) {
            if (!wrapRef.current?.contains(event.target as Node)) {
                setOpen(false);
                setQuery(value);
            }
        }
        document.addEventListener("pointerdown", onPointer);
        return () => document.removeEventListener("pointerdown", onPointer);
    }, [open, value]);

    function choose(option: string) {
        onChange(option);
        setQuery(option);
        setOpen(false);
    }

    function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) {
                setOpen(true);
                setActive(0);
                return;
            }
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((a) => (matches.length ? (a + step + matches.length) % matches.length : 0));
        } else if (event.key === "Enter" && open) {
            event.preventDefault();
            if (matches[active]) choose(matches[active]);
        } else if (event.key === "Escape" && open) {
            event.preventDefault();
            setOpen(false);
            setQuery(value);
        }
    }

    const activeId = open && matches[active] ? `${listId}-${active}` : undefined;

    return (
        <div className="arc-combo" ref={wrapRef}>
            <input
                id={inputId}
                className="arc-input"
                role="combobox"
                aria-expanded={open}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={activeId}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                autoComplete="off"
                placeholder={placeholder}
                value={query}
                disabled={disabled}
                onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                    setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                // Tab 등으로 나가면 닫고, 고르지 않은 검색어는 선택값으로 되돌린다
                onBlur={() => {
                    setOpen(false);
                    setQuery(value);
                }}
                onKeyDown={onKeyDown}
            />
            {open && (
                <ul id={listId} role="listbox" className="arc-combo-list" onMouseDown={(event) => event.preventDefault()}>
                    {matches.length === 0 ? (
                        <li className="arc-combo-empty" role="presentation">
                            {emptyText}
                        </li>
                    ) : (
                        matches.map((option, i) => (
                            <li
                                key={option}
                                id={`${listId}-${i}`}
                                role="option"
                                aria-selected={option === value}
                                data-active={i === active || undefined}
                                className="arc-combo-option"
                                // 입력칸 포커스를 잃지 않게 누르는 순간을 막는다
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => choose(option)}
                            >
                                {option}
                            </li>
                        ))
                    )}
                </ul>
            )}
        </div>
    );
}
