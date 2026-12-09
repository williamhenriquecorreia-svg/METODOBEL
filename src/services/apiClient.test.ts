import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiEndpointUrl,
  clearAuthToken,
  getAuthToken,
  getBackendMode,
  getBackendModeLabel,
  isCloudflareApiConfigured,
  setAuthToken,
} from './apiClient';

test('apiClient detects Cloudflare API vs local preview fallback accurately', () => {
  assert.equal(isCloudflareApiConfigured(''), false);
  assert.equal(isCloudflareApiConfigured('   '), false);
  assert.equal(getBackendMode(''), 'local');
  assert.equal(getBackendModeLabel(''), 'Modo Preview (Local)');

  assert.equal(isCloudflareApiConfigured('/api'), true);
  assert.equal(getBackendMode('/api'), 'cloudflare');
  assert.equal(getBackendModeLabel('/api'), 'Cloudflare D1 Conectado');
});

test('apiClient normalizes endpoint URLs without duplicate slashes', () => {
  assert.equal(buildApiEndpointUrl('/auth/login', '/api/'), '/api/auth/login');
  assert.equal(buildApiEndpointUrl('public/portal?token=abc', '/api'), '/api/public/portal?token=abc');
  assert.equal(
    buildApiEndpointUrl('/payments/create-split-charge', 'https://app.buffetech.com.br/api/'),
    'https://app.buffetech.com.br/api/payments/create-split-charge'
  );
});

test('apiClient manages Bearer JWT token exclusively in memory', () => {
  clearAuthToken();
  assert.equal(getAuthToken(), null);

  setAuthToken('eyJhbGciOiJIUzI1NiJ9.payload.sig');
  assert.equal(getAuthToken(), 'eyJhbGciOiJIUzI1NiJ9.payload.sig');

  setAuthToken('   ');
  assert.equal(getAuthToken(), null);
});
