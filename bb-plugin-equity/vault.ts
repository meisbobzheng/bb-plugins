import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const KEYCHAIN_SERVICE = "bb-plugin-equity";
const KEYCHAIN_ACCOUNT = "data-key";
const NOT_FOUND = 44;

export interface Sealed {
  v: 1;
  iv: string;
  tag: string;
  data: string;
}

export interface KeySource {
  key(): Promise<Buffer>;
}

export class VaultError extends Error {}

export function seal(key: Buffer, value: unknown): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { v: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

export function open<T>(key: Buffer, sealed: Sealed): T {
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"));
    decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
    const text = Buffer.concat([decipher.update(Buffer.from(sealed.data, "base64")), decipher.final()]).toString("utf8");
    return JSON.parse(text) as T;
  } catch {
    throw new VaultError(`Your equity data could not be decrypted. The key in the macOS Keychain (service "${KEYCHAIN_SERVICE}") is missing or different from the one that encrypted it.`);
  }
}

export const isSealed = (value: unknown): value is Sealed =>
  typeof value === "object" && value !== null && (value as Sealed).v === 1 && typeof (value as Sealed).iv === "string" && typeof (value as Sealed).data === "string";

function security(args: readonly string[], stdin?: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/security", args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(stdin ?? "");
  });
}

export function keychainKey(): KeySource {
  let cached: Promise<Buffer> | null = null;
  const load = async () => {
    const found = await security(["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"]);
    if (found.code === 0) {
      const key = Buffer.from(found.stdout.trim(), "hex");
      if (key.length === 32) return key;
      throw new VaultError(`The Keychain item "${KEYCHAIN_SERVICE}" does not hold a 256-bit key.`);
    }
    if (found.code !== NOT_FOUND) throw new VaultError(`Could not read the Keychain: ${found.stderr.trim() || `security exited with ${found.code}`}`);
    const key = randomBytes(32);
    const added = await security(["-i"], `add-generic-password -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -l "bb Equity data key" -w ${key.toString("hex")}\n`);
    if (added.code !== 0) throw new VaultError(`Could not save a key to the Keychain: ${added.stderr.trim() || `security exited with ${added.code}`}`);
    return key;
  };
  return {
    key() {
      cached ??= load().catch((error: unknown) => {
        cached = null;
        throw error;
      });
      return cached;
    },
  };
}

export const staticKey = (key: Buffer): KeySource => ({ key: async () => key });
