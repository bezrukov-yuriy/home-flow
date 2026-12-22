/** Строка текста, которая не превратилась в запись списка: у неё есть номер, исходный текст и сообщение. */
export interface IssueLine {
  /** Номер строки в исходном тексте, начиная с 1. */
  readonly line: number;
  /** Текст строки без изменений. */
  readonly text: string;
  /** Готовое сообщение для показа пользователю. */
  readonly message: string;
}

/**
 * Рисует блок проблемных строк: заголовок с их числом и список «Строка N: «текст» — сообщение».
 * Без проблем блок очищается и скрывается.
 */
export function renderIssueList(container: HTMLElement, issues: readonly IssueLine[]): void {
  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }

  if (issues.length === 0) {
    container.hidden = true;
    return;
  }

  const doc = container.ownerDocument;
  container.hidden = false;

  const title = doc.createElement('p');
  title.className = 'issues-title';
  if (issues.length === 1) {
    title.textContent = 'Не распознана 1 строка';
  }
  else {
    title.textContent = `Не распознано строк: ${issues.length}`;
  }
  container.append(title);

  const ul = doc.createElement('ul');
  ul.className = 'issues-list';

  for (const issue of issues) {
    const li = doc.createElement('li');
    li.appendChild(doc.createTextNode(`Строка ${issue.line}: `));
    const span = doc.createElement('span');
    span.className = 'issue-code';
    span.textContent = `«${issue.text}»`;
    li.append(span);
    li.appendChild(doc.createTextNode(` — ${issue.message}`));
    ul.append(li);
  }

  container.append(ul);
}
