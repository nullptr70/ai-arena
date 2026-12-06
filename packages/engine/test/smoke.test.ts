import { expect, test } from 'bun:test';
import { ENGINE_VERSION } from '@arena/engine';

test('引擎版本为 1', () => {
  expect(ENGINE_VERSION).toBe(1);
});
