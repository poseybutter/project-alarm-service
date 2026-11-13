"use client";

import { createContext, useContext, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Blocks,
  Cable,
  ChevronDown,
  ClipboardList,
  FileClock,
  LayoutDashboard,
  Menu,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import type {
  AdminBootstrap,
  AdminIdentity,
  AdminPermission,
  AdminScope,
} from "@/features/admin/types";
import { ORG_GRADE_LABELS } from "@/features/admin/types";
import { AdminModal } from "@/features/admin/components/AdminUi";

type AdminContextValue = AdminBootstrap & {
  selectedTeamId: string | null;
  selectedScope: AdminScope;
};

const AdminContext = createContext<AdminContextValue | null>(null);

const NAVIGATION = [
  {
    label: "운영",
    items: [
      {
        href: "/admin",
        label: "대시보드",
        title: "관리자 대시보드",
        icon: LayoutDashboard,
        permission: "admin.read",
      },
      {
        href: "/admin/requests",
        label: "접근 요청",
        icon: ClipboardList,
        permission: "requests.review",
      },
      {
        href: "/admin/members",
        label: "구성원",
        title: "구성원 관리",
        icon: Users,
        permission: "members.read",
      },
      {
        href: "/admin/teams",
        label: "팀",
        title: "팀 관리",
        icon: Blocks,
        permission: "teams.read",
      },
    ],
  },
  {
    label: "보안 및 시스템",
    items: [
      {
        href: "/admin/roles",
        label: "역할 및 권한",
        icon: ShieldCheck,
        permission: "roles.read",
      },
      {
        href: "/admin/logs",
        label: "감사 로그",
        icon: FileClock,
        permission: "audit.read",
      },
      {
        href: "/admin/integrations",
        label: "연동",
        title: "연동 관리",
        icon: Cable,
        permission: "integrations.read",
      },
    ],
  },
] as const;

export function useAdmin() {
  const value = useContext(AdminContext);
  if (!value) throw new Error("useAdmin must be used inside AdminShell");
  return value;
}

export function AdminShell({
  bootstrap,
  children,
}: {
  bootstrap: AdminBootstrap;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const queryTeamId = searchParams.get("team");
  const selectedScope =
    bootstrap.scopes.find((scope) => scope.teamId === queryTeamId) ??
    bootstrap.currentScope;

  const contextValue = useMemo(
    () => ({
      ...bootstrap,
      selectedTeamId: selectedScope.teamId,
      selectedScope,
    }),
    [bootstrap, selectedScope],
  );

  function changeScope(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value === "organization") params.delete("team");
    else params.set("team", value);
    router.push(`${pathname}${params.size ? `?${params}` : ""}`);
  }

  return (
    <AdminContext.Provider value={contextValue}>
      <div className="admin-root min-h-dvh bg-stone-50 text-stone-900">
        <a className="admin-skip-link" href="#admin-content">
          본문으로 건너뛰기
        </a>
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-stone-200 bg-white lg:flex lg:flex-col">
          <Brand scope={selectedScope} identity={bootstrap.identity} />
          <div className="border-b border-stone-200 p-3">
            <ScopeSelect
              scopes={bootstrap.scopes}
              value={selectedScope.teamId ?? "organization"}
              onChange={changeScope}
            />
          </div>
          <AdminNavigation
            pathname={pathname}
            query={searchParams.toString()}
            permissions={selectedScope.permissions}
          />
          <AccountFooter bootstrap={bootstrap} />
        </aside>

        <div className="min-h-dvh lg:pl-60">
          <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-stone-200 bg-white px-3 lg:px-5">
            <button
              type="button"
              className="admin-icon-button lg:hidden"
              aria-label="관리자 메뉴 열기"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={19} />
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-extrabold">
                {pageTitle(pathname)}
              </p>
              <p className="truncate text-[11px] text-stone-500 lg:hidden">
                {selectedScope.label}
              </p>
            </div>
            <div className="hidden w-52 sm:block lg:hidden">
              <ScopeSelect
                scopes={bootstrap.scopes}
                value={selectedScope.teamId ?? "organization"}
                onChange={changeScope}
                compact
              />
            </div>
            <span className="hidden rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-bold text-amber-800 lg:inline-flex">
              {selectedScope.label}
            </span>
          </header>
          <main id="admin-content" tabIndex={-1}>
            {children}
          </main>
        </div>

        <AdminModal
          open={mobileMenuOpen}
          labelledBy="admin-mobile-menu-title"
          onClose={() => setMobileMenuOpen(false)}
          containerClassName="flex justify-start p-0 lg:hidden"
          className="h-dvh w-[min(86vw,320px)] border-r-2 border-stone-900 bg-white shadow-xl"
        >
            <aside className="relative flex h-full w-full flex-col bg-white">
              <h2 id="admin-mobile-menu-title" className="sr-only">
                관리자 메뉴
              </h2>
              <div className="flex items-center border-b border-stone-200 pr-3">
                <Brand scope={selectedScope} identity={bootstrap.identity} />
                <button
                  type="button"
                  className="admin-icon-button ml-auto"
                  aria-label="관리자 메뉴 닫기"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="border-b border-stone-200 p-3">
                <ScopeSelect
                  scopes={bootstrap.scopes}
                  value={selectedScope.teamId ?? "organization"}
                  onChange={changeScope}
                />
              </div>
              <AdminNavigation
                pathname={pathname}
                query={searchParams.toString()}
                permissions={selectedScope.permissions}
                onNavigate={() => setMobileMenuOpen(false)}
              />
              <AccountFooter bootstrap={bootstrap} />
            </aside>
        </AdminModal>
      </div>
    </AdminContext.Provider>
  );
}

/** 콘솔 상단 등급 — 앱 마스터 > 조직 관리자 > 팀 관리자 (콘솔은 팀 관리자 이상만 들어온다) */
function consoleGrade(identity: AdminIdentity): {
  label: string;
  className: string;
} {
  if (identity.isAppMaster) {
    return { label: ORG_GRADE_LABELS.app_master, className: "border-violet-200 bg-violet-50 text-violet-700" };
  }
  if (identity.isOrganizationAdmin) {
    return { label: ORG_GRADE_LABELS.organization_admin, className: "border-amber-200 bg-amber-50 text-amber-800" };
  }
  return { label: "팀 관리자", className: "border-yellow-200 bg-yellow-50 text-yellow-800" };
}

function Brand({ scope, identity }: { scope: AdminScope; identity: AdminIdentity }) {
  const grade = consoleGrade(identity);
  const scopeName = scope.label.trim() || "조직";
  const mark = Array.from(scopeName.replace(/\s+/g, ""))
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="flex h-14 min-w-0 items-center gap-2 px-4">
      <span className="grid size-7 shrink-0 place-items-center rounded bg-stone-900 font-mono text-[11px] font-black text-amber-400">
        {mark}
      </span>
      <strong className="min-w-0 flex-1 truncate text-sm" title={`${scopeName} 업무 관리`}>
        {scopeName} 업무 관리
      </strong>
      <span
        className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-extrabold ${grade.className}`}
        title="보기 전용 — 지정·해제는 DB 에서만 합니다"
      >
        {grade.label}
      </span>
    </div>
  );
}

function ScopeSelect({
  scopes,
  value,
  onChange,
  compact = false,
}: {
  scopes: AdminScope[];
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">관리 범위</span>
      <select
        className={`admin-select w-full pr-8 ${compact ? "h-9" : "h-10"}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {scopes.map((scope) => (
          <option
            key={`${scope.kind}-${scope.teamId ?? "all"}`}
            value={scope.teamId ?? "organization"}
          >
            {scope.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        size={15}
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-500"
      />
    </label>
  );
}

function AdminNavigation({
  pathname,
  query,
  permissions,
  onNavigate,
}: {
  pathname: string;
  query: string;
  permissions: AdminPermission[];
  onNavigate?: () => void;
}) {
  return (
    <nav className="flex-1 overflow-y-auto p-2" aria-label="관리자 메뉴">
      {NAVIGATION.map((group) => (
        <div key={group.label} className="mb-4">
          <p className="px-2 pb-1.5 pt-1 text-[10px] font-extrabold text-stone-400">
            {group.label}
          </p>
          <div className="space-y-0.5">
            {group.items
              .filter((item) => permissions.includes(item.permission))
              .map((item) => {
              const active =
                item.href === "/admin"
                  ? pathname === item.href
                  : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={`${item.href}${query ? `?${query}` : ""}`}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-10 items-center gap-2 rounded-md border px-2.5 text-[13px] font-bold transition-colors ${
                    active
                      ? "border-stone-300 border-l-2 border-l-amber-500 bg-white text-stone-950"
                      : "border-transparent text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  }`}
                >
                  <Icon
                    size={16}
                    className={active ? "text-amber-700" : "text-stone-400"}
                  />
                  {item.label}
                </Link>
              );
              })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function AccountFooter({ bootstrap }: { bootstrap: AdminBootstrap }) {
  return (
    <div className="border-t border-stone-200 p-2">
      <Link
        href="/home"
        className="flex min-h-10 items-center gap-2 rounded-md px-2 text-xs font-bold text-stone-600 hover:bg-stone-100"
      >
        <ArrowLeft size={15} /> 사용자 화면으로 돌아가기
      </Link>
      <div className="mt-1 flex items-center gap-2 rounded-md px-2 py-2">
        <span className="grid size-8 shrink-0 place-items-center rounded bg-amber-100 text-xs font-black text-amber-800">
          {bootstrap.identity.name.slice(0, 1)}
        </span>
        <span className="min-w-0">
          <strong className="block truncate text-xs">
            {bootstrap.identity.name}
          </strong>
          <span className="block truncate text-[10px] text-stone-500">
            {bootstrap.identity.email}
          </span>
        </span>
      </div>
    </div>
  );
}

function pageTitle(pathname: string) {
  for (const group of NAVIGATION) {
    for (const item of group.items) {
      const matches =
        item.href === "/admin"
          ? pathname === item.href
          : pathname.startsWith(item.href);
      if (matches) return "title" in item ? item.title : item.label;
    }
  }
  return "관리자 대시보드";
}
