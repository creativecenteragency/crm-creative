import type { Lead } from '../types/database'

export function renderTemplate(text: string, lead: Lead): string {
  const vars: Record<string, string> = {
    nombre: lead.first_name ?? '',
    apellido: lead.last_name ?? '',
    nombre_completo: `${lead.first_name ?? ''} ${lead.last_name ?? ''}`.trim(),
    email: lead.email ?? '',
    telefono: lead.phone ?? '',
    consulta: lead.inquiry_type ?? '',
    empresa: lead.extra?.company ?? '',
  }
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => vars[key] ?? '')
}

export function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('')
}

// El editor visual de plantillas guarda HTML directamente (vía contentEditable),
// pero plantillas viejas todavía tienen texto plano guardado — esta función
// detecta cuál es cuál para no perder los saltos de línea de las viejas.
function looksLikeHtml(text: string): boolean {
  return /<\/?(p|div|br|b|i|strong|em|a|span|ul|ol|li|h[1-6])[\s>]/i.test(text)
}

export function ensureHtml(text: string): string {
  return looksLikeHtml(text) ? text : textToHtml(text)
}

// Convierte HTML a texto plano para mandar como alternativa junto al HTML.
// No es solo estético: un email multipart (html + text) sin la parte de texto
// es una señal clásica de spam para Gmail/Outlook — esto ayuda a la entregabilidad
// tanto como al lector que tiene el cliente de correo configurado en texto plano.
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<a\s+[^>]*href=["']([^"']*)["'][^>]*>(.*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Un color de marca muy claro (ej. blanco) no sirve para botones ni texto sobre blanco.
export function accentColor(...colors: (string | null | undefined)[]): string {
  for (const color of colors) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color ?? '')
    if (!m) continue
    const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16))
    if (0.299 * r + 0.587 * g + 0.114 * b <= 200) return color!
  }
  return '#f98105'
}

export type EmailBrand = {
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

export type EmailSender = {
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
export function wrapBrandedEmail(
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

export function emailButton(url: string, label: string, color: string): string {
  return `<p style="margin:24px 0"><a href="${url}" style="display:inline-block;background:${color};color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">Ver ${esc(label)}</a></p>`
}
