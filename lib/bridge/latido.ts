import type { SupabaseClient } from "@supabase/supabase-js"
import { sendPushToUsers } from "@/lib/push/send"
import { ROL_COMISION } from "@/lib/permisos"
import { MINUTOS_SIN_CONTACTO, textoHace } from "@/lib/bridge/textos-puente"

// Estado del puente de la sede (script 098). La notebook pregunta por órdenes
// cada 15 s: cada pregunta deja anotado el último contacto y la versión. El
// motor (cada 5 min) avisa si pasan 10 minutos sin contacto y cuando vuelve.
// No importar desde código que llegue al navegador (usa web-push).


export interface Puente {
  id: string
  ultimo_contacto: string
  version: string | null
  aviso_caido_en: string | null
}

/** Lo llama la API del puente en cada pregunta. Nunca falla hacia afuera. */
export async function registrarLatido(supabase: SupabaseClient, id: string, version: string | null, ahora: Date = new Date()) {
  try {
    await supabase.from("puentes").upsert({ id, ultimo_contacto: ahora.toISOString(), version: version?.slice(0, 40) || null })
  } catch (err) {
    console.error("[bridge/latido] No se pudo anotar el contacto:", err)
  }
}

async function comisionYControlManual(supabase: SupabaseClient): Promise<string[]> {
  const [perfiles, permisos] = await Promise.all([
    supabase.from("perfiles").select("user_id, rol, activo").eq("activo", true),
    supabase.from("rol_permisos").select("rol").eq("permiso", "control-manual.ver"),
  ])
  const roles = new Set<string>([ROL_COMISION, ...((permisos.data ?? []) as { rol: string }[]).map((p) => p.rol)])
  return ((perfiles.data ?? []) as { user_id: string | null; rol: string }[])
    .filter((p) => p.user_id && roles.has(p.rol))
    .map((p) => p.user_id as string)
}

const minutosDesde = (iso: string, ahora: Date) => Math.round((ahora.getTime() - new Date(iso).getTime()) / 60000)


/** Push cuando el puente lleva 10 minutos sin conectarse, y cuando vuelve. Devuelve cuántos avisos salieron. */
export async function avisarPuentes(supabase: SupabaseClient, ahora: Date = new Date()): Promise<number> {
  const { data, error } = await supabase.from("puentes").select("*")
  if (error) throw new Error(error.message)
  let avisos = 0
  let quienes: string[] | null = null
  for (const p of (data ?? []) as Puente[]) {
    const minutos = minutosDesde(p.ultimo_contacto, ahora)
    const caido = minutos >= MINUTOS_SIN_CONTACTO
    if (caido === Boolean(p.aviso_caido_en)) continue

    quienes ??= await comisionYControlManual(supabase)
    const payload = caido
      ? {
          title: "⚠ El puente de la sede no se conecta",
          body: `La notebook no habla con el sistema ${textoHace(minutos)}: el aire y el deshumidificador no van a responder. Fijate si está prendida, con internet y con el puente abierto.`,
          url: "/control-manual",
          tag: `puente-${p.id}`,
        }
      : {
          title: "✓ El puente de la sede volvió",
          body: "La notebook se volvió a conectar: los equipos responden de nuevo.",
          url: "/control-manual",
          tag: `puente-${p.id}`,
        }
    try {
      const r = await sendPushToUsers(quienes, payload)
      if (r.sent === 0 && r.failed > 0) continue // se reintenta en la próxima corrida
    } catch (err) {
      console.error("[bridge/latido] No se pudo avisar:", err)
      continue
    }
    await supabase.from("puentes").update({ aviso_caido_en: caido ? ahora.toISOString() : null }).eq("id", p.id)
    avisos += 1
  }
  return avisos
}
