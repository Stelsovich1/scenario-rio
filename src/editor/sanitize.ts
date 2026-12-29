import DOMPurify from 'dompurify'

export function cleanHtml(html: string) {
  const content = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      'p',
      'div',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'em',
      'strong',
      'i',
      'b',
      'u',
      's',
      'br',
      'ol',
      'ul',
      'li',
      'blockquote',
      'pre',
      'code',
      'mark',
      'img',
      'span',
      'hr',
      'a',
    ],
    ALLOWED_ATTR: ['src', 'alt', 'style', 'start', 'data-color', 'href', 'width', 'height'],
    ALLOW_DATA_ATTR: false,
  })
  if (!content) return ''
  for (const el of content.querySelectorAll('img')) {
    if (!/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(el.getAttribute('src') ?? ''))
      el.remove()
  }
  for (const el of content.querySelectorAll<HTMLElement>('[style]')) {
    const props = [
      'color',
      'font-family',
      'font-weight',
      'font-size',
      'font-style',
      'background-color',
      'text-decoration',
      'text-align',
      'text-indent',
      'margin-left',
    ]
    const css = el.style
    const allowed = props.map((key) => [key, css.getPropertyValue(key)])
    el.removeAttribute('style')
    for (const [key, value] of allowed)
      if (value && !/url\(|var\(/i.test(value)) css.setProperty(key, value)
    if (el.tagName === 'SPAN' && css.backgroundColor && css.backgroundColor !== 'transparent') {
      const mark = document.createElement('mark')
      mark.setAttribute('data-color', css.backgroundColor)
      el.replaceWith(mark)
      mark.append(el)
    }
  }
  const root = document.createElement('div')
  root.append(content)
  return root.innerHTML
}
