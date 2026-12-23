// Edge Function: send-lead-email
//
// Envía uno o varios emails (típicamente a leads) usando una plantilla ya
// renderizada del lado del cliente. Valida que quien llama sea master o
// miembro del workspace antes de mandar nada. El contenido (subject/html)
// ya viene armado desde el frontend — esta función solo lo despacha por
// Resend, para no exponer la API key en el navegador.

import { createClient } from 'jsr:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')!
const FROM_EMAIL = Deno.env.get('FROM_EMAIL') ?? 'no-reply@creativecenter.ar'

const APP_URL = Deno.env.get('APP_URL') ?? 'https://creativecenteragency.github.io/crm-creative'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS_HEADERS } })
}

// Fallback por si el llamador no mandó una versión en texto plano (debería,
// pero por las dudas). Un multipart html+text ayuda a que no caiga en spam.
function escapeHtml(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.replace('Bearer ', '')
  if (!token) return json({ error: 'missing_auth' }, 401)

  const { workspace_id, emails, resource_id, lead_id, subject, message } = await req.json().catch(() => ({}))
  const isResource = Boolean(resource_id && lead_id)
  if (!workspace_id || (!isResource && (!Array.isArray(emails) || emails.length === 0))) {
    return json({ error: 'missing_fields' }, 400)
  }

  const anonClient = createClient(SUPABASE_URL, ANON_KEY)
  const { data: userData, error: userError } = await anonClient.auth.getUser(token)
  if (userError || !userData?.user) return json({ error: 'invalid_session' }, 401)

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

  const { data: profile } = await admin.from('profiles').select('is_master').eq('id', userData.user.id).maybeSingle()

  if (!profile?.is_master) {
    const { data: membership } = await admin
      .from('workspace_members')
      .select('workspace_id')
      .eq('workspace_id', workspace_id)
      .eq('user_id', userData.user.id)
      .maybeSingle()
    if (!membership) return json({ error: 'forbidden' }, 403)
  }

  const { data: ws } = await admin.from('workspaces').select('name, reply_to').eq('id', workspace_id).maybeSingle()
  const from = FROM_EMAIL.includes('<') || !ws?.name ? FROM_EMAIL : `${ws.name.replace(/[<>",]/g, '')} <${FROM_EMAIL}>`
  const replyTo = ws?.reply_to ? { reply_to: ws.reply_to } : {}

  // Envío de un recurso de la biblioteca a un lead, con link propio para saber si lo abrió.
  if (isResource) {
    const { data: lead } = await admin.from('leads').select('id, first_name, email').eq('id', lead_id).eq('workspace_id', workspace_id).maybeSingle()
    const { data: resource } = await admin.from('resources').select('*').eq('id', resource_id).eq('workspace_id', workspace_id).maybeSingle()
    if (!lead || !resource) return json({ error: 'not_found' }, 404)
    if (!lead.email) return json({ error: 'lead_without_email' }, 400)

    const fill = (t: string) => t.replace(/\{nombre\}/gi, (lead.first_name ?? '').trim())
    const finalSubject = fill(String(subject || resource.email_subject || resource.title))
    const body = fill(String(message || resource.email_body || `Hola {nombre}, te comparto ${resource.title}.`))

    const { data: send, error: sendError } = await admin
      .from('resource_sends')
      .insert({ workspace_id, resource_id, lead_id })
      .select('token')
      .single()
    if (sendError) return json({ error: sendError.message }, 500)
    const link = `${APP_URL}/r/${send.token}`
    const html =
      `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222">` +
      body.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('') +
      `<p><a href="${link}" style="display:inline-block;background:#222;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Ver ${escapeHtml(resource.title)}</a></p></div>`

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, ...replyTo, to: lead.email, subject: finalSubject, html, text: `${body}\n\n${link}` }),
    })
    if (!res.ok) {
      const detail = await res.text()
      await admin.from('resource_sends').delete().eq('token', send.token)
      return json({ error: detail }, 502)
    }
    await admin.from('lead_emails').insert({ lead_id, workspace_id, template_slot: null, subject: finalSubject, body_html: html, sent_by: userData.user.id })
    await admin.from('sent_files').insert({
      workspace_id,
      lead_id,
      title: resource.title,
      kind: resource.kind === 'presentacion' ? 'presentacion' : 'archivo',
      url: resource.url,
      channel: 'email',
      user_id: userData.user.id,
      resource_send_id: send.token,
    })
    return json({ ok: true, sent: 1, to: lead.email, subject: finalSubject })
  }

  let sent = 0
  const errors: string[] = []
  const results: { to: string; lead_id?: string; ok: boolean; error?: string }[] = []

  for (const item of emails) {
    if (!item?.to || !item?.subject || !item?.html) {
      errors.push('missing_to_subject_or_html')
      results.push({ to: item?.to ?? '', lead_id: item?.lead_id, ok: false, error: 'missing_to_subject_or_html' })
      continue
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        ...replyTo,
        to: item.to,
        subject: item.subject,
        html: item.html,
        text: item.text || stripHtml(item.html),
      }),
    })
    if (res.ok) {
      sent++
      results.push({ to: item.to, lead_id: item.lead_id, ok: true })
      if (item.lead_id) {
        await admin.from('lead_emails').insert({
          lead_id: item.lead_id,
          workspace_id,
          template_slot: item.template_slot ?? null,
          subject: item.subject,
          body_html: item.html,
          sent_by: userData.user.id,
        })
      }
    } else {
      const errText = await res.text()
      errors.push(errText)
      results.push({ to: item.to, lead_id: item.lead_id, ok: false, error: errText })
    }
  }

  return json({ ok: true, sent, failed: emails.length - sent, errors, results })
})
