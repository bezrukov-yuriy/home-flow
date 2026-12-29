#!/usr/bin/env node
/**
 * `npm run stop`: останавливает локальный сервер (server/index.ts) и туннель tuna, запущенные
 * прежде, — из другого терминала или другой сессией, — и дожидается, когда они действительно
 * остановятся: порт свободен, tuna освободила поддомен. Поэтому `npm start` начинается
 * с этой команды: повторный запуск не упирается в «порт занят» и «поддомен занят».
 *
 * «Наши» процессы — те, чей рабочий каталог (или путь сценария) лежит в корне проекта:
 * сценарий запуска `scripts/start-with-tunnel.mjs` и сервер `server/index.ts`. Сервер
 * завершается мягко (SIGTERM — закрывает соединения и базу); не успел за отведённый срок —
 * принудительно (SIGKILL). Туннель tuna — Windows-процесс: его Linux-обёртка вскоре после
 * запуска завершается, а tuna продолжает работать, поэтому она останавливается явно
 * по идентификатору, и только с портом `TUNNEL_PORT` и поддоменом `TUNNEL_SUBDOMAIN`
 * из окружения (те же значения, что у команды `tunnel`); другие туннели не трогаются.
 *
 * `--dry-run` только перечисляет, что будет остановлено. Код выхода: 0 — всё остановлено
 * (или ничего не было запущено), 1 — что-то остановить не удалось или порт занят
 * посторонним процессом.
 */
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ROOT = realpathSync(join(import.meta.dirname, '..'));
const DRY_RUN = process.argv.includes('--dry-run');

/** Порт сервера: из окружения, иначе — как у `npm run serve` по умолчанию (server/config.ts). */
const PORT = process.env.PORT?.trim() || '4173';

const TUNNEL_COMMAND = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts.tunnel;

/** Значение по умолчанию переменной в команде `tunnel` — вид `${TUNNEL_PORT:-4173}`; нет — null. */
function tunnelDefault(name) {
  const match = new RegExp(`\\$\\{${name}:-([^}]+)\\}`).exec(TUNNEL_COMMAND);
  return match === null ? null : match[1];
}

const TUNNEL_PORT = process.env.TUNNEL_PORT?.trim() || tunnelDefault('TUNNEL_PORT');
const TUNNEL_SUBDOMAIN = process.env.TUNNEL_SUBDOMAIN?.trim() || tunnelDefault('TUNNEL_SUBDOMAIN');

/** Шаблон, которому не соответствует ни одна строка, — когда порт или поддомен неизвестен. */
const NEVER = /$^/;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Командная строка tuna с нашим портом: `tuna http 4173 …` (`41730` — уже другой порт). */
const TUNNEL_PORT_PATTERN =
  TUNNEL_PORT !== null && /^\d+$/.test(TUNNEL_PORT) ? new RegExp(`\\shttp ${TUNNEL_PORT}(?!\\d)`) : NEVER;
/** Поддомен задан через `=` и кончается вместе с аргументом: `amber-squid-0478-2` — другой поддомен. */
const TUNNEL_SUBDOMAIN_PATTERN =
  TUNNEL_SUBDOMAIN === null ? NEVER : new RegExp(`--subdomain=${escapeRegExp(TUNNEL_SUBDOMAIN)}(?=$|\\s|")`);

/** PowerShell в Windows: им перечисляются и останавливаются процессы tuna. */
const POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const POWERSHELL_TIMEOUT_MS = 15_000;
/** Каждому процессу tuna — строка «PID|командная строка». */
const LIST_TUNNEL_COMMAND =
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ' +
  "Get-CimInstance Win32_Process -Filter \"Name='tuna.exe'\" | " +
  "ForEach-Object { '{0}|{1}' -f $_.ProcessId, $_.CommandLine }";

/** Сколько ждать мягкого завершения — дольше, чем сценарий запуска ждёт сервера (8 с). */
const STOP_TIMEOUT_MS = 15_000;
/** Сколько ждать после принудительного завершения. */
const KILL_WAIT_MS = 3_000;
const POLL_MS = 200;
/** Срок попытки соединиться с портом. */
const PORT_PROBE_MS = 1_000;

/** Названия ролей для журнала — в порядке перечисления. */
const ROLE_LABELS = {
  launcher: 'сценарий запуска npm start',
  server: 'сервер',
  tuna: 'туннель tuna',
};

/** Имя исполняемого файла без каталога: `/usr/bin/node` → `node`. */
function baseName(value) {
  return value.slice(value.lastIndexOf('/') + 1);
}

/** Правда, если командная строка — наш туннель tuna (порт и поддомен из окружения). */
function isOurTuna(commandLine) {
  return TUNNEL_PORT_PATTERN.test(commandLine) && TUNNEL_SUBDOMAIN_PATTERN.test(commandLine);
}

/** Роль процесса — сценарий запуска или сервер; null — прочий процесс. */
function roleOf(argv) {
  // Обёртка `sh -c "… && node scripts/start-with-tunnel.mjs"` не считается: у неё первый аргумент — sh.
  if (baseName(argv[0] ?? '') !== 'node') {
    return null;
  }
  const args = argv.slice(1);
  if (args.some((value) => value.endsWith('scripts/start-with-tunnel.mjs'))) {
    return 'launcher';
  }
  return args.some((value) => value.endsWith('server/index.ts')) ? 'server' : null;
}

/** Все процессы системы: идентификатор и аргументы запуска (кроме этого процесса и его родителя). */
function readProcesses() {
  let entries;
  try {
    entries = readdirSync('/proc');
  } catch {
    return [];
  }
  const processes = [];
  for (const entry of entries) {
    const pid = Number(entry);
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid || pid === process.ppid) {
      continue;
    }
    try {
      const argv = readFileSync(`/proc/${pid}/cmdline`, 'utf8')
        .split('\0')
        .filter((value) => value !== '');
      if (argv.length > 0) {
        processes.push({ pid, argv });
      }
    } catch {
      // Процесс уже завершился или его данные недоступны.
    }
  }
  return processes;
}

/** Правда, если процесс принадлежит этому проекту: его рабочий каталог или сценарий — в корне проекта. */
function belongsToProject(pid, argv) {
  if (argv.some((value) => value === ROOT || value.startsWith(`${ROOT}/`))) {
    return true;
  }
  try {
    return readlinkSync(`/proc/${pid}/cwd`) === ROOT;
  } catch {
    return false;
  }
}

/** Процесс ещё работает (зомби не в счёт). */
function isAlive(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat[stat.lastIndexOf(')') + 2] !== 'Z';
  } catch {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Процессы, которые не завершились за срок. */
async function waitForExit(pids, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const alive = pids.filter(isAlive);
    if (alive.length === 0 || Date.now() >= deadline) {
      return alive;
    }
    await sleep(POLL_MS);
  }
}

function terminate(pids, signal) {
  for (const pid of pids) {
    try {
      process.kill(pid, signal);
    } catch {
      // Процесс уже завершился.
    }
  }
}

/** Процессы tuna в Windows: идентификатор и командная строка; пусто, если PowerShell недоступен. */
async function listTuna() {
  if (!existsSync(POWERSHELL)) {
    return [];
  }
  try {
    const { stdout } = await execFileAsync(POWERSHELL, ['-NoProfile', '-Command', LIST_TUNNEL_COMMAND], {
      timeout: POWERSHELL_TIMEOUT_MS,
    });
    return stdout
      .split(/\r?\n/)
      .map((line) => {
        const separator = line.indexOf('|');
        return { pid: Number(line.slice(0, separator)), commandLine: line.slice(separator + 1) };
      })
      .filter((tuna) => Number.isInteger(tuna.pid) && tuna.pid > 0);
  } catch {
    return [];
  }
}

/** Останавливает процессы tuna с заданными идентификаторами. */
async function stopTuna(pids) {
  if (pids.length === 0 || !existsSync(POWERSHELL)) {
    return;
  }
  try {
    await execFileAsync(
      POWERSHELL,
      ['-NoProfile', '-Command', `Stop-Process -Id ${pids.join(',')} -Force -ErrorAction SilentlyContinue`],
      { timeout: POWERSHELL_TIMEOUT_MS },
    );
  } catch {
    // Процесс уже завершён или недоступен — останавливать нечего.
  }
}

/** Правда, если на порту этому компьютеру кто-то отвечает (адрес — как у сервера: HOST, иначе 127.0.0.1). */
function portIsBusy(port) {
  const host = process.env.HOST?.trim();
  return new Promise((resolve) => {
    const socket = connect({ port, host: host === undefined || host === '' ? '127.0.0.1' : host });
    const finish = (busy) => {
      socket.destroy();
      resolve(busy);
    };
    socket.setTimeout(PORT_PROBE_MS, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

/** Перечисление процессов для журнала: «сервер (PID 85592), туннель tuna (PID 21464)». */
function describe(processes) {
  return Object.keys(ROLE_LABELS)
    .flatMap((role) => {
      const pids = processes.filter((item) => item.role === role).map((item) => item.pid);
      return pids.length === 0 ? [] : [`${ROLE_LABELS[role]} (PID ${pids.join(', ')})`];
    })
    .join(', ');
}

async function main() {
  const port = Number(PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    console.error(`Некорректный PORT «${PORT}»: ожидается число от 1 до 65535.`);
    return 1;
  }

  // Опрос PowerShell занимает секунду-две, поэтому он идёт параллельно с остановкой процессов.
  const tunaListing = listTuna();

  const processes = readProcesses()
    .filter((item) => belongsToProject(item.pid, item.argv))
    .map((item) => ({ pid: item.pid, role: roleOf(item.argv) }))
    .filter((item) => item.role !== null);
  const pids = processes.map((item) => item.pid);

  // Мягкое завершение — всем сразу: сервер закрывает соединения и базу, сценарий запуска
  // останавливает и свой туннель.
  if (!DRY_RUN) {
    terminate(pids, 'SIGTERM');
  }

  const tuna = await tunaListing;
  const ourTuna = tuna.filter((item) => isOurTuna(item.commandLine)).map((item) => ({ pid: item.pid, role: 'tuna' }));

  let alive = [];
  if (!DRY_RUN) {
    await stopTuna(ourTuna.map((item) => item.pid));
    alive = await waitForExit(pids, STOP_TIMEOUT_MS);
    if (alive.length > 0) {
      terminate(alive, 'SIGKILL');
      alive = await waitForExit(alive, KILL_WAIT_MS);
    }
  }

  const stopped = [...processes, ...ourTuna];
  if (stopped.length === 0) {
    console.log(`Нечего останавливать: сервер на порту ${port} и туннель tuna не запущены.`);
  }
  if (DRY_RUN) {
    if (stopped.length > 0) {
      console.log(`Будет остановлено: ${describe(stopped)}.`);
    }
  } else {
    const failed = processes.filter((item) => alive.includes(item.pid));
    const done = stopped.filter((item) => !alive.includes(item.pid));
    if (done.length > 0) {
      console.log(`Остановлено: ${describe(done)}.`);
    }
    if (failed.length > 0) {
      console.error(`Не удалось остановить: ${describe(failed)}.`);
    }
  }
  const otherTuna = tuna.length - ourTuna.length;
  if (otherTuna > 0) {
    console.log(
      `Другие туннели tuna (${otherTuna}) не тронуты: чтобы остановить один из них, укажите его порт и поддомен — ` +
        'TUNNEL_PORT=<порт> TUNNEL_SUBDOMAIN=<поддомен> npm run stop.',
    );
  }
  if (DRY_RUN) {
    return 0;
  }
  if (await portIsBusy(port)) {
    console.error(`Порт ${port} всё ещё занят: его держит посторонний процесс — новый сервер на нём не запустится.`);
    return 1;
  }
  return alive.length === 0 ? 0 : 1;
}

process.exitCode = await main();
