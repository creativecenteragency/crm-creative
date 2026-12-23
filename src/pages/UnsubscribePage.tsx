import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

// Página pública de baja. Pide un clic para que los antivirus que abren links no den de baja a nadie.
export default function UnsubscribePage() {
  const { token } = useParams()
  const [state, setState] = useState<'ask' | 'done' | 'error'>('ask')

  async function confirm() {
    const { data, error } = await supabase.rpc('unsubscribe', { p_token: token! })
    setState(error || !data ? 'error' : 'done')
  }

  return (
    <div className="mx-auto max-w-sm space-y-4 p-8 text-center text-sm text-slate-600">
      {state === 'ask' && (
        <>
          <p>¿Querés dejar de recibir nuestros correos?</p>
          <button onClick={confirm} className="rounded-md bg-brand-orange px-4 py-2 font-semibold text-brand-carbon">
            Sí, darme de baja
          </button>
        </>
      )}
      {state === 'done' && <p>Listo, no te vamos a enviar más correos.</p>}
      {state === 'error' && <p>Este link ya no está disponible. Respondé el correo y te damos de baja.</p>}
    </div>
  )
}
