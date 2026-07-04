import { afterEach, describe, expect, it, vi } from 'vitest'
import { VaultApi, VaultApiError } from '../src/api'

describe('VaultApi writes', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sends PUT content with baseMtime', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ path: 'a.md', mtime: 2, size: 7 }))
    const api = new VaultApi(() => ({ baseUrl: 'http://vault-host/', token: 'abc' }))

    await api.saveFile('a.md', 'updated', 1)

    expect(fetchMock).toHaveBeenCalledWith('http://vault-host/api/file?path=a.md', {
      method: 'PUT',
      headers: { Authorization: 'Bearer abc', 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'updated', baseMtime: 1 }),
    })
  })

  it('surfaces 409 as VaultApiError for conflict handling', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ error: 'mtime conflict' }, 409))
    const api = new VaultApi(() => ({ baseUrl: 'http://vault-host' }))

    await expect(api.saveFile('a.md', 'updated', 1)).rejects.toMatchObject({
      name: 'VaultApiError',
      status: 409,
      message: 'mtime conflict',
    } satisfies Partial<VaultApiError>)
  })

  it('sends POST content for createFile', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ path: 'new.md', mtime: 2, size: 0 }))
    const api = new VaultApi(() => ({ baseUrl: 'http://vault-host' }))

    await api.createFile('new.md', '')

    expect(fetchMock).toHaveBeenCalledWith('http://vault-host/api/file?path=new.md', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '' }),
    })
  })

  it('adds sinceDays to recent requests only when provided', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse([]))
    const api = new VaultApi(() => ({ baseUrl: 'http://vault-host' }))

    await api.recent(7, 3.5)

    expect(fetchMock).toHaveBeenCalledWith('http://vault-host/api/recent?limit=7&sinceDays=3.5', {
      method: 'GET',
      headers: {},
      body: undefined,
    })
  })

  it('fetches IME candidates through the configured API', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ candidates: ['仮名', 'かな'] }))
    const api = new VaultApi(() => ({ baseUrl: 'http://vault-host/', token: 'abc' }))

    await expect(api.imeCandidates('かな')).resolves.toEqual(['仮名', 'かな'])

    expect(fetchMock).toHaveBeenCalledWith('http://vault-host/api/ime/candidates?text=%E3%81%8B%E3%81%AA', {
      method: 'GET',
      headers: { Authorization: 'Bearer abc' },
      body: undefined,
    })
  })
})

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === 200 ? 'OK' : 'Conflict',
    headers: { 'Content-Type': 'application/json' },
  })
}
