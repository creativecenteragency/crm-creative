import { useEffect, useState } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import BrandMark from '../components/BrandMark'

// Se vuelve acá después de iniciar sesión (ver Login) cuando el pedido de acceso
// llegó sin sesión abierta.
export const OAUTH_RETURN_KEY = 'crm.oauth.return'

type Details = { authorization_id: string; client: { name: string; uri: string }; user: { email: string }; scope: string }

// Pantalla de "autorizar acceso" de Supabase Auth (servidor OAuth 2.1): ChatGPT,
// Claude u otro cliente MCP pide acceder al CRM en nombre del usuario. Al aprobar,
// el cliente actúa con los mismos permisos que ese usuario (RLS), nada más.
export default function OAuthConsent() {
  const { session, loading } = useAuth()
  const [params] = useSearchParams()
  const location = useLocation()
  const authorizationId = params.get('authorization_id')
  const [details, setDetails] = useState<Details | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (loading || !session || !authorizationId) return
    let cancelled = false
    supabase.auth.oauth.getAuthorizationDetails(authorizationId).then(({ data, error: err }) => {
      if (cancelled) return
      if (err || !data) {
        setError(err?.message ?? 'No se pudo leer el pedido de acceso.')
      } else if ('authorization_id' in data) {
        setDetails(data as Details)
      } else {
        // Ya había dado permiso antes: sigue directo.
        window.location.href = data.redirect_url
      }
    })
    return () => {
      cancelled = true
    }
  }, [loading, session, authorizationId])

  if (loading) return <div className="p-8 text-sm text-slate-500">Cargando…</div>

  if (!authorizationId) {
    return <div className="p-8 text-sm text-red-600">Falta el identificador del pedido de acceso.</div>
  }

  if (!session) {
    try {
      sessionStorage.setItem(OAUTH_RETURN_KEY, location.pathname + location.search)
    } catch {
      // sin storage: tendrá que volver a empezar desde ChatGPT
    }
    return <Navigate to="/login" replace />
  }

  async function decide(approve: boolean) {
    if (!authorizationId) return
    setBusy(true)
    setError(null)
    const { data, error: err } = approve
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true })
    if (err || !data) {
      setError(err?.message ?? 'No se pudo completar.')
      setBusy(false)
      return
    }
    window.location.href = data.redirect_url
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-brand-cream px-4">
      <div className="w-full max-w-md bg-white rounded-xl shadow-sm border border-brand-line p-8 space-y-5">
        <div className="space-y-1">
          <BrandMark className="h-8 w-8 text-brand-carbon mb-2" />
          <h1 className="text-xl font-semibold font-display text-brand-carbon">Autorizar acceso al CRM</h1>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {!details && !error && <p className="text-sm text-slate-500">Cargando el pedido…</p>}

        {details && (
          <>
            <p className="text-sm text-slate-700">
              <span className="font-semibold">{details.client.name || 'Una aplicación'}</span> quiere acceder a CRM Creative como{' '}
              <span className="font-semibold">{details.user.email}</span>.
            </p>
            <p className="text-xs text-brand-gray">
              Podrá ver y modificar los leads de los clientes a los que ya tenés acceso, con tus mismos permisos. Podés
              revocar el acceso cuando quieras.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => decide(false)}
                disabled={busy}
                className="flex-1 rounded-md border border-brand-line px-4 py-2 text-sm hover:bg-brand-cream disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={() => decide(true)}
                disabled={busy}
                className="flex-1 rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon hover:bg-brand-orange-dark disabled:opacity-50"
              >
                {busy ? 'Un momento…' : 'Autorizar'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
