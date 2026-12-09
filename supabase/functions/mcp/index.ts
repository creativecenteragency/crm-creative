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
// Versión 1: solo consulta. Las herramientas de escritura se agregan después.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts'

import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@^2.0.0'
import { pipeline } from 'npm:@supabase/middleware@^1.0.0'
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@^1.9.0'
import { z } from 'npm:zod@^4.3.6'

const ESTADOS = ['nuevo', 'contactado', 'reunion', 'cotizado', 'propuesta', 'negociacion', 'ganado', 'perdido'] as const
const COLUMNAS_LEAD =
  'id, workspace_id, created_at, first_name, last_name, email, phone, message, inquiry_type, status, rating, next_contact_at, source_channel, origin_label, external_source, tags, extra, is_spam'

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
        const server = new McpServer({ name: 'crm-creative', version: '0.1.0' })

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
            description: 'Devuelve el detalle completo de un lead por su id (incluye la consulta completa y datos extra).',
            inputSchema: z.object({ id: z.string().uuid() }),
            annotations: { readOnlyHint: true },
          },
          async ({ id }) => {
            const { data, error } = await supabase.from('leads').select(COLUMNAS_LEAD).eq('id', id).maybeSingle()
            if (error) throw new Error(error.message)
            if (!data) throw new Error('No encontré ese lead (o no tenés acceso).')
            const nombres = new Map((await clientes()).map((c: any) => [c.id, c.name]))
            return texto({ ...resumirLead(data, nombres), consulta: data.message ?? data.inquiry_type })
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

        return server
      })

      return handler.fetch(req)
    }
  )
)
