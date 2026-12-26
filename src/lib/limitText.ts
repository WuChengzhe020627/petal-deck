// DOM lengths and IPC excerpt budgets use UTF-16 units. Don't leave a lone
// surrogate on either boundary when a rare ideograph straddles the limit.
export function limitText(text: string, length: number, offset = 0) {
  return text.slice(offset, offset + length).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "");
}
