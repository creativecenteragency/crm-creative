// Devuelve el detalle que mandó una Edge Function cuando respondió con error.
export async function functionError(error: unknown): Promise<string> {
  const body = await (error as { context?: Response }).context?.json?.().catch(() => null)
  if (body?.error === 'missing_variables') {
    const list = Object.entries(body.detail as Record<string, number>)
      .map(([name, n]) => `{${name}} (${n})`)
      .join(', ')
    return `Hay contactos sin estos datos: ${list}. Agregá un texto alternativo, por ejemplo {empresa|tu negocio}.`
  }
  if (body?.error === 'empty_audience') return 'El grupo no tiene destinatarios.'
  return 'No se pudo completar. Revisá los datos y volvé a intentar.'
}
