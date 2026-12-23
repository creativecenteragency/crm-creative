import { useOpportunities } from '../hooks/useClients'
import { dueOpportunities } from '../lib/opportunities'
import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLeads } from '../hooks/useLeads'
import { useMyWorkspaceRole } from '../hooks/useAdmin'
import { useWorkspaceBranding } from '../hooks/useWorkspaceBranding'
import { usePushSubscription } from '../hooks/usePushSubscription'
import type { Workspace } from '../types/database'
import BrandMark from './BrandMark'
import { IconBell, IconBriefcase, IconHome, IconChart, IconClock, IconColumns, IconLogOut, IconMail, IconBook, IconSliders, IconTarget, IconUsers } from './Icons'

function dueFollowUpsCount(leads: ReturnType<typeof useLeads>['data']): number {
  if (!leads) return 0
  const today = new Date().toLocaleDateString('en-CA')
  return leads.filter(
    (l) => l.next_contact_at && l.next_contact_at.slice(0, 10) <= today && l.status !== 'ganado' && l.status !== 'perdido' && !l.is_spam
  ).length
}

function navLinkClass(active: boolean) {
  return `group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
    active ? 'bg-white/10 font-medium text-white' : 'text-white/60 hover:bg-white/5 hover:text-white'
  }`
}

function NavItem({
  to,
  icon,
  children,
  badge,
  forceActive,
}: {
  to: string
  icon: ReactNode
  children: ReactNode
  badge?: number
  forceActive?: boolean
}) {
  return (
    <NavLink to={to} className={(s) => navLinkClass(forceActive ?? s.isActive)}>
      {(s) => {
        const active = forceActive ?? s.isActive
        return (
          <>
            {active && <span className="absolute -left-3 bottom-1.5 top-1.5 w-1 rounded-r bg-brand-orange" />}
            <span className={active ? 'text-brand-orange' : 'text-white/50 group-hover:text-white/80'}>{icon}</span>
            <span className="flex-1">{children}</span>
            {!!badge && badge > 0 && (
              <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-brand-orange px-1.5 text-xs font-semibold text-brand-carbon">
                {badge}
              </span>
            )}
          </>
        )
      }}
    </NavLink>
  )
}

function NavGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/35">{title}</p>
      {children}
    </div>
  )
}

function WorkspaceBrand({ workspace }: { workspace: Workspace }) {
  const [imgError, setImgError] = useState(false)
  const { data: branding } = useWorkspaceBranding(workspace.id)
  const logoUrl = branding?.logo_url

  if (logoUrl && !imgError) {
    return (
      <div className="flex items-center justify-center rounded-lg bg-white px-3 py-2.5">
        <img src={logoUrl} alt={workspace.name} className="max-h-8 w-auto object-contain" onError={() => setImgError(true)} />
      </div>
    )
  }

  return (
    <div className="flex items-center gap-3 rounded-lg bg-white/5 px-3 py-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-orange font-display text-sm font-bold text-brand-carbon">
        {workspace.name.slice(0, 1).toUpperCase()}
      </span>
      <p className="truncate font-display text-sm font-semibold text-white">{workspace.name}</p>
    </div>
  )
}

function PushNotificationToggle({ workspaceId }: { workspaceId: string }) {
  const { isSupported, isSubscribed, isLoading, subscribe, unsubscribe } = usePushSubscription(workspaceId)
  const [error, setError] = useState<string | null>(null)

  async function toggle() {
    setError(null)
    try {
      if (isSubscribed) await unsubscribe.mutateAsync()
      else await subscribe.mutateAsync()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  if (!isSupported) {
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent)
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches
    if (!isIOS || isStandalone) return null
    return (
      <p className="px-3 py-1 text-xs text-white/50">
        Para recibir avisos de leads en este iPhone, agregá esta app a tu pantalla de inicio primero.
      </p>
    )
  }

  return (
    <div>
      <button
        onClick={toggle}
        disabled={isLoading || subscribe.isPending || unsubscribe.isPending}
        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors disabled:opacity-50 ${
          isSubscribed ? 'text-white' : 'text-white/60 hover:bg-white/5 hover:text-white'
        }`}
      >
        <span className={isSubscribed ? 'text-brand-orange' : 'text-white/50'}>
          <IconBell />
        </span>
        {isSubscribed ? 'Avisos activados' : 'Avisarme de leads nuevos'}
      </button>
      {error && <p className="mt-1 px-3 text-xs text-red-400">{error}</p>}
    </div>
  )
}

export default function Layout({ children }: { children: ReactNode }) {
  const { profile, workspaces, signOut } = useAuth()
  const { workspaceId } = useParams()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const currentWorkspace = workspaces.find((w) => w.id === workspaceId)
  const { data: leads } = useLeads(currentWorkspace?.id)
  const dueCount = dueFollowUpsCount(leads)
  const { data: opps } = useOpportunities(currentWorkspace?.crm_mode === 'advanced' ? currentWorkspace.id : undefined)
  const dueOppCount = dueOpportunities(opps ?? []).length
  const { role: myRole } = useMyWorkspaceRole(currentWorkspace?.id)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  // Al navegar a otra pantalla, cerramos el drawer mobile solo.
  useEffect(() => {
    setMobileNavOpen(false)
  }, [pathname])

  const base = currentWorkspace ? `/w/${currentWorkspace.id}` : ''
  const inSettings = /\/(settings|templates|config|usuarios)$/.test(pathname)

  return (
    <div className="min-h-screen flex bg-brand-cream">
      {mobileNavOpen && <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setMobileNavOpen(false)} />}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 transform flex-col overflow-y-auto bg-brand-carbon text-white transition-transform duration-200 md:sticky md:top-0 md:z-auto md:h-screen md:translate-x-0 md:transform-none ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center gap-3 px-5 pb-4 pt-5">
          <BrandMark className="h-7 w-7 shrink-0 text-brand-orange" />
          <div>
            <p className="font-display text-base font-semibold leading-tight">CRM Creative</p>
            {profile?.is_master && <p className="text-xs leading-tight text-white/45">Cuenta agencia</p>}
          </div>
        </div>

        {workspaces.length > 1 && (
          <div className="px-4 pb-3">
            <select
              aria-label="Cliente"
              className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white focus:border-brand-orange focus:outline-none focus:ring-1 focus:ring-brand-orange"
              value={workspaceId ?? ''}
              onChange={(e) => navigate(`/w/${e.target.value}/hoy`)}
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id} className="text-brand-carbon">
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {currentWorkspace && (
          <nav className="flex-1 space-y-6 px-3 pb-4 pt-1">
            <div className="px-1">
              <WorkspaceBrand workspace={currentWorkspace} />
            </div>

            <NavGroup title="Trabajo diario">
              <NavItem to={`${base}/hoy`} icon={<IconHome />}>
                Hoy
              </NavItem>
              <NavItem to={`${base}/leads`} icon={<IconUsers />}>
                Leads
              </NavItem>
              <NavItem to={`${base}/kanban`} icon={<IconColumns />}>
                Kanban
              </NavItem>
              <NavItem to={`${base}/followups`} icon={<IconClock />} badge={dueCount}>
                Seguimientos
              </NavItem>
            </NavGroup>

            {currentWorkspace.crm_mode === 'advanced' && (
              <NavGroup title="Comercial">
                <NavItem to={`${base}/clientes`} icon={<IconBriefcase />}>
                  Clientes
                </NavItem>
                <NavItem to={`${base}/oportunidades`} icon={<IconTarget />} badge={dueOppCount}>
                  Oportunidades
                </NavItem>
                <NavItem to={`${base}/marketing`} icon={<IconMail />}>
                  Marketing
                </NavItem>
                <NavItem to={`${base}/recursos`} icon={<IconBook />}>
                  Recursos
                </NavItem>
              </NavGroup>
            )}

            <NavGroup title="Análisis">
              <NavItem to={`${base}/metrics`} icon={<IconChart />}>
                Métricas
              </NavItem>
            </NavGroup>

            <NavGroup title="Ajustes">
              {myRole === 'admin' ? (
                <NavItem to={`${base}/settings`} icon={<IconSliders />} forceActive={inSettings}>
                  Configuración
                </NavItem>
              ) : (
                <NavItem to={`${base}/templates`} icon={<IconMail />}>
                  Plantillas
                </NavItem>
              )}
            </NavGroup>

            {profile?.is_master && (
              <NavGroup title="Agencia">
                <NavItem to="/admin" icon={<IconBriefcase />}>
                  Administrar clientes
                </NavItem>
              </NavGroup>
            )}
          </nav>
        )}

        {!currentWorkspace && profile?.is_master && (
          <nav className="flex-1 space-y-6 px-3 pb-4 pt-1">
            <NavGroup title="Agencia">
              <NavItem to="/admin" icon={<IconBriefcase />}>
                Administrar clientes
              </NavItem>
            </NavGroup>
          </nav>
        )}

        <div className="mt-auto space-y-1 border-t border-white/10 p-3">
          {currentWorkspace && <PushNotificationToggle workspaceId={currentWorkspace.id} />}
          <button
            onClick={() => signOut()}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-white/60 transition-colors hover:bg-white/5 hover:text-white"
          >
            <span className="text-white/50">
              <IconLogOut />
            </span>
            Cerrar sesión
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 bg-brand-carbon px-4 py-3 text-white md:hidden">
          <button
            onClick={() => setMobileNavOpen(true)}
            aria-label="Abrir menú"
            className="rounded-md px-1 py-1 text-xl leading-none hover:bg-white/10"
          >
            ☰
          </button>
          <span className="truncate font-display text-sm font-semibold">{currentWorkspace?.name ?? 'CRM Creative'}</span>
        </header>

        <main className="min-w-0 flex-1 overflow-auto bg-brand-cream">
          <div className="min-h-full bg-white">{children}</div>
        </main>
      </div>
    </div>
  )
}
