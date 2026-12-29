import type { CSSProperties } from 'react'

function light(rgb: number[]) {
  const [r, g, b] = rgb.map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function tone(color: string): CSSProperties {
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  function readable(bg: number, ink: number) {
    const base = light(rgb.map((x) => 0.12 * x + 0.88 * bg)) + 0.05
    for (let percent = 0; percent <= 100; percent += 5) {
      const value = rgb.map((v) => Math.round(v + ((ink - v) * percent) / 100))
      const ratio = (light(value) + 0.05) / base
      if (ratio >= 4.6 || 1 / ratio >= 4.6) return 'rgb(' + value.join(',') + ')'
    }
    return 'var(--ink)'
  }
  return {
    '--tone': color,
    '--day': readable(248, 0),
    '--night': readable(43, 255),
    '--badge': light(rgb) > 0.179 ? 'black' : 'white',
  } as CSSProperties
}
