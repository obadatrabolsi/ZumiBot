import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from '../../src/components/Markdown'
import { textDirection } from '../../src/state/textDirection'

const html = (text: string, live = false): string => renderToStaticMarkup(createElement(Markdown, { text, live }))

describe('textDirection', () => {
  it('reads Arabic and Hebrew right to left', () => {
    expect(textDirection('هذا نص عربي بسيط')).toBe('rtl')
    expect(textDirection('זה טקסט בעברית')).toBe('rtl')
  })

  it('reads English left to right', () => {
    expect(textDirection('This is plain English text')).toBe('ltr')
  })

  it('has no direction without letters', () => {
    expect(textDirection('2026 - 15% (3)')).toBeNull()
    expect(textDirection('')).toBeNull()
  })

  it('reads an Arabic sentence that starts with an English term right to left', () => {
    expect(textDirection('React هي مكتبة JavaScript لبناء واجهات المستخدم')).toBe('rtl')
  })

  it('reads an Arabic sentence with more English terms than Arabic words right to left', () => {
    expect(textDirection('استخدم useEffect مع useState و useMemo في React component')).toBe('rtl')
  })

  it('reads an English sentence that quotes an Arabic word left to right', () => {
    expect(textDirection('The word مرحبا means hello in Arabic')).toBe('ltr')
  })
})

describe('reply direction', () => {
  it('marks an English reply left to right', () => {
    expect(html('Just a plain English reply here.')).toContain('<p dir="ltr">')
  })

  it('marks an Arabic paragraph that starts with an English term right to left', () => {
    expect(html('React هي مكتبة لبناء الواجهات.')).toContain('<p dir="rtl">')
  })

  it('does not count code as words', () => {
    const out = html('شغّل `npm run build && npm test -- --watch` أولاً\n\n```\nconst a = 1\nconst b = 2\n```')
    expect(out).toContain('<p dir="rtl">')
  })

  it('marks a reply still being written the same way', () => {
    expect(html('هذا رد عربي', true)).toContain('<p dir="rtl">')
  })

  it('keeps a block without letters on the reply side', () => {
    const out = html('الأسعار كما طلبت اليوم:\n\n100 - 200')
    expect(out).toContain('<p dir="rtl">100 - 200</p>')
  })

  it('keeps a short English line on the Arabic reply side, with its own order inside', () => {
    const out = html('تم تنفيذ كل المطلوب بنجاح.\n\nDone.')
    expect(out).toContain('<p dir="rtl"><bdi dir="ltr">Done.</bdi></p>')
  })

  it('gives a full English paragraph in an Arabic reply its own side', () => {
    const out = html('هذه ترجمة الجملة التي طلبتها مني اليوم:\n\nThe quick brown fox jumps over the lazy dog.')
    expect(out).toContain('<p dir="rtl">هذه')
    expect(out).toContain('<p dir="ltr">The quick')
  })

  it('marks headings', () => {
    expect(html('## خطوات التثبيت\n\nنص عربي هنا')).toContain('<h2 dir="rtl">')
  })

  it('marks an Arabic list, so its bullets sit on the right', () => {
    const out = html('- النقطة الأولى هنا\n- النقطة الثانية هنا')
    expect(out).toContain('<ul dir="rtl">')
    expect(out).not.toContain('<bdi')
  })

  it('keeps a list of English terms on the Arabic reply side', () => {
    const out = html('المكتبات التي نستخدمها في المشروع:\n\n- React\n- Vue.js (optional)')
    expect(out).toContain('<ul dir="rtl">')
    expect(out).toContain('<li><bdi dir="ltr">React</bdi></li>')
    expect(out).toContain('<li><bdi dir="ltr">Vue.js (optional)</bdi></li>')
  })

  it('gives a list of English sentences in an Arabic reply its own side', () => {
    const out = html(
      'هذه ترجمة الجمل التي طلبتها مني اليوم وهي جاهزة للاستخدام في المشروع مباشرة:\n\n' +
        '- The first sentence is a long one.\n- The second sentence is also a long one.'
    )
    expect(out).toContain('<p dir="rtl">')
    expect(out).toContain('<ul dir="ltr">')
  })

  it('isolates an English item inside an Arabic list', () => {
    const out = html('1. افتح ملف الإعدادات أولاً\n2. Run the build command again.\n3. ثم أعد تشغيل الخادم')
    expect(out).toContain('<ol dir="rtl">')
    expect(out).toContain('<li><bdi dir="ltr">Run the build command again.</bdi></li>')
    expect(out).toContain('<li>افتح ملف الإعدادات أولاً</li>')
  })

  it('wraps only the text of an item, not its nested list', () => {
    const out = html('- React\n  - مكتبة لبناء واجهات المستخدم\n- النقطة الثانية في القائمة')
    expect(out).toMatch(/<li><bdi dir="ltr">React\n<\/bdi><ul dir="rtl">/)
  })

  it('keeps the paragraphs of a loose list on the list side', () => {
    const out = html('- الفقرة الأولى من هذا البند\n\n  This second paragraph is written in English.\n\n- البند الثاني في القائمة')
    expect(out).toContain('<ul dir="rtl">')
    expect(out).toContain('<p dir="rtl"><bdi dir="ltr">This second paragraph is written in English.</bdi></p>')
  })

  it('marks a quote and the paragraphs in it', () => {
    const out = html('> هذا اقتباس عربي طويل نسبياً')
    expect(out).toContain('<blockquote dir="rtl">')
    expect(out).toContain('<p dir="rtl">')
  })

  it('lays an Arabic table out right to left and isolates English and numeric cells', () => {
    const out = html('| الاسم | النوع | الرصيد |\n| - | - | - |\n| id | string | -5 |')
    expect(out).toContain('<table dir="rtl">')
    expect(out).toContain('<th>الاسم</th>')
    expect(out).toContain('<td><bdi dir="ltr">string</bdi></td>')
    expect(out).toContain('<td><bdi dir="ltr">-5</bdi></td>')
  })

  it('keeps an all-English table in an Arabic reply left to right', () => {
    const out = html('هذه حقول الجدول المطلوبة:\n\n| Name | Type |\n| - | - |\n| id | string |')
    expect(out).toContain('<table dir="ltr">')
    expect(out).not.toContain('<bdi')
  })

  it('still renders math in an Arabic paragraph', () => {
    const out = html('المعادلة هي $x^2 + 1$ كما ترى')
    expect(out).toContain('<p dir="rtl">')
    expect(out).toContain('class="katex"')
  })
})
