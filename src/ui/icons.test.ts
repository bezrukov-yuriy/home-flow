import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createIcon, mountIcons } from './icons';

describe('createIcon', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('builds an SVG in the document namespace with the icon shapes inside', () => {
    const svg = createIcon(document, 'check');

    expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(svg.tagName).toBe('svg');
    expect(svg.getAttribute('class')).toBe('icon');
    expect(svg.getAttribute('data-icon')).toBe('check');
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg.getAttribute('stroke')).toBe('currentColor');
    expect(svg.children.length).toBeGreaterThan(0);
    for (const child of svg.children) {
      expect(child.namespaceURI).toBe('http://www.w3.org/2000/svg');
    }
    // Иконка не строится через innerHTML: у неё нет текстовых узлов с разметкой.
    expect(svg.textContent).toBe('');
  });

  it('is hidden from assistive technology: the accessible name stays on the button', () => {
    const svg = createIcon(document, 'plus');

    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('focusable')).toBe('false');
  });

  it('builds the icon in the owner document of a view built elsewhere', () => {
    const other = document.implementation.createHTMLDocument('другой');
    const svg = createIcon(other, 'x');

    expect(svg.ownerDocument).toBe(other);
  });
});

describe('mountIcons', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('replaces placeholders with icons and moves the placeholder class to the icon', () => {
    document.body.innerHTML = '<p><i data-lucide="chevron-down" class="marker" aria-hidden="true"></i>текст</p>';

    const mounted = mountIcons(document.body);

    expect(mounted).toBe(1);
    const svg = document.querySelector('svg');
    expect(svg?.getAttribute('data-icon')).toBe('chevron-down');
    expect(svg?.getAttribute('class')).toBe('icon marker');
    expect(document.querySelector('i[data-lucide]')).toBeNull();
    expect(document.body.textContent).toBe('текст');
  });

  it('leaves a placeholder with an unknown name in place', () => {
    document.body.innerHTML = '<i data-lucide="no-such-icon"></i><i data-lucide="plus"></i>';

    expect(mountIcons(document.body)).toBe(1);
    expect(document.querySelector('i[data-lucide="no-such-icon"]')).not.toBeNull();
    expect(document.querySelector('svg')?.getAttribute('data-icon')).toBe('plus');
  });

  it('mounts every placeholder of the page markup, and main.ts mounts them at start', () => {
    // Разметка настоящей страницы без скрипта: <main> и оба <dialog>.
    const html = readFileSync('plan.html', 'utf8');
    const markup = (/<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '') + (/<dialog[\s\S]*<\/dialog>/.exec(html)?.[0] ?? '');
    const names = [...markup.matchAll(/data-lucide="([^"]+)"/g)].map((match) => match[1] ?? '');
    expect(names.length).toBeGreaterThan(0);

    document.body.innerHTML = markup;
    const mounted = mountIcons(document.body);

    expect(mounted).toBe(names.length);
    expect(document.querySelector('i[data-lucide]')).toBeNull();
    expect([...document.querySelectorAll('svg[data-icon]')].map((svg) => svg.getAttribute('data-icon'))).toEqual(names);

    expect(readFileSync('src/main.ts', 'utf8')).toContain('mountIcons(document)');
  });
});
