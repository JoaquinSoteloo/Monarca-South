import { beforeEach, describe, expect, it, vi } from "vitest"
import type { PushPayload } from "@/lib/push/send"
import { createFakeSupabase, type FakeSupabase } from "@/lib/automations/__tests__/fake-supabase"

const sendPushToUsers = vi.hoisted(() => vi.fn<(ids: string[], p: PushPayload) => Promise<{ sent: number; removed: number; failed: number }>>())
vi.mock("@/lib/push/send", () => ({ sendPushToUsers }))

import { avisarPuentes, registrarLatido } from "../latido"

const AHORA = new Date("2026-11-13T23:00:00.000Z")
const hace = (m: number) => new Date(AHORA.getTime() - m * 60000).toISOString()

describe("estado del puente", () => {
  let db: FakeSupabase
  beforeEach(() => {
    db = createFakeSupabase()
    db.seed("perfiles", [{ user_id: "u-joaco", rol: "comision", activo: true }, { user_id: "u-vilela", rol: "operador", activo: true }])
    db.seed("rol_permisos", [])
    sendPushToUsers.mockReset()
    sendPushToUsers.mockResolvedValue({ sent: 1, removed: 0, failed: 0 })
  })

  it("anota el contacto y la versión", async () => {
    await registrarLatido(db as never, "notebook-sede", "2026-11-13", AHORA)
    expect(db.tables["puentes"][0]).toMatchObject({ id: "notebook-sede", ultimo_contacto: AHORA.toISOString(), version: "2026-11-13" })
  })

  it("avisa una vez a los 10 minutos sin contacto y otra cuando vuelve", async () => {
    db.seed("puentes", [{ id: "notebook-sede", ultimo_contacto: hace(12), version: null, aviso_caido_en: null }])
    expect(await avisarPuentes(db as never, AHORA)).toBe(1)
    expect(sendPushToUsers).toHaveBeenCalledWith(["u-joaco"], expect.objectContaining({ title: "⚠ El puente de la sede no se conecta" }))
    expect(await avisarPuentes(db as never, AHORA)).toBe(0)

    db.tables["puentes"][0].ultimo_contacto = hace(0)
    expect(await avisarPuentes(db as never, AHORA)).toBe(1)
    expect(sendPushToUsers).toHaveBeenLastCalledWith(["u-joaco"], expect.objectContaining({ title: "✓ El puente de la sede volvió" }))
    expect(db.tables["puentes"][0].aviso_caido_en).toBeNull()
  })

  it("conectado hace poco: no avisa", async () => {
    db.seed("puentes", [{ id: "notebook-sede", ultimo_contacto: hace(2), version: "2026-11-13", aviso_caido_en: null }])
    expect(await avisarPuentes(db as never, AHORA)).toBe(0)
  })
})
