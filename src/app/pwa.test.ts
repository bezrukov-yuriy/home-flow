// @vitest-environment node
// Контракт PWA: манифест, иконки, service worker и страница согласованы между собой.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PUBLIC = join(ROOT, 'public');

function read(file: string): string {
  return readFileSync(file, 'utf8');
}

function listFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? listFiles(join(dir, entry.name), rel) : [rel];
  });
}

/** Размеры PNG из заголовка IHDR; заодно проверяет сигнатуру файла. */
function pngSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(file);
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function field(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value === '') {
    throw new Error(`в манифесте поле «${key}» — не непустая строка`);
  }
  return value;
}

function readManifest(): Record<string, unknown> {
  const parsed: unknown = JSON.parse(read(join(PUBLIC, 'manifest.webmanifest')));
  if (!isRecord(parsed)) {
    throw new Error('manifest.webmanifest — не объект');
  }
  return parsed;
}

/** Массив объектов внутри манифеста (или его элемента); иначе — понятная ошибка теста. */
function records(holder: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const value = holder[key];
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw new Error(`в манифесте «${key}» — не массив объектов`);
  }
  return value;
}

/** Первый элемент массива манифеста. */
function first(list: Record<string, unknown>[], what: string): Record<string, unknown> {
  const item = list[0];
  if (item === undefined) {
    throw new Error(`в манифесте «${what}» нет ни одного элемента`);
  }
  return item;
}

function readIcons(): Record<string, unknown>[] {
  return records(readManifest(), 'icons');
}

describe('PWA: manifest', () => {
  it('declares a standalone app that starts in its own directory', () => {
    const manifest = readManifest();

    expect(field(manifest, 'name')).toBe('Режим дня');
    expect(field(manifest, 'short_name')).toBe('Режим дня');
    expect(field(manifest, 'lang')).toBe('ru');
    expect(field(manifest, 'start_url')).toBe('./');
    expect(field(manifest, 'scope')).toBe('./');
    expect(field(manifest, 'display')).toBe('standalone');
    expect(field(manifest, 'theme_color')).toMatch(/^#[0-9a-f]{6}$/i);
    expect(field(manifest, 'background_color')).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('lists existing icons whose PNG files match the declared size', () => {
    const icons = readIcons();
    const sizes = icons.map((icon) => field(icon, 'sizes'));

    for (const icon of icons) {
      const file = join(PUBLIC, field(icon, 'src'));
      expect(existsSync(file), field(icon, 'src')).toBe(true);
      if (field(icon, 'type') === 'image/png') {
        const [width, height] = field(icon, 'sizes').split('x').map(Number);
        expect(pngSize(file)).toEqual({ width, height });
      }
    }
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(icons.some((icon) => icon['purpose'] === 'maskable')).toBe(true);
  });

  it('lists the Apple touch icon next to the web icons', () => {
    const touch = first(
      readIcons().filter((icon) => field(icon, 'src').endsWith('apple-touch-icon.png')),
      'icons',
    );

    expect(field(touch, 'sizes')).toBe('180x180');
    expect(pngSize(join(PUBLIC, field(touch, 'src')))).toEqual({ width: 180, height: 180 });
  });

  it('offers a shortcut to every list tab, each with a 96×96 icon of its own', () => {
    const html = read(join(ROOT, 'plan.html'));
    const tabs = [...html.matchAll(/id="tab-([a-z]+)"/g)].map((match) => match[1]);
    const shortcuts = records(readManifest(), 'shortcuts');

    expect(shortcuts.map((shortcut) => field(shortcut, 'name'))).toEqual(['Задачи', 'Ежедневные задачи', 'Покупки']);
    for (const shortcut of shortcuts) {
      // Ярлык открывает вкладку приложения — по тому же адресу, что пишет переключатель.
      const url = field(shortcut, 'url');
      expect(url).toMatch(/^\.\/\?tab=[a-z]+$/);
      expect(tabs).toContain(url.slice('./?tab='.length));
      const icon = first(records(shortcut, 'icons'), 'icons');
      expect(field(icon, 'src')).toMatch(/^icons\/shortcut-[a-z]+-96\.png$/);
      expect(field(icon, 'sizes')).toBe('96x96');
      expect(pngSize(join(PUBLIC, field(icon, 'src')))).toEqual({ width: 96, height: 96 });
    }
  });

  it('describes store screenshots that exist in the declared size, for both form factors', () => {
    const factors = new Set<string>();

    for (const shot of records(readManifest(), 'screenshots')) {
      const factor = field(shot, 'form_factor');
      expect(['wide', 'narrow']).toContain(factor);
      factors.add(factor);
      const [width, height] = field(shot, 'sizes').split('x').map(Number);
      expect(pngSize(join(PUBLIC, field(shot, 'src')))).toEqual({ width, height });
    }
    expect(factors).toEqual(new Set(['wide', 'narrow']));
  });

  it('has exactly the icon files the generator writes', () => {
    const script = read(join(ROOT, 'scripts/generate-icons.mjs'));
    const named = [...script.matchAll(/file: '([^']+)'/g)].map((match) => match[1]);
    const onDisk = listFiles(join(PUBLIC, 'icons'));

    expect(onDisk.sort()).toEqual([...named, 'icon.svg'].sort());
  });
});

describe('PWA: page', () => {
  it('links the manifest, the theme color and existing icons', () => {
    const html = read(join(ROOT, 'plan.html'));
    const manifest = readManifest();

    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toContain(`<meta name="theme-color" content="${field(manifest, 'theme_color')}" />`);
    expect(html).toContain('<meta name="viewport"');

    const linked = [...html.matchAll(/<link[^>]+href="\/(icons\/[^"]+)"/g)].map((match) => match[1]);
    expect(linked.length).toBeGreaterThan(0);
    for (const href of linked) {
      expect(existsSync(join(PUBLIC, href ?? '')), href).toBe(true);
    }
  });
});

describe('PWA: service worker', () => {
  it('precaches both built pages and every public file except itself and the store screenshots', () => {
    const source = read(join(PUBLIC, 'sw.js'));
    const block = /const PRECACHE = \[([\s\S]*?)\];/.exec(source)?.[1] ?? '';
    const precache = [...block.matchAll(/'([^']+)'/g)].map((match) => match[1] ?? '');
    const expected = [
      './',
      './index.html',
      './plan.html',
      ...listFiles(PUBLIC)
        .filter((file) => file !== 'sw.js' && !file.startsWith('screenshots/'))
        .map((file) => `./${file}`),
    ];

    expect(precache.sort()).toEqual(expected.sort());
    // Снимки браузеру нужны только при установке приложения: в кэше оболочки им места нет.
    expect(precache.some((href) => href.startsWith('./screenshots/'))).toBe(false);
  });

  it('is registered by main.ts', () => {
    expect(read(join(ROOT, 'src/main.ts'))).toContain('createBrowserServiceWorkerRegistrar(');
    expect(existsSync(join(PUBLIC, 'sw.js'))).toBe(true);
  });
});
