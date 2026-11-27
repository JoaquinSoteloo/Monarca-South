import { NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { evaluateAutomations } from "@/lib/automations/engine"
import { avisarOrdenesSinCumplir } from "@/lib/automations/aviso-fallas"
import { withEngineLock } from "@/lib/automations/lock"
import { checkModoAusente } from "@/lib/modo-ausente/engine"
import { avisarClima } from "@/lib/clima-alertas-aviso"
import { avisarLuces } from "@/lib/guardian-luces-aviso"
import { enviarResumenSemanal } from "@/lib/resumen-semanal-aviso"
import { proponerNubi } from "@/lib/nubi-aviso"
import { avisarPuentes } from "@/lib/bridge/latido"

// Dispara una corrida del motor de automatizaciones. Pensado para ser
// invocado por un pinger EXTERNO (ej. cron-job.org) cada 1 minuto — Vercel
// Cron no sirve acá: en el plan Hobby los cron jobs corren como máximo una
// vez por día, muy por debajo de lo que necesita el motor (ver
// lib/automations/engine.ts, que sí soporta cualquier frecuencia porque
// calcula todo contra timestamps reales, nunca contra un conteo de ticks).
// Protegido con AUTOMATIONS_CRON_SECRET: sin este endpoint bloqueado,
// cualquiera podría forzar comandos sobre el hardware controlado.
//
// Usa el cliente service_role (bypassa RLS) en vez del cliente anon/cookies:
// este endpoint corre sin sesión de Supabase (el pinger externo no tiene
// forma de presentar un JWT de usuario, solo el secret), así que una vez que
// las tablas de automatizaciones/hardware queden con RLS restringida a
// `authenticated` (etapa 3 de seguridad), un cliente anon ya no podría leer
// ni escribir ahí. La autorización real de este endpoint sigue siendo
// AUTOMATIONS_CRON_SECRET, no el rol de Postgres — mismo patrón que
// lib/push/subscriptions.ts.
//
// Para el botón "Evaluar ahora" de la UI (debug/testing manual sin esperar
// al próximo tick) usar POST /api/automations/evaluate/manual, que se
// autentica con sesión en vez del secret (y sigue usando el cliente
// anon/cookies de lib/supabase/server.ts, porque ahí sí hay una sesión real).
//
// maxDuration: si Pulse está lento, una corrida puntual puede tardar más de
// los 10s por defecto de una función serverless. Desde que Nubi piensa con IA
// (14/11/2026) se usa el techo del plan Hobby, 60s.
export const maxDuration = 60

export async function POST(request: Request) {
  const secret = process.env.AUTOMATIONS_CRON_SECRET
  if (!secret) {
    console.error("[automations/evaluate] AUTOMATIONS_CRON_SECRET no está configurada en el servidor")
    return NextResponse.json({ error: "No configurado" }, { status: 500 })
  }

  const authHeader = request.headers.get("authorization")
  if (authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 })
  }

  const supabase = createServiceClient()
  try {
    // withEngineLock evita que dos invocaciones se solapen (ej. una corrida
    // lenta todavía en curso cuando el pinger dispara la siguiente, cada
    // 1 minuto). Si no consigue el lock, no es un error: se omite esta
    // corrida y se responde 200 igual, para que el pinger no lo marque como
    // fallo — el cooldown/dedup de cada regla sigue intacto en la próxima
    // corrida que sí consiga el lock.
    // checkModoAusente corre dentro del mismo lock e inmediatamente después:
    // reutiliza la cadencia y la serialización del motor en vez de un cron
    // propio. No hace nada (costo cero) si Modo Ausente está inactivo.
    const resultado = await withEngineLock(supabase, async () => {
      const evaluacion = await evaluateAutomations(supabase, { avisarFallas: avisarOrdenesSinCumplir })
      const modoAusente = await checkModoAusente(supabase)
      // Nubi: salas fuera del rango de clima de su etapa (script 095). Si falla,
      // no frena al motor: se reintenta en la próxima corrida.
      const clima = await avisarClima(supabase).catch((err) => {
        console.error("[automations/evaluate] Error revisando el clima:", err)
        return null
      })
      // Guardián de luces: prendidas de noche o que no prendieron (script 099).
      const luces = await avisarLuces(supabase).catch((err) => {
        console.error("[automations/evaluate] Error revisando las luces:", err)
        return null
      })
      // Nubi propone ajustes del aire para las salas con alerta de temperatura
      // (script 096). Solo propone: una persona aprueba antes de mandar.
      const nubi = await proponerNubi(supabase).catch((err) => {
        console.error("[automations/evaluate] Error en las propuestas de Nubi:", err)
        return null
      })
      // Resumen semanal de Nubi: lunes desde las 09:00, una vez por semana (script 100).
      const resumen = await enviarResumenSemanal(supabase).catch((err) => {
        console.error("[automations/evaluate] Error en el resumen semanal:", err)
        return null
      })
      // Puente de la sede: push si lleva 10 minutos sin conectarse, y cuando vuelve (script 098).
      const puentes = await avisarPuentes(supabase).catch((err) => {
        console.error("[automations/evaluate] Error revisando el puente:", err)
        return null
      })
      return { evaluacion, modoAusente, clima, luces, nubi, resumen, puentes }
    })
    if (!resultado.ejecuto) {
      return NextResponse.json({ skipped: true, motivo: "Ya había una evaluación en curso" })
    }
    return NextResponse.json({
      skipped: false,
      ...resultado.resultado.evaluacion,
      modoAusente: resultado.resultado.modoAusente,
      avisosClima: resultado.resultado.clima,
      avisosLuces: resultado.resultado.luces,
      resumenSemanal: resultado.resultado.resumen,
      propuestasNubi: resultado.resultado.nubi,
      avisosPuente: resultado.resultado.puentes,
    })
  } catch (error) {
    console.error("[automations/evaluate] Error evaluando automatizaciones:", error)
    return NextResponse.json({ error: "Error evaluando automatizaciones" }, { status: 500 })
  }
}
