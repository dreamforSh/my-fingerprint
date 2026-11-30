import { IpApi } from "@/api/ip";
import { getLocalStorage, updateContext } from "./storage";
import { HookType } from '@/types/enum'
import countryLanguages from "@/data/country_languages.json"
import { sharedAsync } from "@/utils/timer";
import { logManager } from "@/utils/log";

const logger = logManager.createLogger(__LOG_PREFIX_FILE_PATH__);

const alarmName = "ip-auto-config"
const fetchIntervalMs = 1000
let lastAt = 0
let isInternalIpUpdate = false

/**
 * 同步定时任务周期
 */
const syncAlarm = async (action?: LocalStorageConfig['action']['ipInfo']) => {
  if (action?.enable) {
    const interval = Math.max(1, Number(action.intervalMin) || 5);
    const alarm = await chrome.alarms.get(alarmName)
    if (!alarm || alarm.periodInMinutes !== interval) {
      await chrome.alarms.create(alarmName, {
        delayInMinutes: interval,
        periodInMinutes: interval,
      });
    }
  } else {
    await chrome.alarms.clear(alarmName)
  }
}

/**
 * 处理 ipInfo 配置
 */
export const reIpInfoAlarm = async (prev?: DeepPartial<LocalStorage>, next?: DeepPartial<LocalStorage>) => {
  /* 由 reIpInfo 内部写回配置触发的通知直接跳过，避免循环触发 */
  if (isInternalIpUpdate) return;

  if (prev && next) {
    const pinfo = prev.config?.action?.ipInfo
    const ninfo = next.config?.action?.ipInfo

    if (!pinfo && !ninfo) {
      return;
    }

    const changed = (
      (!pinfo || !ninfo) ||
      pinfo.enable !== ninfo.enable ||
      pinfo.intervalMin !== ninfo.intervalMin ||
      pinfo.enableTimezone !== ninfo.enableTimezone ||
      pinfo.enableLanguages !== ninfo.enableLanguages
    )

    if (!changed) {
      return;
    }

    await syncAlarm(ninfo as LocalStorageConfig['action']['ipInfo'] | undefined)
    await reIpInfo(true)
    return;
  }

  const { storage } = await getLocalStorage()
  await syncAlarm(storage.config.action.ipInfo)
  if (storage.config.action.ipInfo.enable || storage.config.input.ipInfo) {
    await reIpInfo()
  }
}

const makeNavigatorConfig = (storage: LocalStorage, languages?: string[]) => {
  const fp = storage.config.fp
  const action = storage.config.action.ipInfo;

  if (action.enable && action.enableLanguages && languages) {
    return {
      navigator: {
        languages: {
          type: HookType.value as HookType.value,
          value: languages,
          tag: alarmName,
        }
      }
    }
  }

  if (
    (!action.enable || !action.enableLanguages)
    && fp.navigator.languages.type === HookType.value
    && fp.navigator.languages.tag === alarmName
  ) {
    return {
      navigator: {
        languages: {
          type: HookType.default as HookType.default,
        }
      }
    }
  }
}

const makeTimezoneConfig = (storage: LocalStorage, timezone?: string, languages?: string[]) => {
  const fp = storage.config.fp
  const action = storage.config.action.ipInfo;

  if (action.enable && action.enableTimezone && timezone) {
    return {
      other: {
        timezone: {
          type: HookType.value as HookType.value,
          value: {
            zone: timezone,
            locales: languages ?? [],
          },
          tag: alarmName,
        }
      }
    }
  }

  if (
    (!action.enable || !action.enableTimezone)
    && fp.other.timezone.type === HookType.value
    && fp.other.timezone.tag === alarmName
  ) {
    return {
      other: {
        timezone: {
          type: HookType.default as HookType.default,
        }
      }
    }
  }
}

export const reIpInfo = sharedAsync(async (force = false): Promise<LocalStorageConfig['input']['ipInfo']> => {
  const { storage } = await getLocalStorage()

  const ipInfoAction = storage.config.action.ipInfo;
  const ipInfoInput = storage.config.input.ipInfo;

  if (ipInfoAction.enable) {
    const now = Date.now();
    if (!force && now - lastAt <= fetchIntervalMs && ipInfoInput) {
      /* 若仅切换子开关（如 enableLanguages / enableTimezone），仍立即用缓存的 ipInfo 同步指纹项 */
      isInternalIpUpdate = true
      try {
        await updateContext({
          config: {
            fp: {
              ...makeNavigatorConfig(storage, ipInfoInput.languages),
              ...makeTimezoneConfig(storage, ipInfoInput.timezone || undefined, ipInfoInput.languages),
            },
          }
        })
      } finally {
        isInternalIpUpdate = false
      }
      return ipInfoInput;
    }
    lastAt = now;

    /* Enable */
    let ipData: Awaited<ReturnType<typeof IpApi.getIp>>
    try {
      ipData = await IpApi.getIp()
    } catch (e) {
      logger.warn("ReIpInfo fetch failed:", e)
      return ipInfoInput
    }

    let languages: string[] | undefined = undefined
    if (ipData.countryCode) {
      languages = (countryLanguages as any)[ipData.countryCode]
    }

    let timezone: string | undefined = undefined
    if (ipData.timezone) {
      try {
        Intl.DateTimeFormat('en-US', { timeZone: ipData.timezone })
        timezone = ipData.timezone
      } catch (_) {
        logger.warn("ReIpInfo invalid timezone:", ipData.timezone)
      }
    }

    const ipInfo = {
      ip: ipData.query,
      countryCode: ipData.countryCode,
      timezone: timezone ?? '',
      languages,
      createdAt: Date.now(),
    }

    isInternalIpUpdate = true
    try {
      await updateContext({
        config: {
          fp: {
            ...makeNavigatorConfig(storage, languages),
            ...makeTimezoneConfig(storage, timezone, languages),
          },
          input: {
            ipInfo,
          },
        }
      })
    } finally {
      isInternalIpUpdate = false
    }

    logger.info("ReIpInfo Enable")

    return ipInfo;
  } else {
    /* Disable */
    const nextFp = {
      ...makeNavigatorConfig(storage),
      ...makeTimezoneConfig(storage),
    }

    if (ipInfoInput || Object.keys(nextFp).length > 0) {
      isInternalIpUpdate = true
      try {
        await updateContext({
          config: {
            fp: nextFp,
            input: {
              ipInfo: undefined,
            },
          }
        })
      } finally {
        isInternalIpUpdate = false
      }
    }

    logger.info("ReIpInfo Disable")

    return undefined;
  }
})