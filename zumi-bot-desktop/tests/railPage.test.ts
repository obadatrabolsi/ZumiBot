import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RAIL_WIDTH } from '../src/main/railState'

const read = (f: string) => readFileSync(join(__dirname, '../src/pages', f), 'utf8')
const html = read('rail.html')
const js = read('rail.js')
const css = read('rail.css')

describe('rail page', () => {
  it('loads its own script and styles and has the icon column and the add button', () => {
    expect(html).toMatch(/<script[^>]*src="\.\/rail\.js"/)
    expect(html).toMatch(/<link[^>]*href="\.\/rail\.css"/)
    expect(html).toMatch(/id="icons"/)
    expect(html).toMatch(/<button[^>]*data-testid="rail-add"[^>]*>\s*\+\s*<\/button>/)
  })

  it('talks only to the rail bridge, never the app bridge or the network', () => {
    expect(js).toMatch(/window\.zumibotRail/)
    expect(js).not.toMatch(/zumibotDesktop|zumibotPages|fetch\(|XMLHttpRequest|innerHTML/)
  })

  it('marks the selected icon with aria-pressed and explains an older server', () => {
    expect(js).toMatch(/aria-pressed/)
    expect(js).toContain('Older server: update it to see its badges here.')
    expect(js).toMatch(/data-testid['"],\s*['"]rail-icon/)
  })

  // The rail page is the window's own page, so it spans the whole window under the server views: its column must be
  // exactly the strip the views leave free, or the icons sit centred under the selected server.
  it('draws its column in the strip the server views leave free', () => {
    const nav = /(?:^|\n)nav\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(nav).toMatch(new RegExp(`(?:^|[;\\s])width: ${RAIL_WIDTH}px;`))
  })
})
