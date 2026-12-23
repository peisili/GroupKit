// Records one successful arrangement as four numbers. Names and chain text are never sent here.
interface Env {
  DB?: { prepare(sql: string): { bind(...values: number[]): { run(): Promise<unknown> } } }
}
const fields = ['people', 'claims', 'cars', 'full'] as const
const limit = 5000

export async function onRequestPost({ request, env }: { request: Request; env: Env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return new Response(null, { status: 403 })
  const text = await request.text()
  let body: Record<string, unknown> | null = null
  try { if (text.length <= 200) body = JSON.parse(text) } catch { /* Rejected below. */ }
  const values = fields.map((field) => body?.[field])
  const valid = values.every((value): value is number =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) <= limit)
  if (!valid || !values[0] || !values[2]) return new Response(null, { status: 400 })
  if (!env.DB) return new Response(null, { status: 503 })
  try {
    await env.DB.prepare('INSERT INTO arrangements (people, claims, cars, full_cars) VALUES (?, ?, ?, ?)')
      .bind(...values).run()
  } catch { return new Response(null, { status: 503 }) }
  return new Response(null, { status: 204 })
}
