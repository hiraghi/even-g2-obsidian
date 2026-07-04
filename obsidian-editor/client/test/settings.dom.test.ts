// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { loadSettings, mountSettingsUi } from '../src/settings'

afterEach(() => {
  document.body.innerHTML = ''
  window.localStorage.clear()
  window.history.replaceState({}, '', '/')
})

describe('settings', () => {
  it('parses mirrorUrl from the query string', async () => {
    window.history.replaceState({}, '', '/?baseUrl=http%3A%2F%2Fvault-host&mirrorUrl=ws%3A%2F%2F192.0.2.10%3A8789')

    await expect(loadSettings({})).resolves.toEqual({
      baseUrl: 'http://vault-host',
      mirrorUrl: 'ws://192.0.2.10:8789',
    })
  })

  it('saves an optional mirrorUrl from the settings UI', () => {
    const container = document.createElement('div')
    document.body.append(container)
    let saved = null as Awaited<ReturnType<typeof loadSettings>> | null

    mountSettingsUi(container, { baseUrl: 'http://vault-host', mirrorUrl: 'ws://192.0.2.10:8789' }, next => {
      saved = next
    })

    const inputs = container.querySelectorAll('input')
    inputs[1].value = ' ws://192.0.2.10:8789 '
    container.querySelector('button')?.click()

    expect(saved).toEqual({
      baseUrl: 'http://vault-host',
      mirrorUrl: 'ws://192.0.2.10:8789',
      token: undefined,
    })
  })
})
