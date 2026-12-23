import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { RESOURCE_KINDS, useResources } from '../hooks/useResources'
import TagInput from '../components/TagInput'
import { useMarketingTags } from '../hooks/useMarketing'
import type { Resource, ResourceKind } from '../types/database'

const inputCls = 'w-full rounded-md border border-brand-line bg-white px-3 py-2 text-sm'

export default function ResourcesPage() {
  const { workspaceId } = useParams()
  const { data: resources = [], isLoading, error } = useResources(workspaceId!)
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState<Resource | 'new' | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['resources', workspaceId] })

  async function remove(r: Resource) {
    if (!window.confirm(`¿Eliminar "${r.title}"? Los links ya enviados dejan de funcionar.`)) return
    const { error } = await supabase.from('resources').delete().eq('id', r.id)
    if (error) return window.alert(error.message)
    if (r.file_path) await supabase.storage.from('resources').remove([r.file_path])
    refresh()
  }

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-brand-carbon">Recursos</h1>
          <p className="text-sm text-brand-gray">Ebooks, briefs y materiales para enviar a tus leads.</p>
        </div>
        <button onClick={() => setEditing('new')} className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon">
          + Nuevo recurso
        </button>
      </div>

      {isLoading && <p className="text-sm text-slate-500">Cargando…</p>}
      {error && <p className="text-sm text-red-600">No se pudieron cargar los recursos.</p>}
      {!isLoading && resources.length === 0 && (
        <p className="rounded-xl border border-brand-line bg-white p-8 text-center text-sm text-slate-400">
          Todavía no hay recursos. Subí el primero, por ejemplo el ebook.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {resources.map((r) => (
          <div key={r.id} className="flex flex-col gap-2 rounded-xl border border-brand-line bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-brand-gray">{RESOURCE_KINDS[r.kind]}</p>
            <h2 className="font-display text-base font-semibold text-brand-carbon">{r.title}</h2>
            {r.description && <p className="text-sm text-slate-600">{r.description}</p>}
            {r.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {r.tags.map((t) => (
                  <span key={t} className="rounded-full bg-brand-cream px-2 py-0.5 text-[11px] text-brand-carbon">
                    {t}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-auto flex gap-3 pt-2 text-xs">
              <a href={r.url} target="_blank" rel="noreferrer" className="text-brand-orange-dark hover:underline">
                Ver
              </a>
              <button onClick={() => setEditing(r)} className="text-slate-600 hover:underline">
                Editar
              </button>
              <button onClick={() => remove(r)} className="ml-auto text-red-500 hover:underline">
                Eliminar
              </button>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <ResourceForm
          workspaceId={workspaceId!}
          resource={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            refresh()
          }}
        />
      )}
    </div>
  )
}

function ResourceForm({
  workspaceId,
  resource,
  onClose,
  onSaved,
}: {
  workspaceId: string
  resource?: Resource
  onClose: () => void
  onSaved: () => void
}) {
  const [title, setTitle] = useState(resource?.title ?? '')
  const [kind, setKind] = useState<ResourceKind>(resource?.kind ?? 'ebook')
  const [description, setDescription] = useState(resource?.description ?? '')
  const [tags, setTags] = useState<string[]>(resource?.tags ?? [])
  const [link, setLink] = useState(resource && !resource.file_path ? resource.url : '')
  const [file, setFile] = useState<File | null>(null)
  const [subject, setSubject] = useState(resource?.email_subject ?? '')
  const [body, setBody] = useState(resource?.email_body ?? '')
  const { data: catalog = [] } = useMarketingTags(workspaceId)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setError(null)
    if (!title.trim()) return setError('Ponele un nombre.')
    if (!file && !link.trim() && !resource) return setError('Subí un archivo o pegá un link.')
    if (link.trim() && !/^https?:\/\//i.test(link.trim())) return setError('El link tiene que empezar con http:// o https://')
    setSaving(true)
    try {
      let url = resource?.url ?? ''
      let filePath = resource?.file_path ?? null
      if (file) {
        const safe = file.name.normalize('NFD').replace(/[^\w.-]+/g, '-')
        filePath = `${workspaceId}/${crypto.randomUUID()}/${safe}`
        const { error } = await supabase.storage.from('resources').upload(filePath, file)
        if (error) throw error
        url = supabase.storage.from('resources').getPublicUrl(filePath).data.publicUrl
      } else if (link.trim()) {
        url = link.trim()
        filePath = null
      }
      const values = {
        workspace_id: workspaceId,
        title: title.trim(),
        kind,
        description: description.trim() || null,
        tags,
        url,
        file_path: filePath,
        email_subject: subject.trim() || null,
        email_body: body.trim() || null,
      }
      const { error } = resource
        ? await supabase.from('resources').update(values).eq('id', resource.id)
        : await supabase.from('resources').insert(values)
      if (error) throw error
      if (resource?.file_path && resource.file_path !== filePath) await supabase.storage.from('resources').remove([resource.file_path])
      onSaved()
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative max-h-[90vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-xl bg-[#f8f6f2] p-6 shadow-2xl">
        <h2 className="font-display text-lg font-semibold text-brand-carbon">{resource ? 'Editar recurso' : 'Nuevo recurso'}</h2>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nombre, ej: Ebook Tiendanube" className={inputCls} />
        <select value={kind} onChange={(e) => setKind(e.target.value as ResourceKind)} className={inputCls}>
          {(Object.keys(RESOURCE_KINDS) as ResourceKind[]).map((k) => (
            <option key={k} value={k}>
              {RESOURCE_KINDS[k]}
            </option>
          ))}
        </select>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Descripción (para vos y para ChatGPT)" className={inputCls} />
        <TagInput value={tags} onChange={setTags} suggestions={catalog.map((t) => t.name)} placeholder="¿Para quién es? Tiendanube, Bazar…" />
        <div className="space-y-2 rounded-lg border border-brand-line bg-white p-3">
          <label className="block text-xs font-medium text-slate-500">{resource?.file_path ? 'Reemplazar el archivo (opcional)' : 'Subir archivo (hasta 50 MB)'}</label>
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
          <input value={link} onChange={(e) => setLink(e.target.value)} disabled={Boolean(file)} placeholder="…o pegá un link" className={inputCls} />
          <p className="text-xs text-slate-500">Cualquiera que tenga el link puede ver el archivo: subí solo material para compartir.</p>
        </div>
        <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Asunto del email (opcional)" className={inputCls} />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} placeholder="Texto del email (opcional). Usá {nombre} para saludar." className={inputCls} />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex items-center gap-3">
          <button onClick={save} disabled={saving} className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon disabled:opacity-50">
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button onClick={onClose} className="text-sm text-slate-500 hover:underline">
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}
