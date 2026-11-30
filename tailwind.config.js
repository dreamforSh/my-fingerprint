/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    colors: {
      background: 'var(--background)',
      foreground: 'var(--foreground)',
      default: {
        50: 'var(--default-50)',
        100: 'var(--default-100)',
        200: 'var(--default-200)',
        300: 'var(--default-300)',
        400: 'var(--default-400)',
        500: 'var(--default-500)',
        600: 'var(--default-600)',
        700: 'var(--default-700)',
        800: 'var(--default-800)',
        900: 'var(--default-900)',
      },
      success: {
        50: 'var(--success-50)',
        100: 'var(--success-100)',
        200: 'var(--success-200)',
        300: 'var(--success-300)',
        400: 'var(--success-400)',
        500: 'var(--success-500)',
        600: 'var(--success-600)',
        700: 'var(--success-700)',
        800: 'var(--success-800)',
        900: 'var(--success-900)',
      },
      warning: {
        50: 'var(--warning-50)',
        100: 'var(--warning-100)',
        200: 'var(--warning-200)',
        300: 'var(--warning-300)',
        400: 'var(--warning-400)',
        500: 'var(--warning-500)',
        600: 'var(--warning-600)',
        700: 'var(--warning-700)',
        800: 'var(--warning-800)',
        900: 'var(--warning-900)',
      },
      danger: {
        50: 'var(--danger-50)',
        100: 'var(--danger-100)',
        200: 'var(--danger-200)',
        300: 'var(--danger-300)',
        400: 'var(--danger-400)',
        500: 'var(--danger-500)',
        600: 'var(--danger-600)',
        700: 'var(--danger-700)',
        800: 'var(--danger-800)',
        900: 'var(--danger-900)',
      }
    },
    extend: {
      /*
       * 动效只使用 opacity / transform（由合成器处理，不触发布局），时长 150~220ms，
       * 曲线为快进慢出的减速曲线；系统要求减少动态效果时由 index.css 统一关闭
       */
      transitionTimingFunction: {
        'out-expo': 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: 0 },
          '100%': { opacity: 1 },
        },
        /* 标签页面板进入：按切换方向（--pane-shift）水平平移 */
        paneIn: {
          '0%': { opacity: 0, transform: 'translateX(var(--pane-shift, 0px)) translateY(var(--pane-rise, 4px))' },
          '100%': { opacity: 1, transform: 'none' },
        },
        /* 列表新增项：从上方滑入 */
        rowIn: {
          '0%': { opacity: 0, transform: 'translateY(-6px)' },
          '100%': { opacity: 1, transform: 'none' },
        },
        /* 新增项短暂高亮后淡出 */
        flash: {
          '0%, 40%': { backgroundColor: 'var(--ant-color-primary-bg)' },
          '100%': { backgroundColor: 'transparent' },
        },
        /* 内容切换：淡入并轻微上移 */
        fadeInUp: {
          '0%': { opacity: 0, transform: 'translateY(4px)' },
          '100%': { opacity: 1, transform: 'none' },
        },
        /* 图标替换：缩放并回正 */
        iconIn: {
          '0%': { opacity: 0, transform: 'scale(0.6) rotate(-25deg)' },
          '100%': { opacity: 1, transform: 'none' },
        },
        /* 列表项删除：淡出、左移并收起高度（单行，代价很小） */
        rowOut: {
          '0%': { opacity: 1, transform: 'none', height: 'var(--row-h, 2rem)' },
          '60%': { opacity: 0, transform: 'translateX(-12px)', height: 'var(--row-h, 2rem)' },
          '100%': { opacity: 0, transform: 'translateX(-12px)', height: '0px', paddingTop: '0px', paddingBottom: '0px' },
        },
        /* 开关打开时的扩散光环 */
        ring: {
          '0%': { opacity: 0.55, transform: 'scale(1)' },
          '100%': { opacity: 0, transform: 'scale(1.7)' },
        },
        /* 数字变化时轻微弹跳 */
        pop: {
          '0%': { transform: 'scale(1)' },
          '40%': { transform: 'scale(1.14)' },
          '100%': { transform: 'scale(1)' },
        },
      },
      animation: {
        fadeIn: 'fadeIn 0.2s ease-out',
        'fade-in': 'fadeIn 0.2s ease-out both',
        'pane-in': 'paneIn 0.22s cubic-bezier(0.16, 1, 0.3, 1) both',
        'row-in': 'rowIn 0.22s cubic-bezier(0.16, 1, 0.3, 1) both, flash 1.2s ease-out',
        pop: 'pop 0.24s cubic-bezier(0.16, 1, 0.3, 1)',
        'fade-in-up': 'fadeInUp 0.22s cubic-bezier(0.16, 1, 0.3, 1) both',
        'icon-in': 'iconIn 0.32s cubic-bezier(0.34, 1.56, 0.64, 1) both',
        'row-out': 'rowOut 0.24s cubic-bezier(0.4, 0, 1, 1) forwards',
        ring: 'ring 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards',
      },
    },
  },
  plugins: [],
}

