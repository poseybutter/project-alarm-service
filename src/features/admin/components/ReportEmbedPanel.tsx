"use client";

import { FileText } from "lucide-react";
import { useAdmin } from "@/features/admin/components/AdminShell";
import EmbedLinkSection from "@/features/report/components/EmbedLinkSection";

/**
 * 주간 리포트 노션 임베드 주별 링크 (docs/adr/리포트-노션-임베드.md, db/V94)
 * 관리자 화면에서는 이번 주 링크를 다룬다. 다른 주는 리포트 화면에서 그 주로 넘긴 뒤 「임베드」에서 발급한다.
 * 원문 토큰은 발급 응답에서만 받으므로 주소는 발급 직후에만 보여 준다.
 */
export function ReportEmbedPanel() {
  const { selectedTeamId } = useAdmin();
  return (
    <article className="rounded-md border border-stone-200 bg-white p-4">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded border border-stone-200 bg-stone-50 text-stone-600">
          <FileText size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-extrabold">주간 리포트 노션 임베드</h3>
          <p className="mt-0.5 text-[11px] text-stone-500">
            주마다 그 주에 고정된 링크를 발급해 주간회의 노션 페이지에 넣어요. 다른 주는 리포트 화면에서 그 주로 넘긴 뒤 「임베드」에서 발급해요.
          </p>
        </div>
      </div>
      {selectedTeamId ? (
        <>
          <EmbedLinkSection key={selectedTeamId} teamId={selectedTeamId} offset={0} />
          <p className="mt-3 text-[11px] leading-relaxed text-stone-500">
            주소를 아는 사람은 누구나 그 주 업무 카드를 볼 수 있어요. 노션 페이지 공유 범위를 확인하고, 유출이 의심되면 바로 다시 발급하거나
            폐기하세요. 노션 안(iframe)에서만 열리고, 주소를 브라우저에 직접 열면 보이지 않아요.
          </p>
        </>
      ) : (
        <p className="text-xs text-stone-500">위에서 팀을 선택하면 임베드 주소를 관리할 수 있어요.</p>
      )}
    </article>
  );
}
