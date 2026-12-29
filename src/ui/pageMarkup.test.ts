import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Разметка настоящей страницы — без скрипта. */
const HTML: string = readFileSync('plan.html', 'utf8');

/** Часть разметки от одного маркера до другого: так получаются панели, внутри которых есть свои `<section>`. */
function between(start: string, end: string): string {
  const from = HTML.indexOf(start);
  const to = HTML.indexOf(end, from);
  return from === -1 || to === -1 ? '' : HTML.slice(from, to);
}

/**
 * Свёрнутый блок текста списка: кнопка-заголовок «Изменить …» со стрелкой и скрытое тело,
 * внутри которого — label, поле и подсказка формата. `fieldId` — id поля внутри тела.
 */
function expectCollapsedEditor(panel: string, editorId: string, fieldId: string, title: string): void {
  const toggle = new RegExp(
    `<button\\s+id="${editorId}-toggle"\\s+class="list-editor-toggle"\\s+type="button"\\s+aria-expanded="false"\\s+aria-controls="${editorId}-body"\\s*>`,
  ).exec(panel)?.[0];
  expect(toggle, 'кнопка-заголовок').toBeDefined();
  expect(panel).toMatch(new RegExp(`<i data-lucide="chevron-down" aria-hidden="true"></i\\s*>`));
  expect(panel).toContain(`<span class="list-editor-title">${title}</span>`);

  const bodyOpen = new RegExp(`<div id="${editorId}-body" class="list-editor-body" hidden>`).exec(panel)?.[0];
  expect(bodyOpen, 'тело блока').toBeDefined();
  const body = panel.slice(panel.indexOf(bodyOpen ?? '<none>'));
  expect(body).toContain(`for="${fieldId}"`);
  expect(body).toContain(`id="${fieldId}"`);
  expect(body).toMatch(/<p class="hint">Формат строки:/);

  // Заголовок — перед телом; тело скрыто по умолчанию: поле не показывается, пока его не откроют.
  expect(panel.indexOf(`${editorId}-toggle`)).toBeLessThan(panel.indexOf(bodyOpen ?? ''));
}

describe('page markup: accessibility and regions', () => {
  it('starts with a skip link to the content, and the content can take focus', () => {
    const body = /<body>([\s\S]*?)<main/.exec(HTML)?.[1] ?? '';
    const skipLink = /<a class="skip-link" href="#main">[^<]+<\/a>/.exec(body)?.[0];

    expect(skipLink).toBeDefined();
    // Ссылка — первый элемент body: в обходе Tab она идёт раньше вкладок и кнопок.
    expect(body.trim().startsWith(skipLink ?? '<none>')).toBe(true);
    expect(HTML).toMatch(/<main id="main" tabindex="-1">/);
  });

  it('has the toast region outside the content with a live status role', () => {
    const region = /<div id="toasts" class="toasts" role="status" aria-live="polite"><\/div>/.exec(HTML)?.[0];

    expect(region).toBeDefined();
    // Область — вне <main>: сообщения не дублируют содержимое вкладок.
    const main = /<main[\s\S]*<\/main>/.exec(HTML)?.[0] ?? '';
    expect(main.includes('id="toasts"')).toBe(false);
    expect(HTML.indexOf(region ?? '')).toBeGreaterThan(HTML.indexOf(main));
  });

  it('names the icon buttons for screen readers: icon-only buttons carry aria-label', () => {
    const buttons = [...HTML.matchAll(/<button\b([^>]*)>/g)].map((match) => match[1] ?? '');
    const iconOnly = buttons.filter((attributes) => attributes.includes('aria-label'));
    const known = ['account-button', 'account-status-toggle', 'config-save', 'config-load', 'todo-add', 'daily-add', 'shopping-select-all', 'auth-password-toggle', 'auth-close', 'tabs-close', 'history-close'];
    for (const id of known) {
      const button = buttons.find((attributes) => attributes.includes(`id="${id}"`));
      expect(button, id).toBeDefined();
      expect(button, id).toMatch(/aria-label="[^"]+"/);
      expect(iconOnly).toContain(button);
    }
  });

  it('every placeholder icon is hidden from screen readers', () => {
    for (const match of HTML.matchAll(/<i data-lucide="[^"]+"( aria-hidden="true")?><\/i>/g)) {
      expect(match[1], match[0]).toBe(' aria-hidden="true"');
    }
  });

  it('offers "clear all" to the task list only: the daily task list has no such button', () => {
    const tasks = /<section id="panel-todo"[\s\S]*?<\/section>/.exec(HTML)?.[0] ?? '';
    const daily = /<section id="panel-daily"[\s\S]*?<\/section>/.exec(HTML)?.[0] ?? '';

    expect(tasks).toContain('id="todo-clear"');
    expect(daily).not.toContain('Очистить всё');
    expect(HTML).not.toContain('daily-clear');
  });

  it('has server notice and sync progress elements with correct attributes', () => {
    const serverNotice = /<div id="server-notice" class="server-notice" role="alert" hidden>/.exec(HTML)?.[0];
    const serverNoticeClose = /id="server-notice-close"[^>]*aria-label="Закрыть"/.exec(HTML)?.[0];
    const syncProgress = /<div id="sync-progress" class="sync-progress" aria-hidden="true" hidden>/.exec(HTML)?.[0];

    expect(serverNotice).toBeDefined();
    expect(serverNoticeClose).toBeDefined();
    expect(syncProgress).toBeDefined();
  });

  it('account menu has a history button placed after tabs button', () => {
    const menu = /<div id="account-menu"[^>]*>([\s\S]*?)<\/div>/.exec(HTML)?.[1] ?? '';
    const tabsPos = menu.indexOf('account-menu-tabs');
    const historyPos = menu.indexOf('account-menu-history');
    expect(tabsPos).toBeGreaterThan(-1);
    expect(historyPos).toBeGreaterThan(-1);
    expect(historyPos).toBeGreaterThan(tabsPos);
    const historyBtn = /<button id="account-menu-history"[^>]*class="[^"]*account-menu-button[^"]*"[^>]*>\s*(?:<i data-lucide="[^"]+" aria-hidden="true"><\/i>)?\s*Версии данных\s*<\/button>/.exec(menu);
    expect(historyBtn).toBeDefined();
  });

  it('every account menu item carries an icon placeholder before its label', () => {
    const menu = /<div id="account-menu"[^>]*>([\s\S]*?)<\/div>/.exec(HTML)?.[1] ?? '';
    const buttons = [...menu.matchAll(/<button id="(account-menu-[\w-]+)"[^>]*>([\s\S]*?)<\/button>/g)];
    const ids = buttons.map((match) => match[1]);
    expect(ids).toEqual(['account-menu-signin', 'account-menu-retry', 'account-menu-tabs', 'account-menu-history', 'account-menu-signout']);
    for (const match of buttons) {
      expect(match[2], match[1] ?? '').toMatch(/^\s*<i data-lucide="[\w-]+" aria-hidden="true"><\/i>\S/);
    }
  });

  it('history dialog is present with correct structure', () => {
    const historyDialog = /<dialog id="history-dialog"[^>]*class="[^"]*auth-dialog[^"]*history-dialog[^"]*"[^>]*aria-labelledby="history-title">/.exec(HTML);
    expect(historyDialog).toBeDefined();
    const historyList = /id="history-list"[^>]*class="history-list"/.exec(HTML);
    expect(historyList).toBeDefined();
    const introText = /Расписание, задачи и покупки можно вернуть к тому виду/.exec(HTML);
    expect(introText).toBeDefined();
    const closeBtn = /id="history-close"[^>]*aria-label="Закрыть"/.exec(HTML);
    expect(closeBtn).toBeDefined();
  });

  it('auth-dialog is still the first dialog in the file', () => {
    const dialogs = [...HTML.matchAll(/<dialog/g)];
    expect(dialogs.length).toBeGreaterThanOrEqual(2);
    const authDialogMatch = /<dialog id="auth-dialog"/.exec(HTML);
    const historyDialogMatch = /<dialog id="history-dialog"/.exec(HTML);
    expect(authDialogMatch).not.toBeNull();
    expect(historyDialogMatch).not.toBeNull();
    expect(authDialogMatch?.index ?? -1).toBeLessThan(historyDialogMatch?.index ?? -1);
  });

  it('conflict block has side-local and side-cloud with child ids', () => {
    // Search for the IDs directly in the full HTML rather than trying to extract the block.
    expect(HTML).toContain('id="auth-side-local"');
    expect(HTML).toContain('id="auth-side-cloud"');
    expect(HTML).toContain('id="auth-side-local-badge"');
    expect(HTML).toContain('id="auth-side-cloud-badge"');
    expect(HTML).toContain('id="auth-side-local-time"');
    expect(HTML).toContain('id="auth-side-cloud-time"');
    expect(HTML).toContain('id="auth-side-local-sections"');
    expect(HTML).toContain('id="auth-side-cloud-sections"');
    expect(HTML).toContain('id="auth-conflict-local"');
    expect(HTML).toContain('id="auth-conflict-cloud"');
  });

  it('hides the schedule text under a collapsed block after the event lists and before the warnings', () => {
    const panel = between('id="panel-schedule"', 'id="panel-todo"');

    expectCollapsedEditor(panel, 'schedule-editor', 'input', 'Изменить расписание');
    expect(panel).toContain('class="list-input schedule-input"');
    // Поле — под списком будущих событий и блоком прошедших; предупреждение и проблемы — вне блока.
    const order = ['id="events"', 'id="events-empty"', 'id="events-past"', 'schedule-editor-toggle', 'id="storage-warning"', 'id="issues"'];
    const positions = order.map((marker) => panel.indexOf(marker));
    expect(positions.every((position) => position > -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('hides the shopping text under a collapsed block after the product list and before the warnings', () => {
    const panel = between('id="panel-shopping"', '<dialog id="auth-dialog"');

    expectCollapsedEditor(panel, 'shopping-editor', 'shopping-input', 'Изменить список');
    expect(panel).toContain('class="list-input purchases-input"');
    const order = ['id="shopping-copy"', 'id="shopping-list"', 'id="shopping-empty"', 'shopping-editor-toggle', 'id="shopping-storage-warning"', 'id="shopping-issues"'];
    const positions = order.map((marker) => panel.indexOf(marker));
    expect(positions.every((position) => position > -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});
