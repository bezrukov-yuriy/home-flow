import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBrowserPageLocation } from './pageLocation';

describe('createBrowserPageLocation', () => {
  beforeEach(() => {
    window.location.href = 'http://localhost:4173/plan.html';
    document.title = '';
  });

  afterEach(() => {
    window.location.href = 'http://localhost:3000/';
    document.title = '';
  });

  describe('readTab', () => {
    it('returns null without the tab parameter and for an empty one', () => {
      const location = createBrowserPageLocation();

      window.location.href = 'http://localhost:4173/plan.html';
      expect(location.readTab()).toBeNull();

      window.location.href = 'http://localhost:4173/plan.html?tab=';
      expect(location.readTab()).toBeNull();

      window.location.href = 'http://localhost:4173/?x=1';
      expect(location.readTab()).toBeNull();
    });

    it('returns the tab id from the address among other parameters', () => {
      const location = createBrowserPageLocation();

      window.location.href = 'http://localhost:4173/?tab=todo';
      expect(location.readTab()).toBe('todo');

      window.location.href = 'http://localhost:4173/plan.html?x=1&tab=shopping#top';
      expect(location.readTab()).toBe('shopping');
    });
  });

  describe('replaceTab', () => {
    it('writes the tab id to the address, keeping other parameters and the anchor', () => {
      const location = createBrowserPageLocation();
      window.location.href = 'http://localhost:4173/plan.html?x=1#top';

      location.replaceTab('todo');

      const url = new URL(window.location.href);
      expect(url.pathname).toBe('/plan.html');
      expect(url.searchParams.get('tab')).toBe('todo');
      expect(url.searchParams.get('x')).toBe('1');
      expect(url.hash).toBe('#top');

      location.replaceTab('shopping');

      expect(new URL(window.location.href).searchParams.get('tab')).toBe('shopping');
    });

    it('does not add a history entry', () => {
      const location = createBrowserPageLocation();
      const length = window.history.length;

      location.replaceTab('todo');
      location.replaceTab('schedule');

      expect(window.history.length).toBe(length);
    });

    it('does nothing when the browser refuses to change the address', () => {
      const location = createBrowserPageLocation(() => ({
        location: { href: 'http://localhost:4173/plan.html' },
        history: {
          state: null,
          replaceState() {
            throw new DOMException('A history state object with URL cannot be created', 'SecurityError');
          },
        },
        document: { title: '' },
      }));

      expect(() => location.replaceTab('todo')).not.toThrow();
      expect(location.readTab()).toBeNull();
    });
  });

  describe('setTitle', () => {
    it('sets document.title', () => {
      const location = createBrowserPageLocation();

      location.setTitle('homeFlow - todo');

      expect(document.title).toBe('homeFlow - todo');
    });
  });
});
