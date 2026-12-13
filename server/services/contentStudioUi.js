const { Script } = require('node:vm');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const uploadQueueScript = readFileSync(path.join(__dirname, 'contentStudioUploadQueue.js'), 'utf8');
const uploadQueueStyles = readFileSync(path.join(__dirname, 'contentStudioUploadQueue.css'));

const assetBindings = {
  'fonts/bengali-serif.ttf': ['BENGALI_FONT', 'font/ttf', 'base64'],
  'office-zip.js': ['OFFICE_ZIP', 'application/javascript', 'utf8'],
  'bunny-watermark.png': ['BUNNY', 'image/png', 'base64'],
  'brand-logo.png': ['LOGO', 'image/png', 'base64'],
};

// The Office reverse proxy serves dotted asset paths from its static root.
function assetRoute(path) {
  return path.replaceAll('.', '-');
}

function extractString(source, name) {
  const declaration = new RegExp(`^const ${name}\\s*=\\s*`, 'm').exec(source);
  if (!declaration) throw new Error(`Missing Studio source constant: ${name}`);
  const literal = /^"(?:[^"\\]|\\[\s\S])*"/.exec(
    source.slice(declaration.index + declaration[0].length),
  );
  if (!literal) throw new Error(`Invalid Studio source constant: ${name}`);
  return JSON.parse(literal[0]);
}

function prepareContentStudioUi(source, renderedHtml = extractString(source, 'HTML')) {
  const scope = '/api/content-studio';
  const bundledAssetPath = /\/(?:fonts\/bengali-serif\.ttf|office-zip\.js|bunny-watermark\.png|brand-logo\.png)(?![\w./-])/g;
  let html = renderedHtml
    .replace(bundledAssetPath, path => `${scope}/ui${assetRoute(path)}`)
    .replace(/\/api\/(?!content-studio\/)/g, `${scope}/studio/`);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  if (scripts.length !== 1) throw new Error('Expected a single embedded Studio UI script');
  const reload = 'onclick="window.location.reload()"';
  if (!html.includes(reload)) throw new Error('Studio refresh button has changed');
  html = html
    .replace(scripts[0][0], `<link rel="stylesheet" href="${scope}/ui/upload-queue-css"><script src="${scope}/ui/studio-js" defer></script>`)
    .replace(reload, 'data-studio-reload');
  if (/\son[a-z]+\s*=/i.test(html)) throw new Error('Unsupported inline Studio event handler');

  const script = scripts[0][1];
  const uploadStart = script.indexOf('function uploadCreativeBytes(');
  const uploadEnd = script.indexOf('async function previewImageProgress(', uploadStart);
  if (uploadStart < 0 || uploadEnd < 0) throw new Error('Studio upload handlers have changed');
  const javascript = `${script.slice(0, uploadStart)}
async function upload(input, platform, kind) { return queueStudioFiles(input, platform, kind); }
${script.slice(uploadEnd)}
;document.querySelector('[data-studio-reload]').addEventListener('click', () => window.location.reload());
${uploadQueueScript}`;
  new Script(javascript, { filename: 'content-studio-ui.js' });

  const assets = new Map([
    ['studio-js', { type: 'application/javascript', body: Buffer.from(javascript) }],
    ['upload-queue-css', { type: 'text/css', body: uploadQueueStyles }],
  ]);
  for (const [path, [constant, type, encoding]] of Object.entries(assetBindings)) {
    assets.set(assetRoute(path), { type, body: Buffer.from(extractString(source, constant), encoding) });
  }

  return { html, assets };
}

module.exports = { prepareContentStudioUi };
