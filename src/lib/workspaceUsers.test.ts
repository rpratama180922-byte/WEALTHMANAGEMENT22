import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKSPACE_ID_REGEX,
  generateWorkspaceUserId,
  sanitizeWorkspaceUserId,
  sanitizeWorkspaceUserName,
  normalizeWorkspaceUsersList,
} from './workspaceUsers.ts';

test('generateWorkspaceUserId produces valid workspace IDs matching backend regex', () => {
  for (let i = 0; i < 10; i++) {
    const id = generateWorkspaceUserId();
    assert.ok(WORKSPACE_ID_REGEX.test(id), `Generated ID invalid: ${id}`);
  }
});

test('sanitizeWorkspaceUserId normalizes arbitrary strings into safe IDs', () => {
  assert.equal(sanitizeWorkspaceUserId('  Budi Santoso!! '), 'budi-santoso');
  assert.equal(sanitizeWorkspaceUserId('User_01'), 'user_01');
  assert.equal(sanitizeWorkspaceUserId('ab'), 'ab');
});

test('normalizeWorkspaceUsersList creates a default user when storage is empty and preserves valid active user', () => {
  const empty = normalizeWorkspaceUsersList(null, null);
  assert.equal(empty.users.length, 1);
  assert.equal(empty.activeUser.id, empty.users[0].id);
  assert.equal(empty.activeUser.name, 'Investor Utama');

  const populated = normalizeWorkspaceUsersList(
    [
      { id: 'usr-alpha1', name: 'Akun Utama', createdAt: '2026-01-01T00:00:00Z' },
      { id: 'bad id!', name: 'Ignored' },
      { id: 'usr-beta2', name: 'Portofolio Istri', createdAt: '2026-01-02T00:00:00Z' },
    ],
    'usr-beta2'
  );
  assert.equal(populated.users.length, 2);
  assert.equal(populated.activeUser.id, 'usr-beta2');
  assert.equal(populated.activeUser.name, 'Portofolio Istri');
});

test('sanitizeWorkspaceUserName trims and falls back on short strings', () => {
  assert.equal(sanitizeWorkspaceUserName('   '), 'Investor Utama');
  assert.equal(sanitizeWorkspaceUserName('A'), 'Investor Utama');
  assert.equal(sanitizeWorkspaceUserName('  Budi   Investor '), 'Budi Investor');
});
