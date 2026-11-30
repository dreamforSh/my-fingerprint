import { LocalApi } from "@/api/local";
import { useStorageStore } from "@/popup/stores/storage";
import { createHookContext } from "@/utils/context";
import { useAsyncValue } from "@/utils/hooks";
import { useEffect } from "react";
import { useShallow } from "zustand/shallow";

const BATCH_SIZE = 128
let allSupportedCache: Promise<string[]> | undefined

async function filterSupportedFonts(fonts: string[]): Promise<string[]> {
  const supported: string[] = [];

  for (let i = 0; i < fonts.length; i += BATCH_SIZE) {
    const batch = fonts.slice(i, i + BATCH_SIZE)
    const results = await Promise.all(batch.map(async (f) => {
      try {
        await new FontFace("TestFont", `local("${f}")`).load();
        return f;
      } catch {
        return undefined;
      }
    }))
    for (const r of results) {
      if (r) supported.push(r)
    }
  }

  return supported;
}

const getAllSupportedFonts = (all: string[]) => {
  if (!allSupportedCache) {
    allSupportedCache = filterSupportedFonts(all).catch((e) => {
      allSupportedCache = undefined
      throw e
    })
  }
  return allSupportedCache
}

export const {
  Provider: FontGroupProvider,
  useCtx: useFontGroup,
} = createHookContext(() => {
  const { version, config, saveConfig } = useStorageStore(useShallow((s) => ({
    version: s.version,
    config: s.config,
    saveConfig: s.saveConfig,
  })))
  const action = config?.action.fonts

  const {
    value: fontsSet,
    isPending: isFontsPending,
  } = useAsyncValue(() => {
    return LocalApi.fonts()
  }, [])

  const {
    value: supportedFonts,
    isPending: isSupportedFontsPending,
  } = useAsyncValue(() => {
    if (!fontsSet) return Promise.resolve(undefined);
    return getAllSupportedFonts(fontsSet.all)
  }, [fontsSet])

  const changeEnable = async (checked: boolean) => {
    if (!action) return;
    action.enable = checked;
    if (checked && action.allowlist.length === 0 && fontsSet && supportedFonts) {
      await syncFonts()
      return
    }
    saveConfig()
  }

  const allowFont = (f: string) => {
    if (!action) return;
    const lower = f.toLowerCase()
    action.blocklist = action.blocklist.filter((v) => v.toLowerCase() !== lower)
    if (!action.allowlist.some((v) => v.toLowerCase() === lower)) {
      action.allowlist.push(f)
    }
    saveConfig()
  }

  const blockFont = (f: string) => {
    if (!action) return;
    const lower = f.toLowerCase()
    action.allowlist = action.allowlist.filter((v) => v.toLowerCase() !== lower)
    if (!action.blocklist.some((v) => v.toLowerCase() === lower)) {
      action.blocklist.push(f)
    }
    saveConfig()
  }

  const syncFonts = async () => {
    if (!action || !fontsSet || !supportedFonts) return;

    // Try init allow fonts
    if (action.allowlist.length === 0) {
      const supportedSet = new Set(supportedFonts.map((v) => v.toLowerCase()))
      action.allowlist = fontsSet.default.filter((f) => supportedSet.has(f.toLowerCase()))
      if (action.allowlist.length === 0) {
        action.allowlist = await filterSupportedFonts(fontsSet.default)
      }
    }

    // Sync block fonts
    const allowset = new Set(action.allowlist.map((v) => v.toLowerCase()))
    action.blocklist = supportedFonts.filter((f) => !allowset.has(f.toLowerCase()))

    saveConfig()
  }

  useEffect(() => {
    if (!action || !fontsSet || !supportedFonts) return;
    if (action.allowlist.length === 0) {
      syncFonts()
    }
  }, [action?.allowlist.length, fontsSet, supportedFonts])

  return {
    fonts: fontsSet,
    isFontsPending,
    supportedFonts,
    isSupportedFontsPending,
    config, saveConfig,
    version,
    action,
    changeEnable,
    allowFont,
    blockFont,
    syncFonts,
  }
})