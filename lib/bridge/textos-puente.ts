// Textos y números del estado del puente que también usa la pantalla (sin
// web-push, para que se pueda importar desde el navegador). Ver latido.ts.
export const MINUTOS_SIN_CONTACTO = 10
/** Versión que manda el puente nuevo (header X-Bridge-Version). Sin header = versión vieja. */
export const VERSION_PUENTE_ACTUAL = "2026-11-13"

export function textoHace(minutos: number): string {
  if (minutos < 1) return "recién"
  if (minutos < 60) return `hace ${minutos} min`
  const horas = Math.floor(minutos / 60)
  return horas < 24 ? `hace ${horas} h` : `hace ${Math.floor(horas / 24)} días`
}
