"use client";

import { useId, useState, type KeyboardEvent } from "react";
import {
    ArcadeAlertDialog,
    ArcadeButton,
    ArcadeConfirm,
    ArcadeForm,
    ArcadeFormRow,
    ArcadeModal,
    ArcadeMoreMenu,
    ArcadeToast,
    ArcadeWindow,
} from "@/components/arcade";

const KINDS = ["PHP", "JSP", "기타"];

/** 공통 부품 견본 (/dev/arcade) — 시안 컴포넌트 ⑤ 와 나란히 놓고 비교하는 용도. 저장은 하지 않는다 */
export default function ArcadeShowcase() {
    const [modal, setModal] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const [alert, setAlert] = useState(false);
    const [toast, setToast] = useState<string | null>(null);
    const [kind, setKind] = useState("PHP");
    const [name, setName] = useState("");
    const [tried, setTried] = useState(false);
    const nameId = useId();
    const nameErrId = useId();
    const memoId = useId();
    const nameMissing = tried && !name.trim();

    function closeModal() {
        setModal(false);
        setTried(false);
    }

    // 라디오 그룹 — 방향키로 포커스와 선택을 함께 옮기고, Tab 은 선택된 칩에만 멈춘다
    function onKindKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = (index + step + KINDS.length) % KINDS.length;
        setKind(KINDS[next]);
        (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
    }

    return (
        <div className="arc-root" style={{ minHeight: "100vh", background: "var(--color-arc-screen)", padding: "28px 28px 120px" }}>
            <div style={{ maxWidth: 1100, margin: "0 auto", display: "flex", flexDirection: "column", gap: 28 }}>
                <h1 style={{ margin: 0, fontWeight: 400, fontSize: 30, color: "var(--color-arc-paper)" }}>
                    C:\개편&gt; 공통 부품 견본<span className="arc-blink" aria-hidden="true" style={{ color: "var(--color-arc-yellow)" }}>_</span>
                </h1>

                <ArcadeWindow title="버튼 · 칩" cursor>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 16, padding: "20px 28px" }}>
                        <ArcadeButton>보조</ArcadeButton>
                        <ArcadeButton variant="primary">저장하기</ArcadeButton>
                        <ArcadeButton variant="danger" icon="delete">
                            삭제
                        </ArcadeButton>
                        <ArcadeButton icon="write">수정</ArcadeButton>
                        <ArcadeButton disabled>못 누름</ArcadeButton>
                    </div>
                    <div role="radiogroup" aria-label="언어" style={{ display: "flex", gap: 8, padding: "0 28px 22px" }}>
                        {KINDS.map((k, i) => (
                            <button
                                key={k}
                                type="button"
                                role="radio"
                                aria-checked={kind === k}
                                tabIndex={kind === k ? 0 : -1}
                                className="arc-chip"
                                onClick={() => setKind(k)}
                                onKeyDown={(e) => onKindKeyDown(e, i)}
                            >
                                {k}
                            </button>
                        ))}
                    </div>
                </ArcadeWindow>

                <ArcadeWindow
                    title="창 · 더보기 메뉴"
                    actions={
                        <ArcadeMoreMenu
                            label="기관 홈페이지"
                            items={[
                                { icon: "write", label: "수정", onSelect: () => setModal(true) },
                                { icon: "archive", label: "보관", onSelect: () => setToast("기관 홈페이지를 보관했어요") },
                                { icon: "delete", label: "삭제", onSelect: () => setConfirm(true), danger: true },
                            ]}
                        />
                    }
                >
                    <div style={{ padding: "20px 28px" }}>
                        <p className="arc-box" style={{ margin: 0, padding: "12px 16px" }}>
                            흰 견본 상자 — 창 안에서 내용을 또렷하게 묶을 때 씁니다.
                        </p>
                    </div>
                </ArcadeWindow>

                <ArcadeWindow title="모달 · 알림 열기">
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 16, padding: "20px 28px" }}>
                        <ArcadeButton icon="write" onClick={() => setModal(true)}>
                            수정 창
                        </ArcadeButton>
                        <ArcadeButton variant="danger" icon="delete" onClick={() => setConfirm(true)}>
                            삭제 확인
                        </ArcadeButton>
                        <ArcadeButton onClick={() => setAlert(true)}>중요 알림</ArcadeButton>
                        <ArcadeButton onClick={() => setToast("업무를 저장했어요")}>토스트</ArcadeButton>
                    </div>
                </ArcadeWindow>
            </div>

            <ArcadeModal
                open={modal}
                onClose={closeModal}
                title="계정 정보 수정"
                footer={
                    <>
                        <ArcadeButton onClick={closeModal} style={{ marginLeft: "auto" }}>
                            취소
                        </ArcadeButton>
                        <ArcadeButton
                            variant="primary"
                            onClick={() => {
                                setTried(true);
                                if (!name.trim()) return;
                                setModal(false);
                                setTried(false);
                                setToast("계정 정보를 저장했어요");
                            }}
                        >
                            저장하기
                        </ArcadeButton>
                    </>
                }
            >
                <ArcadeForm onSubmit={(e) => e.preventDefault()}>
                    <ArcadeFormRow label="계정 이름" htmlFor={nameId} required help="목록에 보이는 이름" error={nameMissing ? "계정 이름을 적어 주세요" : null} errorId={nameErrId}>
                        <input
                            id={nameId}
                            className="arc-input"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            aria-invalid={nameMissing}
                            aria-describedby={nameMissing ? nameErrId : undefined}
                        />
                    </ArcadeFormRow>
                    <ArcadeFormRow label="메모" htmlFor={memoId} help="짧게">
                        <textarea id={memoId} className="arc-input" />
                    </ArcadeFormRow>
                </ArcadeForm>
            </ArcadeModal>

            <ArcadeConfirm
                open={confirm}
                title="삭제 확인"
                body={
                    <>
                        「기관 홈페이지」를 지울까요?
                        <br />
                        지우면 되돌릴 수 없습니다.
                    </>
                }
                onCancel={() => setConfirm(false)}
                onConfirm={() => {
                    setConfirm(false);
                    setToast("기관 홈페이지를 지웠어요");
                }}
            />

            <ArcadeAlertDialog
                open={alert}
                onClose={() => setAlert(false)}
                kind="접근성 미션 · 새 알림"
                tag="D-12"
                status="신청필요"
                question="접근성 인증 신청, 진행하셨나요?"
                rows={[
                    { label: "미션", value: "기관 홈페이지 · 만료 2027-01-03" },
                    { label: "할 일", value: "신청을 마쳤다면 상태를 「신청완료」로 바꿔 주세요." },
                ]}
                secondary={{ label: "7일 뒤 다시 알림", onClick: () => setAlert(false) }}
                primary={{ label: "신청 상태 확인하기", onClick: () => setAlert(false) }}
            />

            <ArcadeToast message={toast} onClose={() => setToast(null)} />
        </div>
    );
}
