import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

/**
 * Derive a 32-byte AES-256 key from GMAIL_TOKEN_ENCRYPTION_KEY (preferred)
 * or fall back to hashing JWT_SECRET so encryption works reliably in any environment.
 */
function getEncryptionKey(): Buffer {
  const raw = (process.env.GMAIL_TOKEN_ENCRYPTION_KEY || '').trim();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    return crypto.createHash('sha256').update(raw).digest();
  }
  const fallbackSecret = process.env.JWT_SECRET || 'nexus-crm-default-dev-key-change-in-prod';
  return crypto.createHash('sha256').update(fallbackSecret).digest();
}

/**
 * Encrypt sensitive OAuth tokens using AES-256-GCM with random 12-byte IV.
 * Output format: ivHex:authTagHex:ciphertextHex
 */
export function encryptToken(plaintext: string): string {
  if (!plaintext) return '';
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt an AES-256-GCM encrypted token produced by encryptToken().
 */
export function decryptToken(payload: string): string {
  if (!payload) return '';
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted token format');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
