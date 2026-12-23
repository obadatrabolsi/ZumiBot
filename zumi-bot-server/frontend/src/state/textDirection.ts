import type { Element, ElementContent, Root, RootContent } from 'hast'

/**
 * Which way each block of a reply reads. A browser's own rule (`dir="auto"`, `unicode-bidi: plaintext`) takes the first
 * letter, so "React هي مكتبة" would run left to right; here a block's words decide, and a short English fragment in an
 * Arabic reply stays on the reply's side with only its own letters in order.
 */
export type Direction = 'rtl' | 'ltr'

// Hebrew, Arabic, Syriac, Thaana and NKo, then the Hebrew and Arabic presentation forms.
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/
const LETTER = /\p{L}/u
// Well under half: Arabic prose about code is full of English names and is still an Arabic sentence.
const RTL_SHARE = 0.4
// Up to this many words (per item in a list) a block is a fragment: a name, "Done.", a list of terms.
const FRAGMENT_WORDS = 3

const LEAVES = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const LISTS = new Set(['ul', 'ol'])
const BLOCKS = new Set([...LEAVES, ...LISTS, 'blockquote', 'pre', 'table', 'hr', 'div', 'section'])
// Code and math are not prose, and a chip shows a name: none of them says which language the sentence is in.
const NOT_PROSE = new Set(['pre', 'code', 'mention', 'command'])

type Node = RootContent | ElementContent
interface Words {
  rtl: number
  ltr: number
}

function countWords(text: string): Words {
  const words = { rtl: 0, ltr: 0 }
  for (const word of text.split(/\s+/)) {
    if (RTL_LETTER.test(word)) words.rtl++
    else if (LETTER.test(word)) words.ltr++
  }
  return words
}

function wordsDirection(words: Words): Direction | null {
  const total = words.rtl + words.ltr
  return total === 0 ? null : words.rtl / total >= RTL_SHARE ? 'rtl' : 'ltr'
}

/** The direction a text reads in by its words, or null when it has none (numbers, symbols, nothing). */
export function textDirection(text: string): Direction | null {
  return wordsDirection(countWords(text))
}

/** The words of `nodes` as one text, an element's own apart from its neighbours'; `flat` leaves nested lists out. */
function prose(nodes: readonly Node[], flat = false): string {
  let out = ''
  for (const node of nodes) {
    if (node.type === 'text') out += node.value
    else if (node.type === 'element' && !NOT_PROSE.has(node.tagName) && !(flat && LISTS.has(node.tagName)))
      out += ` ${prose(node.children, flat)} `
  }
  return out
}

/** The side a block sits on: its own words' when it is a sentence or more, its container's when it is a fragment. */
function blockSide(words: Words, units: number, container: Direction): Direction {
  const own = wordsDirection(words)
  return own === null || words.rtl + words.ltr <= FRAGMENT_WORDS * units ? container : own
}

const isolate = (children: ElementContent[], dir: Direction): Element => ({
  type: 'element',
  tagName: 'bdi',
  properties: { dir },
  children
})

/** A paragraph or heading; `pinned` (inside a list item) keeps it beside the item's bullet whatever its language. */
function leaf(el: Element, side: Direction, pinned: boolean): void {
  const words = countWords(prose(el.children))
  const own = wordsDirection(words)
  const layout = pinned ? side : blockSide(words, 1, side)
  el.properties.dir = layout
  if (own !== null && own !== layout) el.children = [isolate(el.children, own)]
}

/** A list is on one side, bullets and all; an item in the other language keeps that side with its own order inside. */
function list(el: Element, side: Direction): void {
  const items = el.children.filter((c): c is Element => c.type === 'element' && c.tagName === 'li')
  const words = countWords(prose(items, true))
  const layout = blockSide(words, Math.max(items.length, 1), side)
  el.properties.dir = layout
  for (const item of items) {
    // A tight item's text sits straight in the <li>, before any nested list or block.
    const firstBlock = item.children.findIndex((c) => c.type === 'element' && BLOCKS.has(c.tagName))
    const cut = firstBlock === -1 ? item.children.length : firstBlock
    const text = item.children.slice(0, cut)
    const rest = item.children.slice(cut)
    const own = textDirection(prose(text))
    if (own !== null && own !== layout) item.children = [isolate(text, own), ...rest]
    walk(rest, layout, true)
  }
}

/**
 * A table runs the way of the text around it when it has any word in that direction (Arabic headings over English
 * values), otherwise its own. A cell in the other language, or a bare number ("-5" would show as "5-"), is isolated.
 */
function table(el: Element, side: Direction): void {
  const words = countWords(prose(el.children))
  const layout = (side === 'rtl' ? words.rtl : words.ltr) > 0 ? side : (wordsDirection(words) ?? side)
  el.properties.dir = layout
  const cells = (nodes: readonly ElementContent[]): void => {
    for (const node of nodes) {
      if (node.type !== 'element') continue
      if (node.tagName !== 'th' && node.tagName !== 'td') {
        cells(node.children)
        continue
      }
      const text = prose(node.children)
      const own = textDirection(text) ?? (layout === 'rtl' && /\d/.test(text) ? 'ltr' : null)
      if (own !== null && own !== layout) node.children = [isolate(node.children, own)]
    }
  }
  cells(el.children)
}

function walk(nodes: readonly Node[], side: Direction, pinned: boolean): void {
  for (const node of nodes) {
    if (node.type !== 'element') continue
    if (LEAVES.has(node.tagName)) leaf(node, side, pinned)
    else if (LISTS.has(node.tagName)) list(node, side)
    else if (node.tagName === 'table') table(node, side)
    else if (node.tagName === 'blockquote') {
      const layout = blockSide(countWords(prose(node.children)), 1, side)
      node.properties.dir = layout
      walk(node.children, layout, false)
    } else if (!NOT_PROSE.has(node.tagName)) walk(node.children, side, pinned)
  }
}

/** Sets `dir` on every paragraph, heading, list, quote and table of a rendered reply, starting from the reply's own. */
export function applyDirections(tree: Root): void {
  walk(tree.children, textDirection(prose(tree.children)) ?? 'ltr', false)
}

/** Rehype plugin for `applyDirections`; it goes before rehype-katex, while math is still a code element. */
export function rehypeDirection() {
  return applyDirections
}
