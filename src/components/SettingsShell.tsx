import type { ReactNode } from 'react'
import { NavLink, useParams } from 'react-router-dom'
import { useMyWorkspaceRole } from '../hooks/useAdmin'

const TABS = [
  { to: 'settings', label: 'Marca y emails' },
  { to: 'templates', label: 'Plantillas' },
  { to: 'config', label: 'Campos e integraciones' },
  { to: 'usuarios', label: 'Usuarios' },
]

// Marco común de todas las pantallas de configuración: un título y una barra de
// pestañas, para no tener ajustes repartidos en entradas sueltas del menú.
// Quien no es admin del cliente (solo puede usar plantillas) ve la página sola.
export default function SettingsShell({ children }: { children: ReactNode }) {
  const { workspaceId } = useParams()
  const { role } = useMyWorkspaceRole(workspaceId)
  if (role !== 'admin') return <>{children}</>

  return (
    <div>
      <div className="border-b border-brand-line bg-white px-4 pt-6 sm:px-6">
        <h1 className="font-display text-2xl font-semibold text-brand-carbon">Configuración</h1>
        <p className="mt-1 text-sm text-brand-gray">Marca, plantillas, campos, integraciones y usuarios de este cliente.</p>
        <nav className="-mb-px mt-4 flex gap-1 overflow-x-auto">
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={`/w/${workspaceId}/${t.to}`}
              className={({ isActive }) =>
                `whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                  isActive ? 'border-brand-orange text-brand-carbon' : 'border-transparent text-brand-gray hover:text-brand-carbon'
                }`
              }
            >
              {t.label}
            </NavLink>
          ))}
        </nav>
      </div>
      {children}
    </div>
  )
}
