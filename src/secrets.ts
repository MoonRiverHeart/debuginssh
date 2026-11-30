/**
 * Optional saved passwords for quick reconnects.
 *
 * The original keeps per-profile secrets in `profile-secrets.json` (see the
 * native strings `profile-secrets.json` and `hasLockPassword`). A web page has
 * no OS keychain, so this uses WebCrypto AES-GCM with a random per-install key
 * kept in the same browser storage. That keeps the password from sitting in
 * plain text, but it is not a hardware vault: anyone who can run code on this
 * browser profile can decrypt it. The interface says so, saving is opt-in, and
 * one click removes every saved password.
 */

const KEY_STORAGE = 'debuginssh.vault-key.v1'
const PASS_STORAGE = 'debuginssh.saved-passwords.v1'

interface SealedPassword {
  iv: string
  data: string
  updatedAt: number
}

type Vault = Record<string, SealedPassword>

function readVault(): Vault {
  try {
    const raw = localStorage.getItem(PASS_STORAGE)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as Vault
  } catch {
    return {}
  }
}

function writeVault(vault: Vault) {
  try {
    if (Object.keys(vault).length === 0) localStorage.removeItem(PASS_STORAGE)
    else localStorage.setItem(PASS_STORAGE, JSON.stringify(vault))
  } catch {
    /* storage can be unavailable (private mode, full quota) */
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function vaultKey(create: boolean): Promise<CryptoKey | null> {
  if (!globalThis.crypto?.subtle) return null
  let raw = ''
  try {
    raw = localStorage.getItem(KEY_STORAGE) || ''
  } catch {
    raw = ''
  }
  if (!raw) {
    if (!create) return null
    raw = bytesToBase64(crypto.getRandomValues(new Uint8Array(32)))
    try {
      localStorage.setItem(KEY_STORAGE, raw)
    } catch {
      return null
    }
  }
  try {
    return await crypto.subtle.importKey('raw', base64ToBytes(raw), 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ])
  } catch {
    return null
  }
}

/** Ids that currently have a saved password (no decryption needed). */
export function savedPasswordIds(): string[] {
  return Object.keys(readVault())
}

export function hasSavedPassword(connectionId: string): boolean {
  return Boolean(readVault()[connectionId])
}

export function savedPasswordCount(): number {
  return savedPasswordIds().length
}

export async function savePassword(connectionId: string, password: string): Promise<boolean> {
  if (!connectionId || !password) return false
  const key = await vaultKey(true)
  if (!key) return false
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const data = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(password),
    )
    const vault = readVault()
    vault[connectionId] = {
      iv: bytesToBase64(iv),
      data: bytesToBase64(new Uint8Array(data)),
      updatedAt: Date.now(),
    }
    writeVault(vault)
    return true
  } catch {
    return false
  }
}

export async function getSavedPassword(connectionId: string): Promise<string | null> {
  const sealed = readVault()[connectionId]
  if (!sealed) return null
  const key = await vaultKey(false)
  if (!key) return null
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(sealed.iv) },
      key,
      base64ToBytes(sealed.data),
    )
    return new TextDecoder().decode(plain)
  } catch {
    // The key changed or the record is damaged: forget it so the dialog can ask.
    forgetPassword(connectionId)
    return null
  }
}

export function forgetPassword(connectionId: string): void {
  const vault = readVault()
  if (!(connectionId in vault)) return
  delete vault[connectionId]
  writeVault(vault)
}

export function clearSavedPasswords(): void {
  try {
    localStorage.removeItem(PASS_STORAGE)
    localStorage.removeItem(KEY_STORAGE)
  } catch {
    /* storage can be unavailable */
  }
}
