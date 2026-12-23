import { expect, it } from 'vitest'
import { onRequestPost } from '../functions/api/arrange'

function post(body: string, origin = 'https://example.com') {
  const rows: number[][] = []
  const env = { DB: { prepare: () => ({ bind: (...values: number[]) => ({ run: async () => rows.push(values) }) }) } }
  const request = new Request('https://example.com/api/arrange', { method: 'POST', body, headers: { Origin: origin } })
  return onRequestPost({ request, env }).then(({ status }) => ({ status, rows }))
}

it('stores the four counts of an arrangement', async () => {
  expect(await post('{"people":22,"claims":45,"cars":4,"full":3}')).toEqual({ status: 204, rows: [[22, 45, 4, 3]] })
})

it('rejects other origins and anything that is not a set of counts', async () => {
  const good = '{"people":1,"claims":1,"cars":1,"full":0}'
  expect(await post(good, 'https://other.example')).toEqual({ status: 403, rows: [] })
  for (const body of ['', 'null', '[]', '{"people":"示例A","claims":1,"cars":1,"full":0}',
    '{"people":-1,"claims":1,"cars":1,"full":0}', '{"people":1.5,"claims":1,"cars":1,"full":0}',
    '{"people":1,"claims":1,"cars":0,"full":0}', good + ' '.repeat(200)]) {
    expect(await post(body)).toEqual({ status: 400, rows: [] })
  }
})

it('does not fail when the database is missing', async () => {
  const request = new Request('https://example.com/api/arrange', {
    method: 'POST', body: '{"people":1,"claims":1,"cars":1,"full":0}', headers: { Origin: 'https://example.com' },
  })
  expect((await onRequestPost({ request, env: {} })).status).toBe(503)
})
