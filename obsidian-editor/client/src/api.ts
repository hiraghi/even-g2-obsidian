export interface VaultEntry {
  name: string
  path: string
  type: 'file' | 'dir'
  mtime: number
  size: number
}

export interface TreeResult {
  path: string
  entries: VaultEntry[]
}

export interface FileResult {
  path: string
  content: string
  mtime: number
  size: number
}

export interface FileWriteResult {
  path: string
  mtime: number
  size: number
}

export interface VaultApiConfig {
  baseUrl: string
  token?: string
}

export class VaultApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'VaultApiError'
  }
}

export class VaultApi {
  constructor(private readonly getConfig: () => VaultApiConfig) {}

  health(): Promise<{ ok: true; vaultRoot: string }> {
    return this.request('/api/health')
  }

  recent(limit = 10, sinceDays?: number): Promise<VaultEntry[]> {
    const params = new URLSearchParams({ limit: String(limit) })
    if (sinceDays !== undefined) params.set('sinceDays', String(sinceDays))
    return this.request(`/api/recent?${params.toString()}`)
  }

  tree(path = ''): Promise<TreeResult> {
    return this.request(`/api/tree?path=${encodeURIComponent(path)}`)
  }

  file(path: string): Promise<FileResult> {
    return this.request(`/api/file?path=${encodeURIComponent(path)}`)
  }

  saveFile(path: string, content: string, baseMtime?: number): Promise<FileWriteResult> {
    const body: { content: string; baseMtime?: number } = { content }
    if (baseMtime !== undefined) body.baseMtime = baseMtime
    return this.request(`/api/file?path=${encodeURIComponent(path)}`, { method: 'PUT', body })
  }

  createFile(path: string, content: string): Promise<FileWriteResult> {
    return this.request(`/api/file?path=${encodeURIComponent(path)}`, { method: 'POST', body: { content } })
  }

  async imeCandidates(text: string): Promise<string[]> {
    const response = await this.request<{ candidates: string[] }>(`/api/ime/candidates?text=${encodeURIComponent(text)}`)
    return response.candidates
  }

  private async request<T>(
    path: string,
    options: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const config = this.getConfig()
    const baseUrl = config.baseUrl.replace(/\/+$/, '')
    const headers: HeadersInit = {}
    if (config.token) headers.Authorization = `Bearer ${config.token}`
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'

    let response: Response
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      })
    } catch (error) {
      throw new VaultApiError(0, `Network error: ${messageFromUnknown(error)}`)
    }

    if (!response.ok) {
      throw new VaultApiError(response.status, await readError(response))
    }

    return (await response.json()) as T
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown }
    if (typeof body.error === 'string' && body.error.length > 0) return body.error
  } catch {
    // Ignore malformed error bodies and use the HTTP status text below.
  }
  return response.statusText || `HTTP ${response.status}`
}

function messageFromUnknown(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
