import { mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

/**
 * Account email (Commerce 2.2 E01C). Messages are plain text and are built by the caller from
 * fixed templates. Transports:
 *
 * - outbox:   the local mail catcher. Each message becomes an RFC 5322 .eml file in
 *             MAIL_OUTBOX_DIR (git-ignored), which any mail client can open. Refused in production.
 * - disabled: nothing is sent. Registration still works; verification and recovery emails are
 *             skipped and the server logs only that delivery is off.
 * - memory:   tests only (createMemoryMailer): messages are kept in an array.
 *
 * Message bodies carry single-use links, so they are never logged. Live delivery needs an
 * approved sender and a provider transport; until then the outbox is the only way to read mail.
 *
 * @typedef {{ to: string, subject: string, text: string, id?: string, date?: Date }} MailMessage
 *   `id` marks a message that may be sent again after a crash; the copy carries the same id.
 * @typedef {{ transport: string, enabled: boolean, send: (message: MailMessage) => Promise<void> }} Mailer
 */

const HEADER_UNSAFE = /[\r\n]/;

/** @param {MailMessage} message @param {string} from */
function toEml(message, from) {
  for (const value of [message.to, message.subject, from]) {
    if (HEADER_UNSAFE.test(value)) throw new Error('Mail header contains a line break');
  }
  const subject = `=?UTF-8?B?${Buffer.from(message.subject, 'utf8').toString('base64')}?=`;
  return [
    `From: ${from}`,
    `To: ${message.to}`,
    `Subject: ${subject}`,
    `Date: ${(message.date ?? new Date()).toUTCString()}`,
    ...(message.id ? [`Message-ID: <${message.id}@nexops.local>`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    message.text.replace(/\r?\n/g, '\r\n'),
    '',
  ].join('\r\n');
}

/**
 * @param {import('../../config/env.js').MailConfig} mail
 * @param {import('pino').Logger} [logger]
 * @returns {Mailer}
 */
export function createMailer(mail, logger) {
  if (mail.transport === 'outbox') {
    return {
      transport: 'outbox',
      enabled: true,
      async send(message) {
        await mkdir(mail.outboxDir, { recursive: true });
        const at = (message.date ?? new Date()).toISOString().replace(/[:.]/g, '-');
        const name = `${at}-${message.id ?? randomBytes(4).toString('hex')}.eml`;
        try {
          await writeFile(join(mail.outboxDir, name), toEml(message, mail.from), { flag: 'wx' });
        } catch (error) {
          // The same message was already delivered before a crash.
          if (!(message.id && error?.code === 'EEXIST')) throw error;
        }
      },
    };
  }
  return {
    transport: 'disabled',
    enabled: false,
    async send() {
      logger?.info('account email skipped: MAIL_TRANSPORT is disabled');
    },
  };
}

/** A mailer that keeps messages in memory. Tests only. */
export function createMemoryMailer() {
  /** @type {MailMessage[]} */
  const messages = [];
  return {
    transport: 'memory',
    enabled: true,
    messages,
    async send(message) {
      for (const value of [message.to, message.subject]) {
        if (HEADER_UNSAFE.test(value)) throw new Error('Mail header contains a line break');
      }
      messages.push({ ...message });
    },
  };
}
