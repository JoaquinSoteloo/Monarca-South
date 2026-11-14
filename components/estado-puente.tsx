import { CircleAlert, CircleCheck, Router } from "lucide-react"
import { MINUTOS_SIN_CONTACTO, VERSION_PUENTE_ACTUAL, textoHace } from "@/lib/bridge/textos-puente"

/**
 * "Puente de la sede: conectado hace 1 min" (script 098). Lo muestra Control
 * manual: si la notebook no se conecta, el aire y el deshumidificador no
 * responden. El push lo manda el motor (lib/bridge/latido.ts).
 */
export function EstadoPuente({ puentes, ahora }: { puentes: { id: string; ultimo_contacto: string; version: string | null }[]; ahora: string }) {
  if (puentes.length === 0) {
    return (
      <p className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
        <Router className="h-4 w-4" /> El puente de la sede todavía no se conectó nunca.
      </p>
    )
  }
  return (
    <div className="mb-4 space-y-2">
      {puentes.map((p) => {
        const minutos = Math.round((new Date(ahora).getTime() - new Date(p.ultimo_contacto).getTime()) / 60000)
        const ok = minutos < MINUTOS_SIN_CONTACTO
        const vieja = p.version !== VERSION_PUENTE_ACTUAL
        return (
          <p
            key={p.id}
            className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm ${ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}
          >
            {ok ? <CircleCheck className="h-4 w-4" /> : <CircleAlert className="h-4 w-4" />}
            <span>
              Puente de la sede: <strong>{ok ? "conectado" : "sin conexión"}</strong> · último contacto {textoHace(minutos)}
              {!ok && " — el aire y el deshumidificador no van a responder"}
            </span>
            {vieja && (
              <span className="text-xs opacity-80">(versión vieja: copiá la carpeta bridge actualizada a la notebook)</span>
            )}
          </p>
        )
      })}
    </div>
  )
}
