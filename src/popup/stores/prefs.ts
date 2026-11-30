import { normalizeLanguage, switchLanguage } from "@/locales"
import { theme, type ThemeConfig } from "antd"
import { flushSync } from "react-dom"
import { create } from "zustand"
import { persist, createJSONStorage } from 'zustand/middleware'

type Theme = LocalStorageConfig['prefs']['theme']

type State = {
  theme: Theme
  language: string,
  tab: string
  /** 系统当前是否为深色（跟随系统时使用，系统切换时实时更新） */
  systemDark: boolean
  /** 系统是否要求减少动态效果 */
  reducedMotion: boolean
}

type Actions = {
  setTheme: (theme: Theme) => void
  getThemeConfig: () => ThemeConfig

  setLanguage: (language: string) => Promise<void>

  setTab: (tab: string) => void
}

const darkQuery = typeof window === 'undefined' ? undefined : window.matchMedia("(prefers-color-scheme: dark)")
const motionQuery = typeof window === 'undefined' ? undefined : window.matchMedia("(prefers-reduced-motion: reduce)")

const resolveThemeName = (theme: Theme, systemDark: boolean) => {
  if (theme === 'system') return systemDark ? 'dark' : 'light'
  return theme
}

/**
 * 把主题同步到根元素（Tailwind 的 dark 变量与首屏背景色依赖它）
 */
const applyThemeClass = (name: string) => {
  const el = document.documentElement
  el.setAttribute('data-theme', name)
  el.classList.toggle('dark', name === 'dark')
}

/*
 * 圆角分级：与自定义卡片（Tailwind rounded-lg，根字号 20px 时为 10px）保持一致
 * 卡片 / 弹出层 10px，按钮输入框 8px，小控件 6px，标签 4px
 */
const baseToken = {
  borderRadius: 8,
  borderRadiusLG: 10,
  borderRadiusSM: 6,
  borderRadiusXS: 4,
  wireframe: false,
}

/* 预先构造四种主题配置：引用稳定，订阅者只在主题真正变化时重渲染 */
const makeThemeConfig = (dark: boolean, motion: boolean): ThemeConfig => ({
  cssVar: true,
  token: {
    ...baseToken,
    colorPrimary: dark ? "#3ddca6" : "#1fc18a",
    colorInfo: dark ? "#3ddca6" : "#1fc18a",
    /* 减少动态效果时关闭 antd 组件动画（折叠、弹出层、波纹等） */
    motion,
  },
  algorithm: dark ? theme.darkAlgorithm : undefined,
})

const THEME_CONFIGS = {
  dark: makeThemeConfig(true, true),
  light: makeThemeConfig(false, true),
  darkStatic: makeThemeConfig(true, false),
  lightStatic: makeThemeConfig(false, false),
}

/**
 * 支持时以视图过渡（交叉淡化）切换主题，避免整页颜色瞬间跳变
 */
const withViewTransition = (update: () => void, reducedMotion: boolean) => {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { skipTransition?: () => void } }
  if (reducedMotion || typeof doc.startViewTransition !== 'function') {
    update()
    return
  }
  /* 在过渡回调中同步提交 React 更新，新快照才包含切换后的界面 */
  let done = false
  const run = () => {
    if (done) return
    done = true
    flushSync(update)
  }
  const transition = doc.startViewTransition(run)
  /*
   * 过渡要等到下一帧捕获旧画面后才调用回调：页面暂停渲染时（如弹窗被遮挡）回调迟迟不执行，
   * 超时后跳过过渡并直接应用，主题切换不依赖动画
   */
  setTimeout(() => {
    if (done) return
    try {
      transition?.skipTransition?.()
    } catch (_) { }
    run()
  }, 300)
}

export const usePrefsStore = create<State & Actions>()(
  persist((set, get) => {

    /* 系统主题与减少动态效果偏好变化时实时更新 */
    darkQuery?.addEventListener('change', (e) => {
      set({ systemDark: e.matches })
      const s = get()
      if (s.theme === 'system') {
        withViewTransition(() => applyThemeClass(resolveThemeName('system', e.matches)), s.reducedMotion)
      }
    })
    motionQuery?.addEventListener('change', (e) => set({ reducedMotion: e.matches }))

    return {
      theme: 'system',
      language: normalizeLanguage(navigator.language),
      tab: 'record',
      systemDark: !!darkQuery?.matches,
      reducedMotion: !!motionQuery?.matches,

      setTheme: (theme: Theme) => {
        withViewTransition(() => {
          set({ theme })
          applyThemeClass(resolveThemeName(theme, get().systemDark))
        }, get().reducedMotion)
      },
      getThemeConfig: () => {
        const { theme, systemDark, reducedMotion } = get()
        const dark = resolveThemeName(theme, systemDark) === 'dark'
        if (reducedMotion) return dark ? THEME_CONFIGS.darkStatic : THEME_CONFIGS.lightStatic
        return dark ? THEME_CONFIGS.dark : THEME_CONFIGS.light
      },

      setLanguage: async (language: string) => {
        /* 先加载语言包再切换，界面不会出现缺失文案 */
        const lang = await switchLanguage(language)
        set({ language: lang })
      },

      setTab: (tab: string) => {
        set({ tab })
      },
    }
  }, {
    version: 1,
    name: "prefs",
    storage: createJSONStorage(() => localStorage),
    partialize: (s) => ({
      theme: s.theme,
      language: s.language,
      tab: s.tab,
    }) as any,
    onRehydrateStorage: () => (state) => {
      if (!state) return;
      applyThemeClass(resolveThemeName(state.theme, !!darkQuery?.matches))
    }
  })
)
