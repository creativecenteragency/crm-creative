// Edge Function: mcp
//
// Conector MCP del CRM para usarlo conversando desde ChatGPT o Claude ("¿a quién
// tengo que contactar esta semana?", "buscá a Juan Pérez"...).
//
// Seguridad: la autenticación es OAuth 2.1 de Supabase Auth (el cliente MCP abre la
// pantalla /oauth/consent del CRM). Cada consulta corre con la sesión del usuario que
// autorizó, así que las políticas RLS de la base limitan qué clientes y leads ve:
// nadie accede a más de lo que ya ve en el CRM. Esta función necesita Verify JWT
// desactivado (ella misma valida el token) para poder responder el descubrimiento OAuth.
//
// Consulta (listar_clientes, buscar_leads, ver_lead, seguimientos_pendientes, resumen_por_estado) y
// acciones (crear_lead, cambiar_estado, agendar_seguimiento, anotar, calificar_lead) y, para clientes con
// CRM avanzado (workspaces.crm_mode), la ficha completa (actualizar_ficha, registrar_interacciones). Además editar_lead y borrar_registro.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts'

import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@^2.0.0'
import { pipeline } from 'npm:@supabase/middleware@^1.0.0'
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@^1.9.0'
import { z } from 'npm:zod@^4.3.6'

const ESTADOS = ['nuevo', 'contactado', 'reunion', 'cotizado', 'propuesta', 'negociacion', 'ganado', 'perdido'] as const
const COLUMNAS_LEAD =
  'id, workspace_id, created_at, first_name, last_name, email, phone, message, inquiry_type, status, lost_reason, rating, next_contact_at, source_channel, origin_label, external_source, tags, extra, is_spam'

function texto(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] }
}

function recortar(s: string | null, max = 300) {
  if (!s) return s
  return s.length > max ? s.slice(0, max) + '…' : s
}

// Lo que se le devuelve al asistente de cada lead: sin campos técnicos y con el mensaje recortado.
function resumirLead(l: any, clientes: Map<string, string>) {
  return {
    id: l.id,
    cliente: clientes.get(l.workspace_id) ?? l.workspace_id,
    fecha: l.created_at,
    nombre: [l.first_name, l.last_name].filter(Boolean).join(' ') || null,
    email: l.email,
    telefono: l.phone,
    estado: l.status,
    motivo_perdida: l.lost_reason ?? undefined,
    calificacion: l.rating,
    proximo_contacto: l.next_contact_at,
    canal: l.source_channel,
    origen: l.external_source === 'kommo' ? 'Kommo' : (l.origin_label ?? 'Forminator (WordPress)'),
    etiquetas: l.tags?.length ? l.tags : undefined,
    consulta: recortar(l.message ?? l.inquiry_type),
    datos_extra: l.extra && Object.keys(l.extra).length ? l.extra : undefined,
  }
}

Deno.serve(
  pipeline(
    // 1. Descubrimiento OAuth para el cliente MCP, 2. verifica el token y arma un cliente con los permisos del usuario.
    [withOAuthProtectedResource(), withSupabase({ auth: 'user' })],
    async (req, { supabase }) => {
      // Un servidor nuevo por pedido: las Edge Functions no guardan estado.
      const handler = createMcpHandler(() => {
        const server = new McpServer({ name: 'crm-creative', version: '0.21.0' })

        async function enviosDe(columna: 'lead_id' | 'client_id', id: string) {
          const { data } = await supabase
            .from('sent_files')
            .select('id, kind, title, url, sent_on, channel, note')
            .eq(columna, id)
            .order('sent_on', { ascending: false })
            .limit(30)
          return data ?? []
        }

        async function clientes() {
          const { data, error } = await supabase.from('workspaces').select('id, name, stages').order('name')
          if (error) throw new Error(error.message)
          return data ?? []
        }

        // Resuelve un nombre de cliente (parcial, sin importar mayúsculas) a su id.
        async function idDeCliente(nombre: string | undefined) {
          if (!nombre) return null
          const todos = await clientes()
          const n = nombre.trim().toLowerCase()
          const exacto = todos.find((c: any) => c.name.toLowerCase() === n)
          const parciales = todos.filter((c: any) => c.name.toLowerCase().includes(n))
          const elegido = exacto ?? (parciales.length === 1 ? parciales[0] : null)
          if (!elegido) {
            throw new Error(
              parciales.length > 1
                ? 'Hay varios clientes que coinciden con "' + nombre + '": ' + parciales.map((c: any) => c.name).join(', ') + '. Indicá cuál.'
                : 'No encontré el cliente "' + nombre + '". Clientes disponibles: ' + todos.map((c: any) => c.name).join(', ') + '.'
            )
          }
          return elegido.id as string
        }

        server.registerTool(
          'listar_clientes',
          {
            description:
              'Lista los clientes (workspaces) del CRM a los que el usuario tiene acceso, con las etapas que usa cada uno. Usala primero si no sabés cómo se llama un cliente.',
            inputSchema: z.object({}),
            annotations: { readOnlyHint: true },
          },
          async () => {
            const lista = await clientes()
            return texto(lista.map((c: any) => ({ nombre: c.name, etapas: c.stages ?? 'nuevo, contactado, cotizado, ganado, perdido' })))
          }
        )

        server.registerTool(
          'buscar_leads',
          {
            description:
              'Busca leads (consultas/oportunidades). Podés filtrar por cliente, estado y texto (nombre, email, teléfono o consulta). Devuelve los más recientes primero. No incluye spam.',
            inputSchema: z.object({
              cliente: z.string().optional().describe('Nombre del cliente, ej. "Creative Center"'),
              estado: z.enum(ESTADOS).optional(),
              texto: z.string().optional().describe('Texto a buscar en nombre, email, teléfono o consulta'),
              limite: z.number().int().min(1).max(50).default(20),
            }),
            annotations: { readOnlyHint: true },
          },
          async ({ cliente, estado, texto: q, limite }) => {
            const wsId = await idDeCliente(cliente)
            let query = supabase
              .from('leads')
              .select(COLUMNAS_LEAD)
              .eq('is_spam', false)
              .order('created_at', { ascending: false })
              .limit(limite)
            if (wsId) query = query.eq('workspace_id', wsId)
            if (estado) query = query.eq('status', estado)
            if (q) {
              const t = q.replace(/[,()%*]/g, ' ').trim()
              query = query.or(['first_name', 'last_name', 'email', 'phone', 'message'].map((c) => c + '.ilike.%' + t + '%').join(','))
            }
            const { data, error } = await query
            if (error) throw new Error(error.message)
            const nombres = new Map((await clientes()).map((c: any) => [c.id, c.name]))
            return texto({ cantidad: data?.length ?? 0, leads: (data ?? []).map((l: any) => resumirLead(l, nombres)) })
          }
        )

        server.registerTool(
          'ver_lead',
          {
            description: 'Devuelve el detalle completo de un lead por su id: consulta, ficha, historial, notas y llamadas (reuniones de Granola con resumen, notas completas, pendientes, participantes y link).',
            inputSchema: z.object({ id: z.string().uuid() }),
            annotations: { readOnlyHint: true },
          },
          async ({ id }) => {
            const { data, error } = await supabase.from('leads').select(COLUMNAS_LEAD + ', profile').eq('id', id).maybeSingle()
            if (error) throw new Error(error.message)
            if (!data) throw new Error('No encontré ese lead (o no tenés acceso).')
            const { data: historial } = await supabase
              .from('lead_interactions')
              .select('id, kind, channel, occurred_on, summary, link')
              .eq('lead_id', id)
              .order('occurred_on', { ascending: true })
              .limit(50)
            const nombres = new Map((await clientes()).map((c: any) => [c.id, c.name]))
            const { data: notas } = await supabase
              .from('lead_notes')
              .select('id, body, source, created_at')
              .eq('lead_id', id)
              .order('created_at', { ascending: false })
              .limit(10)
            const { data: llamadas } = await supabase
              .from('lead_calls')
              .select('title, meeting_at, summary, notes, tasks, participants, note_url')
              .eq('lead_id', id)
              .order('meeting_at', { ascending: false })
              .limit(10)
            return texto({ ...resumirLead(data, nombres), consulta: data.message ?? data.inquiry_type, ficha: data.profile ?? {}, historial: historial ?? [], notas: notas ?? [], llamadas: llamadas ?? [], envios: await enviosDe('lead_id', id) })
          }
        )

        server.registerTool(
          'seguimientos_pendientes',
          {
            description:
              'Leads con un próximo contacto agendado hasta dentro de N días (por defecto 7), incluidos los vencidos. Excluye ganados, perdidos y spam. Ordenados del más urgente al menos.',
            inputSchema: z.object({
              cliente: z.string().optional(),
              dias: z.number().int().min(0).max(90).default(7),
            }),
            annotations: { readOnlyHint: true },
          },
          async ({ cliente, dias }) => {
            const wsId = await idDeCliente(cliente)
            const hasta = new Date(Date.now() + dias * 86400000).toISOString()
            let query = supabase
              .from('leads')
              .select(COLUMNAS_LEAD)
              .eq('is_spam', false)
              .not('next_contact_at', 'is', null)
              .lte('next_contact_at', hasta)
              .not('status', 'in', '(ganado,perdido)')
              .order('next_contact_at', { ascending: true })
              .limit(50)
            if (wsId) query = query.eq('workspace_id', wsId)
            const { data, error } = await query
            if (error) throw new Error(error.message)
            const nombres = new Map((await clientes()).map((c: any) => [c.id, c.name]))
            return texto({ hoy: new Date().toISOString(), cantidad: data?.length ?? 0, leads: (data ?? []).map((l: any) => resumirLead(l, nombres)) })
          }
        )

        server.registerTool(
          'resumen_por_estado',
          {
            description: 'Cuenta los leads de un cliente por estado (sin spam). Sirve para ver cómo está el embudo.',
            inputSchema: z.object({ cliente: z.string().describe('Nombre del cliente') }),
            annotations: { readOnlyHint: true },
          },
          async ({ cliente }) => {
            const wsId = await idDeCliente(cliente)
            const conteo: Record<string, number> = {}
            let total = 0
            for (let desde = 0; desde < 20000; desde += 1000) {
              const { data, error } = await supabase
                .from('leads')
                .select('status')
                .eq('workspace_id', wsId!)
                .eq('is_spam', false)
                .order('id')
                .range(desde, desde + 999)
              if (error) throw new Error(error.message)
              for (const l of data ?? []) {
                conteo[l.status] = (conteo[l.status] ?? 0) + 1
                total++
              }
              if (!data || data.length < 1000) break
            }
            return texto({ cliente, total, por_estado: conteo })
          }
        )

        // ---------- Acciones (escriben en el CRM; ChatGPT pide confirmación antes de cada una) ----------

        // Etapas que usa el cliente de un lead; null = las clásicas.
        async function etapasDe(workspaceId: string): Promise<string[]> {
          const { data } = await supabase.from('workspaces').select('stages').eq('id', workspaceId).maybeSingle()
          return data?.stages?.length ? data.stages : ['nuevo', 'contactado', 'cotizado', 'ganado', 'perdido']
        }

        async function leadBasico(id: string) {
          const { data, error } = await supabase.from('leads').select('id, workspace_id, status, first_name, last_name').eq('id', id).maybeSingle()
          if (error) throw new Error(error.message)
          if (!data) throw new Error('No encontré ese lead (o no tenés acceso).')
          return data as any
        }

        async function nota(leadId: string, workspaceId: string, body: string) {
          const { error } = await supabase.from('lead_notes').insert({ lead_id: leadId, workspace_id: workspaceId, body, source: 'chatgpt' })
          if (error) throw new Error(error.message)
        }

        const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato AAAA-MM-DD')

        server.registerTool(
          'crear_lead',
          {
            description:
              'Crea un lead nuevo en un cliente (ej. un referido, alguien que escribió por WhatsApp, un contacto de una reunión). Si ya existe un lead con ese email en el cliente, no crea otro y devuelve el existente.',
            inputSchema: z.object({
              cliente: z.string().describe('Nombre del cliente, ej. "Creative Center"'),
              nombre: z.string().min(1).max(120),
              apellido: z.string().max(120).optional(),
              email: z.string().email().optional(),
              telefono: z.string().max(60).optional(),
              empresa: z.string().max(160).optional(),
              como_llego: z.string().max(80).optional().describe('Canal: Referido, WhatsApp, Instagram, LinkedIn, Reunión / evento, Otro'),
              consulta: z.string().max(2000).optional().describe('Qué necesita o qué se habló'),
              estado: z.enum(ESTADOS).optional(),
              proximo_contacto: FECHA.optional(),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false },
          },
          async (a) => {
            const wsId = await idDeCliente(a.cliente)
            if (!wsId) throw new Error('Falta indicar el cliente.')
            const etapas = await etapasDe(wsId)
            const estado = a.estado ?? etapas[0]
            if (!etapas.includes(estado)) throw new Error('Ese cliente no usa la etapa "' + estado + '". Etapas: ' + etapas.join(', '))
            if (a.email) {
              const { data: dup } = await supabase.from('leads').select(COLUMNAS_LEAD).eq('workspace_id', wsId).ilike('email', a.email).limit(1)
              if (dup && dup.length) {
                const nombres = new Map((await clientes()).map((c: any) => [c.id, c.name]))
                return texto({ creado: false, motivo: 'Ya existía un lead con ese email; no se creó otro.', lead: resumirLead(dup[0], nombres) })
              }
            }
            const { data, error } = await supabase
              .from('leads')
              .insert({
                workspace_id: wsId,
                first_name: a.nombre,
                last_name: a.apellido ?? null,
                email: a.email ?? null,
                phone: a.telefono ?? null,
                message: a.consulta ?? null,
                extra: a.empresa ? { Empresa: a.empresa } : {},
                source_channel: a.como_llego ?? 'Chat',
                origin_label: 'Carga manual',
                status: estado,
                next_contact_at: a.proximo_contacto ? a.proximo_contacto + 'T12:00:00-03:00' : null,
              })
              .select(COLUMNAS_LEAD)
              .single()
            if (error) throw new Error(error.message)
            const nombres = new Map((await clientes()).map((c: any) => [c.id, c.name]))
            return texto({ creado: true, lead: resumirLead(data, nombres) })
          }
        )

        server.registerTool(
          'cambiar_estado',
          {
            description:
              'Cambia la etapa de un lead (ej. de contactado a reunión). Deja una nota automática con el cambio. Al pasarlo a perdido, preguntá el motivo y enviá motivo_perdida: sin_respuesta, no_ahora, precio, otra_agencia (todos recontactables), no_califica o cerro_no_contactar (no contactar). También sirve para cargar el motivo de un lead ya perdido.',
            inputSchema: z.object({
              id: z.string().uuid(),
              estado: z.enum(ESTADOS),
              motivo_perdida: z.enum(['sin_respuesta', 'no_ahora', 'precio', 'otra_agencia', 'no_califica', 'cerro_no_contactar']).optional(),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
          },
          async ({ id, estado, motivo_perdida }) => {
            const lead = await leadBasico(id)
            const etapas = await etapasDe(lead.workspace_id)
            if (!etapas.includes(estado)) throw new Error('Ese cliente no usa la etapa "' + estado + '". Etapas: ' + etapas.join(', '))
            const motivo = estado === 'perdido' ? motivo_perdida : undefined
            if (lead.status === estado && !motivo) return texto({ id, estado, sin_cambios: true })
            const { error } = await supabase
              .from('leads')
              .update({ status: estado, ...(motivo ? { lost_reason: motivo } : {}) })
              .eq('id', id)
            if (error) throw new Error(error.message)
            await nota(id, lead.workspace_id, 'Estado: ' + lead.status + ' → ' + estado + (motivo ? ' (motivo: ' + motivo + ')' : ''))
            return texto({ id, estado_anterior: lead.status, estado, motivo_perdida: motivo })
          }
        )

        server.registerTool(
          'agendar_seguimiento',
          {
            description: 'Fija la fecha del próximo contacto de un lead. Con "motivo" deja además una nota.',
            inputSchema: z.object({ id: z.string().uuid(), fecha: FECHA, motivo: z.string().max(500).optional() }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
          },
          async ({ id, fecha, motivo }) => {
            const lead = await leadBasico(id)
            const { error } = await supabase.from('leads').update({ next_contact_at: fecha + 'T12:00:00-03:00' }).eq('id', id)
            if (error) throw new Error(error.message)
            if (motivo) await nota(id, lead.workspace_id, 'Próximo contacto ' + fecha + ': ' + motivo)
            return texto({ id, proximo_contacto: fecha })
          }
        )

        server.registerTool(
          'anotar',
          {
            description: 'Agrega una nota al historial de un lead (qué se habló, qué quedó pendiente).',
            inputSchema: z.object({ id: z.string().uuid(), texto: z.string().min(1).max(2000) }),
            annotations: { readOnlyHint: false, destructiveHint: false },
          },
          async ({ id, texto: cuerpo }) => {
            const lead = await leadBasico(id)
            await nota(id, lead.workspace_id, cuerpo)
            return texto({ id, nota_guardada: true })
          }
        )

        server.registerTool(
          'calificar_lead',
          {
            description: 'Califica un lead como bueno, regular o malo.',
            inputSchema: z.object({ id: z.string().uuid(), calificacion: z.enum(['bueno', 'regular', 'malo']) }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
          },
          async ({ id, calificacion }) => {
            await leadBasico(id)
            const { error } = await supabase.from('leads').update({ rating: calificacion }).eq('id', id)
            if (error) throw new Error(error.message)
            return texto({ id, calificacion })
          }
        )

        server.registerTool(
          'actualizar_ficha',
          {
            description:
              'Completa o corrige la ficha avanzada de un lead (solo clientes con CRM avanzado, como Creative Center). Solo se modifican los campos que se envían; los demás quedan igual. Cada valor es texto libre tal como lo dijo la persona (ej. presupuesto "$3.000.000 ARS, con posibilidad de escalar").',
            inputSchema: z.object({
              id: z.string().uuid(),
              empresa: z.string().max(160).optional(),
              sitio_web: z.string().max(300).optional(),
              plataforma: z.string().max(80).optional().describe('Tiendanube, Shopify, WooCommerce, etc.'),
              responsable: z.string().max(120).optional(),
              presupuesto_publicitario: z.string().max(200).optional(),
              ventas_mensuales: z.string().max(200).optional(),
              necesidades: z.array(z.string().max(200)).max(20).optional().describe('Reemplaza la lista de necesidades comerciales'),
              proxima_accion: z.string().max(300).optional(),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
          },
          async (a) => {
            const lead = await leadBasico(a.id)
            const { data: ws } = await supabase.from('workspaces').select('crm_mode').eq('id', lead.workspace_id).maybeSingle()
            if (ws?.crm_mode !== 'advanced') throw new Error('Este cliente usa el CRM básico: no tiene ficha avanzada. Usá anotar para dejar el dato.')
            const { data: actual } = await supabase.from('leads').select('profile').eq('id', a.id).maybeSingle()
            const cambios: Record<string, unknown> = {}
            if (a.empresa !== undefined) cambios.company = a.empresa
            if (a.sitio_web !== undefined) cambios.website = a.sitio_web
            if (a.plataforma !== undefined) cambios.platform = a.plataforma
            if (a.responsable !== undefined) cambios.owner = a.responsable
            if (a.presupuesto_publicitario !== undefined) cambios.ad_budget = a.presupuesto_publicitario
            if (a.ventas_mensuales !== undefined) cambios.monthly_sales = a.ventas_mensuales
            if (a.necesidades !== undefined) cambios.needs = a.necesidades
            if (a.proxima_accion !== undefined) cambios.next_action = a.proxima_accion
            const profile = { ...(actual?.profile ?? {}), ...cambios }
            const { error } = await supabase.from('leads').update({ profile }).eq('id', a.id)
            if (error) throw new Error(error.message)
            return texto({ id: a.id, ficha: profile })
          }
        )

        server.registerTool(
          'registrar_interacciones',
          {
            description:
              'Agrega una o varias interacciones a la línea de tiempo de un lead (solo clientes con CRM avanzado). Sirve para reconstruir el historial de una vez: ingreso, primer contacto, respuesta, reunión, propuesta (con enlace). Cada una con su fecha real.',
            inputSchema: z.object({
              id: z.string().uuid(),
              interacciones: z
                .array(
                  z.object({
                    tipo: z.enum(['ingreso', 'contacto', 'respuesta', 'reunion', 'propuesta', 'seguimiento', 'otro']),
                    canal: z.enum(['whatsapp', 'email', 'llamada', 'reunion', 'instagram', 'linkedin', 'otro']).optional().describe('Por dónde fue la interacción'),
                    fecha: FECHA,
                    resumen: z.string().min(1).max(1000),
                    enlace: z.string().url().optional(),
                  })
                )
                .min(1)
                .max(30),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false },
          },
          async ({ id, interacciones }) => {
            const lead = await leadBasico(id)
            const { data: ws } = await supabase.from('workspaces').select('crm_mode').eq('id', lead.workspace_id).maybeSingle()
            if (ws?.crm_mode !== 'advanced') throw new Error('Este cliente usa el CRM básico: no tiene línea de tiempo. Usá anotar.')
            const filas = interacciones.map((i) => ({
              lead_id: id,
              workspace_id: lead.workspace_id,
              kind: i.tipo,
              channel: i.canal ?? null,
              occurred_on: i.fecha,
              summary: i.resumen,
              link: i.enlace ?? null,
              source: 'chatgpt',
            }))
            const { error } = await supabase.from('lead_interactions').insert(filas)
            if (error) throw new Error(error.message)
            return texto({ id, agregadas: filas.length })
          }
        )

        server.registerTool(
          'editar_lead',
          {
            description:
              'Corrige los datos de contacto de un lead existente (nombre, apellido, email, teléfono, mensaje original) o lo marca/desmarca como spam. Solo cambia los campos que se envían.',
            inputSchema: z.object({
              id: z.string().uuid(),
              nombre: z.string().min(1).max(120).optional(),
              apellido: z.string().max(120).optional(),
              email: z.string().email().optional(),
              telefono: z.string().max(60).optional(),
              mensaje: z.string().max(4000).optional(),
              spam: z.boolean().optional(),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
          },
          async (a) => {
            await leadBasico(a.id)
            const cambios: Record<string, unknown> = {}
            if (a.nombre !== undefined) cambios.first_name = a.nombre
            if (a.apellido !== undefined) cambios.last_name = a.apellido
            if (a.email !== undefined) cambios.email = a.email
            if (a.telefono !== undefined) cambios.phone = a.telefono
            if (a.mensaje !== undefined) cambios.message = a.mensaje
            if (a.spam !== undefined) cambios.is_spam = a.spam
            if (!Object.keys(cambios).length) throw new Error('No indicaste ningún campo para cambiar.')
            const { error } = await supabase.from('leads').update(cambios).eq('id', a.id)
            if (error) throw new Error(error.message)
            return texto({ id: a.id, actualizado: Object.keys(cambios) })
          }
        )

        server.registerTool(
          'borrar_registro',
          {
            description:
              'Borra una nota o una interacción de la línea de tiempo cargada por error (usá el id que devuelve ver_lead). No se puede deshacer. No borra leads. Solo se pueden borrar los registros propios.',
            inputSchema: z.object({ tipo: z.enum(['nota', 'interaccion']), id: z.string().uuid() }),
            annotations: { readOnlyHint: false, destructiveHint: true },
          },
          async ({ tipo, id }) => {
            const tabla = tipo === 'nota' ? 'lead_notes' : 'lead_interactions'
            const { data, error } = await supabase.from(tabla).delete().eq('id', id).select('id')
            if (error) throw new Error(error.message)
            if (!data || !data.length) throw new Error('No se borró nada: no existe o no es tuyo.')
            return texto({ borrado: true, tipo, id })
          }
        )

        // ---------- Cartera de clientes y oportunidades comerciales (CRM avanzado) ----------

        const MONEDA = z.enum(['ARS', 'USD'])
        const ETAPAS_OPP = ['detectada', 'propuesta', 'negociacion', 'ganada', 'perdida'] as const

        function resumirCliente(c: any, abiertas: number) {
          return {
            id: c.id,
            nombre: c.name,
            estado: c.status,
            contacto: c.contact_name,
            email: c.email,
            telefono: c.phone,
            web: c.website,
            desde: c.since,
            baja: c.ended_on,
            motivo_baja: c.end_reason,
            industrias: c.industries,
            publico: c.audience,
            servicios_fee: c.fee_services,
            servicios_one_shot: c.oneshot_services,
            abono_mensual: c.monthly_fee,
            moneda: c.fee_currency,
            notas: c.notes,
            oportunidades_abiertas: abiertas,
          }
        }

        function resumirOpp(o: any, quien: string | null) {
          return {
            id: o.id,
            titulo: o.title,
            para: quien,
            cliente_id: o.client_id,
            lead_id: o.lead_id,
            servicio: o.service,
            monto: o.amount,
            moneda: o.currency,
            mensual: o.recurring,
            etapa: o.stage,
            cierre_estimado: o.expected_close,
            link_propuesta: o.proposal_url,
            proximo_paso: o.next_step,
            motivo_perdida: o.lost_reason,
            notas: o.notes,
            proximo_contacto: o.next_contact_at,
          }
        }

        server.registerTool(
          'ver_cliente',
          {
            description:
              'Contexto completo de un cliente de la cartera por su id (usar cartera_clientes para obtenerlo): datos, llamadas con sus notas completas (de Granola), oportunidades y propuestas/archivos enviados. Para ver llamadas más viejas usar antes_de.',
            inputSchema: z.object({
              id: z.string().uuid(),
              cantidad: z.number().int().min(1).max(10).default(3).describe('Cuántas llamadas traer, de la más reciente hacia atrás'),
              antes_de: FECHA.optional(),
            }),
            annotations: { readOnlyHint: true },
          },
          async (a) => {
            const { data: c, error } = await supabase.from('clients').select('*').eq('id', a.id).maybeSingle()
            if (error) throw new Error(error.message)
            if (!c) throw new Error('No encontré ese cliente (o no tenés acceso).')
            let q = supabase
              .from('lead_calls')
              .select('title, meeting_at, summary, notes, tasks, participants, note_url')
              .eq('client_id', a.id)
              .order('meeting_at', { ascending: false })
              .limit(a.cantidad ?? 3)
            if (a.antes_de) q = q.lt('meeting_at', a.antes_de)
            const { data: llamadas } = await q
            const { data: opps } = await supabase.from('opportunities').select('id, title, stage, amount, currency, next_contact_at').eq('client_id', a.id)
            return texto({ ...c, llamadas: llamadas ?? [], oportunidades: opps ?? [], envios: await enviosDe('client_id', a.id) })
          }
        )

        server.registerTool(
          'listar_recursos',
          {
            description:
              'Biblioteca de recursos de marketing (ebooks, briefs, casos, novedades) que se pueden enviar a leads por email: id, nombre, tipo, descripción, etiquetas y link.',
            inputSchema: z.object({ cliente: z.string().describe('Nombre del workspace, ej: Creative Center') }),
            annotations: { readOnlyHint: true },
          },
          async (a) => {
            const ws = await idDeCliente(a.cliente)
            const { data, error } = await supabase
              .from('resources')
              .select('id, title, kind, description, tags, url, email_subject, email_body')
              .eq('workspace_id', ws!)
              .order('created_at', { ascending: false })
            if (error) throw new Error(error.message)
            return texto(data ?? [])
          }
        )

        server.registerTool(
          'enviar_recurso',
          {
            description:
              'Envía por email un recurso de la biblioteca a un lead. SIEMPRE llamar primero con confirmado=false, mostrarle al usuario destinatario, asunto y texto, y solo si lo aprueba volver a llamar con confirmado=true. Con modo_prueba=true y confirmado=true el email va solo a la casilla del usuario (nunca al lead), con los datos del lead y sin registrar nada. Las respuestas llegan a la casilla de la agencia. El envío queda en el historial del lead.',
            inputSchema: z.object({
              lead_id: z.string().uuid(),
              recurso_id: z.string().uuid(),
              asunto: z.string().max(200).optional(),
              mensaje: z.string().max(4000).optional().describe('Texto del email; admite variables como {nombre} o {empresa|tu negocio}. El botón al recurso se agrega solo.'),
              contenido_html: z
                .string()
                .max(20000)
                .optional()
                .describe('Opcional. Cuerpo en HTML simple con estilos inline (negritas, enlaces, colores, tamaños, espaciados), igual que en preparar_campana: sin html/head/body; encabezado, botón y firma los agrega el CRM. Si se envía, reemplaza a mensaje. Admite las mismas variables.'),
              texto_boton: z.string().max(60).optional().describe('Texto del botón del recurso. Por defecto "Ver <título>".'),
              contenido_post_recurso_html: z.string().max(20000).optional().describe('Opcional. HTML simple que va después del botón del recurso y antes de la firma. Admite las mismas variables.'),
              confirmado: z.boolean().default(false),
              modo_prueba: z.boolean().default(false).describe('true = enviar la prueba solo al usuario autenticado, no al lead.'),
            }),
            annotations: { destructiveHint: true, openWorldHint: true },
          },
          async (a) => {
            const { data: lead } = await supabase.from('leads').select('workspace_id, first_name, email, lost_reason, unsubscribed_at').eq('id', a.lead_id).maybeSingle()
            if (!lead) throw new Error('No encontré ese lead (o no tenés acceso).')
            if (!lead.email) throw new Error('El lead no tiene email.')
            const { data: r } = await supabase.from('resources').select('*').eq('id', a.recurso_id).eq('workspace_id', lead.workspace_id).maybeSingle()
            if (!r) throw new Error('No encontré ese recurso.')
            const asunto = a.asunto || r.email_subject || r.title
            const mensaje = a.mensaje || r.email_body || `Hola {nombre}, te comparto ${r.title}.`
            if (!a.confirmado) {
              const vista = await enviarCampana({ workspace_id: lead.workspace_id, lead_id: a.lead_id, resource_id: a.recurso_id, subject: asunto, message: mensaje, content_html: a.contenido_html, post_html: a.contenido_post_recurso_html, button_label: a.texto_boton, preview: true })
              const aviso = ['no_califica', 'cerro_no_contactar'].includes(lead.lost_reason) || lead.unsubscribed_at ? 'ATENCIÓN: este lead está marcado como "no contactar" o se dio de baja.' : undefined
              return texto({
                enviado: false,
                aviso,
                vista_previa: { para: vista.to, asunto: vista.subject, mensaje: vista.content, contenido_html: vista.content_html, recurso: r.title, texto_boton: vista.button_label, contenido_post_recurso: vista.post_content || null },
                variables_sin_dato: vista.missing,
                siguiente: a.modo_prueba ? 'Volvé a llamar con modo_prueba=true y confirmado=true para recibir la prueba.' : 'Pedí aprobación y volvé a llamar con confirmado=true.',
              })
            }
            const { data: enviado, error } = await supabase.functions.invoke('send-lead-email', {
              body: { test: a.modo_prueba, workspace_id: lead.workspace_id, lead_id: a.lead_id, resource_id: a.recurso_id, subject: asunto, message: mensaje, content_html: a.contenido_html, post_html: a.contenido_post_recurso_html, button_label: a.texto_boton },
            })
            if (error) {
              const detalle = await (error as any).context?.text?.().catch(() => '')
              throw new Error('No se pudo enviar: ' + (detalle || error.message))
            }
            if (a.modo_prueba) {
              return texto({ modo_prueba: true, enviado_a: enviado.test_to, asunto: `[PRUEBA] ${asunto}`, al_lead: 'No se le envió nada ni se registró en su historial.' })
            }
            return texto({ enviado: true, para: lead.email, asunto })
          }
        )

        const FILTRO = z
          .object({
            lead_ids: z.array(z.string().uuid()).max(500).optional().describe('Leads puntuales'),
            cliente_ids: z.array(z.string().uuid()).max(500).optional().describe('Clientes puntuales de la cartera (ids de cartera_clientes)'),
            estados_clientes: z
              .array(z.enum(['activa', 'recurrente', 'en_trabajo', 'finalizado', 'no_activo', 'baja']))
              .optional()
              .describe('Todos los clientes de la cartera en esos estados'),
            motivos: z.array(z.enum(['sin_respuesta', 'no_ahora', 'precio', 'otra_agencia'])).optional().describe('Motivo de pérdida'),
            estados: z.array(z.enum(ESTADOS)).optional(),
            etiquetas: z.array(z.string()).optional().describe('Entre categorías distintas exige todas; dentro de una categoría alcanza con una'),
            excluir_etiquetas: z.array(z.string()).optional(),
          })
          .describe('Grupo de destinatarios. Vacío = todos los leads contactables (nunca clientes). Si se eligen lead_ids, cliente_ids o estados_clientes sin motivos, estados ni etiquetas, entran solo esos. Los "no contactar", las bajas y el spam quedan siempre afuera; un lead ganado solo entra si se lo elige por id.')
        const aFiltro = (f: any) => ({ lead_ids: f?.lead_ids ?? [], client_ids: f?.cliente_ids ?? [], client_statuses: f?.estados_clientes ?? [], reasons: f?.motivos ?? [], statuses: f?.estados ?? [], tags: f?.etiquetas ?? [], exclude_tags: f?.excluir_etiquetas ?? [] })

        async function audiencia(ws: string, filtro: Record<string, unknown>, recursoId?: string | null) {
          const { data, error } = await supabase.rpc('campaign_audience', { p_workspace: ws, p_filter: { ...filtro, resource_id: recursoId ?? '' } })
          if (error) throw new Error(error.message)
          return (data ?? []) as any[]
        }
        async function campana(id: string) {
          const { data, error } = await supabase.from('campaigns').select('*').eq('id', id).maybeSingle()
          if (error) throw new Error(error.message)
          if (!data) throw new Error('No encontré esa campaña.')
          return data
        }
        const idDe = (p: any) => p?.client_id ?? p?.lead_id
        // Quiénes quedaron afuera de lo que se pidió, y por qué.
        async function afuera(ws: string, filtro: any, personas: any[]) {
          const dentro = new Set(personas.map(idDe))
          const [l, c] = await Promise.all([
            filtro.lead_ids.length ? supabase.from('leads').select('id, first_name, email, unsubscribed_at').eq('workspace_id', ws).in('id', filtro.lead_ids) : { data: [] },
            filtro.client_ids.length || filtro.client_statuses.length ? supabase.from('clients').select('id, name, status, email, unsubscribed_at').eq('workspace_id', ws) : { data: [] },
          ])
          const clientes = ((c.data ?? []) as any[]).filter((x) => filtro.client_ids.includes(x.id) || filtro.client_statuses.includes(x.status))
          const encontrados = [...((l.data ?? []) as any[]), ...clientes]
          const salida = encontrados
            .filter((x) => !dentro.has(x.id))
            .map((x) => ({ id: x.id, nombre: x.name ?? x.first_name, motivo: !x.email ? 'sin email cargado' : x.unsubscribed_at ? 'dado de baja' : 'no contactable, email repetido o ya recibió este recurso' }))
          const ids = new Set(encontrados.map((x) => x.id))
          for (const id of [...filtro.lead_ids, ...filtro.client_ids]) if (!ids.has(id)) salida.push({ id, nombre: null, motivo: 'no encontrado' })
          return salida
        }
        async function previa(c: any, destinatarioId?: string) {
          const id = destinatarioId ?? idDe((await audiencia(c.workspace_id, c.filter, c.resource_id))[0])
          const r = await enviarCampana({ workspace_id: c.workspace_id, campaign_id: c.id, preview: true, draft: c, recipient_id: id })
          return {
            destinatario_id: id,
            tiene_texto_propio: Boolean(c.overrides?.[id]),
            asunto: r.subject,
            contenido: r.content,
            contenido_post_recurso: r.post_content || null,
            texto_boton: r.button_label || null,
            datos_del_contacto: r.data,
            variables_sin_dato_para_este_contacto: r.missing,
            destinatarios: r.group_total,
            contactos_sin_dato_por_variable: r.group_missing,
          }
        }
        async function enviarCampana(body: Record<string, unknown>) {
          const { data, error } = await supabase.functions.invoke('send-lead-email', { body })
          if (error) {
            const detalle = await (error as any).context?.text?.().catch(() => '')
            throw new Error('No se pudo enviar: ' + (detalle || error.message))
          }
          return data as any
        }

        server.registerTool(
          'panorama_marketing',
          {
            description:
              'Panorama para decidir a quién enviar qué: catálogo de etiquetas, cuántos contactos hay por etiqueta y por motivo de pérdida, y los recursos disponibles con sus etiquetas.',
            inputSchema: z.object({ cliente: z.string().describe('Nombre del workspace, ej: Creative Center') }),
            annotations: { readOnlyHint: true },
          },
          async (a) => {
            const ws = (await idDeCliente(a.cliente))!
            const [personas, { data: etiquetas }, { data: recursos }] = await Promise.all([
              audiencia(ws, {}),
              supabase.from('marketing_tags').select('name, category').eq('workspace_id', ws).order('category'),
              supabase.from('resources').select('id, title, kind, tags').eq('workspace_id', ws),
            ])
            return texto({
              contactables: personas.length,
              etiquetas: (etiquetas ?? []).map((t: any) => ({ nombre: t.name, categoria: t.category, contactos: personas.filter((p) => p.mkt_tags.includes(t.name)).length })),
              por_motivo: ['sin_respuesta', 'no_ahora', 'precio', 'otra_agencia'].map((m) => ({ motivo: m, contactos: personas.filter((p) => p.lost_reason === m).length })),
              recursos,
            })
          }
        )

        server.registerTool(
          'listar_contactos_marketing',
          {
            description: 'Contactos de un grupo, con sus etiquetas y los recursos que ya recibieron. Con recurso_id excluye a quienes ya recibieron ese recurso.',
            inputSchema: z.object({ cliente: z.string(), filtro: FILTRO.optional(), recurso_id: z.string().uuid().optional() }),
            annotations: { readOnlyHint: true },
          },
          async (a) => {
            const ws = (await idDeCliente(a.cliente))!
            const personas = await audiencia(ws, aFiltro(a.filtro), a.recurso_id)
            const { data: envios } = await supabase.from('resource_sends').select('lead_id, resources(title)').eq('workspace_id', ws)
            return texto({
              total: personas.length,
              contactos: personas.map((p) => ({
                lead_id: p.lead_id,
                nombre: p.name,
                email: p.email,
                motivo: p.lost_reason ?? undefined,
                etiquetas: p.mkt_tags,
                ya_recibio: (envios ?? []).filter((e: any) => e.lead_id === p.lead_id).map((e: any) => e.resources?.title),
              })),
            })
          }
        )

        server.registerTool(
          'etiquetar_leads',
          {
            description: 'Agrega o quita etiquetas de marketing a varios leads. Usar solo etiquetas del catálogo (ver panorama_marketing) y solo con datos que consten.',
            inputSchema: z.object({ lead_ids: z.array(z.string().uuid()).min(1).max(200), agregar: z.array(z.string()).default([]), quitar: z.array(z.string()).default([]) }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
          },
          async (a) => {
            const { data, error } = await supabase.rpc('tag_leads', { p_ids: a.lead_ids, p_add: a.agregar, p_remove: a.quitar })
            if (error) throw new Error(error.message)
            return texto({ leads_actualizados: data })
          }
        )

        server.registerTool(
          'crear_etiqueta',
          {
            description: 'Suma una etiqueta al catálogo de marketing. Categorías: plataforma, rubro, situacion, interes.',
            inputSchema: z.object({ cliente: z.string(), nombre: z.string().min(1).max(60), categoria: z.enum(['plataforma', 'rubro', 'situacion', 'interes']) }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
          },
          async (a) => {
            const ws = (await idDeCliente(a.cliente))!
            const { error } = await supabase.from('marketing_tags').insert({ workspace_id: ws, name: a.nombre.trim(), category: a.categoria })
            if (error) throw new Error(error.code === '23505' ? 'Esa etiqueta ya existe.' : error.message)
            return texto({ creada: a.nombre })
          }
        )

        server.registerTool(
          'guardar_recurso',
          {
            description:
              'Agrega a la biblioteca un recurso que ya está publicado en un link (video, tutorial, noticia, ebook). Para subir un archivo se usa el CRM. Las etiquetas indican para quién es.',
            inputSchema: z.object({
              cliente: z.string(),
              titulo: z.string().min(1).max(200),
              tipo: z.enum(['ebook', 'brief', 'caso', 'video', 'tutorial', 'novedad', 'presentacion', 'otro']),
              link: z.string().url().startsWith('http'),
              descripcion: z.string().max(1000).optional(),
              etiquetas: z.array(z.string()).optional(),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
          },
          async (a) => {
            const ws = (await idDeCliente(a.cliente))!
            const { data, error } = await supabase
              .from('resources')
              .insert({ workspace_id: ws, title: a.titulo, kind: a.tipo, url: a.link, description: a.descripcion ?? null, tags: a.etiquetas ?? [] })
              .select('id')
              .single()
            if (error) throw new Error(error.message)
            return texto({ guardado: true, recurso_id: data.id })
          }
        )

        server.registerTool(
          'ver_identidad_institucional',
          {
            description:
              'Datos de marca de la agencia: nombre, logo, sitio, descripción, servicios, colores y email. La plantilla de email ya los aplica sola: no hay que escribirlos ni diseñar encabezado, firma o pie.',
            inputSchema: z.object({ cliente: z.string().describe('Nombre del workspace, ej: Creative Center') }),
            annotations: { readOnlyHint: true },
          },
          async (a) => {
            const ws = (await idDeCliente(a.cliente))!
            const { data: b, error } = await supabase.from('workspace_branding').select('*').eq('workspace_id', ws).maybeSingle()
            if (error) throw new Error(error.message)
            return texto({
              nombre_comercial: b?.brand_name,
              logo: b?.logo_url?.startsWith('http') ? b.logo_url : b?.logo_url ? 'cargado' : null,
              sitio_web: b?.website,
              descripcion: b?.about,
              servicios: b?.services,
              color_principal: b?.primary_color,
              color_secundario: b?.secondary_color,
              email_contacto: b?.contact_email,
            })
          }
        )

        server.registerTool(
          'ver_perfil_remitente',
          {
            description: 'Firmas disponibles para enviar emails (nombre, cargo, foto, email, teléfono) con su remitente_id.',
            inputSchema: z.object({ cliente: z.string() }),
            annotations: { readOnlyHint: true },
          },
          async (a) => {
            const ws = (await idDeCliente(a.cliente))!
            const { data, error } = await supabase
              .from('sender_profiles')
              .select('remitente_id:user_id, nombre:full_name, cargo:role_title, foto:photo_url, email, telefono:phone, texto_firma:signature_text')
              .eq('workspace_id', ws)
            if (error) throw new Error(error.message)
            return texto(data ?? [])
          }
        )

        server.registerTool(
          'preparar_campana',
          {
            description:
              'Crea (o modifica, con campana_id) el BORRADOR de una campaña de email a un grupo. No envía nada. Escribir contenido_html simple (p, ul, li, strong, a, h2), sin html/head/body ni estilos de marco: el CRM agrega encabezado con logo, colores, firma, botón al recurso y link de baja. Orden del email: contenido_html, botón del recurso, contenido_post_recurso_html, firma. Lo que deba ir después del botón va solo en contenido_post_recurso_html, sin repetirlo en contenido_html. Se pueden usar variables (ver listar_variables_campana), siempre con texto alternativo: {empresa|tu negocio}. Tono de la agencia: cercano, profesional, en español rioplatense. Después mostrar al usuario asunto, texto y cantidad de destinatarios.',
            inputSchema: z.object({
              cliente: z.string(),
              campana_id: z.string().uuid().optional(),
              nombre: z.string().min(1).max(120).describe('Nombre interno'),
              asunto: z.string().min(1).max(200),
              contenido_html: z.string().min(1).max(20000),
              texto_boton: z.string().max(60).optional().describe('Texto del botón del recurso. Por defecto "Ver <título>". Admite variables. Si se omite al modificar, se conserva; vacío vuelve al texto por defecto.'),
              contenido_post_recurso_html: z
                .string()
                .max(20000)
                .optional()
                .describe('Opcional. HTML simple que va después del botón del recurso y antes de la firma. Admite las mismas variables. Si se omite al modificar, se conserva; con texto vacío, se borra.'),
              recurso_id: z.string().uuid().optional(),
              remitente_id: z.string().uuid().optional().describe('Firma a usar (ver_perfil_remitente). Por defecto, la del usuario.'),
              filtro: FILTRO,
              personalizaciones: z
                .array(
                  z.object({
                    destinatario_id: z.string().uuid().describe('Id del lead o cliente'),
                    asunto: z.string().max(200).optional(),
                    contenido_html: z.string().max(20000).optional(),
                    contenido_post_recurso_html: z.string().max(20000).optional(),
                  })
                )
                .max(500)
                .optional()
                .describe('Texto propio por destinatario; lo que no se indique usa el de la campaña. Al modificar: si se omite se conserva, y si se envía reemplaza a todas las anteriores (lista vacía las borra).'),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
          },
          async (a) => {
            const ws = (await idDeCliente(a.cliente))!
            const filtro = aFiltro(a.filtro)
            const valores = { workspace_id: ws, name: a.nombre, subject: a.asunto, body_html: a.contenido_html, resource_id: a.recurso_id ?? null, filter: filtro, ...(a.remitente_id ? { sender_id: a.remitente_id } : {}), ...(a.contenido_post_recurso_html !== undefined ? { post_html: a.contenido_post_recurso_html.trim() || null } : {}), ...(a.texto_boton !== undefined ? { button_label: a.texto_boton.trim() || null } : {}), ...(a.personalizaciones !== undefined ? { overrides: Object.fromEntries(a.personalizaciones.map((p) => [p.destinatario_id, { subject: p.asunto, body_html: p.contenido_html, post_html: p.contenido_post_recurso_html }])) } : {}) }
            const q = a.campana_id
              ? supabase.from('campaigns').update(valores).eq('id', a.campana_id)
              : supabase.from('campaigns').insert({ ...valores, source: 'chatgpt' })
            const { data, error } = await q.select('*').single()
            if (error) throw new Error(error.message)
            const personas = await audiencia(ws, filtro, a.recurso_id)
            return texto({
              campana_id: data.id,
              estado: 'borrador',
              destinatarios: personas.length,
              ejemplos: personas.slice(0, 10).map((p) => ({ destinatario_id: idDe(p), tipo: p.client_id ? 'cliente' : 'lead', nombre: p.name, email: p.email })),
              excluidos: await afuera(ws, filtro, personas),
              personalizaciones_fuera_del_grupo: Object.keys(data.overrides ?? {}).filter((id) => !personas.some((p) => idDe(p) === id)),
              variables_sin_dato: (await previa(data, idDe(personas[0]))).contactos_sin_dato_por_variable,
              siguiente: 'Mostrale el borrador al usuario. Ofrecé enviar_prueba. Puede ver la vista previa en CRM → Marketing → Campañas.',
            })
          }
        )

        server.registerTool(
          'listar_variables_campana',
          {
            description: 'Variables de personalización para asunto y mensaje de campañas y envíos de recursos.',
            inputSchema: z.object({}),
            annotations: { readOnlyHint: true },
          },
          async () =>
            texto({
              sintaxis: '{variable} o {variable|texto si falta el dato}. Sin alternativa, si a algún destinatario le falta el dato la campaña no se envía.',
              variables: {
                primer_nombre: 'Solo el primer nombre (recomendado para saludar)',
                nombre: 'Nombre tal como está registrado',
                empresa: 'Empresa',
                tienda: 'Nombre de la tienda, si consta',
                website: 'URL de la tienda',
                plataforma: 'Plataforma ecommerce',
                origen: 'Procedencia del contacto',
                fecha_ingreso: 'Fecha de la consulta',
                consulta: 'Consulta original, textual (revisar en la vista previa antes de usarla)',
              },
            })
        )

        server.registerTool(
          'previsualizar_campana',
          {
            description:
              'Muestra cómo le llega la campaña a un destinatario real, sin enviar nada. Devuelve asunto, contenido personalizado, datos disponibles del contacto y qué variables quedarían vacías en el grupo. destinatario_id es el id de un lead o cliente del grupo; sin él usa el primero.',
            inputSchema: z.object({ campana_id: z.string().uuid(), destinatario_id: z.string().uuid().optional(), lead_id: z.string().uuid().optional() }),
            annotations: { readOnlyHint: true },
          },
          async (a) => texto(await previa(await campana(a.campana_id), a.destinatario_id ?? a.lead_id))
        )

        server.registerTool(
          'enviar_prueba',
          {
            description: 'Envía la campaña en borrador solo al email del usuario, para revisarla. Con destinatario_id (lead o cliente) simula sus datos y su texto propio (él no recibe nada).',
            inputSchema: z.object({ campana_id: z.string().uuid(), destinatario_id: z.string().uuid().optional(), lead_id: z.string().uuid().optional() }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
          },
          async (a) => {
            const c = await campana(a.campana_id)
            const r = await enviarCampana({ workspace_id: c.workspace_id, campaign_id: c.id, test: true, recipient_id: a.destinatario_id ?? a.lead_id })
            return texto({ prueba_enviada_a: r.test_to })
          }
        )

        server.registerTool(
          'enviar_campana',
          {
            description:
              'ENVÍA una campaña a su grupo (irreversible). Solo después de que el usuario vio asunto, texto y cantidad de destinatarios y lo aprobó explícitamente. destinatarios_aprobados es la cantidad que aprobó; si el grupo cambió, no se envía. Envía hasta 40 por llamada: si quedan pendientes, volver a llamar.',
            inputSchema: z.object({ campana_id: z.string().uuid(), destinatarios_aprobados: z.number().int().min(1), confirmado: z.boolean() }),
            annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
          },
          async (a) => {
            if (!a.confirmado) throw new Error('Falta la aprobación del usuario.')
            const c = await campana(a.campana_id)
            if (c.status === 'enviada') throw new Error('Esa campaña ya se envió.')
            if (c.status === 'borrador') {
              const personas = await audiencia(c.workspace_id, c.filter, c.resource_id)
              if (personas.length !== a.destinatarios_aprobados) {
                throw new Error('El grupo ahora tiene ' + personas.length + ' contactos, no ' + a.destinatarios_aprobados + '. Pedí aprobación de nuevo.')
              }
            }
            const r = await enviarCampana({ workspace_id: c.workspace_id, campaign_id: c.id })
            return texto({ enviados: r.sent, fallidos: r.failed, pendientes: r.remaining, limite_alcanzado: Boolean(r.stopped) })
          }
        )

        server.registerTool(
          'resultados_campanas',
          {
            description: 'Registro de campañas con enviados, aperturas del link, respuestas, reuniones o propuestas posteriores y bajas. Con campana_id, detalle por contacto.',
            inputSchema: z.object({ cliente: z.string(), campana_id: z.string().uuid().optional() }),
            annotations: { readOnlyHint: true },
          },
          async (a) => {
            const ws = (await idDeCliente(a.cliente))!
            const [{ data: cs, error }, { data: rs, error: e2 }] = await Promise.all([
              supabase.from('campaigns').select('id, name, subject, status, created_at, sent_at').eq('workspace_id', ws).order('created_at', { ascending: false }),
              supabase.rpc('campaign_recipient_status', { p_workspace: ws }),
            ])
            if (error || e2) throw new Error((error ?? e2)!.message)
            const todas = (rs ?? []) as any[]
            return texto(
              (cs ?? [])
                .filter((c: any) => !a.campana_id || c.id === a.campana_id)
                .map((c: any) => {
                  const e = todas.filter((r) => r.campaign_id === c.id && r.status === 'enviado')
                  return {
                    ...c,
                    enviados: e.length,
                    abrieron_link: e.filter((r) => r.opened).length,
                    respondieron: e.filter((r) => r.replied).length,
                    reunion_o_propuesta: e.filter((r) => r.advanced).length,
                    bajas: e.filter((r) => r.unsubscribed).length,
                    detalle: a.campana_id ? todas.filter((r) => r.campaign_id === c.id) : undefined,
                  }
                })
            )
          }
        )

        server.registerTool(
          'marcar_respuesta',
          {
            description: 'Marca que un contacto respondió una campaña (id del destinatario, ver resultados_campanas con campana_id). Queda en su historial.',
            inputSchema: z.object({ destinatario_id: z.string().uuid() }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
          },
          async (a) => {
            const { data, error } = await supabase.rpc('mark_campaign_reply', { p_recipient: a.destinatario_id })
            if (error || !data) throw new Error(error?.message ?? 'No encontré ese destinatario.')
            return texto({ marcado: true })
          }
        )

        server.registerTool(
          'registrar_envio',
          {
            description:
              'Registra una propuesta, presupuesto, presentación o archivo que se le envió a un lead o a un cliente (indicar lead_id o cliente_id, no ambos). Guarda el nombre y el link (Drive u otro); no sube el archivo. En leads también queda en el historial.',
            inputSchema: z.object({
              lead_id: z.string().uuid().optional(),
              cliente_id: z.string().uuid().optional().describe('Id de un cliente de la cartera'),
              titulo: z.string().min(1).max(200).describe('Qué se envió, ej: Propuesta redes + paid media'),
              tipo: z.enum(['propuesta', 'presupuesto', 'presentacion', 'archivo']).default('propuesta'),
              link: z.string().max(1000).optional(),
              fecha: FECHA.optional().describe('Fecha de envío; por defecto hoy'),
              canal: z.enum(['whatsapp', 'email', 'llamada', 'reunion', 'instagram', 'linkedin', 'otro']).optional(),
              nota: z.string().max(1000).optional().describe('Ej: montos o condiciones'),
            }),
          },
          async (a) => {
            if (!a.lead_id === !a.cliente_id) throw new Error('Indicá lead_id o cliente_id (solo uno).')
            const { data: destino } = a.lead_id
              ? await supabase.from('leads').select('workspace_id').eq('id', a.lead_id).maybeSingle()
              : await supabase.from('clients').select('workspace_id').eq('id', a.cliente_id!).maybeSingle()
            if (!destino) throw new Error('No encontré ese lead o cliente (o no tenés acceso).')
            const { data, error } = await supabase
              .from('sent_files')
              .insert({
                workspace_id: destino.workspace_id,
                lead_id: a.lead_id ?? null,
                client_id: a.cliente_id ?? null,
                title: a.titulo,
                kind: a.tipo ?? 'propuesta',
                url: a.link ?? null,
                ...(a.fecha ? { sent_on: a.fecha } : {}),
                channel: a.canal ?? null,
                note: a.nota ?? null,
                source: 'mcp',
              })
              .select('id, title, sent_on')
              .single()
            if (error) throw new Error(error.message)
            return texto({ registrado: true, ...data })
          }
        )

        server.registerTool(
          'cartera_clientes',
          {
            description:
              'Lista la cartera de clientes de la agencia (actuales, con trabajo finalizado, no activos y bajas) con industria, público, servicios con fee, servicios one shot, abono mensual y cuántas oportunidades abiertas tiene cada uno. Es distinta de listar_clientes, que lista los workspaces del CRM. Solo en workspaces con CRM avanzado.',
            inputSchema: z.object({
              cliente: z.string().describe('Nombre del workspace, ej: Creative Center'),
              estado: z.enum(['activa', 'recurrente', 'en_trabajo', 'finalizado', 'no_activo', 'baja']).optional().describe('activa, recurrente, en_trabajo, finalizado (Trabajo finalizado), no_activo, baja (Baja definitiva)'),
            }),
            annotations: { readOnlyHint: true },
          },
          async (a) => {
            const ws = await idDeCliente(a.cliente)
            let q = supabase.from('clients').select('*').eq('workspace_id', ws!).order('name')
            if (a.estado) q = q.eq('status', a.estado)
            const { data, error } = await q
            if (error) throw new Error(error.message)
            const { data: opps } = await supabase.from('opportunities').select('client_id, stage').eq('workspace_id', ws!)
            const abiertas = (id: string) => (opps ?? []).filter((o: any) => o.client_id === id && !['ganada', 'perdida'].includes(o.stage)).length
            return texto((data ?? []).map((c: any) => resumirCliente(c, abiertas(c.id))))
          }
        )

        server.registerTool(
          'guardar_cliente',
          {
            description:
              'Crea un cliente de la cartera o, si se indica id, modifica uno existente (solo cambia los campos enviados). Para crear, nombre es obligatorio. Estados: activa, recurrente, en_trabajo, finalizado (trabajo finalizado), no_activo, baja (baja definitiva; con baja y motivo_baja). Servicios con fee = recurrentes (Meta Ads, Google Ads, Redes orgánicas...); servicios one shot = proyectos puntuales (Tienda Online, Piezas gráficas, Manual de Marca, Diseño de Logo, Desarrollo Web, Landing...).',
            inputSchema: z.object({
              cliente: z.string().describe('Nombre del workspace, ej: Creative Center'),
              id: z.string().uuid().optional().describe('Id del cliente a modificar; omitir para crear uno nuevo'),
              nombre: z.string().min(1).max(160).optional(),
              estado: z.enum(['activa', 'recurrente', 'en_trabajo', 'finalizado', 'no_activo', 'baja']).optional(),
              industrias: z.array(z.string().max(60)).max(10).optional(),
              publico: z.enum(['B2C', 'B2B', 'B2C/B2B']).optional(),
              servicios_fee: z.array(z.string().max(60)).max(20).optional(),
              servicios_one_shot: z.array(z.string().max(60)).max(20).optional(),
              contacto: z.string().max(160).optional(),
              email: z.string().max(160).optional(),
              telefono: z.string().max(60).optional(),
              web: z.string().max(200).optional(),
              desde: FECHA.optional(),
              baja: FECHA.optional(),
              motivo_baja: z.string().max(500).optional(),
              abono_mensual: z.number().min(0).optional(),
              moneda: MONEDA.optional(),
              notas: z.string().max(4000).optional(),
              lead_id: z.string().uuid().optional().describe('Lead del que viene este cliente, si corresponde'),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
          },
          async (a) => {
            const ws = await idDeCliente(a.cliente)
            const c: Record<string, unknown> = {}
            if (a.nombre !== undefined) c.name = a.nombre
            if (a.estado !== undefined) c.status = a.estado
            if (a.contacto !== undefined) c.contact_name = a.contacto
            if (a.email !== undefined) c.email = a.email
            if (a.telefono !== undefined) c.phone = a.telefono
            if (a.web !== undefined) c.website = a.web
            if (a.desde !== undefined) c.since = a.desde
            if (a.baja !== undefined) c.ended_on = a.baja
            if (a.motivo_baja !== undefined) c.end_reason = a.motivo_baja
            if (a.industrias !== undefined) c.industries = a.industrias
            if (a.publico !== undefined) c.audience = a.publico
            if (a.servicios_fee !== undefined) c.fee_services = a.servicios_fee
            if (a.servicios_one_shot !== undefined) c.oneshot_services = a.servicios_one_shot
            if (a.abono_mensual !== undefined) c.monthly_fee = a.abono_mensual
            if (a.moneda !== undefined) c.fee_currency = a.moneda
            if (a.notas !== undefined) c.notes = a.notas
            if (a.lead_id !== undefined) c.lead_id = a.lead_id
            if (a.id) {
              if (!Object.keys(c).length) throw new Error('No indicaste ningún campo para cambiar.')
              const { data, error } = await supabase.from('clients').update(c).eq('id', a.id).eq('workspace_id', ws!).select('id')
              if (error) throw new Error(error.message)
              if (!data || !data.length) throw new Error('No encontré ese cliente en ' + a.cliente + '.')
              return texto({ id: a.id, actualizado: Object.keys(c) })
            }
            if (!a.nombre) throw new Error('Para crear un cliente hace falta el nombre.')
            const { data, error } = await supabase.from('clients').insert({ ...c, workspace_id: ws }).select('id').single()
            if (error) throw new Error(error.message)
            return texto({ id: data.id, creado: a.nombre })
          }
        )

        server.registerTool(
          'listar_oportunidades',
          {
            description:
              'Lista las oportunidades comerciales (propuestas con monto, servicio y etapa), de clientes actuales o de leads. Etapas: detectada, propuesta, negociacion, ganada, perdida. Por defecto trae solo las abiertas.',
            inputSchema: z.object({
              cliente: z.string().describe('Nombre del workspace, ej: Creative Center'),
              etapa: z.enum(ETAPAS_OPP).optional(),
              incluir_cerradas: z.boolean().optional().describe('true para incluir ganadas y perdidas'),
            }),
            annotations: { readOnlyHint: true },
          },
          async (a) => {
            const ws = await idDeCliente(a.cliente)
            let q = supabase.from('opportunities').select('*').eq('workspace_id', ws!).order('created_at', { ascending: false })
            if (a.etapa) q = q.eq('stage', a.etapa)
            else if (!a.incluir_cerradas) q = q.not('stage', 'in', '(ganada,perdida)')
            const { data, error } = await q
            if (error) throw new Error(error.message)
            const { data: cls } = await supabase.from('clients').select('id, name').eq('workspace_id', ws!)
            const { data: lds } = await supabase.from('leads').select('id, first_name, last_name').in('id', (data ?? []).map((o: any) => o.lead_id).filter(Boolean))
            const quien = (o: any) => {
              if (o.client_id) return (cls ?? []).find((c: any) => c.id === o.client_id)?.name ?? null
              const l = (lds ?? []).find((x: any) => x.id === o.lead_id)
              return l ? [l.first_name, l.last_name].filter(Boolean).join(' ') + ' (lead)' : null
            }
            const { data: hist } = await supabase
              .from('opportunity_interactions')
              .select('opportunity_id, occurred_on, channel, summary')
              .in('opportunity_id', (data ?? []).map((o: any) => o.id))
              .order('occurred_on', { ascending: false })
            return texto(
              (data ?? []).map((o: any) => ({
                ...resumirOpp(o, quien(o)),
                historial: (hist ?? [])
                  .filter((h: any) => h.opportunity_id === o.id)
                  .slice(0, 5)
                  .map((h: any) => ({ fecha: h.occurred_on, canal: h.channel, resumen: recortar(h.summary) })),
              }))
            )
          }
        )

        server.registerTool(
          'guardar_oportunidad',
          {
            description:
              'Crea una oportunidad comercial o, si se indica id, la modifica (solo cambia los campos enviados). Para crear hace falta titulo y a quién va dirigida: cliente_id (cliente de la cartera) o lead_id. Al pasar a ganada/perdida se registra el cierre.',
            inputSchema: z.object({
              cliente: z.string().describe('Nombre del workspace, ej: Creative Center'),
              id: z.string().uuid().optional().describe('Id de la oportunidad a modificar; omitir para crear'),
              titulo: z.string().min(1).max(200).optional(),
              cliente_id: z.string().uuid().optional().describe('Id del cliente de la cartera (ver cartera_clientes)'),
              lead_id: z.string().uuid().optional(),
              servicio: z.string().max(120).optional(),
              monto: z.number().min(0).optional(),
              moneda: MONEDA.optional(),
              mensual: z.boolean().optional().describe('true si el monto es un abono mensual'),
              etapa: z.enum(ETAPAS_OPP).optional(),
              cierre_estimado: FECHA.optional(),
              link_propuesta: z.string().max(400).optional(),
              proximo_paso: z.string().max(500).optional(),
              proximo_contacto: FECHA.optional().describe('Cuándo volver a escribirle'),
              motivo_perdida: z.string().max(500).optional(),
              notas: z.string().max(4000).optional(),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
          },
          async (a) => {
            const ws = await idDeCliente(a.cliente)
            const o: Record<string, unknown> = {}
            if (a.titulo !== undefined) o.title = a.titulo
            if (a.cliente_id !== undefined) o.client_id = a.cliente_id
            if (a.lead_id !== undefined) o.lead_id = a.lead_id
            if (a.servicio !== undefined) o.service = a.servicio
            if (a.monto !== undefined) o.amount = a.monto
            if (a.moneda !== undefined) o.currency = a.moneda
            if (a.mensual !== undefined) o.recurring = a.mensual
            if (a.etapa !== undefined) {
              o.stage = a.etapa
              o.closed_at = a.etapa === 'ganada' || a.etapa === 'perdida' ? new Date().toISOString() : null
            }
            if (a.cierre_estimado !== undefined) o.expected_close = a.cierre_estimado
            if (a.link_propuesta !== undefined) o.proposal_url = a.link_propuesta
            if (a.proximo_paso !== undefined) o.next_step = a.proximo_paso
            if (a.proximo_contacto !== undefined) o.next_contact_at = a.proximo_contacto
            if (a.motivo_perdida !== undefined) o.lost_reason = a.motivo_perdida
            if (a.notas !== undefined) o.notes = a.notas
            if (a.id) {
              if (!Object.keys(o).length) throw new Error('No indicaste ningún campo para cambiar.')
              const { data, error } = await supabase.from('opportunities').update(o).eq('id', a.id).eq('workspace_id', ws!).select('id')
              if (error) throw new Error(error.message)
              if (!data || !data.length) throw new Error('No encontré esa oportunidad en ' + a.cliente + '.')
              return texto({ id: a.id, actualizado: Object.keys(o) })
            }
            if (!a.titulo) throw new Error('Para crear una oportunidad hace falta el titulo.')
            if (!a.cliente_id && !a.lead_id) throw new Error('Indicá a quién va dirigida: cliente_id o lead_id.')
            const { data, error } = await supabase.from('opportunities').insert({ ...o, workspace_id: ws }).select('id').single()
            if (error) throw new Error(error.message)
            return texto({ id: data.id, creada: a.titulo })
          }
        )

        server.registerTool(
          'registrar_seguimiento_oportunidad',
          {
            description:
              'Anota una interacción (mensaje, llamada, reunión) en el historial de una oportunidad y opcionalmente agenda el próximo contacto. Usá el id que devuelve listar_oportunidades.',
            inputSchema: z.object({
              id: z.string().uuid().describe('Id de la oportunidad'),
              resumen: z.string().min(1).max(2000),
              canal: z.enum(['whatsapp', 'email', 'llamada', 'reunion', 'instagram', 'linkedin', 'otro']).optional(),
              fecha: FECHA.optional().describe('Cuándo ocurrió; por defecto hoy'),
              proximo_contacto: FECHA.optional(),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
          },
          async (a) => {
            const { data: opp, error: e1 } = await supabase.from('opportunities').select('id, workspace_id').eq('id', a.id).maybeSingle()
            if (e1) throw new Error(e1.message)
            if (!opp) throw new Error('No encontré esa oportunidad (o no tenés acceso).')
            const fila: Record<string, unknown> = {
              opportunity_id: opp.id,
              workspace_id: opp.workspace_id,
              summary: a.resumen,
              channel: a.canal ?? null,
              source: 'chatgpt',
            }
            if (a.fecha) fila.occurred_on = a.fecha
            const { error } = await supabase.from('opportunity_interactions').insert(fila)
            if (error) throw new Error(error.message)
            if (a.proximo_contacto) {
              const { error: e2 } = await supabase.from('opportunities').update({ next_contact_at: a.proximo_contacto }).eq('id', opp.id)
              if (e2) throw new Error(e2.message)
            }
            return texto({ id: opp.id, registrado: true, proximo_contacto: a.proximo_contacto ?? null })
          }
        )

        return server
      })

      return handler.fetch(req)
    }
  )
)
