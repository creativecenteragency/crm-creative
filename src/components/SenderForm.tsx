import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useSenders } from '../hooks/useSenders'
import { uploadImage } from '../lib/uploadImage'

const inputCls = 'w-full rounded-md border border-brand-line bg-white px-3 py-2 text-sm'
const EMPTY = { full_name: '', role_title: '', photo_url: '', email: '', phone: '', signature_text: '' }

const FIELDS = [
  ['full_name', 'Nombre y apellido'],
  ['role_title', 'Cargo'],
  ['email', 'Email'],
  ['phone', 'Teléfono'],
] as const

// Firma del usuario que está usando el CRM.
export default function SenderForm({ workspaceId }: { workspaceId: string }) {
  const { session } = useAuth()
  const user = session?.user
  const queryClient = useQueryClient()
  const { data: senders } = useSenders(workspaceId)
  const [values, setValues] = useState(EMPTY)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const mine = senders?.find((s) => s.user_id === user?.id)

  useEffect(() => {
    if (mine) setValues({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, mine[k as keyof typeof EMPTY] ?? ''])) })
    else if (senders) setValues((v) => ({ ...v, email: v.email || user?.email || '' }))
  }, [mine, senders, user])

  const set = (key: keyof typeof EMPTY, value: string) => {
    setValues((v) => ({ ...v, [key]: value }))
    setMessage(null)
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return
    try {
      set('photo_url', await uploadImage(workspaceId, file))
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message })
    }
  }

  async function save() {
    if (!values.full_name.trim()) return setMessage({ ok: false, text: 'Completá tu nombre.' })
    const { error } = await supabase.from('sender_profiles').upsert(
      {
        workspace_id: workspaceId,
        user_id: user!.id,
        full_name: values.full_name.trim(),
        role_title: values.role_title || null,
        photo_url: values.photo_url || null,
        email: values.email || null,
        phone: values.phone || null,
        signature_text: values.signature_text || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'workspace_id,user_id' }
    )
    setMessage(error ? { ok: false, text: error.message } : { ok: true, text: 'Firma guardada ✓' })
    queryClient.invalidateQueries({ queryKey: ['senders', workspaceId] })
  }

  return (
    <section className="space-y-3 rounded-lg border border-brand-line bg-white p-4">
      <h2 className="font-display text-base font-semibold text-brand-carbon">Mi firma</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {FIELDS.map(([key, label]) => (
          <label key={key} className="space-y-1 text-xs font-medium text-slate-500">
            {label}
            <input value={values[key]} onChange={(e) => set(key, e.target.value)} className={inputCls} />
          </label>
        ))}
      </div>
      <label className="block space-y-1 text-xs font-medium text-slate-500">
        Texto adicional de la firma (opcional)
        <textarea value={values.signature_text} onChange={(e) => set('signature_text', e.target.value)} rows={2} className={inputCls} />
      </label>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {values.photo_url && <img src={values.photo_url} alt="Foto de perfil" className="h-14 w-14 rounded-full object-cover" />}
        <label className="font-medium text-slate-500">
          Foto de perfil <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => pickPhoto(e.target.files?.[0])} className="ml-1" />
        </label>
        {values.photo_url && (
          <button type="button" onClick={() => set('photo_url', '')} className="text-red-500 hover:underline">
            Quitar
          </button>
        )}
      </div>
      <div className="flex items-center gap-3">
        <button onClick={save} className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon">
          Guardar mi firma
        </button>
        {message && <span className={`text-xs ${message.ok ? 'text-green-600' : 'text-red-600'}`}>{message.text}</span>}
      </div>
    </section>
  )
}
