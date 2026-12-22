import { describe, expect, it } from 'vitest';
import { PAGE_TITLE_PREFIX, resolveInitialTab, tabPageTitle } from './tabPage';

describe('tabPageTitle', () => {
  it('always starts with "homeFlow - " and ends with the tab id', () => {
    expect(PAGE_TITLE_PREFIX).toBe('homeFlow - ');
    expect(tabPageTitle('todo')).toBe('homeFlow - todo');
    expect(tabPageTitle('schedule')).toBe('homeFlow - schedule');
    expect(tabPageTitle('shopping')).toBe('homeFlow - shopping');
    expect(tabPageTitle('daily')).toBe('homeFlow - daily');
  });
});

describe('resolveInitialTab', () => {
  const KNOWN = ['schedule', 'todo', 'daily', 'shopping'];

  it('a tab named in the address opens, remembered or not', () => {
    expect(resolveInitialTab('todo', 'shopping', KNOWN)).toBe('todo');
    expect(resolveInitialTab('todo', null, KNOWN)).toBe('todo');
  });

  it('without a tab in the address the remembered one opens', () => {
    expect(resolveInitialTab(null, 'shopping', KNOWN)).toBe('shopping');
  });

  it('an empty or unknown tab in the address falls back to the remembered one', () => {
    expect(resolveInitialTab('', 'todo', KNOWN)).toBe('todo');
    expect(resolveInitialTab('nope', 'todo', KNOWN)).toBe('todo');
  });

  it('a remembered tab that no longer exists is ignored', () => {
    expect(resolveInitialTab(null, 'nope', KNOWN)).toBeNull();
    expect(resolveInitialTab('', '', KNOWN)).toBeNull();
  });

  it('null when there is neither: the markup keeps its active tab', () => {
    expect(resolveInitialTab(null, null, KNOWN)).toBeNull();
    expect(resolveInitialTab('nope', 'nope', KNOWN)).toBeNull();
    expect(resolveInitialTab('todo', 'todo', [])).toBeNull();
  });
});
