// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readServerConfig } from './config.ts';
import type { ServerConfig } from './config.ts';

const DAY_MS = 86_400_000;

describe('readServerConfig', () => {
  it('defaults: local server on 4173, data and build next to the project', () => {
    const config: ServerConfig = readServerConfig({}, []);

    expect(config.port).toBe(4173);
    expect(config.host).toBe('127.0.0.1');
    expect(config.distDir.endsWith('/dist')).toBe(true);
    expect(config.dataDir.endsWith('/data')).toBe(true);
    expect(config.databasePath.endsWith('/data/home-flow.db')).toBe(true);
    expect(config.outboxDir.endsWith('/data/outbox')).toBe(true);
    expect(config.sessionTtlMs).toBe(30 * DAY_MS);
    expect(config.recoveryTtlMs).toBe(DAY_MS / 24);
    expect(config.rateLimit).toEqual({ max: 10, windowMs: 60_000 });
  });

  it('--host binds all interfaces; HOST and PORT come from the environment', () => {
    expect(readServerConfig({}, ['--host']).host).toBe('0.0.0.0');
    expect(readServerConfig({ HOST: '192.168.1.5' }, []).host).toBe('192.168.1.5');
    expect(readServerConfig({ PORT: '5173' }, []).port).toBe(5173);
    // Явный флаг запуска важнее переменной окружения.
    expect(readServerConfig({ HOST: '192.168.1.5' }, ['--host']).host).toBe('0.0.0.0');
  });

  it('DATA_DIR: an absolute path is kept, a relative one is resolved from the project root', () => {
    expect(readServerConfig({ DATA_DIR: '/tmp/home-flow-data' }, []).dataDir).toBe('/tmp/home-flow-data');
    expect(readServerConfig({ DATA_DIR: 'tmp-data' }, []).dataDir.endsWith('/tmp-data')).toBe(true);
  });

  it('a wrong PORT is an error with an explanation', () => {
    expect(() => readServerConfig({ PORT: 'abc' }, [])).toThrow(/PORT/);
    expect(() => readServerConfig({ PORT: '0' }, [])).toThrow(/PORT/);
    expect(() => readServerConfig({ PORT: '70000' }, [])).toThrow(/PORT/);
    expect(readServerConfig({ PORT: '' }, []).port).toBe(4173);
  });

});
