import { createContext, useContext, useRef, ReactNode } from "react"
import { shallow } from "zustand/shallow"

/**
 * Creates a context with a provider and a hook to access the context value.
 * @example
 * const { DataProvider, useData } = createDataContext(defaultValue)
 */
export function createDataContext<T>(defaultValue: T) {
  const Context = createContext<T>(defaultValue)

  function Provider({ value, children }: { value: T; children: ReactNode }) {
    return <Context.Provider value={value}>{children}</Context.Provider>
  }

  function useCtx() {
    const ctx = useContext(Context)
    if (ctx === null) throw new Error("useCtx must be used within a DataProvider");
    return ctx
  }

  return { Provider, useCtx }
}

/**
 * 各字段浅比较均未变化时沿用上一次的对象，避免每次渲染都生成新的 context 值导致所有消费者重渲染
 */
function useShallowStable<R>(value: R): R {
  const ref = useRef(value)
  if (!shallow(ref.current, value)) {
    ref.current = value
  }
  return ref.current
}

/**
 * 由 hook 生成 context 值；hook 返回的对象各字段未变化时复用旧值
 * （hook 内的函数需保持引用稳定，如放在 useMemo / useCallback 中，否则每次渲染仍会产生新值）
 */
export function createHookContext<P extends object, R>(fn: (props: P) => R) {
  const Context = createContext<R | null>(null)

  function Provider({ children, ...props }: P & { children: ReactNode }) {
    const value = useShallowStable(fn(props as P))
    return <Context.Provider value={value}>{children}</Context.Provider>
  }

  function useCtx() {
    const ctx = useContext(Context)
    if (ctx === null) throw new Error("useCtx must be used within a HookProvider");
    return ctx
  }

  return { Provider, useCtx }
}
