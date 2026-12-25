import {
  createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify<string, Buffer, number, Buffer>(scrypt);
const rawKey = process.env.ENCRYPTION_KEY ?? '';
// Hosts such as Render generate keys as base64.
const key = Buffer.from(rawKey, rawKey.length === 64 ? 'hex' : 'base64');
if (key.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes, as 64 hex characters or base64. See .env.example.');

export const randomId = (bytes = 16) => randomBytes(bytes).toString('base64url');
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function encrypt(text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function decrypt(encoded: string) {
  const data = Buffer.from(encoded, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

const fingerprintKey = createHmac('sha256', key).update('address-fingerprint').digest();

/** Recognises an address its owner used before, without being able to turn it back into the address. */
export const fingerprint = (userId: string, address: string) => createHmac('sha256', fingerprintKey)
  .update(`${userId}:${address.startsWith('0x') ? address.toLowerCase() : address}`).digest('hex');

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scryptAsync(password, salt, 64)).toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [salt = '', hash = ''] = stored.split(':');
  return timingSafeEqual(await scryptAsync(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}
