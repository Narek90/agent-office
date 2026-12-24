import { safeStorage } from 'electron';
import type { KeyVault } from '../core/connections/connections';

/** Windows encrypts the keys for the current user; on another computer or account they cannot be read. */
export const keyVault: KeyVault = {
  available: () => safeStorage.isAsyncEncryptionAvailable(),
  encrypt: async (key) => (await safeStorage.encryptStringAsync(key)).toString('base64'),
  decrypt: async (encrypted) => (await safeStorage.decryptStringAsync(Buffer.from(encrypted, 'base64'))).result,
};
