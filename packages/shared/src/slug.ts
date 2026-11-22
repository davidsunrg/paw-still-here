/** 链接里名字那一段最多多少 UTF-8 字节；一个汉字 3 个字节 */
const MAX_BYTES = 48;
const encoder = new TextEncoder();

/**
 * 名字 → /p/ 后面那一段。保留原文（中、日、俄……照抄），只去掉标点和 emoji。
 * 空名字或只剩标点时退回 pet，保证总有一个可用的段。
 */
export function petSlug(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

  // 按字节截断，别把一个字切成两半
  let slug = '';
  let bytes = 0;
  for (const ch of cleaned) {
    const size = encoder.encode(ch).length;
    if (bytes + size > MAX_BYTES) break;
    slug += ch;
    bytes += size;
  }
  return slug.replace(/-+$/, '') || 'pet';
}

/** base、base-2、base-3… 里第一个没被占用的；重名和重命名都用它 */
export function freeSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const next = `${base}-${n}`;
    if (!taken.has(next)) return next;
  }
}
