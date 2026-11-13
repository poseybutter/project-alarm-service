import { ORG_GRADE_LABELS, type OrgGrade } from "@/features/admin/types";

/** 조직 단위 등급 배지 (보기 전용) — 지정·해제는 SQL 로만 (db/V29·V89) */
export function OrgGradeBadge({ grade }: { grade: OrgGrade | null }) {
  if (!grade) return null;
  return (
    <span
      className={`ml-1.5 rounded px-1 py-0.5 align-middle text-[10px] font-bold ${
        grade === "app_master" ? "bg-violet-100 text-violet-700" : "bg-amber-100 text-amber-800"
      }`}
      title="보기 전용 — 지정·해제는 DB 에서만 합니다"
    >
      {ORG_GRADE_LABELS[grade]}
    </span>
  );
}
