import { PUBLIC_CODE_ALPHABET, PUBLIC_CODE_LENGTH } from '@paw/shared';

/**
 * 给分享链接用的公开短码：8 位小写 base32。
 * 和宠物 UUID 无关，也不暴露创建顺序；256 能被 32 整除，所以按字节取模没有偏差。
 */
export function newPublicCode(): string {
  const bytes = new Uint8Array(PUBLIC_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (const byte of bytes) code += PUBLIC_CODE_ALPHABET[byte % PUBLIC_CODE_ALPHABET.length];
  return code;
}

