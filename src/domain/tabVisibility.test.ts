import { describe, expect, it } from 'vitest';
import { hiddenTabsText, lastVisibleTab, parseHiddenTabs, visibleTabs, withTabHidden } from './tabVisibility';

/** Вкладки переключателя — как в plan.html. */
const KNOWN = ['schedule', 'todo', 'daily', 'shopping'] as const;

describe('parseHiddenTabs', () => {
  it('without a value nothing is hidden: null, empty text, empty array', () => {
    expect(parseHiddenTabs(null, KNOWN)).toEqual([]);
    expect(parseHiddenTabs('', KNOWN)).toEqual([]);
    expect(parseHiddenTabs('[]', KNOWN)).toEqual([]);
  });

  it('a stored list hides the named tabs in the order of the switcher, not of the list', () => {
    expect(parseHiddenTabs('["daily"]', KNOWN)).toEqual(['daily']);
    expect(parseHiddenTabs('["shopping","daily"]', KNOWN)).toEqual(['daily', 'shopping']);
    expect(parseHiddenTabs('  [ "shopping" , "schedule" ]  ', KNOWN)).toEqual(['schedule', 'shopping']);
  });

  it('unknown ids, repeats and items of other types are dropped', () => {
    expect(parseHiddenTabs('["daily","notes"]', KNOWN)).toEqual(['daily']);
    expect(parseHiddenTabs('["daily","daily"]', KNOWN)).toEqual(['daily']);
    expect(parseHiddenTabs('["daily", 5, null, true, {"a":1}, ["x"]]', KNOWN)).toEqual(['daily']);
  });

  it('text that is not a JSON array hides nothing: a string, an object, null, a number, broken JSON', () => {
    expect(parseHiddenTabs('"daily"', KNOWN)).toEqual([]);
    expect(parseHiddenTabs('{"id":"daily"}', KNOWN)).toEqual([]);
    expect(parseHiddenTabs('null', KNOWN)).toEqual([]);
    expect(parseHiddenTabs('5', KNOWN)).toEqual([]);
    expect(parseHiddenTabs('["daily"', KNOWN)).toEqual([]);
    expect(parseHiddenTabs('daily', KNOWN)).toEqual([]);
  });

  it('a list that hides every tab hides none: the switcher always shows a tab', () => {
    expect(parseHiddenTabs('["schedule","todo","daily","shopping"]', KNOWN)).toEqual([]);
    expect(parseHiddenTabs('["shopping","daily","todo","schedule","notes"]', KNOWN)).toEqual([]);
  });

  it('round trip: the stored text reads back as the same list', () => {
    expect(parseHiddenTabs(hiddenTabsText(['todo', 'shopping']), KNOWN)).toEqual(['todo', 'shopping']);
    expect(parseHiddenTabs(hiddenTabsText([]), KNOWN)).toEqual([]);
  });
});

describe('hiddenTabsText', () => {
  it('is a JSON array of ids', () => {
    expect(hiddenTabsText([])).toBe('[]');
    expect(hiddenTabsText(['daily'])).toBe('["daily"]');
  });
});

describe('visibleTabs', () => {
  it('lists the tabs that are not hidden, in the order of the switcher', () => {
    expect(visibleTabs(KNOWN, [])).toEqual([...KNOWN]);
    expect(visibleTabs(KNOWN, ['schedule', 'shopping'])).toEqual(['todo', 'daily']);
  });
});

describe('withTabHidden', () => {
  it('hides a tab: it joins the list in the order of the switcher', () => {
    expect(withTabHidden(['shopping'], 'schedule', true, KNOWN)).toEqual(['schedule', 'shopping']);
    expect(withTabHidden([], 'daily', true, KNOWN)).toEqual(['daily']);
  });

  it('shows a hidden tab: it leaves the list', () => {
    expect(withTabHidden(['schedule', 'shopping'], 'schedule', false, KNOWN)).toEqual(['shopping']);
    expect(withTabHidden(['daily'], 'daily', false, KNOWN)).toEqual([]);
  });

  it('the last visible tab cannot be hidden: the list is returned as it was', () => {
    const hidden = ['schedule', 'todo', 'daily'];

    expect(withTabHidden(hidden, 'shopping', true, KNOWN)).toBe(hidden);
  });

  it('an unknown id, hiding a hidden tab and showing a visible tab change nothing', () => {
    const hidden = ['daily'];

    expect(withTabHidden(hidden, 'notes', true, KNOWN)).toBe(hidden);
    expect(withTabHidden(hidden, 'daily', true, KNOWN)).toBe(hidden);
    expect(withTabHidden(hidden, 'todo', false, KNOWN)).toBe(hidden);
    expect(withTabHidden([], 'todo', false, KNOWN)).toEqual([]);
  });
});

describe('lastVisibleTab', () => {
  it('names the only visible tab', () => {
    expect(lastVisibleTab(KNOWN, ['schedule', 'todo', 'daily'])).toBe('shopping');
  });

  it('null when several tabs are visible or none', () => {
    expect(lastVisibleTab(KNOWN, [])).toBeNull();
    expect(lastVisibleTab(KNOWN, ['schedule'])).toBeNull();
    expect(lastVisibleTab([], [])).toBeNull();
  });
});
