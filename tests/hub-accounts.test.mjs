// node --test tests/hub-accounts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { action } from '../scripts/create-hub-accounts.mjs';

const user = (emailVerified, providerId, disabled = false) => ({ emailVerified, disabled, providerData: [{ providerId }] });

test('which accounts get the starting password', () => {
  assert.equal(action(null), 'create');
  assert.equal(action(user(true, 'password')), 'skip');
  assert.equal(action(user(true, 'password'), true), 'reset'); // --reset
  assert.equal(action(user(true, 'password', true), true), 'skip'); // never a disabled account
  assert.equal(action(user(false, 'password')), 'reset');
  assert.equal(action(user(true, 'google.com')), 'reset'); // left over from the removed Google sign-in
  assert.equal(action(user(false, 'password', true)), 'skip');
});
