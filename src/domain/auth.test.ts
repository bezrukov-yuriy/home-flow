import { describe, expect, it } from 'vitest';
import { AUTH_MESSAGES, authErrorMessage, emailIssue, MIN_PASSWORD_LENGTH, passwordIssue, signInIssue } from './auth';
import { NOT_API_RESPONSE_MESSAGE, NO_NETWORK_MESSAGE } from './serviceError';
import type { ServiceError } from './types';

/** Ошибка сервиса без сети. */
function failure(code: string | null, message: string | null): ServiceError {
  return { code, message, network: false };
}

describe('MIN_PASSWORD_LENGTH', () => {
  it('is the same minimum the local server enforces', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(6);
  });
});

describe('passwordIssue', () => {
  it('a shorter password is a problem, with the message naming the minimum', () => {
    expect(passwordIssue('')).toBe(AUTH_MESSAGES.passwordTooShort);
    expect(passwordIssue('12345')).toBe(AUTH_MESSAGES.passwordTooShort);
    expect(AUTH_MESSAGES.passwordTooShort).toBe('Пароль должен содержать минимум 6 символов');
  });

  it('a password of the minimum length or longer is fine; spaces count', () => {
    expect(passwordIssue('123456')).toBeNull();
    expect(passwordIssue('длинный пароль')).toBeNull();
    expect(passwordIssue('      ')).toBeNull();
  });
});

describe('emailIssue', () => {
  it('an empty or whitespace-only address asks to enter one', () => {
    expect(emailIssue('')).toBe(AUTH_MESSAGES.emailRequired);
    expect(emailIssue('   ')).toBe(AUTH_MESSAGES.emailRequired);
    expect(AUTH_MESSAGES.emailRequired).toBe('Введите email');
  });

  it('an address without an at sign, a domain or a dot is not accepted', () => {
    expect(emailIssue('user')).toBe(AUTH_MESSAGES.invalidEmail);
    expect(emailIssue('user@')).toBe(AUTH_MESSAGES.invalidEmail);
    expect(emailIssue('user@example')).toBe(AUTH_MESSAGES.invalidEmail);
    expect(emailIssue('user example@test.io')).toBe(AUTH_MESSAGES.invalidEmail);
  });

  it('a usual address is fine, spaces around it are ignored', () => {
    expect(emailIssue('user@example.test')).toBeNull();
    expect(emailIssue('  user.name+tag@sub.example.io  ')).toBeNull();
  });
});

describe('signInIssue', () => {
  it('the email is checked first, then the empty password', () => {
    expect(signInIssue('', '')).toBe(AUTH_MESSAGES.emailRequired);
    expect(signInIssue('user@example.test', '')).toBe(AUTH_MESSAGES.passwordRequired);
  });

  it('a short password is not rejected at sign-in: the server decides', () => {
    expect(signInIssue('user@example.test', '123')).toBeNull();
  });
});

describe('authErrorMessage', () => {
  it('no network → the common no-network text, whatever the code and message say', () => {
    expect(authErrorMessage({ code: 'invalid_credentials', message: 'Invalid login credentials', network: true })).toBe(NO_NETWORK_MESSAGE);
  });

  it('known error codes are translated', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['invalid_credentials', AUTH_MESSAGES.invalidCredentials],
      ['user_already_exists', AUTH_MESSAGES.userExists],
      ['weak_password', AUTH_MESSAGES.passwordTooShort],
      ['email_not_confirmed', AUTH_MESSAGES.emailNotConfirmed],
      ['email_address_invalid', AUTH_MESSAGES.invalidEmail],
      ['over_request_rate_limit', AUTH_MESSAGES.rateLimited],
      ['over_email_send_rate_limit', AUTH_MESSAGES.rateLimited],
    ];

    for (const [code, message] of cases) {
      expect(authErrorMessage(failure(code, null)), code).toBe(message);
    }
  });

  it('the code wins over the text', () => {
    expect(authErrorMessage(failure('user_already_exists', 'Invalid login credentials'))).toBe(AUTH_MESSAGES.userExists);
  });

  it('a server that returns only text is recognised by the text', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['Invalid login credentials', AUTH_MESSAGES.invalidCredentials],
      ['User already registered', AUTH_MESSAGES.userExists],
      ['Password should be at least 6 characters', AUTH_MESSAGES.passwordTooShort],
      ['Email not confirmed', AUTH_MESSAGES.emailNotConfirmed],
      ['Unable to validate email address: invalid format', AUTH_MESSAGES.invalidEmail],
      ['For security purposes, you can only request this once every 60 seconds', AUTH_MESSAGES.rateLimited],
    ];

    for (const [text, message] of cases) {
      expect(authErrorMessage(failure(null, text)), text).toBe(message);
    }
  });

  it('the texts of a server that answers without a code are translated too', () => {
    const cases: readonly (readonly [string | null, string, string])[] = [
      [null, 'For security purposes, you can only request this after 43 seconds.', AUTH_MESSAGES.rateLimited],
      [null, 'email rate limit exceeded', AUTH_MESSAGES.rateLimited],
    ];

    for (const [code, text, message] of cases) {
      expect(authErrorMessage(failure(code, text)), text).toBe(message);
    }
  });

  it('the translations are the Russian texts of the specification', () => {
    expect(AUTH_MESSAGES.invalidCredentials).toBe('Неверный email или пароль');
    expect(AUTH_MESSAGES.userExists).toBe('Пользователь с таким email уже зарегистрирован');
    expect(AUTH_MESSAGES.invalidEmail).toBe('Проверьте адрес email');
  });

  it('an unknown error gets the fallback message; no code and no text too', () => {
    expect(authErrorMessage(failure('something_new', 'Never seen before'))).toBe(AUTH_MESSAGES.unknown);
    expect(authErrorMessage(failure(null, null))).toBe(AUTH_MESSAGES.unknown);
  });

  it('not_api_response code → the tunnel confirmation message', () => {
    expect(authErrorMessage(failure('not_api_response', null))).toBe(NOT_API_RESPONSE_MESSAGE);
  });
});
