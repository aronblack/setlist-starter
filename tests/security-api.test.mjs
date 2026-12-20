import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// Match the one source alias used by these Next.js route modules when running
// native Node tests (no Next runtime or database credentials required).
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@/lib/security/setlistContainment') {
      return nextResolve(new URL('../lib/security/setlistContainment.ts', import.meta.url).href, context)
    }
    return nextResolve(specifier, context)
  },
})

const routes = [
  ['setlists', '../app/api/setlists/route.ts', ['GET', 'POST']],
  ['setlists/[id]', '../app/api/setlists/[id]/route.ts', ['GET', 'PATCH', 'DELETE']],
  ['setlists/[id]/items', '../app/api/setlists/[id]/items/route.ts', ['GET', 'POST']],
  ['setlists/[id]/items/[itemId]', '../app/api/setlists/[id]/items/[itemId]/route.ts', ['PATCH', 'DELETE']],
]

for (const [name, path, methods] of routes) {
  const route = await import(path)

  for (const method of methods) {
    test(`${method} /api/${name} is fail-closed`, async () => {
      const response = await route[method](
        new Request('https://example.test/api/setlists/unknown', { method }),
        { params: Promise.resolve({ id: 'unknown', itemId: 'other-list-item' }) }
      )
      assert.equal(response.status, 503)
      assert.equal(response.headers.get('Cache-Control'), 'no-store')
      const body = await response.json()
      assert.equal(body.code, 'SETLIST_STORAGE_UNAVAILABLE')
      assert.equal(typeof body.error, 'string')
      assert.equal('setlist' in body || 'items' in body || 'item' in body, false)
    })
  }
}
