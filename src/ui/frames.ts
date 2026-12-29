import { useEffect, useRef, type RefObject } from 'react'
export function useFrames(ref: RefObject<Element | null>, active: boolean, paint: () => void) {
  const current = useRef(paint)
  current.current = paint
  useEffect(() => {
    if (!active || !ref.current) return
    let frame = 0
    let alive = true
    function run() {
      if (!alive || !ref.current) return
      current.current()
      frame = requestAnimationFrame(run)
    }
    const observer = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(frame)
      if (e.isIntersecting) run()
    })
    observer.observe(ref.current)
    return () => {
      alive = false
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [active, ref])
}
