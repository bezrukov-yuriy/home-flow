import { describe, expect, it } from 'vitest';
import { NOT_API_RESPONSE_MESSAGE, isServerUnavailable } from './serviceError';
import { NOT_API_RESPONSE_CODE } from './types';
import type { ServiceError } from './types';

function makeError(overrides: Partial<ServiceError> = {}): ServiceError {
  return { code: null, message: null, network: false, ...overrides };
}

describe('isServerUnavailable', () => {
  it('true when the error is a network failure', () => {
    expect(isServerUnavailable(makeError({ network: true }))).toBe(true);
  });

  it('true when the status is 500', () => {
    expect(isServerUnavailable(makeError({ status: 500 }))).toBe(true);
  });

  it('true when the status is 502', () => {
    expect(isServerUnavailable(makeError({ status: 502 }))).toBe(true);
  });

  it('false when the status is 400', () => {
    expect(isServerUnavailable(makeError({ status: 400 }))).toBe(false);
  });

  it('false when the status is 403', () => {
    expect(isServerUnavailable(makeError({ status: 403 }))).toBe(false);
  });

  it('false when there is no status and no network', () => {
    expect(isServerUnavailable(makeError())).toBe(false);
  });

  it('true when both network and status are set', () => {
    expect(isServerUnavailable(makeError({ network: true, status: 500 }))).toBe(true);
  });

  it('true when the code is not_api_response (tunnel confirmation page)', () => {
    expect(isServerUnavailable(makeError({ code: NOT_API_RESPONSE_CODE, status: 200 }))).toBe(true);
  });
});

describe('NOT_API_RESPONSE_CODE', () => {
  it('is the expected constant value', () => {
    expect(NOT_API_RESPONSE_CODE).toBe('not_api_response');
  });
});

describe('NOT_API_RESPONSE_MESSAGE', () => {
  it('is the tunnel confirmation text', () => {
    expect(NOT_API_RESPONSE_MESSAGE).toBe(
      'Сервер ответил страницей вместо данных: туннель требует подтверждения перехода. Откройте адрес туннеля, нажмите «Посетить» и обновите страницу.',
    );
  });
});
