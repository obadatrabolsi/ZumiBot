import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const html = readFileSync(join(__dirname, '../src/pages/picker.html'), 'utf8')
// The page script and the words and choices it keeps apart for tests (pickerForm.js).
const js = ['picker.js', 'pickerForm.js'].map((f) => readFileSync(join(__dirname, '../src/pages', f), 'utf8')).join('\n')

describe('server manager page', () => {
  it('ships no prefilled server address, so no owner domain reaches users', () => {
    const tag = html.match(/<input[^>]*id="url"[^>]*>/s)?.[0] ?? ''
    expect(tag).not.toBe('')
    expect(tag).not.toMatch(/\svalue=/)
    expect(html).not.toMatch(/mhdaljuboori/i)
  })

  it('has the server list, the add form and the home note', () => {
    expect(html).toMatch(/data-testid="server-list"/)
    expect(html).toMatch(/data-testid="add-server"/)
    expect(html).toContain("Home shows every server's waiting items. Keep the server you trust most at the top.")
    expect(html).toMatch(/id="done"/)
  })

  it('uses the multi-server bridge only', () => {
    expect(js).not.toMatch(/pickServer|currentChoice|innerHTML/)
    expect(js).toContain('window.zumibotPages')
    for (const m of ['servers', 'addServer', 'removeServer', 'renameServer', 'moveServer', 'closeManager', 'localKind', 'help']) {
      expect(js).toContain(`pages.${m}(`)
    }
  })

  it('says where ZumiBot runs in plain words, with a visible address label', () => {
    expect(html).toContain('On this computer')
    expect(html).toContain('On my own server')
    expect(html).not.toMatch(/<strong>(VPS|Local)<\/strong>/)
    expect(html).toMatch(/<label[^>]*id="url-row"[^>]*>\s*Server address/)
  })

  it('offers an account folder for a server on this computer', () => {
    expect(html).toMatch(/id="profile-name"/)
    expect(html).toMatch(/id="account-list"[^>]*role="radiogroup"/)
    expect(html).toContain('Claude account folder')
    expect(html).toContain('Other folder…')
    expect(html).toMatch(/id="account-hint"/) // how to sign in a new folder, filled from pickerForm.js
    expect(js).toContain('pf.SIGN_IN_HINT')
    for (const m of ['accounts', 'pickFolder']) expect(js).toContain(`pages.${m}(`)
  })

  it('no longer stops at one server on this computer', () => {
    expect(js).not.toContain('Only one server can run on this computer.')
    expect(js).toContain('Stop and remove?')
  })

  it('shows each account as text, never as markup', () => expect(js).not.toMatch(/innerHTML|insertAdjacentHTML/))

  it('loads its words before the page script and never logs an account', () => {
    expect(html.indexOf('src="./pickerForm.js"')).toBeGreaterThan(-1)
    expect(html.indexOf('src="./pickerForm.js"')).toBeLessThan(html.indexOf('src="./picker.js"'))
    expect(js).not.toMatch(/console\./)
  })

  it('keeps the WSL note and the Mac shortcut swap', () => {
    expect(js).toContain('Run the server in WSL2 on this computer.')
    expect(js).toContain('Cmd+Shift+S')
  })
})
