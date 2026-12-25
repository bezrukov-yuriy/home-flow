import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBrowserRecoveryLink, consumeRecoveryLink, readRecoveryParameters } from './recoveryLink';

const PARAMETERS = { token: 'token-1', userId: 'user-alice', email: 'alice@example.test' };
const FRAGMENT = '#recovery=token-1&uid=user-alice&email=alice%40example.test';

describe('readRecoveryParameters', () => {
  it('reads the token, the user id and the email from the fragment', () => {
    expect(readRecoveryParameters(FRAGMENT)).toEqual(PARAMETERS);
    expect(readRecoveryParameters(FRAGMENT.slice(1))).toEqual(PARAMETERS);
  });

  it('the order of the parameters does not matter; extra ones are ignored', () => {
    expect(readRecoveryParameters('#email=alice%40example.test&x=1&uid=user-alice&recovery=token-1')).toEqual(PARAMETERS);
  });

  it('null when a parameter is missing or empty, and for an empty fragment', () => {
    expect(readRecoveryParameters('')).toBeNull();
    expect(readRecoveryParameters('#')).toBeNull();
    expect(readRecoveryParameters('#recovery=token-1&uid=user-alice')).toBeNull();
    expect(readRecoveryParameters('#recovery=token-1&email=alice%40example.test')).toBeNull();
    expect(readRecoveryParameters('#uid=user-alice&email=alice%40example.test')).toBeNull();
    expect(readRecoveryParameters('#recovery=&uid=user-alice&email=alice%40example.test')).toBeNull();
    expect(readRecoveryParameters('#top')).toBeNull();
  });
});

describe('consumeRecoveryLink', () => {
  /** Окно с адресом и историей: replaceState записывается в массив вызовов. */
  function createHost(hash: string) {
    const replaceState = vi.fn();
    const host = {
      location: { hash, pathname: '/plan.html', search: '?tab=todo' },
      history: { state: { tab: 'todo' }, replaceState },
    };
    return { host, replaceState };
  }

  it('returns the parameters and removes the fragment, keeping the path, the query and the history state', () => {
    const { host, replaceState } = createHost(FRAGMENT);

    expect(consumeRecoveryLink(host)).toEqual(PARAMETERS);
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith({ tab: 'todo' }, '', '/plan.html?tab=todo');
  });

  it('without the parameters the address is not touched', () => {
    for (const hash of ['', '#', '#top']) {
      const { host, replaceState } = createHost(hash);

      expect(consumeRecoveryLink(host)).toBeNull();
      expect(replaceState).not.toHaveBeenCalled();
    }
  });

  it('a fragment with only part of the parameters stays in the address', () => {
    const { host, replaceState } = createHost('#recovery=token-1');

    expect(consumeRecoveryLink(host)).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe('createBrowserRecoveryLink', () => {
  beforeEach(() => {
    window.location.href = `http://localhost:4173/plan.html?tab=todo${FRAGMENT}`;
  });

  afterEach(() => {
    window.location.href = 'http://localhost:3000/';
  });

  it('takes the parameters from the window address once and clears the fragment', () => {
    const link = createBrowserRecoveryLink();

    expect(link.take()).toEqual(PARAMETERS);
    expect(window.location.href).toBe('http://localhost:4173/plan.html?tab=todo');
    expect(link.take()).toBeNull();
    expect(window.location.href).toBe('http://localhost:4173/plan.html?tab=todo');
  });
});
