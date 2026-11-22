/** 链接里给人看的那一段最多多少个 UTF-8 字节；一个汉字 3 个字节 */
const MAX_BYTES = 48;
const encoder = new TextEncoder();

/**
 * 名字 → 分享链接里给人看的那一段。
 * 保留原文（中、日、俄……都照抄），只去掉标点和 emoji，所以同一只宠物在不同语言下都是它自己的名字。
 * 短码才是身份，这一段只是装饰：改成什么都还能打开。
 */
export function petSlug(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

  // 按字节截断，别把一个字或一个组合字符切成两半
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

/** 分享链接里的 token：可读的名字 + 不参与阅读的短码；没有短码时退回 id */
export function petLinkToken(pet: { id: string; name: string; code?: string }): string {
  return pet.code ? `${petSlug(pet.name)}-${pet.code}` : pet.id;
}
