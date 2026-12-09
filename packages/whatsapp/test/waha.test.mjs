import test from 'node:test';
import assert from 'node:assert/strict';
import { sendReportDocument } from '../dist/index.js';

const config = { provider: 'waha', phoneNumberId: '', accessToken: '', templateName: '', wahaBaseUrl: 'http://waha.internal:3000', wahaApiKey: 'test-key', wahaSession: 'default' };
const input = { to: '+628123456789', pdf: Buffer.from('PDF DEMO'), filename: 'demo.pdf', bodyParameters: ['Laporan DEMO'], caption: '*Laporan*\nRingkasan PDF' };

test('WAHA requires WORKING and does not submit a file while QR pairing is pending', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ status: 'SCAN_QR_CODE' }); };
  try {
    const result = await sendReportDocument(input, config);
    assert.equal(result.status, 'failed');
    assert.equal(result.errorCode, 'WAHA_SESSION_NOT_READY');
    assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});

test('WAHA submits PDF bytes privately and records only provider message ID as submitted', async () => {
  const original = globalThis.fetch;
  let sent;
  const presence = [];
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/sessions/')) return Response.json({ status: 'WORKING' });
    if (String(url).endsWith('/presence')) {
      presence.push(JSON.parse(options.body));
      return Response.json({});
    }
    sent = { url, options, body: JSON.parse(options.body) };
    return Response.json({ id: 'true_demo_123' });
  };
  try {
    const result = await sendReportDocument(input, config);
    assert.equal(result.status, 'submitted');
    assert.equal(result.waMessageId, 'true_demo_123');
    assert.equal(sent.body.file.data, input.pdf.toString('base64'));
    assert.equal(sent.body.chatId, '628123456789@c.us');
    assert.equal(sent.body.caption, input.caption);
    assert.deepEqual(presence.map(item => item.presence), ['typing', 'paused']);
    assert.equal(sent.options.headers['X-Api-Key'], config.wahaApiKey);
    assert.equal(sent.url, 'http://waha.internal:3000/api/sendFile');
  } finally { globalThis.fetch = original; }
});

test('WAHA network errors are uncertain so automatic retries cannot duplicate a send', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/sessions/')) return Response.json({ status: 'WORKING' });
    if (String(url).endsWith('/presence')) return Response.json({});
    throw new Error('timeout');
  };
  try {
    const result = await sendReportDocument(input, config);
    assert.equal(result.status, 'uncertain');
    assert.equal(result.errorCode, 'WAHA_NETWORK_UNCERTAIN');
  } finally { globalThis.fetch = original; }
});
