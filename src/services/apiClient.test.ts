import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiClientError,
  GENERIC_API_UNAVAILABLE_MESSAGE,
  apiClient,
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
import { storageService } from './storageService';
import { sanitizePublicAuthError } from '../utils/validation';
import {
  PREVIEW_ENVIRONMENT_WARNING,
  shouldShowPreviewBanner,
} from '../components/common/PreviewEnvironmentBanner';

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

  // Explicit cross-origin VITE_API_BASE_URL is preserved (trimmed, no trailing slash)
  assert.equal(
    resolveRuntimeApiBaseUrl({
      viteEnvBaseUrl: 'https://api.buffetech.com.br/',
      hostname: 'localhost',
    }),
    'https://api.buffetech.com.br'
  );

  // Misconfigured same-origin or relative VITE_API_BASE_URL values normalize safely to "/api"
  // preventing 301 POST->GET downgrades and static-asset 405 responses
  assert.equal(
    resolveRuntimeApiBaseUrl({
      viteEnvBaseUrl: 'api/',
      hostname: 'app.buffetech.com.br',
    }),
    '/api'
  );
  assert.equal(
    resolveRuntimeApiBaseUrl({
      viteEnvBaseUrl: 'https://app.buffetech.com.br',
      hostname: 'app.buffetech.com.br',
    }),
    '/api'
  );
  assert.equal(
    resolveRuntimeApiBaseUrl({
      viteEnvBaseUrl: 'http://app.buffetech.com.br/api/',
      hostname: 'app.buffetech.com.br',
    }),
    '/api'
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

test('apiClient normalizes endpoint URLs without duplicate slashes, trailing slashes, or /api/api duplication', () => {
  assert.equal(buildApiEndpointUrl('/auth/login', '/api/'), '/api/auth/login');
  assert.equal(buildApiEndpointUrl('/auth/robot-challenge/', '/api/'), '/api/auth/robot-challenge');
  assert.equal(buildApiEndpointUrl('/api/auth/robot-challenge', '/api'), '/api/auth/robot-challenge');
  assert.equal(buildApiEndpointUrl('/auth/robot-challenge', 'api'), '/api/auth/robot-challenge');
  assert.equal(buildApiEndpointUrl('public/portal?token=abc', '/api'), '/api/public/portal?token=abc');
  assert.equal(
    buildApiEndpointUrl('/payments/create-split-charge/', 'https://app.buffetech.com.br/api/'),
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

test('Published domain API unavailability (HTTP 405, 503, HTML 200, network error) never leaks status/route and never falls back to localStorage', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;

  let localStorageTouched = false;
  const localStorageTrap = {
    getItem: () => {
      localStorageTouched = true;
      return null;
    },
    setItem: () => {
      localStorageTouched = true;
    },
    removeItem: () => {
      localStorageTouched = true;
    },
    clear: () => {
      localStorageTouched = true;
    },
  };

  Object.defineProperty(globalThis, 'window', {
    value: { location: { hostname: 'app.buffetech.com.br', origin: 'https://app.buffetech.com.br' } },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageTrap,
    configurable: true,
    writable: true,
  });

  const capturedCalls: Array<{ url: string; method: string }> = [];

  try {
    assert.equal(isCloudflareApiConfigured(), true);

    const scenarios: Array<{
      name: string;
      handler: () => Promise<Response>;
    }> = [
      {
        name: 'HTTP 405 raw text (static asset fallthrough)',
        handler: async () =>
          new Response('Method Not Allowed', {
            status: 405,
            headers: { 'Content-Type': 'text/plain' },
          }),
      },
      {
        name: 'HTTP 503 JSON unavailable',
        handler: async () =>
          new Response(JSON.stringify({ error: 'Upstream D1 timeout at /api/auth/robot-challenge' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }),
      },
      {
        name: 'HTTP 200 HTML SPA index fallback',
        handler: async () =>
          new Response('<!doctype html><html><body>SPA</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      },
      {
        name: 'Network error (TypeError: Failed to fetch)',
        handler: async () => {
          throw new TypeError('Failed to fetch');
        },
      },
    ];

    for (const scenario of scenarios) {
      localStorageTouched = false;
      capturedCalls.length = 0;

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        capturedCalls.push({
          url: String(input),
          method: (init?.method || 'GET').toUpperCase(),
        });
        return scenario.handler();
      }) as typeof fetch;

      // 1. Anti-bot challenge request must call POST /api/auth/robot-challenge and fail cleanly
      await assert.rejects(
        () => apiClient.requestRobotChallenge('login', 'willian@buffetech.com.br'),
        (err: unknown) => {
          assert.ok(err instanceof ApiClientError, `[${scenario.name}] expected ApiClientError`);
          assert.equal(err.message, GENERIC_API_UNAVAILABLE_MESSAGE);
          const publicMsg = sanitizePublicAuthError(err, GENERIC_API_UNAVAILABLE_MESSAGE);
          assert.equal(publicMsg, GENERIC_API_UNAVAILABLE_MESSAGE);
          assert.doesNotMatch(publicMsg, /405|503|404|method not allowed|\/api\/|failed to fetch|D1/i);
          return true;
        }
      );
      assert.deepEqual(capturedCalls, [{ url: '/api/auth/robot-challenge', method: 'POST' }]);
      assert.equal(localStorageTouched, false, `[${scenario.name}] must not touch localStorage`);

      // 2. Login via storageService.authenticate must call POST /api/auth/login, fail cleanly, and NEVER fall back to localStorage
      capturedCalls.length = 0;
      await assert.rejects(
        () =>
          storageService.authenticate('willian@buffetech.com.br', 'QualquerSenha#2026', {
            challengeId: 'ch-1',
            nonce: 'nonce-1',
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            difficulty: 12,
            signature: 'sig',
            counter: 1,
            elapsedMs: 420,
            honeypot: '',
          }),
        (err: unknown) => {
          assert.ok(err instanceof ApiClientError, `[${scenario.name}] expected ApiClientError on login`);
          assert.equal(err.message, GENERIC_API_UNAVAILABLE_MESSAGE);
          const publicMsg = sanitizePublicAuthError(err, GENERIC_API_UNAVAILABLE_MESSAGE);
          assert.doesNotMatch(publicMsg, /405|503|404|method not allowed|\/api\/|failed to fetch/i);
          return true;
        }
      );
      assert.deepEqual(capturedCalls, [{ url: '/api/auth/login', method: 'POST' }]);
      assert.equal(localStorageTouched, false, `[${scenario.name}] login must never fall back to localStorage`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
    if (originalLocalStorage === undefined) {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  }
});

test('sanitizePublicAuthError scrubs HTTP status codes, Method Not Allowed, route paths, and raw network errors', () => {
  const fallback = GENERIC_API_UNAVAILABLE_MESSAGE;
  const leakedInputs = [
    new Error('Erro na API (405).'),
    new Error('HTTP 405 Method Not Allowed on /api/auth/robot-challenge'),
    new Error('Failed to fetch'),
    new TypeError('Load failed'),
    new SyntaxError('Unexpected token < in JSON at position 0'),
    new ApiClientError('Rota /api/auth/login não encontrada', 404),
    new ApiClientError('Method Not Allowed', 405),
    new ApiClientError('Internal Server Error', 500),
  ];

  for (const input of leakedInputs) {
    const clean = sanitizePublicAuthError(input, fallback);
    assert.equal(clean, fallback);
    assert.doesNotMatch(clean, /405|404|500|method not allowed|\/api\/|failed to fetch|json/i);
  }
});

test('Preview banner displays on AI Studio/localhost preview and stays hidden on metodobel.pages.dev / production domains', () => {
  assert.equal(
    PREVIEW_ENVIRONMENT_WARNING,
    'Ambiente de teste/preview — dados e login não são os de produção'
  );

  // Preview hosts -> local mode -> banner MUST be shown
  for (const previewHost of [
    'localhost',
    '127.0.0.1',
    'ais-dev-6gx2hpkjaxkxaogje24ewl-729548647175.us-east1.run.app',
    'ais-pre-6gx2hpkjaxkxaogje24ewl-729548647175.us-east1.run.app',
  ]) {
    const resolvedBase = resolveRuntimeApiBaseUrl({ viteEnvBaseUrl: '', hostname: previewHost });
    assert.equal(resolvedBase, '');
    assert.equal(shouldShowPreviewBanner(resolvedBase), true);
  }

  // Published domains (including metodobel.pages.dev) -> real /api -> banner MUST NOT be shown
  for (const prodHost of ['metodobel.pages.dev', 'app.buffetech.com.br', 'buffetech.pages.dev']) {
    const resolvedBase = resolveRuntimeApiBaseUrl({ viteEnvBaseUrl: '', hostname: prodHost });
    assert.equal(resolvedBase, '/api');
    assert.equal(shouldShowPreviewBanner(resolvedBase), false);
  }
});

