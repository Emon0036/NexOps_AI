import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppError } from '../../shared/errors.js';

const KEY_BYTES = 32;

export function decodeEncryptionKey(value) {
  const key = Buffer.from(value ?? '', 'base64');
  if (key.length !== KEY_BYTES || key.toString('base64') !== value) {
    throw new AppError(503, 'MESSENGER_NOT_CONFIGURED', 'Messenger encryption is not configured.');
  }
  return key;
}

/**
 * AES-256-GCM with a random 96-bit nonce. `context`, when given, is bound as additional
 * authenticated data, so a ciphertext copied to another record fails to decrypt.
 */
export function encryptPageToken(token, encodedKey, context) {
  const key = decodeEncryptionKey(encodedKey);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  if (context) cipher.setAAD(Buffer.from(context, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return { ciphertext, nonce, authTag: cipher.getAuthTag() };
}

export function decryptPageToken({ ciphertext, nonce, authTag }, encodedKey, context) {
  const key = decodeEncryptionKey(encodedKey);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    if (context) decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new AppError(
      503,
      'CHANNEL_CREDENTIAL_INVALID',
      'The saved Messenger connection is invalid.',
    );
  }
}
