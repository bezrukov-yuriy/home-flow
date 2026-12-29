/**
 * Авторизация: правило пароля и перевод ошибок сервиса авторизации на русский язык.
 * Чистая логика без DOM, хранилища и таймеров.
 */
import { NOT_API_RESPONSE_MESSAGE, NO_NETWORK_MESSAGE } from './serviceError';
import { NOT_API_RESPONSE_CODE } from './types';
import type { ServiceError } from './types';

/** Минимальная длина пароля — то же правило сервер применяет при регистрации и смене пароля. */
export const MIN_PASSWORD_LENGTH = 6;

/** Сообщения авторизации на русском языке. */
export const AUTH_MESSAGES = {
  /** Пароль короче MIN_PASSWORD_LENGTH — при вводе и в ответе сервера. */
  passwordTooShort: `Пароль должен содержать минимум ${MIN_PASSWORD_LENGTH} символов`,
  invalidCredentials: 'Неверный email или пароль',
  userExists: 'Пользователь с таким email уже зарегистрирован',
  emailNotConfirmed: 'Email не подтверждён: перейдите по ссылке из письма',
  invalidEmail: 'Проверьте адрес email',
  /** Поле email пустое. */
  emailRequired: 'Введите email',
  /** Поле пароля пустое при входе. */
  passwordRequired: 'Введите пароль',
  rateLimited: 'Слишком много попыток. Попробуйте позже',
  /** Ошибка, для которой нет своего сообщения. */
  unknown: 'Не получилось. Попробуйте ещё раз',
} as const;

/** Вид адреса email: текст, знак @, текст, точка, текст — без пробелов. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Проблема введённого адреса email; null — адрес годится.
 * Полная проверка — на сервере: здесь отсеивается только очевидная опечатка.
 */
export function emailIssue(email: string): string | null {
  const value = email.trim();
  if (value === '') {
    return AUTH_MESSAGES.emailRequired;
  }
  return EMAIL_PATTERN.test(value) ? null : AUTH_MESSAGES.invalidEmail;
}

/** Проблема полей формы входа: пустой email, пустой пароль; null — можно отправлять. */
export function signInIssue(email: string, password: string): string | null {
  return emailIssue(email) ?? (password === '' ? AUTH_MESSAGES.passwordRequired : null);
}

/**
 * Проблема пароля при регистрации и смене; null — пароль годится.
 * То же правило сервер применяет при регистрации и при смене пароля.
 */
export function passwordIssue(password: string): string | null {
  return password.length < MIN_PASSWORD_LENGTH ? AUTH_MESSAGES.passwordTooShort : null;
}

/** Код ошибки сервиса → сообщение. Код стабильнее текста, поэтому проверяется первым. */
const MESSAGE_BY_CODE: Readonly<Record<string, string>> = {
  invalid_credentials: AUTH_MESSAGES.invalidCredentials,
  user_already_exists: AUTH_MESSAGES.userExists,
  weak_password: AUTH_MESSAGES.passwordTooShort,
  email_not_confirmed: AUTH_MESSAGES.emailNotConfirmed,
  email_address_invalid: AUTH_MESSAGES.invalidEmail,
  over_request_rate_limit: AUTH_MESSAGES.rateLimited,
  // Код лимита отправки писем знакомого вида: оставлен, чтобы такой ответ переводился тем же текстом.
  over_email_send_rate_limit: AUTH_MESSAGES.rateLimited,
};

/** Часть текста ошибки → сообщение: для серверов, которые возвращают текст без кода. */
const MESSAGE_BY_TEXT: readonly (readonly [string, string])[] = [
  ['Invalid login credentials', AUTH_MESSAGES.invalidCredentials],
  ['User already registered', AUTH_MESSAGES.userExists],
  ['Password should be at least', AUTH_MESSAGES.passwordTooShort],
  ['Email not confirmed', AUTH_MESSAGES.emailNotConfirmed],
  ['Unable to validate email address', AUTH_MESSAGES.invalidEmail],
  ['For security purposes, you can only request this', AUTH_MESSAGES.rateLimited],
  ['email rate limit exceeded', AUTH_MESSAGES.rateLimited],
];

/** Переводит ошибку сервиса авторизации на русский язык: по коду, затем по тексту; нет сети — общим текстом. */
export function authErrorMessage(error: ServiceError): string {
  if (error.network) {
    return NO_NETWORK_MESSAGE;
  }
  if (error.code === NOT_API_RESPONSE_CODE) {
    return NOT_API_RESPONSE_MESSAGE;
  }
  if (error.code !== null) {
    const byCode = MESSAGE_BY_CODE[error.code];
    if (byCode !== undefined) {
      return byCode;
    }
  }
  if (error.message !== null) {
    for (const [fragment, message] of MESSAGE_BY_TEXT) {
      if (error.message.includes(fragment)) {
        return message;
      }
    }
  }
  return AUTH_MESSAGES.unknown;
}
