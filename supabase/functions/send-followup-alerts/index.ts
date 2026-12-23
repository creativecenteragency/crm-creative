// Edge Function: send-followup-alerts
//
// Digest diario de seguimientos vencidos o para hoy, por workspace. Pensada
// para ser invocada por un cron (pg_cron + pg_net), no por un usuario final:
// no valida sesión, valida un secreto compartido en el header x-cron-secret.
// Verify JWT debe estar OFF para esta función (igual que ingest-lead).

import { createClient } from 'jsr:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')!
const FROM_EMAIL = Deno.env.get('FROM_EMAIL') ?? 'no-reply@creativecenter.ar'
const CRON_SECRET = Deno.env.get('CRON_SECRET')!
const APP_URL = Deno.env.get('APP_URL') ?? 'https://creativecenteragency.github.io/crm-creative'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

// ---------- Resumen diario para clientes con CRM avanzado (Creative Center) ----------
// Va solo a los usuarios master. Además de los seguimientos vencidos, avisa de lo que
// suele olvidarse: leads abiertos sin próximo paso y leads nuevos sin contactar.

const STAGE_LABEL: Record<string, string> = {
  nuevo: 'Nuevo',
  contactado: 'Contactado',
  reunion: 'Reunión',
  cotizado: 'Cotizado',
  propuesta: 'Propuesta enviada',
  negociacion: 'Negociación',
  detectada: 'Detectada',
}
const STAGES_NEED_NEXT_STEP = ['contactado', 'reunion', 'cotizado', 'propuesta', 'negociacion']

// Fecha de hoy en Argentina (UTC-3), para no adelantarse un día de noche.
function argentinaToday(): string {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
}

function leadName(l: any): string {
  return (((l.first_name ?? '') + ' ' + (l.last_name ?? '')).trim()) || '(sin nombre)'
}

function leadCompany(l: any): string {
  return (l.profile && l.profile.company) || (l.extra && l.extra.Empresa) || ''
}

function digestSection(title: string, color: string, items: any[], note: (l: any) => string): string {
  if (items.length === 0) return ''
  const shown = items.slice(0, 10)
  let rows = ''
  for (const l of shown) {
    const company = leadCompany(l)
    rows +=
      '<tr><td style="padding:9px 12px;border-bottom:1px solid #eeece8;">' +
      '<div style="color:#151515;font-weight:600;font-size:14px;">' + escapeHtml(leadName(l)) + '</div>' +
      '<div style="color:#7d7b78;font-size:12px;">' + escapeHtml(company ? company + ' · ' : '') + escapeHtml(STAGE_LABEL[l.status] ?? l.status) + '</div>' +
      '</td><td style="padding:9px 12px;border-bottom:1px solid #eeece8;text-align:right;color:' + color + ';font-size:12px;font-weight:600;white-space:nowrap;">' +
      escapeHtml(note(l)) + '</td></tr>'
  }
  const more = items.length > shown.length ? '<div style="padding:8px 12px;color:#7d7b78;font-size:12px;">Y ' + (items.length - shown.length) + ' más en el CRM.</div>' : ''
  return (
    '<tr><td style="padding:18px 20px 4px;"><div style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:' + color + ';">' +
    escapeHtml(title) + ' · ' + items.length + '</div></td></tr>' +
    '<tr><td style="padding:0 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">' + rows + '</table>' + more + '</td></tr>'
  )
}

async function sendAgencyDigest(admin: any, ws: any, recipients: string[], today: string): Promise<boolean> {
  if (recipients.length === 0) return false
  const { data: leads } = await admin
    .from('leads')
    .select('id, first_name, last_name, status, next_contact_at, created_at, extra, profile')
    .eq('workspace_id', ws.id)
    .eq('is_spam', false)
    .not('status', 'in', '(ganado,perdido)')
  if (!leads) return false

  const due = leads
    .filter((l: any) => l.next_contact_at && l.next_contact_at.slice(0, 10) <= today)
    .sort((a: any, b: any) => (a.next_contact_at < b.next_contact_at ? -1 : 1))
  const noStep = leads.filter((l: any) => !l.next_contact_at && STAGES_NEED_NEXT_STEP.includes(l.status))
  const since = Date.now() - 14 * 86400 * 1000
  const fresh = leads
    .filter((l: any) => !l.next_contact_at && l.status === 'nuevo' && new Date(l.created_at).getTime() >= since)
    .sort((a: any, b: any) => (a.created_at < b.created_at ? 1 : -1))

  // Propuestas abiertas (oportunidades) a las que hay que escribirles.
  const { data: opps } = await admin
    .from('opportunities')
    .select('title, stage, next_contact_at, client:clients(name), lead:leads(first_name, last_name)')
    .eq('workspace_id', ws.id)
    .not('stage', 'in', '(ganada,perdida)')
    .lte('next_contact_at', today)
    .order('next_contact_at')
  const oppDue = (opps ?? []).map((o: any) => ({
    first_name: o.client?.name ?? leadName(o.lead ?? {}),
    last_name: '',
    status: o.stage,
    next_contact_at: o.next_contact_at,
    extra: { Empresa: o.title },
  }))

  // Llamadas de Granola que no se pudieron vincular a un lead.
  const { data: calls } = await admin
    .from('lead_calls')
    .select('title, lead_name, meeting_at')
    .eq('workspace_id', ws.id)
    .eq('status', 'pendiente')
  const pending = (calls ?? []).map((c: any) => ({
    first_name: c.lead_name ?? c.title,
    last_name: '',
    status: 'reunion',
    extra: { Empresa: c.title },
  }))

  if (due.length === 0 && noStep.length === 0 && fresh.length === 0 && oppDue.length === 0 && pending.length === 0) return false

  const dueNote = (l: any) => {
    const d = l.next_contact_at.slice(0, 10)
    if (d === today) return 'Hoy'
    const days = Math.round((Date.parse(today) - Date.parse(d)) / 86400000)
    return 'Atrasado ' + days + (days === 1 ? ' día' : ' días')
  }
  const freshNote = (l: any) => {
    const days = Math.floor((Date.now() - new Date(l.created_at).getTime()) / 86400000)
    return days <= 0 ? 'Entró hoy' : days === 1 ? 'Entró ayer' : 'Hace ' + days + ' días'
  }

  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
  const body =
    digestSection('Llamadas sin asignar', '#a16207', pending, () => 'Asignala en Hoy') +
    digestSection('Para contactar hoy', '#b91c1c', due, dueNote) +
    digestSection('Propuestas para contactar', '#c2410c', oppDue, dueNote) +
    digestSection('Sin próximo paso', '#b45309', noStep, () => 'Definí fecha') +
    digestSection('Nuevos sin contactar', '#0369a1', fresh, freshNote)

  const link = APP_URL + '/w/' + ws.id + '/hoy'
  const html =
    '<!doctype html><html lang="es"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>' +
    '<body style="margin:0;padding:0;background:#f4f1ec;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ec;"><tr><td align="center" style="padding:28px 14px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #eeece8;font-family:' + font + ';">' +
    '<tr><td style="background:#151515;padding:22px 28px;"><span style="color:#f98105;font-size:18px;font-weight:700;">Tu resumen del CRM</span>' +
    '<div style="color:#ffffff99;font-size:13px;margin-top:2px;">' + escapeHtml(ws.name) + '</div></td></tr>' +
    body +
    '<tr><td style="padding:24px 28px;text-align:center;"><a href="' + link + '" style="display:inline-block;background:#f98105;color:#151515;text-decoration:none;font-size:14px;font-weight:700;padding:11px 24px;border-radius:8px;">Abrir el CRM</a></td></tr>' +
    '<tr><td style="padding:14px 28px;background:#f4f1ec;border-top:1px solid #eeece8;text-align:center;color:#7d7b78;font-size:12px;">Resumen automático de las 9:00</td></tr>' +
    '</table></td></tr></table></body></html>'

  const lines: string[] = []
  const addText = (title: string, items: any[], note: (l: any) => string) => {
    if (items.length === 0) return
    lines.push(title + ' (' + items.length + ')')
    for (const l of items.slice(0, 10)) lines.push('- ' + leadName(l) + ' — ' + note(l))
    lines.push('')
  }
  addText('Llamadas sin asignar', pending, () => 'asignala en Hoy')
  addText('Para contactar hoy', due, dueNote)
  addText('Propuestas para contactar', oppDue, dueNote)
  addText('Sin próximo paso', noStep, () => 'definí fecha')
  addText('Nuevos sin contactar', fresh, freshNote)
  const text = 'Tu resumen del CRM — ' + ws.name + '\n\n' + lines.join('\n') + '\nAbrir el CRM: ' + link

  const total = due.length + oppDue.length
  const subject = total > 0 ? total + ' para contactar hoy · ' + ws.name : 'Resumen del CRM · ' + ws.name
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM_EMAIL, to: recipients, subject, html, text }),
  })
  return res.ok
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  if (req.headers.get('x-cron-secret') !== CRON_SECRET) return json({ error: 'forbidden' }, 403)

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)
  const today = new Date().toISOString().slice(0, 10)

  // Para pruebas manuales se puede pasar {"workspace_id": "..."} y solo procesa ese cliente (el cron manda {}).
  const reqBody = await req.json().catch(() => ({}))
  const { data: allWorkspaces } = await admin.from('workspaces').select('id, name, crm_mode')
  const workspaces = reqBody && reqBody.workspace_id ? (allWorkspaces ?? []).filter((w: any) => w.id === reqBody.workspace_id) : allWorkspaces
  if (!workspaces) return json({ ok: true, sent: 0 })

  const { data: masters } = await admin.from('profiles').select('email').eq('is_master', true)
  const masterEmails = (masters ?? []).map((m) => m.email).filter((e): e is string => !!e)

  let workspacesSent = 0

  for (const ws of workspaces) {
    // Clientes con CRM avanzado reciben el resumen ampliado (solo usuarios master).
    if (ws.crm_mode === 'advanced') {
      if (await sendAgencyDigest(admin, ws, masterEmails, argentinaToday())) workspacesSent++
      continue
    }
    const { data: leads } = await admin
      .from('leads')
      .select('id, first_name, last_name, email, phone, inquiry_type, status, next_contact_at')
      .eq('workspace_id', ws.id)
      .eq('is_spam', false)
      .not('next_contact_at', 'is', null)
      .lte('next_contact_at', `${today}T23:59:59`)
      .not('status', 'in', '(ganado,perdido)')

    if (!leads || leads.length === 0) continue

    const { data: members } = await admin
      .from('workspace_members')
      .select('profiles(email)')
      .eq('workspace_id', ws.id)

    const memberEmails = (members ?? [])
      .map((m: any) => m.profiles?.email)
      .filter((e: string | null): e is string => !!e)

    const recipients = [...new Set([...memberEmails, ...masterEmails])]
    if (recipients.length === 0) continue

    const rows = leads
      .sort((a, b) => (a.next_contact_at! < b.next_contact_at! ? -1 : 1))
      .map((l) => {
        const dueDate = l.next_contact_at!.slice(0, 10)
        const late = dueDate < today
        const tag = late ? 'Atrasado' : 'Hoy'
        const name = escapeHtml(`${l.first_name ?? ''} ${l.last_name ?? ''}`.trim() || '(sin nombre)')
        return `<tr>
          <td style="padding:10px 12px;border-bottom:1px solid #eeece8;">
            <span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:600;background:${late ? '#fdecea' : '#fff4e5'};color:${late ? '#b91c1c' : '#b45309'};">${tag}</span>
          </td>
          <td style="padding:10px 12px;border-bottom:1px solid #eeece8;color:#151515;font-weight:500;">${name}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eeece8;color:#7d7b78;">${escapeHtml(l.email ?? l.phone ?? '')}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #eeece8;color:#7d7b78;">${escapeHtml(l.inquiry_type ?? '')}</td>
        </tr>`
      })
      .join('')

    const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
    const html = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0; padding:0; background:#f4f1ec;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ec;">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px; background:#ffffff; border-radius:14px; overflow:hidden; border:1px solid #eeece8;">
    <tr><td style="background:#f98105; padding:24px 32px; text-align:center;">
      <span style="color:#ffffff; font-size:18px; font-weight:700; font-family:${font};">Seguimientos pendientes</span>
    </td></tr>
    <tr><td style="padding:28px 32px 8px; font-family:${font};">
      <h2 style="margin:0 0 4px; font-size:17px; color:#151515;">${escapeHtml(ws.name)}</h2>
      <p style="margin:0 0 16px; color:#7d7b78; font-size:14px;">${leads.length} lead(s) atrasados o para hoy.</p>
    </td></tr>
    <tr><td style="padding:0 20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; font-size:13px; font-family:${font};">
        <thead><tr style="text-align:left; color:#7d7b78; text-transform:uppercase; font-size:11px;">
          <th style="padding:6px 12px;">Estado</th><th style="padding:6px 12px;">Nombre</th>
          <th style="padding:6px 12px;">Contacto</th><th style="padding:6px 12px;">Consulta</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </td></tr>
    <tr><td style="padding:24px 32px 28px; text-align:center; font-family:${font};">
      <a href="${APP_URL}/w/${ws.id}/followups" style="display:inline-block; background:#151515; color:#ffffff; text-decoration:none; font-size:14px; font-weight:600; padding:11px 22px; border-radius:8px;">Ver seguimientos en el CRM</a>
    </td></tr>
    <tr><td style="padding:16px 32px; background:#f4f1ec; border-top:1px solid #eeece8; text-align:center; font-family:${font};">
      <p style="margin:0; font-size:12px; color:#7d7b78;">Aviso automático del CRM de <span style="color:#151515; font-weight:600;">Creative Center</span></p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`

    const text = `Seguimientos de ${ws.name}\n${leads.length} lead(s) atrasados o para hoy.\n\n` +
      leads
        .map((l) => {
          const dueDate = l.next_contact_at!.slice(0, 10)
          const tag = dueDate < today ? 'Atrasado' : 'Hoy'
          const name = `${l.first_name ?? ''} ${l.last_name ?? ''}`.trim() || '(sin nombre)'
          return `- [${tag}] ${name} — ${l.email ?? l.phone ?? ''} — ${l.inquiry_type ?? ''}`
        })
        .join('\n') +
      `\n\nVer seguimientos: ${APP_URL}/w/${ws.id}/followups`

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: recipients,
        subject: `${leads.length} seguimiento(s) pendientes — ${ws.name}`,
        html,
        text,
      }),
    })
    if (res.ok) workspacesSent++
  }

  return json({ ok: true, workspaces_notified: workspacesSent })
})
