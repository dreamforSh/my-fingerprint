import i18n from "@/locales"
import { sendToBackground } from "@/utils/message"
import { cloneJson, deepMergeConfig, diffConfig, jsonEqual } from "@/utils/config"
import { create } from "zustand"

type State = {
  version: number
  storage?: LocalStorage
  config?: LocalStorageConfig
  policies?: LocalStoragePolicies
  profiles?: CustomProfile[]
  activeProfileId?: string
}

type Actions = {
  loadStorage: () => void
  importStorage: (data: DeepPartial<LocalStorage>) => Promise<void>
  saveConfig: () => void
  savePolicies: () => void
  saveConfigAsync: () => Promise<void>
  reloadConfig: () => Promise<void>
  saveCurrentAsProfile: (name: string, id?: string) => Promise<string>
  applyProfile: (id: string) => Promise<void>
  deleteProfile: (id: string) => Promise<void>
  renameProfile: (id: string, name: string) => Promise<void>
}

export const useStorageStore = create<State & Actions>(((set, get) => {

  /**
   * 最近一次与后台一致的配置快照
   * 保存时只发送相对快照变化的字段：后台在弹窗打开期间写入的字段（如 IP 自动配置得到的时区与语言）
   * 不会被弹窗手里的旧值覆盖
   */
  let syncedConfig: LocalStorageConfig | undefined

  /** 未发送的本地修改 */
  const localConfigPatch = () => {
    const { config } = get()
    return config ? diffConfig(syncedConfig, config) : undefined
  }

  /**
   * 以后台的新配置为基础，叠加尚未发送的本地修改
   */
  const rebaseConfig = (remote: LocalStorageConfig) => {
    const local = localConfigPatch()
    syncedConfig = cloneJson(remote)
    return local ? deepMergeConfig(cloneJson(remote), local) : cloneJson(remote)
  }

  /**
   * 后台写入存储后同步到弹窗（IP 自动配置、WebRTC 设置失败回退等）
   */
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return
      const { config } = get()
      const remoteConfig = changes.config?.newValue as LocalStorageConfig | undefined
      const remoteProfiles = changes.profiles?.newValue as CustomProfile[] | undefined
      const patch: Partial<State> = {}
      if (remoteConfig && config) {
        const merged = rebaseConfig(remoteConfig)
        if (!jsonEqual(merged, config)) patch.config = merged
      }
      if (Array.isArray(remoteProfiles) && !jsonEqual(remoteProfiles, get().profiles)) {
        patch.profiles = remoteProfiles
      }
      if (!patch.config && !patch.profiles) return
      set(({ version, storage }) => ({
        ...patch,
        storage: storage && {
          ...storage,
          ...(patch.config ? { config: patch.config } : {}),
          ...(patch.profiles ? { profiles: patch.profiles } : {}),
        },
        version: version + 1,
      }))
    })
  }

  const loadStorage = async () => {
    let s = await chrome.storage.local.get() as LocalStorage
    if (!s?.config) {
      await sendToBackground({ type: 'config.get' }).catch(() => undefined)
      s = await chrome.storage.local.get() as LocalStorage
    }
    syncedConfig = s.config && cloneJson(s.config)
    set({
      storage: s,
      config: s.config,
      policies: s.policies,
      profiles: s.profiles ?? [],
    })
  }

  const importStorage = async (data: DeepPartial<LocalStorage>) => {
    const res = await sendToBackground({
      type: 'storage.import',
      storage: data,
    })

    if (res?.ok && res.storage) {
      syncedConfig = cloneJson(res.storage.config)
      set(({ version }) => ({
        storage: res.storage,
        config: res.storage!.config,
        policies: res.storage!.policies,
        profiles: res.storage!.profiles ?? [],
        version: version + 1,
      }))
    } else {
      throw new Error(
        (res?.messageKey ? i18n.t(res.messageKey) : res?.message) ?? 'Import failed'
      )
    }
  }

  /* 首次触发立即发送，后续 80ms 内连续输入合并尾随发送，并在弹窗隐藏/关闭时强制刷出，避免快速关窗丢失修改 */
  const makeReliableSaver = (send: () => void, wait = 80) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let dirty = false

    const flush = () => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      if (!dirty) return
      dirty = false
      send()
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', flush)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush()
      })
    }

    return () => {
      if (timer === undefined) {
        send()
        timer = setTimeout(() => {
          timer = undefined
          if (dirty) {
            dirty = false
            send()
          }
        }, wait)
      } else {
        dirty = true
      }
    }
  }

  /**
   * 发送未同步的配置修改（只含变化的字段）
   */
  const sendConfigPatch = async () => {
    const v = get().config;
    if (!v) return;
    const patch = diffConfig(syncedConfig, v) as DeepPartial<LocalStorageConfig> | undefined
    if (!patch) return;
    syncedConfig = cloneJson(v)
    await sendToBackground({
      type: 'config.set',
      config: patch,
    })
  }

  const _saveConfig = makeReliableSaver(() => {
    sendConfigPatch().catch(() => { })
  })

  const _savePolicies = makeReliableSaver(() => {
    const v = get().policies;
    if (v) {
      sendToBackground({
        type: 'policies.set',
        policies: v,
      }).catch(() => { })
    }
  })

  const saveConfig = () => {
    _saveConfig()
    set(({ version }) => ({
      version: version + 1,
    }))
  }

  const savePolicies = () => {
    _savePolicies()
    set(({ version }) => ({
      version: version + 1,
    }))
  }

  const saveConfigAsync = async () => {
    await sendConfigPatch()
    set(({ version }) => ({
      version: version + 1,
    }))
  }

  const reloadConfig = async () => {
    const remote = await sendToBackground({
      type: 'config.get',
    })
    if (!remote) return;
    const next = rebaseConfig(remote)
    set(({ version, storage }) => ({
      config: next,
      storage: storage && { ...storage, config: next },
      version: version + 1,
    }))
  }

  /**
   * 更新预设列表，同时同步 storage（导出读取的是 storage，否则新建或删除的预设不会出现在导出文件中）
   */
  const setProfiles = (profiles: CustomProfile[], extra?: Partial<State>) => {
    set(({ storage }) => ({
      ...extra,
      profiles,
      storage: storage && { ...storage, profiles },
    }))
  }

  const saveCurrentAsProfile = async (name: string, id?: string): Promise<string> => {
    const { config, profiles = [] } = get()
    if (!config) throw new Error('Config is empty')

    const clonedConfig: LocalStorageConfig = cloneJson(config)
    /* 预设不保存出口 IP 缓存，导出分享预设时不会带上真实 IP */
    delete clonedConfig.input.ipInfo
    const now = Date.now()
    let targetId = id
    let newProfiles: CustomProfile[] = profiles

    if (id) {
      const idx = profiles.findIndex(p => p.id === id)
      if (idx !== -1) {
        newProfiles = [...profiles]
        newProfiles[idx] = {
          ...newProfiles[idx],
          name: name.trim() || newProfiles[idx].name,
          updatedAt: now,
          config: clonedConfig,
        }
      } else {
        targetId = undefined
      }
    }

    if (!targetId) {
      targetId = 'profile_' + now + '_' + Math.random().toString(36).slice(2, 7)
      const newProfile: CustomProfile = {
        id: targetId,
        name: name.trim() || `${i18n.t('g.preset')} ${profiles.length + 1}`,
        createdAt: now,
        config: clonedConfig,
      }
      newProfiles = [newProfile, ...profiles]
    }

    setProfiles(newProfiles, { activeProfileId: targetId })
    await sendToBackground({
      type: 'profiles.set',
      profiles: newProfiles,
    })
    return targetId
  }

  const applyProfile = async (id: string) => {
    const { profiles = [], config } = get()
    const target = profiles.find(p => p.id === id)
    if (!target) throw new Error('Profile not found')

    const nextConfig: LocalStorageConfig = cloneJson(target.config)
    /*
     * 只应用指纹相关的设置，保留当前的运行状态：
     * - 总开关、界面偏好与快速注入模式
     * - 浏览器种子：每次启动浏览器重新生成，恢复预设里的旧值会让"每次启动随机"的指纹在不同会话间可被关联
     * - 订阅地址与出口 IP 缓存：不随预设改变，避免已删除的订阅地址被悄悄恢复
     */
    if (config) {
      nextConfig.enable = config.enable
      nextConfig.prefs = { ...config.prefs }
      nextConfig.action.fastInject = config.action.fastInject
      nextConfig.seed.browser = config.seed.browser
      nextConfig.subscribe = { ...config.subscribe }
      if (config.input.ipInfo) nextConfig.input.ipInfo = cloneJson(config.input.ipInfo)
      else delete nextConfig.input.ipInfo
    }

    set(({ version, storage }) => ({
      config: nextConfig,
      storage: storage && { ...storage, config: nextConfig },
      activeProfileId: id,
      version: version + 1,
    }))

    await sendConfigPatch()
  }

  const deleteProfile = async (id: string) => {
    const { profiles = [], activeProfileId } = get()
    const newProfiles = profiles.filter(p => p.id !== id)
    setProfiles(newProfiles, {
      activeProfileId: activeProfileId === id ? undefined : activeProfileId,
    })
    await sendToBackground({
      type: 'profiles.set',
      profiles: newProfiles,
    })
  }

  const renameProfile = async (id: string, name: string) => {
    const { profiles = [] } = get()
    const newProfiles = profiles.map(p => {
      if (p.id === id) {
        return { ...p, name: name.trim() || p.name, updatedAt: Date.now() }
      }
      return p
    })
    setProfiles(newProfiles)
    await sendToBackground({
      type: 'profiles.set',
      profiles: newProfiles,
    })
  }

  return {
    version: 0,

    loadStorage,
    importStorage,
    saveConfig,
    savePolicies,
    saveConfigAsync,
    reloadConfig,
    saveCurrentAsProfile,
    applyProfile,
    deleteProfile,
    renameProfile,
  }
}))