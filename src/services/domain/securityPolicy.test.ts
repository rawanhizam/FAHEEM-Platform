import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBackupChecksum,
  containsSensitiveCredentialKey,
  sanitizeLogMessage,
  shouldAllowCsrfMutation,
  verifyBackupSnapshotIntegrity,
} from './securityPolicy.ts';

describe('CSRF Mutation Guard', () => {
  it('allows safe GET requests even with cookies and foreign origin', () => {
    const res = shouldAllowCsrfMutation({
      method: 'GET',
      hasBearerAuth: false,
      hasSessionCookie: true,
      originHeader: 'https://evil.example',
      hostHeader: 'faheem.example',
    });
    assert.equal(res.allowed, true);
  });

  it('allows Bearer-authenticated POST requests', () => {
    const res = shouldAllowCsrfMutation({
      method: 'POST',
      hasBearerAuth: true,
      hasSessionCookie: false,
      hostHeader: 'faheem.example',
    });
    assert.equal(res.allowed, true);
  });

  it('blocks cookie-only cross-site POST requests without matching origin or custom header', () => {
    const res = shouldAllowCsrfMutation({
      method: 'POST',
      hasBearerAuth: false,
      hasSessionCookie: true,
      originHeader: 'https://attacker.example',
      hostHeader: 'faheem.example',
    });
    assert.equal(res.allowed, false);
  });

  it('allows cookie-authenticated POST with X-Requested-With: XMLHttpRequest', () => {
    const res = shouldAllowCsrfMutation({
      method: 'PATCH',
      hasBearerAuth: false,
      hasSessionCookie: true,
      requestedWithHeader: 'XMLHttpRequest',
      hostHeader: 'faheem.example',
    });
    assert.equal(res.allowed, true);
  });

  it('allows cookie-authenticated POST with matching Origin and Host', () => {
    const res = shouldAllowCsrfMutation({
      method: 'DELETE',
      hasBearerAuth: false,
      hasSessionCookie: true,
      originHeader: 'https://faheem.example',
      hostHeader: 'faheem.example',
    });
    assert.equal(res.allowed, true);
  });
});

describe('Log Sanitization', () => {
  it('redacts API keys, Bearer tokens, session tokens, and password values', () => {
    const dirty =
      'Error AIzaSyFakeKey1234567890 Bearer eyJhbGciOiJIUzI1NiJ9.abc faheem_abc123.sig456 {"password":"secret123"}';
    const clean = sanitizeLogMessage(dirty);
    assert.ok(!clean.includes('AIzaSyFakeKey1234567890'));
    assert.ok(!clean.includes('eyJhbGciOiJIUzI1NiJ9'));
    assert.ok(!clean.includes('faheem_abc123.sig456'));
    assert.ok(!clean.includes('secret123'));
  });
});

describe('Backup Snapshot Verification', () => {
  it('validates intact backup snapshots and rejects tampered or secret-containing backups', () => {
    const data = {
      subjects: [{ id: 1, title: 'الرياضيات' }],
      users: [{ id: 1, email: 'admin@example.com', role: 'admin' }],
    };
    const sha256 = computeBackupChecksum(data);
    const valid = verifyBackupSnapshotIntegrity({
      schemaVersion: 1,
      service: 'FAHEEM AI',
      generatedAt: new Date().toISOString(),
      counts: { subjects: 1, users: 1 },
      data,
      sha256,
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.checksumMatches, true);

    const tampered = verifyBackupSnapshotIntegrity({
      schemaVersion: 1,
      service: 'FAHEEM AI',
      generatedAt: new Date().toISOString(),
      counts: { subjects: 1, users: 1 },
      data: { ...data, subjects: [{ id: 1, title: 'معدل' }] },
      sha256,
    });
    assert.equal(tampered.valid, false);
    assert.equal(tampered.checksumMatches, false);

    assert.equal(containsSensitiveCredentialKey({ users: [{ passwordHash: 'abc' }] }), true);
    const leaked = verifyBackupSnapshotIntegrity({
      schemaVersion: 1,
      service: 'FAHEEM AI',
      generatedAt: new Date().toISOString(),
      counts: { users: 1 },
      data: { users: [{ id: 1, passwordHash: 'salt:hash' }] },
      sha256: computeBackupChecksum({ users: [{ id: 1, passwordHash: 'salt:hash' }] }),
    });
    assert.equal(leaked.valid, false);
    assert.equal(leaked.containsSensitiveCredentials, true);
  });
});
