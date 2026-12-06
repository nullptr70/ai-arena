import { expect, test } from 'bun:test';
import { idiv } from '@arena/engine';

test('有余数时向零截断', () => {
  expect(idiv(7, 2)).toBe(3);
  expect(idiv(-7, 2)).toBe(-3);
  expect(idiv(7, -2)).toBe(-3);
  expect(idiv(-7, -2)).toBe(3);
});

test('整除时保留完整的商', () => {
  expect(idiv(12, 3)).toBe(4);
  expect(idiv(2 ** 40, 2)).toBe(2 ** 39);
  expect(idiv(0, 3)).toBe(0);
});

test('商截断为零时返回正零', () => {
  expect(Object.is(idiv(-1, 2), 0)).toBe(true);
  expect(Object.is(idiv(0, -3), 0)).toBe(true);
});

test('除数为零时抛出 RangeError', () => {
  expect(() => idiv(7, 0)).toThrow(RangeError);
  expect(() => idiv(0, -0)).toThrow(RangeError);
});
