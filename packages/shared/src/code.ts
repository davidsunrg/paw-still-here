import { PUBLIC_CODE_LENGTH, PUBLIC_CODE_RE } from './constants';

/**
 * 分享链接里的 token 是“可读名字-短码”，也可能只有短码。
 * 取出尾部的短码；形状不对（比如完整的 UUID）就返回 null。
 */
export function codeFromLink(token: string): string | null {
  const code = token.slice(-PUBLIC_CODE_LENGTH).toLowerCase();
  if (!PUBLIC_CODE_RE.test(code)) return null;
  const head = token.slice(0, -PUBLIC_CODE_LENGTH);
  return !head || head.endsWith('-') ? code : null;
}
