import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toPersianDigits,
  toEnglishDigits,
  normalizePersianText,
  normalizeTopicKey,
  formatAmount,
  gregorianToJalali,
  jalaliToGregorian,
  tehranToUnixSeconds,
  unixSecondsToTehran,
  computeDueTimestamp,
  parseIranianBankSms,
} from '../tgcloud/lib/persian.js';

test('Persian & Arabic numerals conversion and normalization', () => {
  assert.equal(toPersianDigits('1405/08/20'), '۱۴۰۵/۰۸/۲۰');
  assert.equal(toEnglishDigits('۱۴۰۵/۰۸/۲۰'), '1405/08/20');
  assert.equal(toEnglishDigits('١٢٣٤٥'), '12345');

  // Arabic Yeh/Kaf and ZWNJ normalization
  const raw = 'بانك ملت\u200cمن و پاسپورت‌هاي علی';
  assert.equal(normalizePersianText(raw), 'بانک ملت من و پاسپورت های علی');

  // Topic key normalization
  assert.equal(normalizeTopicKey('وضعیت پاسپورت من!'), 'وضعیت_پاسپورت_من');
});

test('Currency amount formatting in Persian digits', () => {
  assert.equal(formatAmount(0), '۰');
  assert.equal(formatAmount(500000), '۵۰۰٬۰۰۰');
  assert.equal(formatAmount(-2500000), '-۲٬۵۰۰٬۰۰۰');
});

test('Bidirectional Jalali <-> Gregorian calendar accuracy', () => {
  // Nowruz 1405 -> 2026-03-21
  const g1 = jalaliToGregorian(1405, 1, 1);
  assert.deepEqual(g1, { gy: 2026, gm: 3, gd: 21 });

  const j1 = gregorianToJalali(2026, 3, 21);
  assert.deepEqual(j1, { jy: 1405, jm: 1, jd: 1 });

  // 2026-11-23 -> 1405/09/02 (2 Azar 1405)
  const j2 = gregorianToJalali(2026, 11, 23);
  assert.deepEqual(j2, { jy: 1405, jm: 9, jd: 2 });
  const g2 = jalaliToGregorian(j2.jy, j2.jm, j2.jd);
  assert.deepEqual(g2, { gy: 2026, gm: 11, gd: 23 });
});

test('Tehran timezone (UTC+03:30) timestamp round-trip and due date computation', () => {
  const unix = tehranToUnixSeconds(2026, 11, 23, 10, 30);
  const parts = unixSecondsToTehran(unix);
  assert.equal(parts.gy, 2026);
  assert.equal(parts.gm, 11);
  assert.equal(parts.gd, 23);
  assert.equal(parts.jy, 1405);
  assert.equal(parts.jm, 9);
  assert.equal(parts.jd, 2);
  assert.equal(parts.hour, 10);
  assert.equal(parts.minute, 30);

  // Relative minutes
  const rel = computeDueTimestamp({ relativeMinutes: 15 }, unix);
  assert.equal(rel.dueTimestamp, unix + 15 * 60);

  // Explicit Jalali date + time
  const jal = computeDueTimestamp({ jalaliDate: '1405/09/05', timeStr: '20:00' }, unix);
  const jalParts = unixSecondsToTehran(jal.dueTimestamp);
  assert.equal(jalParts.jy, 1405);
  assert.equal(jalParts.jm, 9);
  assert.equal(jalParts.jd, 5);
  assert.equal(jalParts.hour, 20);
  assert.equal(jalParts.minute, 0);

  // Natural Persian relative "فردا ساعت ۹ صبح"
  const tom = computeDueTimestamp({ dueAt: 'فردا ساعت ۹ صبح' }, unix);
  const tomParts = unixSecondsToTehran(tom.dueTimestamp);
  assert.equal(tomParts.jd, 3);
  assert.equal(tomParts.hour, 9);
});

test('Iranian Bank SMS Parser & automatic Rial-to-Toman conversion (/10)', () => {
  const samanSms =
    'بانک سامان\nبرداشت: ۵,۰۰۰,۰۰۰ ریال\nاز حساب 824...\nمانده: ۳۵,۰۰۰,۰۰۰ ریال\n1405/09/02-14:20';
  const parsed1 = parseIranianBankSms(samanSms);
  assert.ok(parsed1);
  assert.equal(parsed1.bankName, 'سامان');
  assert.equal(parsed1.type, 'expense');
  assert.equal(parsed1.amountTomans, 500000); // 5,000,000 Rials -> 500,000 Tomans
  assert.equal(parsed1.balanceTomans, 3500000); // 35,000,000 Rials -> 3,500,000 Tomans

  const bluSms =
    'بلوبانک\nواریز به حساب\nمبلغ: ۲۵,۰۰۰,۰۰۰ ریال\nموجودی: ۱۲۰,۰۰۰,۰۰۰ ریال';
  const parsed2 = parseIranianBankSms(bluSms);
  assert.ok(parsed2);
  assert.equal(parsed2.bankName, 'بلو');
  assert.equal(parsed2.type, 'income');
  assert.equal(parsed2.amountTomans, 2500000);
  assert.equal(parsed2.balanceTomans, 12000000);
});

