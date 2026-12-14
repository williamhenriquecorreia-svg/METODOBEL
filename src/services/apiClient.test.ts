import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiEndpointUrl,
  clearAuthToken,
  getAuthToken,
  getBackendMode,
  getBackendModeLabel,
  isCloudflareApiConfigured,
  isLocalPreviewHostname,
  resolveRuntimeApiBaseUrl,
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

test('apiClient auto-resolves /api on Cloudflare Pages & custom domains without manual VITE_API_BASE_URL', () => {
  // Hosted production & Cloudflare Pages domains MUST default to "/api" so auth never falls back to localStorage
  assert.equal(
    resolveRuntimeApiBaseUrl({ viteEnvBaseUrl: '', hostname: 'app.buffetech.com.br' }),
    '/api'
  );
  assert.equal(
    resolveRuntimeApiBaseUrl({ viteEnvBaseUrl: '', hostname: 'buffetech.pages.dev' }),
    '/api'
  );
  assert.equal(
    resolveRuntimeApiBaseUrl({ viteEnvBaseUrl: '', hostname: 'abc123.buffetech.pages.dev' }),
    '/api'
  );

  // Explicit VITE_API_BASE_URL always takes precedence
  assert.equal(
    resolveRuntimeApiBaseUrl({
      viteEnvBaseUrl: 'https://api.buffetech.com.br/',
      hostname: 'localhost',
    }),
    'https://api.buffetech.com.br'
  );

  // Local dev & AI Studio preview hosts remain in local preview mode when VITE_API_BASE_URL is empty
  for (const localHost of [
    'localhost',
    '127.0.0.1',
    'ais-dev-abc123.us-west2.run.app',
    'ais-pre-xyz789.us-west2.run.app',
  ]) {
    assert.equal(isLocalPreviewHostname(localHost), true);
    assert.equal(resolveRuntimeApiBaseUrl({ viteEnvBaseUrl: '', hostname: localHost }), '');
  }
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
