import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  toSafeTelegramHtml,
  stripHtmlTags,
  uint8ArrayToBase64,
  getCompanionKeyboard,
} from '../tgcloud/lib/telegram.js';

test('HTML escaping and safe Telegram HTML formatting', () => {
  const unsafe = 'مبلغ <500_000> & *تست* با **بولد** و `کد` و <b>تگ مجاز</b>';
  const safe = toSafeTelegramHtml(unsafe);

  // Raw <500_000> and & must be escaped
  assert.ok(safe.includes('&lt;500_000&gt;'));
  assert.ok(safe.includes('&amp;'));
  // Intentional <b>, **bold**, and `code` must be valid HTML tags
  assert.ok(safe.includes('<b>بولد</b>'));
  assert.ok(safe.includes('<code>کد</code>'));
  assert.ok(safe.includes('<b>تگ مجاز</b>'));

  const stripped = stripHtmlTags(safe);
  assert.ok(stripped.includes('<500_000>'));
  assert.ok(!stripped.includes('<b>'));
});

test('Pure JS Uint8Array to Base64 encoding for Multimodal Voice & Photos', () => {
  const sampleText = 'Second Brain Multimodal Voice & Receipt Test 1405';
  const bytes = new TextEncoder().encode(sampleText);
  const b64 = uint8ArrayToBase64(bytes);
  const expected = Buffer.from(sampleText, 'utf8').toString('base64');
  assert.equal(b64, expected);

  // Test 1-byte and 2-byte padding cases
  assert.equal(uint8ArrayToBase64(new Uint8Array([65])), Buffer.from([65]).toString('base64'));
  assert.equal(
    uint8ArrayToBase64(new Uint8Array([65, 66])),
    Buffer.from([65, 66]).toString('base64')
  );
  assert.equal(
    uint8ArrayToBase64(new Uint8Array([65, 66, 67])),
    Buffer.from([65, 66, 67]).toString('base64')
  );
});

test('Companion reply keyboard with and without Mini App URL', () => {
  const kb1 = getCompanionKeyboard();
  assert.equal(kb1.keyboard.length, 3);

  const kb2 = getCompanionKeyboard('https://app12345.tgcloud.ai/');
  assert.equal(kb2.keyboard.length, 4);
  assert.equal(kb2.keyboard[0][0].text, '📱 داشبورد گرافیکی مغز دوم');
});
