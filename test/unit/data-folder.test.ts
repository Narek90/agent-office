import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chooseDataFolder } from '../../src/core/data-folder';

describe('data folder', () => {
  it('keeps a development copy away from the installed program', () => {
    expect(chooseDataFolder(false, 'C:\\Data', undefined)).toBe(join('C:\\Data', 'Agent Office Dev'));
    expect(chooseDataFolder(false, 'C:\\Data', '')).toBe(join('C:\\Data', 'Agent Office Dev'));
  });
  it('lets tests use a folder of their own', () => {
    expect(chooseDataFolder(false, 'C:\\Data', 'D:\\тест')).toBe('D:\\тест');
  });
  it('ignores the test folder in an installed program', () => {
    expect(chooseDataFolder(true, 'C:\\Data', 'D:\\тест')).toBe(join('C:\\Data', 'Office of Agents'));
  });
});
