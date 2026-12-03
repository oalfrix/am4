const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const adminScript = fs.readFileSync(path.join(__dirname, '..', 'admin', 'admin.js'), 'utf8');

function createAdminPage(storage, auth = {}, from = () => {
  throw new Error('Unexpected database access');
}) {
  const elements = new Map();
  const getElement = id => {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, {
        value: '',
        files: [],
        textContent: '',
        disabled: false,
        style: {},
        listeners: {},
        classes,
        classList: { add: (...names) => names.forEach(name => classes.add(name)) },
        addEventListener(name, callback) { this.listeners[name] = callback; },
      });
    }
    return elements.get(id);
  };
  const document = {
    querySelector: selector => getElement(selector.slice(1)),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const sb = {
    auth: { getSession: async () => ({ data: { session: null } }), ...auth },
    storage,
    from,
  };
  [
    'gameImage', 'gameImageFile', 'gameImageUploadMsg', 'uploadGameImageBtn',
    'loginBtn', 'loginEmail', 'loginPassword', 'loginMsg',
  ].forEach(getElement);

  vm.runInNewContext(adminScript, {
    document,
    sb,
    crypto: { randomUUID: () => 'test-cover-id' },
    window: { scrollTo() {} },
  });

  return elements;
}

test('shows admin-table permission errors instead of reporting a false non-admin', async () => {
  let signedOut = false;
  const auth = {
    signInWithPassword: async () => ({ data: { user: { id: 'admin-id' } }, error: null }),
    signOut: async () => { signedOut = true; },
  };
  const from = table => {
    assert.equal(table, 'admins');
    return {
      select() { return this; },
      eq() { return this; },
      async maybeSingle() {
        return { data: null, error: new Error('permission denied for table admins') };
      },
    };
  };
  const elements = createAdminPage(null, auth, from);
  elements.get('loginEmail').value = 'admin@example.com';
  elements.get('loginPassword').value = 'password';

  await elements.get('loginBtn').listeners.click();

  assert.equal(signedOut, true);
  assert.match(elements.get('loginMsg').textContent, /Could not verify admin access: permission denied/);
  assert.equal(elements.get('loginBtn').disabled, false);
});

test('uploads a supported cover and puts its public URL in the game form', async () => {
  const uploaded = [];
  const storage = {
    from(bucket) {
      return {
        async upload(filePath, file, options) {
          uploaded.push({ bucket, filePath, file, options });
          return { data: { path: filePath }, error: null };
        },
        getPublicUrl(filePath) {
          return { data: { publicUrl: `https://storage.example/${bucket}/${filePath}` } };
        },
      };
    },
  };
  const elements = createAdminPage(storage);
  const file = { type: 'image/webp', size: 5 * 1024 * 1024 };
  elements.get('gameImageFile').files = [file];

  await elements.get('uploadGameImageBtn').listeners.click();

  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].bucket, 'game-covers');
  assert.equal(uploaded[0].filePath, 'covers/test-cover-id.webp');
  assert.equal(uploaded[0].file, file);
  assert.equal(uploaded[0].options.contentType, 'image/webp');
  assert.equal(uploaded[0].options.upsert, false);
  assert.equal(
    elements.get('gameImage').value,
    'https://storage.example/game-covers/covers/test-cover-id.webp',
  );
  assert.ok(elements.get('gameImageUploadMsg').classes.has('ok'));
  assert.equal(elements.get('uploadGameImageBtn').disabled, false);
});

test('rejects unsupported images before calling Storage', async () => {
  let uploadCalled = false;
  const storage = {
    from() {
      return {
        async upload() { uploadCalled = true; },
      };
    },
  };
  const elements = createAdminPage(storage);
  elements.get('gameImageFile').files = [{ type: 'image/svg+xml', size: 100 }];

  await elements.get('uploadGameImageBtn').listeners.click();

  assert.equal(uploadCalled, false);
  assert.ok(elements.get('gameImageUploadMsg').classes.has('err'));
  assert.match(elements.get('gameImageUploadMsg').textContent, /Choose a JPEG/);
});

test('rejects files larger than the Storage limit', async () => {
  let uploadCalled = false;
  const storage = {
    from() {
      return {
        async upload() { uploadCalled = true; },
      };
    },
  };
  const elements = createAdminPage(storage);
  elements.get('gameImageFile').files = [{ type: 'image/png', size: 5 * 1024 * 1024 + 1 }];

  await elements.get('uploadGameImageBtn').listeners.click();

  assert.equal(uploadCalled, false);
  assert.ok(elements.get('gameImageUploadMsg').classes.has('err'));
  assert.match(elements.get('gameImageUploadMsg').textContent, /5 MB or smaller/);
});

test('shows Storage errors and restores the upload button', async () => {
  const storage = {
    from() {
      return {
        async upload() { return { data: null, error: new Error('admin policy denied upload') }; },
      };
    },
  };
  const elements = createAdminPage(storage);
  elements.get('gameImageFile').files = [{ type: 'image/png', size: 100 }];

  await elements.get('uploadGameImageBtn').listeners.click();

  assert.ok(elements.get('gameImageUploadMsg').classes.has('err'));
  assert.match(elements.get('gameImageUploadMsg').textContent, /admin policy denied upload/);
  assert.equal(elements.get('uploadGameImageBtn').disabled, false);
});
