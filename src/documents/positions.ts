import type { Cue, Pin } from '../project/model'
export type Location = { page: number; x: number; y: number }
export function movePins(
  existing: Pin[],
  group: Cue[],
  origin: Cue,
  spot: Location,
  pages: DOMRect[],
  grab: { x: number; y: number },
) {
  const basis = existing.find((p) => p.id === origin.id)
  if (!basis) return [...existing, { ...origin, ...spot }]
  const ids = new Set(group.map((c) => c.id))
  const pins = existing.filter((p) => ids.has(p.id))
  const nums = pins.map((p) => p.page)
  const page = Math.max(
    -Math.min(...nums),
    Math.min(spot.page - basis.page, pages.length - 1 - Math.max(...nums)),
  )
  const boxes = new Map(
    pins.map((p) => [
      p.id,
      document.querySelector('[data-cue="' + p.id + '"]')!.parentElement!.getBoundingClientRect(),
    ]),
  )
  // Store ratios of the available travel, translate in screen pixels to keep unequal labels together.
  function axis(key: 'x' | 'y', dimension: 'width' | 'height') {
    const span = (pin: Pin, offset: number) =>
      Math.max(0, pages[pin.page + offset][dimension] - boxes.get(pin.id)![dimension])
    const at = (pin: Pin) => span(pin, 0) * pin[key]
    const min = Math.max(...pins.map((p) => -at(p)))
    const max = Math.min(...pins.map((p) => span(p, page) - at(p)))
    if (min > max) return
    const shift = Math.min(
      max,
      Math.max(min, spot[key] * pages[basis!.page + page][dimension] - grab[key] - at(basis!)),
    )
    return (p: Pin) => Math.max(0, Math.min(1, (at(p) + shift) / (span(p, page) || 1)))
  }
  const x = axis('x', 'width'),
    y = axis('y', 'height')
  if (!x || !y) return existing
  return existing.map((p) => (ids.has(p.id) ? { ...p, page: p.page + page, x: x(p), y: y(p) } : p))
}
export function locatePin(x: number, y: number) {
  const target = document.elementFromPoint(x, y)
  let element = target?.closest<HTMLElement>('[data-page]')
  if (!element) {
    const area = target?.closest('article')
    if (!area) return
    let distance = Infinity
    for (const page of area.querySelectorAll<HTMLElement>('[data-page]')) {
      const rect = page.getBoundingClientRect()
      const gap = Math.max(rect.top - y, y - rect.bottom, 0)
      if (gap < distance) {
        element = page
        distance = gap
      }
    }
  }
  if (!element) return
  const rect = element.getBoundingClientRect()
  return {
    spot: {
      page: Number(element.dataset.page),
      x: Math.min(1, Math.max(0, (x - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (y - rect.top) / rect.height)),
    },
    rect,
  }
}
