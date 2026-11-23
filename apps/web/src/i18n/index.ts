import { en } from './en';
import { zh } from './zh';

/** 一份完整文案的形状，以英语那份为准 */
export type Strings = typeof en;

/**
 * 全部语言。加一种语言：照着 en.ts 写一个文件（类型标成 Strings），在这里登记。
 * 场景里的字（墙题、相框下的名字）是启动时画成贴图的，所以换语言用刷新完成。
 */
const LOCALES = { en, zh } satisfies Record<string, Strings>;

export type Locale = keyof typeof LOCALES;

const LANG_KEY = 'jinian:lang';

/** 浏览器的语言标签 → 我们有的语言；现在繁体也先用简体 */
function matchLocale(tag: string | null | undefined): Locale | null {
  if (!tag) return null;
  const lower = tag.toLowerCase();
  if (lower.startsWith('zh')) return 'zh';
  if (lower.startsWith('en')) return 'en';
  return null;
}

/** 选择顺序：?lang= → 上次选的 → 浏览器语言 → 英语 */
function resolveLocale(): Locale {
  try {
    if (typeof window === 'undefined') return 'en';
    const query = new URLSearchParams(window.location.search).get('lang');
    const fromQuery = matchLocale(query);
    if (fromQuery) return fromQuery;
    const fromStored = matchLocale(window.localStorage.getItem(LANG_KEY));
    if (fromStored) return fromStored;
    if (typeof navigator !== 'undefined') {
      const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
      for (const tag of langs) {
        const hit = matchLocale(tag);
        if (hit) return hit;
      }
    }
  } catch {
    // 隐私模式等读不到 localStorage 时按英语来
  }
  return 'en';
}

export const LOCALE: Locale = resolveLocale();

/** 当前语言的文案。访客能看到的字都从这里取 */
export const STR: Strings = LOCALES[LOCALE];

/** 换语言：记住选择并刷新——场景里已经画好的字会按新语言重画 */
export function switchLocale(next: Locale) {
  try {
    window.localStorage.setItem(LANG_KEY, next);
  } catch {
    // 存不了也照样刷新一次
  }
  // 把 ?lang= 去掉：这次刷新以刚选的为准，不让旧参数压过选择
  const url = new URL(window.location.href);
  url.searchParams.delete('lang');
  window.location.replace(url);
}

/** 把 index.html 里的静态文案铺成当前语言；在等 API 之前就能先用上 */
export function applyStaticText() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll<HTMLElement>('[data-t]').forEach((el) => {
    const v = (STR as unknown as Record<string, unknown>)[el.dataset.t!];
    if (typeof v === 'string') el.textContent = v;
  });
}

/** 把这门语言的 lang、书写方向、字体、字间距交给页面；在界面初始化时调用一次 */
export function applyLocaleStyle() {
  const root = document.documentElement;
  root.lang = STR.style.lang;
  root.dir = /^(ar|he|ur)/i.test(STR.style.lang) ? 'rtl' : 'ltr';
  root.style.setProperty('--serif', STR.style.serif);
  root.style.setProperty('--sans', STR.style.sans);
  root.style.setProperty('--tracking', String(STR.style.tracking));
  document.title = STR.meta.title;
}
