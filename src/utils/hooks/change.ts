import { useRef } from "react"

/**
 * 值变化的次数（首次渲染为 0）
 * 用作 key 重新挂载元素以重播 CSS 动画，并据此跳过首次渲染时的动画
 */
export const useChangeCount = <T>(value: T): number => {
  const ref = useRef({ value, count: 0 })
  if (!Object.is(ref.current.value, value)) {
    ref.current = { value, count: ref.current.count + 1 }
  }
  return ref.current.count
}
