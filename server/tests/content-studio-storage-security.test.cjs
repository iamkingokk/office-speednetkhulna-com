const test = require('node:test');
const assert = require('node:assert/strict');
const { createContentStudioObjects } = require('../services/contentStudioObjects');

const env = endpoint => ({
  CONTENT_STUDIO_S3_ENDPOINT: endpoint,
  CONTENT_STUDIO_S3_ACCESS_KEY_ID: 'test-access-key',
  CONTENT_STUDIO_S3_SECRET_ACCESS_KEY: 'test-secret-key',
});

test('allows HTTPS S3 endpoints', () => {
  assert.doesNotThrow(() => createContentStudioObjects(env('https://s3.example.invalid')));
});

test('allows HTTP only for loopback S3 endpoints', () => {
  assert.doesNotThrow(() => createContentStudioObjects(env('http://127.0.0.1:13900')));
  assert.doesNotThrow(() => createContentStudioObjects(env('http://localhost:13900')));
  assert.throws(
    () => createContentStudioObjects(env('http://s3.example.invalid')),
    /must use HTTPS outside loopback/,
  );
});

test('rejects invalid or credential-bearing S3 endpoints', () => {
  assert.throws(
    () => createContentStudioObjects(env('not-a-url')),
    /endpoint is invalid/,
  );
  const credentialEndpoint = Object.assign(new URL('https://127.0.0.1'), {
    username: 'fixture-user',
    password: 'fixture-password',
  });
  assert.throws(
    () => createContentStudioObjects(env(credentialEndpoint.href)),
    /cannot include credentials/,
  );
  assert.throws(
    () => createContentStudioObjects(env('https://s3.example.invalid/path')),
    /cannot include a path/,
  );
});
