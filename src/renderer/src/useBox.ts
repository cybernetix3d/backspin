import { useLayoutEffect, useState, type RefObject } from 'react'

export interface Box {
  w: number
  h: number
}

/** The size of an element on screen in CSS pixels, kept current as its panel is resized. */
export function useBox(ref: RefObject<Element | null>, start: Box): Box {
  const [box, setBox] = useState(start)
  useLayoutEffect(() => {
    const el = ref.current
    if (el === null) return
    const measure = (): void => {
      const { width, height } = el.getBoundingClientRect()
      if (width < 1 || height < 1) return
      setBox((b) =>
        Math.abs(b.w - width) < 0.5 && Math.abs(b.h - height) < 0.5 ? b : { w: width, h: height }
      )
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [ref])
  return box
}
