const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const load = (env, existsSync) => {
  const module = { exports: {} };
  const configs = [];
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'utilities', 'envLoader.js'), 'utf8'),
    {
      module,
      exports: module.exports,
      require(id) {
        if (id === 'path') return path;
        if (id === 'fs') return { existsSync };
        if (id === 'dotenv') return {
          config(options) {
            configs.push(options);
          },
        };
        throw new Error(`Unexpected dependency: ${id}`);
      },
      process: { env },
      __dirname: path.join(__dirname, '..', 'utilities'),
      console: { warn() {} },
    },
    { filename: 'envLoader.js' },
  );
  return { envLoader: module.exports, configs };
};

test('production mode never falls back to local or legacy .env files', () => {
  const { envLoader, configs } = load(
    { APP_ENV: 'production', NODE_ENV: 'production' },
    () => true,
  );

  const result = envLoader.loadEnv();
  const candidates = configs.map(config => config.path);

  assert.equal(result.appEnv, 'production');
  assert.equal(result.loaded, true);
  assert.equal(candidates.length, 2);
  assert.equal(path.basename(candidates[0]), '.env.production');
  assert.equal(candidates[0].includes(`${path.sep}secrets${path.sep}`), true);
  assert.equal(candidates[1], '/var/tmp/.speednet_env');
  assert.equal(candidates.some(candidate => path.basename(candidate) === '.env'), false);
  assert.equal(candidates.some(candidate => path.basename(candidate) === '.env.local'), false);
});

test('local mode keeps the existing local fallback order', () => {
  const { envLoader, configs } = load(
    { APP_ENV: 'local', NODE_ENV: 'local' },
    () => true,
  );

  envLoader.loadEnv();
  const candidates = configs.map(config => config.path);

  assert.equal(candidates.length, 5);
  assert.equal(path.basename(candidates[0]), '.env.local');
  assert.equal(candidates[0].includes(`${path.sep}secrets${path.sep}`), true);
  assert.equal(path.basename(candidates[1]), '.env.local');
  assert.equal(candidates[1].includes(`${path.sep}secrets${path.sep}`), false);
  assert.equal(path.basename(candidates[2]), '.env');
  assert.equal(candidates[2].includes(`${path.sep}secrets${path.sep}`), true);
  assert.equal(path.basename(candidates[3]), '.env');
  assert.equal(candidates[3].includes(`${path.sep}secrets${path.sep}`), false);
  assert.equal(candidates[4], '/var/tmp/.speednet_env');
});
