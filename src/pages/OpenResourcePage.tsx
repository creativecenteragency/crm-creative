import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

// Página pública a la que llega el destinatario: registra la apertura y lo lleva al recurso.
export default function OpenResourcePage() {
  const { token } = useParams()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    supabase.rpc('open_resource', { p_token: token! }).then(({ data, error }) => {
      if (error || !data) setFailed(true)
      else window.location.replace(data)
    })
  }, [token])

  return <div className="p-8 text-center text-sm text-slate-500">{failed ? 'Este link ya no está disponible.' : 'Abriendo…'}</div>
}
