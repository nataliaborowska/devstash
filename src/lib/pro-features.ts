/** System item types only Pro users can browse (file uploads are a Pro feature). */
export const PRO_ITEM_TYPES: readonly string[] = ["file", "image"];

export function isProItemType(typeName: string): boolean {
  return PRO_ITEM_TYPES.includes(typeName);
}

/** Whether a user on the given plan may view items of this type. */
export function canAccessItemType(typeName: string, isPro: boolean): boolean {
  return isPro || !isProItemType(typeName);
}
