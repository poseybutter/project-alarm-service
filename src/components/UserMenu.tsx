'use client'

import { useState, useRef, useEffect } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useAuth } from './AuthProvider'
import MasterOnlyBadge from './MasterOnlyBadge'
import { signOut } from '@/infrastructure/supabase/auth'
import { ORG_GRADE_LABELS } from '@/features/team-context/types'

/** 등급 배지 — 조직 단위 등급(앱 마스터 > 조직 관리자)이 있으면 그것, 없으면 현재 팀 역할 */
const GRADE_BADGE = {
  app_master: { label: ORG_GRADE_LABELS.app_master, className: 'bg-violet-100 text-violet-700 border-violet-200' },
  organization_admin: { label: ORG_GRADE_LABELS.organization_admin, className: 'bg-amber-100 text-amber-800 border-amber-200' },
  admin: { label: '팀 관리자', className: 'bg-yellow-100 text-yellow-700 border-yellow-200' },
  member: { label: '팀원', className: 'bg-stone-100 text-stone-600 border-stone-200' },
  viewer: { label: '뷰어', className: 'bg-stone-50 text-stone-500 border-stone-200' },
  guest: { label: '게스트', className: 'bg-stone-50 text-stone-500 border-stone-200' },
} as const

export default function UserMenu({ dropUp }: { dropUp?: boolean }) {
  const { member, avatarUrl, teamId, teams, role, modules, orgGrade } = useAuth()
  const badge = GRADE_BADGE[orgGrade ?? role]
  // 팀 관리자 이상 — 조직 관리자는 현재 팀 역할과 상관없이 콘솔에 들어갈 수 있다 (requireAdminSession)
  const isManager = role === 'admin' || orgGrade !== null
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  if (!member) return null

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        className="w-8 h-8 rounded-full overflow-hidden border-2 border-amber-200"
      >
        {avatarUrl ? (
          <Image src={avatarUrl} alt={member} width={32} height={32} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-amber-100 flex items-center justify-center text-sm font-bold text-amber-700">
            {member.charAt(0) || '?'}
          </div>
        )}
      </button>

      {open && (
        <div className={`absolute bg-white rounded-xl border border-stone-200 shadow-lg z-50 w-44 overflow-hidden ${dropUp ? "bottom-full left-0 mb-2" : "right-0 top-10"}`}>
          <div className="px-4 py-3 border-b border-stone-100 flex items-center gap-3">
            <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 relative">
              {avatarUrl ? (
                <Image src={avatarUrl} alt={member} width={32} height={32} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-amber-100 flex items-center justify-center text-xs font-bold text-amber-700">
                  {member.charAt(0) || '?'}
                </div>
              )}
              {isManager && (
                <div className="absolute -top-2 left-1/2 -translate-x-1/2 text-xs">👑</div>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="text-sm font-bold text-stone-800">{member}</p>
                <span className={`whitespace-nowrap text-xs px-1.5 py-0.5 rounded font-medium border ${badge.className}`}>
                  {badge.label}
                </span>
              </div>
              <p className="text-xs text-stone-400">
                {teams.find(team => team.id === teamId)?.name ?? teamId}
              </p>
            </div>
          </div>
          <button
            onClick={() => { router.push('/profile'); setOpen(false) }}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-stone-700 hover:bg-stone-50 transition-colors"
          >
            <span>🍄</span> 프로필 보기
          </button>
          <button
            onClick={() => { router.push('/home'); setOpen(false) }}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-stone-700 hover:bg-stone-50 transition-colors"
          >
            <span>🏠</span> 홈으로
          </button>
          {/* 에이전트 모듈이 꺼진 팀에는 메뉴를 노출하지 않는다 */}
          {modules.has('agent') && (
            <button
              onClick={() => { router.push('/agents'); setOpen(false) }}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-stone-700 hover:bg-stone-50 transition-colors"
            >
              <span>🤖</span> 알림 에이전트<MasterOnlyBadge module="agent" />
            </button>
          )}
          {isManager && (
            <button
              onClick={() => { router.push('/admin'); setOpen(false) }}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-amber-50 transition-colors"
            >
              <span aria-hidden="true">🛡️</span> 관리자 콘솔
            </button>
          )}
          <div className="border-t border-stone-100" />
          <button
            onClick={async () => {
              setOpen(false)
              await signOut()
              // AuthProvider 가 SIGNED_OUT 이벤트에서 상태를 정리하므로 전체 리로드 불필요
              router.push('/login')
            }}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-500 hover:bg-red-50 transition-colors"
          >
            <span>🚪</span> 로그아웃
          </button>
        </div>
      )}
    </div>
  )
}
