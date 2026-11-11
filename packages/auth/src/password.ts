import { hash, verify, Algorithm } from '@node-rs/argon2';

/**
 * Argon2id parameters following OWASP recommendations (2024).
 * These values target ~500ms on modern hardware.
 */
const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,     // 19 MiB
  timeCost: 2,
  outputLen: 32,
  parallelism: 1,
};

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(
  hashedPassword: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(hashedPassword, password);
  } catch {
    return false;
  }
}

/**
 * Check if password meets strength requirements.
 * Zod validation in @partspeddle/validators enforces this at API boundary.
 */
export function assessPasswordStrength(password: string): {
  score: number;
  feedback: string[];
} {
  const feedback: string[] = [];
  let score = 0;

  if (password.length >= 12) score++;
  else feedback.push('Use at least 12 characters');

  if (/[A-Z]/.test(password)) score++;
  else feedback.push('Add an uppercase letter');

  if (/[a-z]/.test(password)) score++;
  else feedback.push('Add a lowercase letter');

  if (/[0-9]/.test(password)) score++;
  else feedback.push('Add a number');

  if (/[^A-Za-z0-9]/.test(password)) score++;
  else feedback.push('Add a special character');

  if (password.length >= 16) score++;

  return { score, feedback };
}
