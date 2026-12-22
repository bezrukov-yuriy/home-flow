import { describe, expect, it } from 'vitest';
import { PAGE_TITLE_PREFIX, tabPageTitle } from './tabPage';

describe('tabPageTitle', () => {
  it('always starts with "homeFlow - " and ends with the tab id', () => {
    expect(PAGE_TITLE_PREFIX).toBe('homeFlow - ');
    expect(tabPageTitle('todo')).toBe('homeFlow - todo');
    expect(tabPageTitle('schedule')).toBe('homeFlow - schedule');
    expect(tabPageTitle('shopping')).toBe('homeFlow - shopping');
  });
});
