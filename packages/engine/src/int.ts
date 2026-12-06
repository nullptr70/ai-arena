/** 整数除法，向零截断；除数为零时抛出 RangeError。 */
export function idiv(a: number, b: number): number {
  if (b === 0) {
    throw new RangeError('除数不能为零');
  }
  const quotient = Math.trunc(a / b);
  return quotient === 0 ? 0 : quotient;
}
