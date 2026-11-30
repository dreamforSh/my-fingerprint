import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enUS from './en_US.json';

/**
 * 只内置英文（回退语言），其他语言按需加载：弹窗打开时只解析当前使用的语言包
 */
const loaders: Record<string, () => Promise<{ default: Record<string, any> }>> = {
	'zh-CN': () => import('./zh_CN.json'),
	'ko-KR': () => import('./ko_KR.json'),
};

/**
 * 归一化为支持的语言
 */
export const normalizeLanguage = (lang?: string) => {
	if (lang?.startsWith('zh')) return 'zh-CN';
	if (lang?.startsWith('ko')) return 'ko-KR';
	return 'en-US';
};

/**
 * 弹窗偏好中保存的语言（与 popup/stores/prefs.ts 的持久化键一致）
 */
const persistedLanguage = (): string | undefined => {
	try {
		const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem('prefs');
		const lang = raw ? JSON.parse(raw)?.state?.language : undefined;
		return typeof lang === 'string' ? lang : undefined;
	} catch (_) {
		return undefined;
	}
};

/**
 * 加载语言包（已加载时直接返回）
 * @returns 归一化后的语言
 */
export const loadLanguage = async (lang?: string) => {
	const target = normalizeLanguage(lang);
	const loader = loaders[target];
	if (loader && !i18n.hasResourceBundle(target, 'translation')) {
		const mod = await loader();
		i18n.addResourceBundle(target, 'translation', mod.default, true, true);
	}
	return target;
};

/**
 * 加载并切换语言
 */
export const switchLanguage = async (lang?: string) => {
	const target = await loadLanguage(lang);
	if (i18n.language !== target) await i18n.changeLanguage(target);
	return target;
};

i18n.use(initReactI18next).init({
	resources: {
		'en-US': {
			translation: enUS,
		},
	},
	lng: 'en-US',
	fallbackLng: 'en-US',
	partialBundledLanguages: true,
	interpolation: {
		escapeValue: false,
	},
});

/**
 * 首屏渲染前调用：直接以保存的语言渲染，不再先显示英文再切换
 */
export const initI18n = () => switchLanguage(persistedLanguage() ?? (typeof navigator === 'undefined' ? undefined : navigator.language));

export default i18n;
