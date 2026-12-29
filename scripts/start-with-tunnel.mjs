#!/usr/bin/env node
/**
 * `npm start` (после сборки): запускает локальный сервер (server/index.ts) и туннель tuna
 * (команда `tunnel` из package.json) вместе — страница и API доступны из интернета по адресу
 * туннеля (https://amber-squid-0478.a.tuna.free → http://127.0.0.1:4173). Повторный `npm start`
 * сначала останавливает прежние сервер и туннель (`npm run stop`, scripts/stop.mjs).
 *
 * Ctrl+C и SIGTERM останавливают оба. Туннель, который не запустился (нет tuna на Windows,
 * поддомен занят), не мешает приложению: оно остаётся доступным локально, в журнал идёт
 * предупреждение. Остановка сервера (в том числе из-за занятого порта) останавливает и туннель.
 *
 * tuna — Windows-процесс, запущенный через PowerShell из WSL: завершение его Linux-обёртки
 * его не останавливает, поэтому процесс tuna, появившийся после запуска туннеля, останавливается
 * явно по идентификатору (другие туннели tuna, работавшие до запуска, не трогаются).
 * Вывод обоих процессов пишется в журнал с префиксами «[сервер]» и «[туннель]».
 */
import { execFile } from 'node:child_process';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ROOT = join(import.meta.dirname, '..');
const PORT = process.env.PORT ?? '4173';
const TUNNEL_COMMAND = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts.tunnel;

/** Срок мягкого завершения сервера: не успел — процесс останавливается принудительно. */
const FORCE_AFTER_MS = 8_000;

/** PowerShell в Windows: им запускается tuna, им же перечисляются и останавливаются её процессы. */
const POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
/** Сколько ждать туннель, чтобы узнать номер его процесса. */
const TUNNEL_START_MS = 8_000;
/** Предел на каждую команду PowerShell. */
const POWERSHELL_TIMEOUT_MS = 15_000;

/** Идентификаторы процессов tuna в Windows; пусто, если PowerShell недоступен или tuna не запущена. */
async function listTuna() {
  if (!existsSync(POWERSHELL)) {
    return [];
  }
  try {
    const { stdout } = await execFileAsync(
      POWERSHELL,
      ['-NoProfile', '-Command', '(Get-Process tuna -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) -join ","'],
      { timeout: POWERSHELL_TIMEOUT_MS },
    );
    return stdout
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isInteger(value) && value > 0);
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

/** Пишет вывод дочернего процесса в журнал с префиксом — построчно, чтобы строки не смешивались. */
function logWithPrefix(stream, target, prefix) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf('\n'); end !== -1; end = buffer.indexOf('\n')) {
      target.write(`${prefix} ${buffer.slice(0, end)}\n`);
      buffer = buffer.slice(end + 1);
    }
  });
  stream.on('end', () => {
    if (buffer !== '') {
      target.write(`${prefix} ${buffer}\n`);
    }
  });
}

let stopping = false;
let tunaBefore = [];
/** Процессы tuna, появившиеся после запуска туннеля, — их и останавливаем. */
let tunaOwned = [];

function running(child) {
  return child.exitCode === null && child.signalCode === null;
}

/** Останавливает обёртку туннеля и сам процесс tuna, если он уже найден. */
async function stopTunnel() {
  if (running(tunnel)) {
    tunnel.kill('SIGINT');
  }
  let pids = tunaOwned;
  if (pids.length === 0) {
    // Туннель не успел появиться в снимке: берём всё, что появилось после запуска.
    pids = (await listTuna()).filter((pid) => !tunaBefore.includes(pid));
  }
  await stopTuna(pids);
}

// Снимок процессов tuna берётся ДО запуска туннеля: появившиеся после запуска — наши, их и останавливаем.
// (Опрос PowerShell занимает секунду-две: снимок после запуска мог бы принять наш туннель за чужой.)
tunaBefore = [...(await listTuna())];

const server = spawn(process.execPath, [join(ROOT, 'server', 'index.ts')], {
  cwd: ROOT,
  stdio: ['ignore', 'pipe', 'pipe'],
});
const tunnel = spawn('/bin/sh', ['-c', TUNNEL_COMMAND], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
logWithPrefix(server.stdout, process.stdout, '[сервер]');
logWithPrefix(server.stderr, process.stderr, '[сервер]');
logWithPrefix(tunnel.stdout, process.stdout, '[туннель]');
logWithPrefix(tunnel.stderr, process.stderr, '[туннель]');
process.stdout.write(`Запуск сервера и туннеля: ${TUNNEL_COMMAND}\n`);

if (running(tunnel)) {
  // Туннель стартует не сразу: снимок его процессов делаем через несколько секунд после запуска.
  const snapshot = setTimeout(async () => {
    const current = await listTuna();
    tunaOwned = current.filter((pid) => !tunaBefore.includes(pid));
  }, TUNNEL_START_MS);
  snapshot.unref();
}

server.on('exit', (code) => {
  if (stopping) {
    return;
  }
  stopping = true;
  void stopTunnel().then(() => {
    process.exitCode = code ?? 1;
  });
});

tunnel.on('exit', (code, signal) => {
  if (stopping) {
    return;
  }
  process.stderr.write(
    `[туннель] остановлен (${signal ?? `код ${code}`}) — приложение доступно только локально: http://127.0.0.1:${PORT}/\n`,
  );
});

async function shutdown(signal) {
  if (stopping) {
    return;
  }
  stopping = true;
  process.exitCode = signal === 'SIGINT' ? 130 : 0;
  // Туннель — сразу; сервер завершается мягко (закрывает соединения и базу).
  await stopTunnel();
  if (running(server)) {
    server.kill('SIGTERM');
    const force = setTimeout(() => {
      server.kill('SIGKILL');
    }, FORCE_AFTER_MS);
    force.unref();
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
