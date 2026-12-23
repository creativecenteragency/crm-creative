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

// Plantilla con la marca del workspace.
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

// Copia de la plantilla de src/lib/emailTemplate.ts: mantener iguales.
// Un color de marca muy claro (ej. blanco) no sirve para botones ni texto sobre blanco.
function accentColor(...colors: (string | null | undefined)[]): string {
  for (const color of colors) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color ?? '')
    if (!m) continue
    const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16))
    if (0.299 * r + 0.587 * g + 0.114 * b <= 200) return color!
  }
  return '#f98105'
}

type EmailBrand = {
  brand_name?: string | null
  logo_url?: string | null
  primary_color?: string | null
  secondary_color?: string | null
  website?: string | null
  about?: string | null
  contact_email?: string | null
  signature_name?: string | null
  signature_role?: string | null
}

type EmailSender = {
  full_name: string
  role_title?: string | null
  photo_url?: string | null
  email?: string | null
  phone?: string | null
  signature_text?: string | null
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

function esc(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// Layout compartido por todos los emails que salen del CRM. Usa tablas en vez de flex/grid porque Outlook
// de escritorio solo renderiza bien ese modelo, y colores fijos porque el correo no lee hojas de estilo externas.
function wrapBrandedEmail(
  bodyHtml: string,
  branding: EmailBrand | null | undefined,
  workspaceName: string,
  sender?: EmailSender | null,
  unsubscribeUrl?: string
): string {
  const header = branding?.primary_color || '#f98105'
  const accent = accentColor(branding?.secondary_color, branding?.primary_color)
  const brand = esc(branding?.brand_name || workspaceName)
  const lightHeader = header !== accentColor(header)
  const headerInner = branding?.logo_url
    ? `<img src="${branding.logo_url}" alt="${brand}" style="display:inline-block; max-height:48px; max-width:220px; height:auto;" />`
    : `<span style="color:${lightHeader ? '#151515' : '#ffffff'}; font-size:20px; font-weight:700; font-family:${FONT};">${brand}</span>`

  const name = sender?.full_name || branding?.signature_name
  const role = sender ? sender.role_title : branding?.signature_role
  const email = sender?.email || branding?.contact_email
  const site = branding?.website
  const contact = [
    email ? `<a href="mailto:${esc(email)}" style="color:#7d7b78;">${esc(email)}</a>` : '',
    sender?.phone ? esc(sender.phone) : '',
    site ? `<a href="${esc(site)}" style="color:${accent};">${esc(site.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const photo = sender?.photo_url
    ? `<td width="72" valign="top" style="padding-right:14px;"><img src="${esc(sender.photo_url)}" alt="" width="58" height="58" style="display:block; width:58px; height:58px; border-radius:29px; object-fit:cover;" /></td>`
    : ''
  const signatureBlock = name
    ? `<tr><td style="padding:0 32px 28px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #eeece8;"><tr>
        <td style="padding-top:16px;"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${photo}
          <td valign="top" style="font-size:14px; line-height:1.55; color:#151515; font-family:${FONT};">
            <strong>${esc(name)}</strong><br/>
            <span style="color:#7d7b78;">${role ? `${esc(role)} · ` : ''}${brand}</span><br/>
            ${contact ? `<span style="font-size:13px; color:#7d7b78;">${contact}</span>` : ''}
            ${sender?.signature_text ? `<br/><span style="font-size:13px; color:#7d7b78;">${esc(sender.signature_text).replace(/\n/g, '<br/>')}</span>` : ''}
          </td>
        </tr></table></td>
      </tr></table>
    </td></tr>`
    : ''

  const about = branding?.about
    ? `<p style="margin:0 0 4px; font-size:12px; font-weight:700; color:#151515; font-family:${FONT};">Sobre ${brand}</p>
      <p style="margin:0; font-size:12px; line-height:1.6; color:#7d7b78; font-family:${FONT};">${esc(branding.about).replace(/\n/g, '<br/>')}</p>`
    : `<p style="margin:0; font-size:12px; color:#7d7b78; font-family:${FONT};">Enviado por ${brand}</p>`
  const unsubscribe = unsubscribeUrl
    ? `<p style="margin:12px 0 0; font-size:12px; color:#999999; font-family:${FONT};">¿No querés recibir más estos correos? <a href="${unsubscribeUrl}" style="color:#999999;">Darme de baja</a></p>`
    : ''

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${brand}</title>
</head>
<body style="margin:0; padding:0; background:#f4f1ec;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ec;">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px; background:#ffffff; border-radius:14px; overflow:hidden; border:1px solid #eeece8;">
    <tr><td style="background:${header}; padding:26px 32px; text-align:center;${lightHeader ? ' border-bottom:3px solid ' + accent + ';' : ''}">
      ${headerInner}
    </td></tr>
    <tr><td style="padding:32px 32px 24px; color:#151515; font-size:15px; line-height:1.65; font-family:${FONT};">
      ${bodyHtml}
    </td></tr>
    ${signatureBlock}
    <tr><td style="padding:18px 32px; background:#f4f1ec; border-top:1px solid #eeece8;">
      ${about}${unsubscribe}
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`
}

function emailButton(url: string, label: string, color: string): string {
  return `<p style="margin:24px 0"><a href="${url}" style="display:inline-block;background:${color};color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">${esc(label)}</a></p>`
}

// Las imágenes guardadas dentro de la base (data:) no se ven en Gmail: se pasan a un archivo con link público.
// deno-lint-ignore no-explicit-any
async function loadBrand(admin: any, workspaceId: string) {
  const { data: brand } = await admin.from('workspace_branding').select('*').eq('workspace_id', workspaceId).maybeSingle()
  const m = /^data:(image\/(png|jpe?g|gif|webp));base64,(.+)$/s.exec(brand?.logo_url ?? '')
  if (!m) return { brand, inlineLogo: null as string | null }
  const inlineLogo = brand.logo_url as string
  const path = `${workspaceId}/brand/${crypto.randomUUID()}.${m[2] === 'jpeg' ? 'jpg' : m[2]}`
  const bytes = Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0))
  const { error } = await admin.storage.from('resources').upload(path, bytes, { contentType: m[1] })
  if (error) return { brand, inlineLogo: null }
  brand.logo_url = admin.storage.from('resources').getPublicUrl(path).data.publicUrl
  await admin.from('workspace_branding').update({ logo_url: brand.logo_url }).eq('workspace_id', workspaceId)
  return { brand, inlineLogo }
}

// deno-lint-ignore no-explicit-any
async function loadSender(admin: any, workspaceId: string, userId: string | null) {
  if (!userId) return null
  const { data } = await admin.from('sender_profiles').select('*').eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle()
  return data
}

// Variables de personalización: {empresa} o, con texto alternativo si falta el dato, {empresa|tu negocio}.
const VARIABLES = ['nombre', 'primer_nombre', 'empresa', 'tienda', 'website', 'plataforma', 'origen', 'fecha_ingreso', 'consulta']
const LEAD_COLUMNS = 'id, first_name, email, message, created_at, origin_label, source_channel, extra, profile, mkt_tags, unsubscribed_at'

// Primera palabra del nombre, bien capitalizada. Emails, números o iniciales cuentan como vacío.
function firstName(full: string): string {
  const word = full.split(/\s+/)[0] ?? ''
  if (word.length < 2 || /[^\p{L}'’-]/u.test(word)) return ''
  const sameCase = word === word.toLowerCase() || word === word.toUpperCase()
  return sameCase ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word
}

// deno-lint-ignore no-explicit-any
function leadVars(lead: any): Record<string, string> {
  const pick = (...values: unknown[]) => String(values.find((v) => typeof v === 'string' && v.trim()) ?? '').trim()
  const e = lead?.extra ?? {}
  const p = lead?.profile ?? {}
  const origin = pick(lead?.origin_label, lead?.source_channel)
  const message = pick(lead?.message)
  return {
    nombre: pick(lead?.first_name),
    primer_nombre: firstName(pick(lead?.first_name)),
    empresa: pick(e.company, e.Empresa, e.empresa, p.company),
    tienda: pick(p.store_name, e.tienda, e.Tienda),
    website: pick(p.website, e.website, e.web, e.Web, e.url),
    plataforma: pick(p.platform, (lead?.mkt_tags ?? []).find((t: string) => ['Tiendanube', 'Shopify', 'WooCommerce'].includes(t))),
    origen: origin === 'Carga manual' ? '' : origin,
    fecha_ingreso: lead?.created_at
      ? new Date(lead.created_at).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' })
      : '',
    // Consultas vacías, de una palabra o generadas por el sistema no se citan.
    consulta: message.length < 12 || /^descarg[oó] el ebook/i.test(message) ? '' : message,
  }
}

// Reemplaza las variables. "missing" junta las que no tienen dato ni alternativa (o no existen).
function personalize(text: string, vars: Record<string, string>, missing: Set<string>, html: boolean): string {
  return text.replace(/\{([a-z_]+)(?:\|([^{}]*))?\}/gi, (_all, rawName: string, fallback: string | undefined) => {
    const name = rawName.toLowerCase()
    const value = VARIABLES.includes(name) ? vars[name] : ''
    if (value) return html ? escapeHtml(value) : value
    if (fallback !== undefined && VARIABLES.includes(name)) return fallback
    missing.add(name)
    return ''
  })
}

// Bloque opcional después del botón del recurso. Admite HTML simple o texto con saltos de línea.
function postBlock(source: unknown, vars: Record<string, string>, missing: Set<string>): { html: string; text: string } {
  const raw = String(source ?? '').trim()
  if (!raw) return { html: '', text: '' }
  const markup = /<\/?[a-z][^>]*>/i.test(raw)
    ? raw
    : escapeHtml(raw).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')
  const filled = personalize(markup, vars, missing, true)
  return { html: `<div style="margin-top:32px">${filled}</div>`, text: stripHtml(filled) }
}

// Texto del botón: el que se haya escrito o, si no, "Ver <título del recurso>".
function buttonText(source: unknown, title: string, vars: Record<string, string>, missing: Set<string>): string {
  const raw = String(source ?? '').trim()
  return raw ? personalize(raw, vars, missing, false) : `Ver ${title}`
}

const CLIENT_COLUMNS = 'id, name, contact_name, email, website, unsubscribed_at'

// Variables de un cliente de la cartera. {nombre} es la persona de contacto, no el negocio.
// deno-lint-ignore no-explicit-any
function clientVars(client: any): Record<string, string> {
  const contact = String(client?.contact_name ?? '').trim()
  return {
    ...Object.fromEntries(VARIABLES.map((v) => [v, ''])),
    nombre: contact,
    primer_nombre: firstName(contact),
    empresa: String(client?.name ?? '').trim(),
    website: String(client?.website ?? '').trim(),
  }
}

// Asunto, cuerpo, bloque posterior y botón de un destinatario: su texto propio o el de la campaña.
// deno-lint-ignore no-explicit-any
function textsFor(c: any, id: string | null | undefined) {
  const own = (id && c.overrides?.[id]) || {}
  return { subject: String(own.subject ?? c.subject), body: String(own.body_html ?? c.body_html), post: String(own.post_html ?? c.post_html ?? '') }
}

// Datos de varios destinatarios, sean leads o clientes, indexados por su id.
// deno-lint-ignore no-explicit-any
async function loadVars(admin: any, workspaceId: string, leadIds: string[], clientIds: string[]) {
  const vars: Record<string, Record<string, string>> = {}
  for (let i = 0; i < leadIds.length; i += 100) {
    const { data } = await admin.from('leads').select(LEAD_COLUMNS).eq('workspace_id', workspaceId).in('id', leadIds.slice(i, i + 100))
    for (const lead of data ?? []) vars[lead.id] = leadVars(lead)
  }
  for (let i = 0; i < clientIds.length; i += 100) {
    const { data } = await admin.from('clients').select(CLIENT_COLUMNS).eq('workspace_id', workspaceId).in('id', clientIds.slice(i, i + 100))
    for (const client of data ?? []) vars[client.id] = clientVars(client)
  }
  return vars
}

// Cuántos destinatarios quedarían con una frase incompleta, por variable.
// deno-lint-ignore no-explicit-any
async function groupMissing(admin: any, workspaceId: string, c: any) {
  const { data: audience, error } = await admin.rpc('campaign_audience', { p_workspace: workspaceId, p_filter: { ...c.filter, resource_id: c.resource_id ?? null } })
  if (error) throw new Error(error.message)
  // deno-lint-ignore no-explicit-any
  const rows = (audience ?? []) as any[]
  const vars = await loadVars(admin, workspaceId, rows.filter((a) => a.lead_id).map((a) => a.lead_id), rows.filter((a) => a.client_id).map((a) => a.client_id))
  const counts: Record<string, number> = {}
  for (const a of rows) {
    const id = a.client_id ?? a.lead_id
    const texts = textsFor(c, id)
    const missing = new Set<string>()
    for (const t of [texts.subject, texts.body, texts.post, c.button_label ?? '']) personalize(t, vars[id] ?? {}, missing, false)
    for (const name of missing) counts[name] = (counts[name] ?? 0) + 1
  }
  return { total: rows.length, counts }
}

// Envía una campaña en tandas. Con test=true manda una sola prueba al usuario, sin registrar nada.
// deno-lint-ignore no-explicit-any
async function sendCampaign(admin: any, o: any): Promise<Response> {
  // La vista previa también acepta un borrador sin guardar.
  const { data: c } = o.preview && o.draft
    ? { data: o.draft }
    : await admin.from('campaigns').select('*').eq('id', o.campaign_id).eq('workspace_id', o.workspace_id).maybeSingle()
  if (!c) return json({ error: 'not_found' }, 404)
  const branding = o.brand
  const sender = await loadSender(admin, o.workspace_id, c.sender_id ?? o.user.id)
  const { data: resource } = c.resource_id
    ? await admin.from('resources').select('*').eq('id', c.resource_id).eq('workspace_id', o.workspace_id).maybeSingle()
    : { data: null }

  function compose(vars: Record<string, string>, link: string | null, unsubscribeLink: string, id?: string | null) {
    const missing = new Set<string>()
    const texts = textsFor(c, id)
    const content = personalize(texts.body, vars, missing, true)
    const subjectLine = personalize(texts.subject, vars, missing, false)
    const post = postBlock(texts.post, vars, missing)
    const label = resource ? buttonText(c.button_label, resource.title, vars, missing) : ''
    const button = link && resource ? emailButton(link, label, accentColor(branding?.secondary_color, branding?.primary_color)) : ''
    const mail = {
      subject: subjectLine,
      html: wrapBrandedEmail(content + button + post.html, branding, o.workspaceName, sender, unsubscribeLink),
      text: stripHtml(content) + (link ? `\n\n${link}` : '') + (post.text ? `\n\n${post.text}` : '') + `\n\nDarme de baja: ${unsubscribeLink}`,
    }
    return { mail, missing: [...missing], content: stripHtml(content), postContent: post.text, buttonLabel: label }
  }

  // Destinatario elegido para la vista previa o la prueba: un lead o un cliente.
  async function contactVars() {
    if (!o.recipient_id) return null
    const vars = await loadVars(admin, o.workspace_id, [o.recipient_id], [o.recipient_id])
    return vars[o.recipient_id] ?? null
  }
  // Sin contacto elegido se muestra cada variable entre corchetes.
  const sample = Object.fromEntries(VARIABLES.map((v) => [v, `[${v}]`]))

  async function deliver(to: string, mail: { subject: string; html: string; text: string }) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: o.from, ...o.replyTo, to, ...mail }),
    })
    return res.ok ? null : { status: res.status, detail: await res.text() }
  }

  if (o.preview) {
    const vars = await contactVars()
    const { mail, missing, content, postContent, buttonLabel } = compose(vars ?? sample, resource?.url ?? null, `${APP_URL}/baja/prueba`, o.recipient_id)
    const group = c.filter ? await groupMissing(admin, o.workspace_id, c) : null
    return json({ subject: mail.subject, html: mail.html, content, post_content: postContent, button_label: buttonLabel, missing, data: vars, group_total: group?.total, group_missing: group?.counts ?? {} })
  }

  if (o.test) {
    const { mail } = compose((await contactVars()) ?? sample, resource?.url ?? null, `${APP_URL}/baja/prueba`, o.recipient_id)
    const fail = await deliver(o.user.email, { ...mail, subject: `[PRUEBA] ${mail.subject}` })
    return fail ? json({ error: fail.detail }, 502) : json({ ok: true, test_to: o.user.email })
  }

  // La lista se congela al empezar a enviar, y se calcula en ese momento.
  if (c.status === 'borrador') {
    const { data: audience, error } = await admin.rpc('campaign_audience', { p_workspace: o.workspace_id, p_filter: { ...c.filter, resource_id: c.resource_id } })
    if (error) return json({ error: error.message }, 500)
    if (!audience?.length) return json({ error: 'empty_audience' }, 400)
    const group = await groupMissing(admin, o.workspace_id, c)
    if (Object.keys(group.counts).length) return json({ error: 'missing_variables', detail: group.counts }, 400)
    const { data: claimed } = await admin.from('campaigns').update({ status: 'enviando' }).eq('id', c.id).eq('status', 'borrador').select('id')
    if (!claimed?.length) return json({ error: 'already_started' }, 409)
    const rows = audience.map((a: { lead_id: string | null; client_id?: string | null; email: string }) => ({ campaign_id: c.id, workspace_id: o.workspace_id, lead_id: a.lead_id ?? null, client_id: a.client_id ?? null, email: a.email }))
    const { error: insertError } = await admin.from('campaign_recipients').insert(rows)
    if (insertError) return json({ error: insertError.message }, 500)
  }

  const { data: pending } = await admin
    .from('campaign_recipients')
    .select(`id, lead_id, client_id, email, leads(${LEAD_COLUMNS}), clients(${CLIENT_COLUMNS})`)
    .eq('campaign_id', c.id)
    .eq('status', 'pendiente')
    .limit(40)

  let sent = 0
  let failed = 0
  let stopped: string | null = null
  for (const r of pending ?? []) {
    const recipientId = r.client_id ?? r.lead_id
    const target = { lead_id: r.lead_id ?? null, client_id: r.client_id ?? null }
    const vars = r.client_id ? clientVars(r.clients) : leadVars(r.leads)
    if (r.leads?.unsubscribed_at || r.clients?.unsubscribed_at) {
      await admin.from('campaign_recipients').update({ status: 'omitido' }).eq('id', r.id)
      continue
    }
    const unsubscribeLink = `${APP_URL}/baja/${r.id}`
    if (compose(vars, null, unsubscribeLink, recipientId).missing.length) {
      await admin.from('campaign_recipients').update({ status: 'omitido', error: 'Faltan datos para personalizar' }).eq('id', r.id)
      continue
    }
    // Se reserva antes de enviar, para que dos llamadas a la vez no manden el mismo mail.
    const { data: mine } = await admin.from('campaign_recipients').update({ status: 'enviado', sent_at: new Date().toISOString() }).eq('id', r.id).eq('status', 'pendiente').select('id')
    if (!mine?.length) continue
    let token: string | null = null
    if (resource) {
      const { data: s } = await admin.from('resource_sends').insert({ workspace_id: o.workspace_id, resource_id: resource.id, ...target }).select('token').single()
      token = s?.token ?? null
    }
    const { mail } = compose(vars, token ? `${APP_URL}/r/${token}` : null, unsubscribeLink, recipientId)
    const fail = await deliver(r.email, mail)
    if (fail) {
      if (token) await admin.from('resource_sends').delete().eq('token', token)
      // Límite de Resend: queda pendiente para seguir más tarde.
      const limit = fail.status === 429
      await admin.from('campaign_recipients').update({ status: limit ? 'pendiente' : 'error', sent_at: null, error: fail.detail.slice(0, 300) }).eq('id', r.id)
      if (limit) {
        stopped = fail.detail
        break
      }
      failed += 1
      continue
    }
    sent += 1
    await admin.from('campaign_recipients').update({ resource_send_id: token }).eq('id', r.id)
    if (r.lead_id) await admin.from('lead_emails').insert({ lead_id: r.lead_id, workspace_id: o.workspace_id, template_slot: null, subject: mail.subject, body_html: mail.html, sent_by: o.user.id })
    if (resource) {
      await admin.from('sent_files').insert({ workspace_id: o.workspace_id, ...target, title: resource.title, kind: 'archivo', url: resource.url, channel: 'email', note: `Campaña: ${c.name}`, user_id: o.user.id, resource_send_id: token })
    } else if (r.client_id) {
      // Los clientes guardan su historial en los archivos enviados.
      await admin.from('sent_files').insert({ workspace_id: o.workspace_id, client_id: r.client_id, title: `Email: ${mail.subject}`, kind: 'archivo', channel: 'email', note: `Campaña: ${c.name}`, user_id: o.user.id })
    } else {
      await admin.from('lead_interactions').insert({ lead_id: r.lead_id, workspace_id: o.workspace_id, user_id: o.user.id, kind: 'contacto', channel: 'email', occurred_on: new Date().toISOString().slice(0, 10), summary: `Campaña de marketing: ${c.name} — ${mail.subject}`, source: 'marketing' })
    }
    await new Promise((resolve) => setTimeout(resolve, 600))
  }

  const { count } = await admin.from('campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', c.id).eq('status', 'pendiente')
  if (!count) await admin.from('campaigns').update({ status: 'enviada', sent_at: new Date().toISOString() }).eq('id', c.id)
  return json({ ok: true, sent, failed, remaining: count ?? 0, stopped })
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

  const { workspace_id, emails, resource_id, lead_id, subject, message, campaign_id, test, preview, draft, post_html, button_label, content_html, recipient_id } = await req.json().catch(() => ({}))
  const isResource = Boolean(resource_id && lead_id && !campaign_id && !draft)
  if (!workspace_id || (!isResource && !campaign_id && !draft && (!Array.isArray(emails) || emails.length === 0))) {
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
  const { brand, inlineLogo } = await loadBrand(admin, workspace_id)
  const brandName: string = brand?.brand_name || ws?.name || ''
  const from = FROM_EMAIL.includes('<') || !brandName ? FROM_EMAIL : `${brandName.replace(/[<>",]/g, '')} <${FROM_EMAIL}>`
  const replyTo = ws?.reply_to ? { reply_to: ws.reply_to } : {}

  // Envío de un recurso de la biblioteca a un lead, con link propio para saber si lo abrió.
  if (isResource) {
    const { data: lead } = await admin.from('leads').select(LEAD_COLUMNS).eq('id', lead_id).eq('workspace_id', workspace_id).maybeSingle()
    const { data: resource } = await admin.from('resources').select('*').eq('id', resource_id).eq('workspace_id', workspace_id).maybeSingle()
    if (!lead || !resource) return json({ error: 'not_found' }, 404)
    if (!lead.email) return json({ error: 'lead_without_email' }, 400)

    const missing = new Set<string>()
    const vars = leadVars(lead)
    const fill = (t: string) => personalize(t, vars, missing, false)
    const finalSubject = fill(String(subject || resource.email_subject || resource.title))
    // content_html (mismo procesamiento que una campaña) reemplaza al mensaje en texto plano.
    const rich = String(content_html ?? '').trim()
    const markup = !rich || /<\/?[a-z][^>]*>/i.test(rich)
      ? rich
      : escapeHtml(rich).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')
    const richHtml = rich ? personalize(markup, vars, missing, true) : ''
    const body = rich ? stripHtml(richHtml) : fill(String(message || resource.email_body || `Hola {nombre}, te comparto ${resource.title}.`))
    const mainHtml = richHtml || body.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('')

    const post = postBlock(post_html, vars, missing)
    const label = buttonText(button_label, resource.title, vars, missing)

    // El nombre vacío se tolera en un envío individual; el resto no.
    missing.delete('nombre')
    missing.delete('primer_nombre')
    if (preview) return json({ to: lead.email, subject: finalSubject, content: body, content_html: mainHtml, post_content: post.text, button_label: label, missing: [...missing] })
    if (missing.size) return json({ error: 'missing_variables', detail: Object.fromEntries([...missing].map((m) => [m, 1])) }, 400)

    const sender = await loadSender(admin, workspace_id, userData.user.id)
    const compose = (link: string) => wrapBrandedEmail(
      mainHtml +
        emailButton(link, label, accentColor(brand?.secondary_color, brand?.primary_color)) +
        post.html,
      brand,
      brandName,
      sender
    )
    const textFor = (link: string) => `${body}\n\n${link}` + (post.text ? `\n\n${post.text}` : '')

    // Prueba: mismo email, solo al usuario. No se registra nada y el botón va directo al archivo.
    if (test) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, ...replyTo, to: userData.user.email, subject: `[PRUEBA] ${finalSubject}`, html: compose(resource.url), text: textFor(resource.url) }),
      })
      return res.ok ? json({ ok: true, test_to: userData.user.email }) : json({ error: await res.text() }, 502)
    }

    const { data: send, error: sendError } = await admin
      .from('resource_sends')
      .insert({ workspace_id, resource_id, lead_id })
      .select('token')
      .single()
    if (sendError) return json({ error: sendError.message }, 500)
    const link = `${APP_URL}/r/${send.token}`
    const html = compose(link)

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, ...replyTo, to: lead.email, subject: finalSubject, html, text: textFor(link) }),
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

  if (campaign_id || draft) {
    return await sendCampaign(admin, { workspace_id, campaign_id, draft, recipient_id: recipient_id ?? lead_id, preview: Boolean(preview), test: Boolean(test), user: userData.user, from, replyTo, workspaceName: brandName, brand })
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
        html: inlineLogo ? item.html.replaceAll(inlineLogo, brand.logo_url) : item.html,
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
