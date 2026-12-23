import { supabase } from './supabase'

// Sube una imagen de marca y devuelve su link público (los correos no muestran imágenes incrustadas).
export async function uploadImage(workspaceId: string, file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) throw new Error('Usá una imagen PNG, JPG, GIF o WEBP.')
  if (file.size > 1024 * 1024) throw new Error('La imagen pesa demasiado (máximo 1 MB).')
  const path = `${workspaceId}/brand/${crypto.randomUUID()}.${file.type.split('/')[1].replace('jpeg', 'jpg')}`
  const { error } = await supabase.storage.from('resources').upload(path, file, { contentType: file.type })
  if (error) throw error
  return supabase.storage.from('resources').getPublicUrl(path).data.publicUrl
}
