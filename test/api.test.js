import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMemoryPool } from '../server/memdb.js';
import { createApp } from '../server/app.js';
import { migrate } from '../server/db.js';

let server;
let base;

before(async () => {
  const db = createMemoryPool();
  await migrate(db);
  const app = createApp({ db, sessionSecret: 'test-secret', rateLimitPerMin: 10_000 });
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

async function login(email) {
  const res = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}

function client(cookie) {
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
}

test('requests without a session are rejected with 401', async () => {
  const res = await fetch(`${base}/documents`);
  assert.equal(res.status, 401);
});

test('a forged session cookie is rejected', async () => {
  const res = await fetch(`${base}/documents`, { headers: { cookie: 'ajaia_session=1.forged' } });
  assert.equal(res.status, 401);
});

test('sharing: non-shared user gets 403, shared user can read; view-only cannot edit', async () => {
  const alice = client(await login('alice@demo.com'));
  const bob = client(await login('bob@demo.com'));
  const carol = client(await login('carol@demo.com'));

  const created = await alice('POST', '/documents', { title: 'Plan', content: '<p>secret <strong>plan</strong></p>' });
  assert.equal(created.status, 201);
  const id = created.body.document.id;

  // Bob has no access yet
  assert.equal((await bob('GET', `/documents/${id}`)).status, 403);
  assert.equal((await bob('PATCH', `/documents/${id}`, { content: '<p>hijack</p>' })).status, 403);
  // Unknown id is 404
  assert.equal((await bob('GET', '/documents/999999')).status, 404);
  assert.equal((await bob('GET', '/documents/99999999999')).status, 400);
  assert.equal((await bob('GET', '/documents/abc')).status, 400);

  // Only the owner can share
  assert.equal((await bob('POST', `/documents/${id}/shares`, { email: 'bob@demo.com' })).status, 403);
  // Sharing to an unknown user is a clear error
  const unknown = await alice('POST', `/documents/${id}/shares`, { email: 'nobody@demo.com' });
  assert.equal(unknown.status, 404);
  assert.match(unknown.body.error, /No user/);

  // Alice shares with Bob (edit) and Carol (view)
  assert.equal((await alice('POST', `/documents/${id}/shares`, { email: 'bob@demo.com', role: 'edit' })).status, 201);
  assert.equal((await alice('POST', `/documents/${id}/shares`, { email: 'carol@demo.com', role: 'view' })).status, 201);

  const read = await bob('GET', `/documents/${id}`);
  assert.equal(read.status, 200);
  assert.equal(read.body.document.role, 'edit');
  assert.match(read.body.document.content, /secret/);
  assert.equal(read.body.document.shares, undefined, 'non-owners do not see the share list');

  // Lists are separated: Alice owns it, Bob sees it under shared
  const aliceList = await alice('GET', '/documents');
  assert.ok(aliceList.body.owned.some((d) => d.id === id));
  const bobList = await bob('GET', '/documents');
  assert.ok(bobList.body.shared.some((d) => d.id === id && d.owner === 'alice@demo.com'));
  assert.ok(!bobList.body.owned.some((d) => d.id === id));

  // Bob (edit) can save, Carol (view) cannot
  assert.equal((await bob('PATCH', `/documents/${id}`, { content: '<p>edited by bob</p>' })).status, 200);
  assert.equal((await carol('PATCH', `/documents/${id}`, { content: '<p>nope</p>' })).status, 403);
  assert.equal((await carol('GET', `/documents/${id}`)).body.document.content, '<p>edited by bob</p>');

  // Revoking access takes effect immediately
  const bobUserId = (await alice('GET', `/documents/${id}`)).body.document.shares.find((s) => s.email === 'bob@demo.com').user_id;
  assert.equal((await alice('DELETE', `/documents/${id}/shares/${bobUserId}`)).status, 200);
  assert.equal((await bob('GET', `/documents/${id}`)).status, 403);
});

test('validation: title length, empty update, bad role', async () => {
  const alice = client(await login('alice@demo.com'));
  const tooLong = await alice('POST', '/documents', { title: 'x'.repeat(121) });
  assert.equal(tooLong.status, 400);
  assert.match(tooLong.body.error, /at most 120/);
  const { body } = await alice('POST', '/documents', { title: 'Ok' });
  const id = body.document.id;
  assert.equal((await alice('PATCH', `/documents/${id}`, { title: '   ' })).status, 400);
  assert.equal((await alice('PATCH', `/documents/${id}`, {})).status, 400);
  assert.equal((await alice('POST', `/documents/${id}/shares`, { email: 'bob@demo.com', role: 'admin' })).status, 400);
  // rename persists
  assert.equal((await alice('PATCH', `/documents/${id}`, { title: 'Renamed' })).status, 200);
  assert.equal((await alice('GET', `/documents/${id}`)).body.document.title, 'Renamed');
});

test('stored HTML is sanitised against XSS', async () => {
  const alice = client(await login('alice@demo.com'));
  const { body } = await alice('POST', '/documents', {
    title: 'XSS',
    content: '<p onclick="alert(1)">hi<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a></p><h2>ok</h2>',
  });
  const html = body.document.content;
  assert.doesNotMatch(html, /script|onerror|onclick|javascript:|<img/i);
  assert.match(html, /<h2>ok<\/h2>/);
});

async function upload(cookie, name, content, type = 'text/plain') {
  const form = new FormData();
  form.append('file', new Blob([content], { type }), name);
  const res = await fetch(`${base}/import`, { method: 'POST', headers: { cookie }, body: form });
  return { status: res.status, body: await res.json() };
}

test('import: .md and .txt become new editable documents; bad type and size are rejected', async () => {
  const cookie = await login('alice@demo.com');
  const md = await upload(cookie, 'notes.md', '# Heading\n\nSome **bold** text\n\n- one\n- two\n');
  assert.equal(md.status, 201);
  assert.equal(md.body.document.title, 'notes');
  assert.match(md.body.document.content, /<h1>Heading<\/h1>/);
  assert.match(md.body.document.content, /<strong>bold<\/strong>/);
  assert.match(md.body.document.content, /<ul>/);

  const txt = await upload(cookie, 'plain.txt', 'line one\nline two\n\n<b>second</b> para');
  assert.equal(txt.status, 201);
  assert.match(txt.body.document.content, /<p>line one<br \/>line two<\/p><p>&lt;b&gt;second&lt;\/b&gt; para<\/p>/);

  const docx = await upload(
    cookie,
    'brief.docx',
    readFileSync(new URL('../samples/sample.docx', import.meta.url)),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  assert.equal(docx.status, 201);
  assert.match(docx.body.document.content, /<h1>Project brief<\/h1>/);
  assert.match(docx.body.document.content, /<strong>bold<\/strong>/);

  const fakeDocx = await upload(cookie, 'broken.docx', 'not a zip');
  assert.equal(fakeDocx.status, 422);

  const exe = await upload(cookie, 'virus.exe', 'MZ');
  assert.equal(exe.status, 415);
  assert.match(exe.body.error, /Supported: .txt, .md, .docx/);

  const big = await upload(cookie, 'big.txt', 'a'.repeat(1024 * 1024 + 10));
  assert.equal(big.status, 413);
});

test('export: readers can download md/html/docx with a safe filename; outsiders get 403', async () => {
  const aliceCookie = await login('alice@demo.com');
  const alice = client(aliceCookie);
  const carolCookie = await login('carol@demo.com');
  const { body } = await alice('POST', '/documents', {
    title: 'Q1 "Plan" / v2',
    content: '<h1>Plan</h1><p>Some <strong>bold</strong> and <u>under</u></p><ul><li><p>one</p></li></ul><ol><li><p>first</p></li></ol>',
  });
  const id = body.document.id;

  const md = await fetch(`${base}/documents/${id}/export?format=md`, { headers: { cookie: aliceCookie } });
  assert.equal(md.status, 200);
  assert.match(md.headers.get('content-disposition'), /attachment; filename="Q1-Plan-v2\.md"/);
  const mdText = await md.text();
  assert.match(mdText, /^# Plan/m);
  assert.match(mdText, /\*\*bold\*\*/);
  assert.match(mdText, /^-\s+one/m);
  assert.match(mdText, /^1\.\s+first/m);

  const html = await fetch(`${base}/documents/${id}/export?format=html`, { headers: { cookie: aliceCookie } });
  assert.match(await html.text(), /<title>Q1 &quot;Plan&quot; \/ v2<\/title>[\s\S]*<h1>Plan<\/h1>/);

  const docx = await fetch(`${base}/documents/${id}/export?format=docx`, { headers: { cookie: aliceCookie } });
  assert.equal(docx.status, 200);
  const buf = Buffer.from(await docx.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK', 'docx is a zip');

  assert.equal((await fetch(`${base}/documents/${id}/export?format=pdf`, { headers: { cookie: aliceCookie } })).status, 400);
  assert.equal((await fetch(`${base}/documents/${id}/export?format=md`, { headers: { cookie: carolCookie } })).status, 403);

  // list includes snippet + sharedWith
  await alice('POST', `/documents/${id}/shares`, { email: 'bob@demo.com', role: 'view' });
  const list = (await alice('GET', '/documents')).body.owned.find((d) => d.id === id);
  assert.match(list.snippet, /^Plan Some bold and under one first$/);
  assert.deepEqual(list.sharedWith, [{ name: 'Bob Collaborator', email: 'bob@demo.com', role: 'view' }]);
});

test('search: ?q= filters by title or text, only within documents the user can access', async () => {
  const alice = client(await login('alice@demo.com'));
  const carol = client(await login('carol@demo.com'));
  await alice('POST', '/documents', { title: 'Zebra roadmap', content: '<p>stripes</p>' });
  await alice('POST', '/documents', { title: 'Other', content: '<p>mentions zebra in the body</p>' });
  await alice('POST', '/documents', { title: '100% done_list', content: '<p>x</p>' });
  const hits = (await alice('GET', '/documents?q=zebra')).body.owned.map((d) => d.title).sort();
  assert.deepEqual(hits, ['Other', 'Zebra roadmap']);
  // wildcards are literal
  assert.deepEqual((await alice('GET', '/documents?q=%25')).body.owned.map((d) => d.title), ['100% done_list']);
  // Carol cannot find Alice's documents
  const c = (await carol('GET', '/documents?q=zebra')).body;
  assert.equal(c.owned.length + c.shared.length, 0);
});
