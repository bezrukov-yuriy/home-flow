import { describe, expect, it } from 'vitest';
import { parseThemeSetting, resolveTheme, THEME_COLORS, THEME_SETTINGS, themeSettingText } from './appearance';

describe('parseThemeSetting', () => {
  it('reads the explicit themes', () => {
    expect(parseThemeSetting('light')).toBe('light');
    expect(parseThemeSetting('dark')).toBe('dark');
    expect(parseThemeSetting('system')).toBe('system');
  });

  it('reads an empty, missing or unknown value as following the system', () => {
    expect(parseThemeSetting(null)).toBe('system');
    expect(parseThemeSetting(undefined)).toBe('system');
    expect(parseThemeSetting('')).toBe('system');
    expect(parseThemeSetting('LIGHT')).toBe('system');
    expect(parseThemeSetting('{"theme":"dark"}')).toBe('system');
  });
});

describe('themeSettingText', () => {
  it('writes the value that parseThemeSetting reads back', () => {
    for (const setting of THEME_SETTINGS) {
      expect(parseThemeSetting(themeSettingText(setting))).toBe(setting);
    }
  });
});

describe('resolveTheme', () => {
  it('follows the system for the system setting', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('keeps the explicit theme whatever the system says', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });
});

describe('THEME_COLORS', () => {
  it('has a background colour for every theme and every setting resolves to one', () => {
    expect(THEME_COLORS.light).toBe('#f5f3ef');
    expect(THEME_COLORS.dark).toBe('#161411');
    for (const setting of THEME_SETTINGS) {
      expect(THEME_COLORS[resolveTheme(setting, true)]).toMatch(/^#[0-9a-f]{6}$/);
      expect(THEME_COLORS[resolveTheme(setting, false)]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
