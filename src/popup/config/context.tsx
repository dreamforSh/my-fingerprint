import { createHookContext } from "@/utils/context";
import { useMemo, useState } from "react";
import { useStorageStore } from "../stores/storage";
import { HookType } from "@/types/enum";

type EnableModeFactory = () => HookMode | undefined | Promise<HookMode | undefined>

/**
 * 本次弹窗内各项关闭前的模式，重新开启时恢复
 */
const lastModes = new Map<string, HookMode>()

const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null

/**
 * 读取模式，配置格式异常（如所在分组为 null、模式缺少 type）时视为系统值
 */
const readMode = (raw: unknown): HookMode => {
  if (isObject(raw) && typeof raw.type === 'number') return raw as HookMode
  return { type: HookType.default }
}

/**
 * 开启时的默认模式：可选类型中第一个非系统值的类型
 */
export const firstEnableMode = (types?: HookType[], defaultValue?: any): HookMode | undefined => {
  const type = types?.find((v) => v !== HookType.default)
  if (type == null) return;
  return type === HookType.value ? { type, value: defaultValue } : { type } as HookMode
}

export const {
  Provider: HookModeProvider,
  useCtx: useHookMode,
} = createHookContext(({ obj, name }: {
  obj: object | null | undefined
  name: HookFingerprintKey
}) => {
  const [version, setVersion] = useState(0);
  const saveConfig = useStorageStore((s) => s.saveConfig)

  /*
   * 订阅本项的模式对象：store 原地修改配置后递增 version 并通知订阅者，
   * 这里按引用比较，只有本项被替换时才重新渲染，其余配置项的修改不会波及
   */
  const raw = useStorageStore(() => isObject(obj) ? obj[name] : undefined)

  return useMemo(() => {
    const target = isObject(obj) ? obj : undefined
    const mode = readMode(raw)

    const update = () => {
      saveConfig();
      setVersion(v => v + 1);
    }

    const setMode = (v: HookMode) => {
      if (!target) return;
      target[name] = v;
      update();
    }

    const setType = (v: HookType) => {
      setMode({ type: v, value: undefined } as HookMode)
    }

    return {
      version,
      name,
      mode,
      value: (mode as any).value,
      isActive: mode.type !== HookType.default,
      update,
      setMode,
      setType,
      setValue: (v: any) => {
        setMode({ type: HookType.value, value: v })
      },
      /**
       * 开启：优先恢复关闭前的模式
       */
      enable: async (factory: EnableModeFactory) => {
        const next = lastModes.get(name) ?? await factory()
        if (next) setMode(next)
      },
      /**
       * 关闭：恢复为系统值
       */
      disable: () => {
        if (mode.type !== HookType.default) {
          lastModes.set(name, mode)
        }
        setType(HookType.default)
      },
    }
  }, [obj, name, raw, version, saveConfig])
})
