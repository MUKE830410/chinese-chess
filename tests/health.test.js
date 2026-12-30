import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../server/app.js';

let server;
let baseUrl;

before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test('GET /healthz 返回 200 和 status=ok', async () => {
  const response = await fetch(`${baseUrl}/healthz`);
  assert.equal(response.status, 200);

  const body = await response.json();
  assert.equal(body.status, 'ok');
});

test('GET / 返回首页 HTML', async () => {
  const response = await fetch(`${baseUrl}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /text\/html/);

  const html = await response.text();
  assert.match(html, /中国象棋大作业/);
  assert.match(html, /id="board"/);
});

test('GET /shared/rules.js 返回浏览器可用的规则模块', async () => {
  const response = await fetch(`${baseUrl}/shared/rules.js`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /javascript/);

  const source = await response.text();
  assert.match(source, /export class Game/);
});

test('GET /shared/engine.js 返回浏览器可用的 AI 模块', async () => {
  const response = await fetch(`${baseUrl}/shared/engine.js`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /javascript/);

  const source = await response.text();
  assert.match(source, /export function findBestMove/);
});

test('未知路径返回 404 JSON', async () => {
  const response = await fetch(`${baseUrl}/no-such-page`);
  assert.equal(response.status, 404);

  const body = await response.json();
  assert.equal(body.error, 'NOT_FOUND');
});
