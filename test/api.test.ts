import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createMemoryPool } from '../server/memdb.ts';
import { createApp } from '../server/app.ts';
import { migrate } from '../server/db.ts';

let server: Server;
let base: string;

// Response bodies are checked field by field with assert, so they stay loosely typed here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

before(async () => {
  const db = createMemoryPool();
  await migrate(db);
  const app = createApp({ db, sessionSecret: 'test-secret', rateLimitPerMin: 10_000 });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
after(() => server.close());

async function login(email: string): Promise<string> {
  const res = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(res.status, 200);
  return (res.headers.get('set-cookie') ?? '').split(';')[0];
}

function client(cookie: string) {
  return async (method: string, path: string, body?: unknown): Promise<{ status: number; body: Json }> => {
    const res = await fetch(base + path, {
      method,
      headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: (await res.json()) as Json };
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
  assert.ok(aliceList.body.owned.some((d: Json) => d.id === id));
  const bobList = await bob('GET', '/documents');
  assert.ok(bobList.body.shared.some((d: Json) => d.id === id && d.owner === 'alice@demo.com'));
  assert.ok(!bobList.body.owned.some((d: Json) => d.id === id));

  // Bob (edit) can save, Carol (view) cannot
  assert.equal((await bob('PATCH', `/documents/${id}`, { content: '<p>edited by bob</p>' })).status, 200);
  assert.equal((await carol('PATCH', `/documents/${id}`, { content: '<p>nope</p>' })).status, 403);
  assert.equal((await carol('GET', `/documents/${id}`)).body.document.content, '<p>edited by bob</p>');

  // Revoking access takes effect immediately
  const bobUserId = (await alice('GET', `/documents/${id}`)).body.document.shares.find(
    (s: Json) => s.email === 'bob@demo.com',
  ).user_id;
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
    content:
      '<p onclick="alert(1)">hi<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a></p><h2>ok</h2>',
  });
  const html = body.document.content;
  assert.doesNotMatch(html, /script|onerror|onclick|javascript:|<img/i);
  assert.match(html, /<h2>ok<\/h2>/);
});

async function upload(
  cookie: string,
  name: string,
  content: string | Buffer,
  type = 'text/plain',
): Promise<{ status: number; body: Json }> {
  const form = new FormData();
  form.append('file', new Blob([content], { type }), name);
  const res = await fetch(`${base}/import`, { method: 'POST', headers: { cookie }, body: form });
  return { status: res.status, body: (await res.json()) as Json };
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
    content:
      '<h1>Plan</h1><p>Some <strong>bold</strong> and <u>under</u></p><ul><li><p>one</p></li></ul><ol><li><p>first</p></li></ol>',
  });
  const id = body.document.id;

  const md = await fetch(`${base}/documents/${id}/export?format=md`, { headers: { cookie: aliceCookie } });
  assert.equal(md.status, 200);
  assert.match(md.headers.get('content-disposition') ?? '', /attachment; filename="Q1-Plan-v2\.md"/);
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

  assert.equal(
    (await fetch(`${base}/documents/${id}/export?format=pdf`, { headers: { cookie: aliceCookie } })).status,
    400,
  );
  assert.equal(
    (await fetch(`${base}/documents/${id}/export?format=md`, { headers: { cookie: carolCookie } })).status,
    403,
  );

  // list includes snippet + sharedWith
  await alice('POST', `/documents/${id}/shares`, { email: 'bob@demo.com', role: 'view' });
  const list = (await alice('GET', '/documents')).body.owned.find((d: Json) => d.id === id);
  assert.match(list.snippet, /^Plan Some bold and under one first$/);
  assert.deepEqual(list.sharedWith, [{ name: 'Bob Collaborator', email: 'bob@demo.com', role: 'view' }]);
});

test('search: ?q= filters by title or text, only within documents the user can access', async () => {
  const alice = client(await login('alice@demo.com'));
  const carol = client(await login('carol@demo.com'));
  await alice('POST', '/documents', { title: 'Zebra roadmap', content: '<p>stripes</p>' });
  await alice('POST', '/documents', { title: 'Other', content: '<p>mentions zebra in the body</p>' });
  await alice('POST', '/documents', { title: '100% done_list', content: '<p>x</p>' });
  const hits = (await alice('GET', '/documents?q=zebra')).body.owned.map((d: Json) => d.title).sort();
  assert.deepEqual(hits, ['Other', 'Zebra roadmap']);
  // wildcards are literal
  assert.deepEqual(
    (await alice('GET', '/documents?q=%25')).body.owned.map((d: Json) => d.title),
    ['100% done_list'],
  );
  // Carol cannot find Alice's documents
  const c = (await carol('GET', '/documents?q=zebra')).body;
  assert.equal(c.owned.length + c.shared.length, 0);
});

test('errors are JSON with a request id; unknown API routes are 404', async () => {
  const res = await fetch(`${base}/no-such-route`);
  assert.equal(res.status, 404);
  const body = (await res.json()) as Json;
  assert.equal(body.error, 'Not found');
  assert.match(body.requestId, /^[0-9a-f-]{36}$/);
  assert.equal(res.headers.get('x-request-id'), body.requestId);
  const bad = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  });
  assert.equal(bad.status, 400);
  assert.equal(((await bad.json()) as Json).error, 'Invalid JSON body');
});

test('rate limiting answers 429 with a JSON error', async () => {
  const limited = createApp({ db: createMemoryPool(), sessionSecret: 'test-secret', rateLimitPerMin: 1 }).listen(0);
  try {
    const url = `http://127.0.0.1:${(limited.address() as AddressInfo).port}/api/me`;
    assert.equal((await fetch(url)).status, 401);
    const res = await fetch(url);
    assert.equal(res.status, 429);
    assert.match(((await res.json()) as Json).error, /Too many requests/);
  } finally {
    limited.close();
  }
});

test('concurrent edits: a save based on a stale version gets 409 with the latest; nothing is lost', async () => {
  const alice = client(await login('alice@demo.com'));
  const bob = client(await login('bob@demo.com'));
  const { body } = await alice('POST', '/documents', { title: 'Shared', content: '<p>v1</p>' });
  const id = body.document.id;
  assert.equal(body.document.version, 1);
  await alice('POST', `/documents/${id}/shares`, { email: 'bob@demo.com', role: 'edit' });

  // Both start from version 1. Bob saves first.
  const bobSave = await bob('PATCH', `/documents/${id}`, { content: '<p>bob</p>', baseVersion: 1 });
  assert.equal(bobSave.status, 200);
  assert.equal(bobSave.body.version, 2);

  // Alice's save is based on version 1: refused, and she gets Bob's text to resolve with.
  const stale = await alice('PATCH', `/documents/${id}`, { content: '<p>alice</p>', baseVersion: 1 });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.latest.version, 2);
  assert.equal(stale.body.latest.content, '<p>bob</p>');
  assert.equal(stale.body.latest.updatedBy.name, 'Bob Collaborator');
  assert.equal((await alice('GET', `/documents/${id}`)).body.document.content, '<p>bob</p>');

  // "Keep mine": retry on the latest version.
  const keep = await alice('PATCH', `/documents/${id}`, { content: '<p>alice</p>', baseVersion: 2 });
  assert.equal(keep.status, 200);
  assert.equal(keep.body.version, 3);
  const v = await bob('GET', `/documents/${id}/version`);
  assert.deepEqual([v.body.version, v.body.updatedBy.email], [3, 'alice@demo.com']);
});

test('presence: editors see each other; outsiders get 403', async () => {
  const alice = client(await login('alice@demo.com'));
  const bob = client(await login('bob@demo.com'));
  const carol = client(await login('carol@demo.com'));
  const { body } = await alice('POST', '/documents', { title: 'Presence' });
  const id = body.document.id;
  await alice('POST', `/documents/${id}/shares`, { email: 'bob@demo.com', role: 'view' });

  assert.deepEqual((await alice('POST', `/documents/${id}/presence`)).body.editors, []);
  const bobBeat = await bob('POST', `/documents/${id}/presence`);
  assert.equal(bobBeat.status, 200);
  assert.deepEqual(bobBeat.body.editors, [{ name: 'Alice Owner', email: 'alice@demo.com' }]);
  assert.equal(bobBeat.body.version, 1);
  const aliceBeat = await alice('POST', `/documents/${id}/presence`);
  assert.deepEqual(aliceBeat.body.editors, [{ name: 'Bob Collaborator', email: 'bob@demo.com' }]);

  assert.equal((await carol('POST', `/documents/${id}/presence`)).status, 403);
  assert.equal((await carol('GET', `/documents/${id}/version`)).status, 403);

  assert.equal((await bob('DELETE', `/documents/${id}/presence`)).status, 200);
  assert.deepEqual((await alice('POST', `/documents/${id}/presence`)).body.editors, []);
});

test('delete: only the owner can delete (403 otherwise); afterwards it is gone (404) for everyone', async () => {
  const alice = client(await login('alice@demo.com'));
  const bob = client(await login('bob@demo.com'));
  const carol = client(await login('carol@demo.com'));
  const id = (await alice('POST', '/documents', { title: 'To delete' })).body.document.id;
  await alice('POST', `/documents/${id}/shares`, { email: 'bob@demo.com', role: 'edit' });

  assert.equal((await bob('DELETE', `/documents/${id}`)).status, 403);
  assert.equal((await carol('DELETE', `/documents/${id}`)).status, 403);
  assert.equal((await alice('DELETE', `/documents/${id}`)).status, 200);

  assert.equal((await alice('GET', `/documents/${id}`)).status, 404);
  assert.equal((await bob('GET', `/documents/${id}`)).status, 404);
  assert.equal((await alice('DELETE', `/documents/${id}`)).status, 404);
  assert.ok(!(await alice('GET', '/documents')).body.owned.some((d: Json) => d.id === id));
  assert.ok(!(await bob('GET', '/documents')).body.shared.some((d: Json) => d.id === id));
});

test('remove from my list: a shared user drops their own share; the document stays for the owner', async () => {
  const alice = client(await login('alice@demo.com'));
  const bob = client(await login('bob@demo.com'));
  const carol = client(await login('carol@demo.com'));
  const id = (await alice('POST', '/documents', { title: 'Shared then left' })).body.document.id;
  await alice('POST', `/documents/${id}/shares`, { email: 'bob@demo.com', role: 'view' });

  assert.equal((await carol('DELETE', `/documents/${id}/shares/me`)).status, 403);
  assert.equal((await alice('DELETE', `/documents/${id}/shares/me`)).status, 400);
  assert.equal((await bob('DELETE', `/documents/${id}/shares/me`)).status, 200);

  assert.ok(!(await bob('GET', '/documents')).body.shared.some((d: Json) => d.id === id));
  assert.equal((await bob('GET', `/documents/${id}`)).status, 403);
  const own = await alice('GET', `/documents/${id}`);
  assert.equal(own.status, 200);
  assert.deepEqual(own.body.document.shares, []);
});
