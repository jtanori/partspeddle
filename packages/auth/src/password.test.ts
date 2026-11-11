import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword, assessPasswordStrength } from './password';

describe('password hashing', () => {
  it('hashes and verifies a password', async () => {
    const password = 'SecurePass123!';
    const hash = await hashPassword(password);
    
    expect(hash).toBeTruthy();
    expect(hash).not.toBe(password);
    expect(await verifyPassword(hash, password)).toBe(true);
  });

  it('rejects incorrect password', async () => {
    const hash = await hashPassword('SecurePass123!');
    expect(await verifyPassword(hash, 'WrongPassword')).toBe(false);
  });

  it('produces different hashes for same password (salt)', async () => {
    const hash1 = await hashPassword('SamePassword123!');
    const hash2 = await hashPassword('SamePassword123!');
    expect(hash1).not.toBe(hash2);
  });
});

describe('password strength', () => {
  it('scores strong passwords highly', () => {
    const { score } = assessPasswordStrength('Str0ng!Pass#Word$2024');
    expect(score).toBeGreaterThanOrEqual(5);
  });

  it('provides feedback for weak passwords', () => {
    const { feedback } = assessPasswordStrength('weak');
    expect(feedback.length).toBeGreaterThan(0);
  });
});
