/**
 * «Почта» сервера: почтового ящика нет, поэтому ссылка восстановления пароля пишется
 * файлом в data/outbox/ и печатается в консоль сервера. Письмо — JSON {email, link, createdAt};
 * имя файла — момент создания (время ISO без символов, недопустимых в имени) и номер по порядку:
 * письма одной миллисекунды не затирают друг друга, а имена идут в порядке создания.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Письмо со ссылкой восстановления: то, что ушло бы на почту. */
export interface RecoveryLetter {
  readonly email: string;
  readonly link: string;
  /** Момент создания — ISO-строка UTC. */
  readonly createdAt: string;
}

export interface Mailbox {
  /** Доставляет письмо: файл в outbox и строка в консоли. */
  deliverRecovery(letter: RecoveryLetter): void;
}

/** Счётчик писем процесса: письма одной миллисекунды получают разные, идущие по порядку имена. */
let sequence = 0;

/** Имя файла письма: время ISO с «:» и «.» заменёнными на «-» и номер по порядку. */
function fileName(createdAt: string): string {
  sequence += 1;
  return `${createdAt.replace(/[:.]/g, '-')}-${String(sequence).padStart(6, '0')}`;
}

/** Создаёт «почтовый ящик» — каталог outbox; log печатает ссылку (по умолчанию в консоль). */
export function createMailbox(
  outboxDir: string,
  log: (message: string) => void = (message) => console.log(message),
): Mailbox {
  return {
    deliverRecovery(letter) {
      mkdirSync(outboxDir, { recursive: true });
      writeFileSync(join(outboxDir, `${fileName(letter.createdAt)}.json`), `${JSON.stringify(letter, null, 2)}\n`, 'utf8');
      log(`Ссылка для восстановления пароля (${letter.email}): ${letter.link}`);
    },
  };
}
