/** 分享链接里 /p/ 后面那一段；名字原样保留，编码交给浏览器 */
export function petPath(slug: string): string {
  return `/p/${encodeURIComponent(slug)}`;
}

/** 从当前地址里取要打开的宠物：/p/<slug>，旧的 /?pet=<id> 也认 */
export function linkToken(pathname: string, search: string): string | null {
  const match = /^\/p\/([^/]+)\/?$/.exec(pathname);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return null;
    }
  }
  return new URLSearchParams(search).get('pet');
}
