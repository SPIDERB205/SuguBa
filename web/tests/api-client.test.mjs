import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, request } from '../dist/services/api/client.js';

function mockFetch(t, implementation) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = implementation;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
}

function jsonResponse(data, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => data,
  };
}

test('GET requests return JSON and preserve caller headers without adding a content type', async (t) => {
  let received;
  mockFetch(t, async (url, options) => {
    received = { url, options };
    return jsonResponse({ items: [] });
  });

  const result = await request('/products', {
    headers: { Authorization: 'Bearer token' },
  });

  assert.deepEqual(result, { items: [] });
  assert.equal(received.url, 'http://localhost:3000/api/v1/products');
  assert.deepEqual(received.options.headers, { Authorization: 'Bearer token' });
});

test('requests with a body add JSON content type and preserve custom headers', async (t) => {
  let received;
  mockFetch(t, async (_url, options) => {
    received = options;
    return jsonResponse({ id: 'order-1' });
  });

  await request('/orders', {
    method: 'POST',
    body: JSON.stringify({ quantity: 2 }),
    headers: { Authorization: 'Bearer token' },
  });

  assert.equal(received.method, 'POST');
  assert.deepEqual(received.headers, {
    'Content-Type': 'application/json',
    Authorization: 'Bearer token',
  });
});

test('caller content type overrides the default JSON content type', async (t) => {
  let received;
  mockFetch(t, async (_url, options) => {
    received = options;
    return jsonResponse({ accepted: true });
  });

  await request('/upload', {
    method: 'POST',
    body: 'raw payload',
    headers: { 'Content-Type': 'application/octet-stream' },
  });

  assert.equal(received.headers['Content-Type'], 'application/octet-stream');
});

test('failed requests join validation messages and expose the HTTP status', async (t) => {
  mockFetch(t, async () => jsonResponse({
    message: ['Quantité invalide', 'Stock insuffisant'],
  }, false, 400));

  await assert.rejects(
    request('/orders', { method: 'POST', body: '{}' }),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.message, 'Quantité invalide, Stock insuffisant');
      assert.equal(error.status, 400);
      return true;
    },
  );
});

test('failed requests use the default message when the API omits one', async (t) => {
  mockFetch(t, async () => jsonResponse({}, false, 503));

  await assert.rejects(
    request('/products'),
    (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.message, 'La requête a échoué.');
      assert.equal(error.status, 503);
      return true;
    },
  );
});

test('network errors from fetch are propagated unchanged', async (t) => {
  const networkError = new TypeError('Failed to fetch');
  mockFetch(t, async () => {
    throw networkError;
  });

  await assert.rejects(request('/products'), (error) => error === networkError);
});
