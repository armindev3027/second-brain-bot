/**
 * persian.js — Deterministic Persian Text Normalizer, Numerals, Currency & Jalali Calendar Engine
 */

export const CATEGORY_INFO = {
  debt: { label: 'بدهی / طلب', emoji: '🤝' },
  receivable: { label: 'طلب از دیگران', emoji: '🟢' },
  expense: { label: 'خرج و هزینه', emoji: '💸' },
  income: { label: 'درآمد / واریزی', emoji: '💰' },
  transfer: { label: 'انتقال بین‌بانکی', emoji: '🔄' },
  reminder: { label: 'یادآوری / موعد', emoji: '⏰' },
  task: { label: 'کار و تسک', emoji: '📌' },
  meeting: { label: 'جلسه و قرار', emoji: '📅' },
  academic: { label: 'درسی و دانشگاهی', emoji: '📚' },
  note: { label: 'یادداشت و ایده', emoji: '📝' },
  location: { label: 'مکان اشیاء و مدارک', emoji: '📍' },
  credential: { label: 'اطلاعات و رمزها', emoji: '🔐' },
  general: { label: 'عمومی', emoji: '📌' },
};

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export const JALALI_MONTH_NAMES = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

/**
 * Converts English or Arabic digits to Persian digits
 */
export function toPersianDigits(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)])
    .replace(/[٠-٩]/g, (d) => PERSIAN_DIGITS[d.charCodeAt(0) - 0x0660]);
}

/**
 * Converts Persian or Arabic digits to standard English digits
 */
export function toEnglishDigits(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/**
 * Normalizes Persian text for fast, deterministic search & matching:
 * - Unifies Arabic Yeh/Kaf to Persian Yeh/Kaf
 * - Converts Persian/Arabic digits to English digits
 * - Replaces ZWNJ (نیم‌فاصله) with standard space and collapses spaces
 * - Strips Arabic diacritics
 */
export function normalizePersianText(str) {
  if (!str) return '';
  return toEnglishDigits(String(str))
    .replace(/[يىئ]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/[إأآ]/g, 'ا')
    .replace(/[\u064B-\u065F\u0670]/g, '') // Strip diacritics
    .replace(/\u200c/g, ' ') // Half-space to normal space
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes a topicKey (e.g. "محل پاسپورت" -> "محل_پاسپورت")
 */
export function normalizeTopicKey(rawKey) {
  if (!rawKey) return null;
  const cleaned = normalizePersianText(rawKey)
    .toLowerCase()
    .replace(/[^\w\u0600-\u06FF\s_]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return cleaned || null;
}

/**
 * Format numbers with comma separator in Persian digits (e.g. 500000 -> "۵۰۰٬۰۰۰")
 */
export function formatAmount(num) {
  if (num === null || num === undefined || isNaN(Number(num))) return '۰';
  const n = Math.round(Number(num));
  if (n === 0) return '۰';
  const sign = n < 0 ? '-' : '';
  const formatted = Math.abs(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return sign + toPersianDigits(formatted);
}

// ==========================================================
// Pure JS Jalali <-> Gregorian Conversion (Zero Dependencies)
// ==========================================================

export function gregorianToJalali(gy, gm, gd) {
  gy = parseInt(gy, 10);
  gm = parseInt(gm, 10);
  gd = parseInt(gd, 10);
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  gy -= gy <= 1600 ? 621 : 1600;
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) -
    80 +
    gd +
    g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return { jy, jm, jd };
}

export function jalaliToGregorian(jy, jm, jd) {
  jy = parseInt(jy, 10);
  jm = parseInt(jm, 10);
  jd = parseInt(jd, 10);
  let gy = jy <= 979 ? 621 : 1600;
  jy -= jy <= 979 ? 0 : 979;
  let days =
    365 * jy +
    Math.floor(jy / 33) * 8 +
    Math.floor(((jy % 33) + 3) / 4) +
    78 +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  gy += 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const sal_a = [
    0,
    31,
    (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  let gm;
  for (gm = 0; gm < 13; gm++) {
    const v = sal_a[gm];
    if (gd <= v) break;
    gd -= v;
  }
  return { gy, gm, gd };
}

/**
 * Convert a Tehran wall-clock date/time (Gregorian components) to Unix timestamp (seconds)
 * Tehran standard time is UTC+03:30 (+210 minutes = 12600 seconds)
 */
export function tehranToUnixSeconds(gy, gm, gd, hour = 9, minute = 0) {
  const utcMs = Date.UTC(gy, gm - 1, gd, hour, minute, 0);
  return Math.floor(utcMs / 1000) - 12600;
}

/**
 * Extracts Tehran wall-clock components from a Unix timestamp (seconds)
 */
export function unixSecondsToTehran(unixSec) {
  const tehranMs = (unixSec + 12600) * 1000;
  const d = new Date(tehranMs);
  const gy = d.getUTCFullYear();
  const gm = d.getUTCMonth() + 1;
  const gd = d.getUTCDate();
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const { jy, jm, jd } = gregorianToJalali(gy, gm, gd);
  return { gy, gm, gd, jy, jm, jd, hour, minute };
}

/**
 * Format date timestamp to readable Persian string in Tehran timezone
 */
export function formatPersianDate(date) {
  if (!date) return '';
  try {
    const unixSec =
      typeof date === 'number'
        ? date > 1e11
          ? Math.floor(date / 1000)
          : date
        : Math.floor(new Date(date).getTime() / 1000);
    if (isNaN(unixSec)) return String(date);
    const t = unixSecondsToTehran(unixSec);
    const monthName = JALALI_MONTH_NAMES[t.jm - 1] || String(t.jm);
    const hh = String(t.hour).padStart(2, '0');
    const mm = String(t.minute).padStart(2, '0');
    return toPersianDigits(`${t.jd} ${monthName} ${t.jy} ساعت ${hh}:${mm}`);
  } catch {
    return String(date);
  }
}

/**
 * Get current temporal context for AI prompt in Tehran timezone
 */
export function getCurrentContext(nowDate = new Date()) {
  const unixNow = Math.floor(nowDate.getTime() / 1000);
  const t = unixSecondsToTehran(unixNow);
  const monthName = JALALI_MONTH_NAMES[t.jm - 1] || '';

  const weekdays = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
  const tehranWallDate = new Date((unixNow + 12600) * 1000);
  const weekday = weekdays[tehranWallDate.getUTCDay()] || '';

  const hh = String(t.hour).padStart(2, '0');
  const mm = String(t.minute).padStart(2, '0');
  const tehranTime = toPersianDigits(`${hh}:${mm}`);
  const jalaliSlash = `${t.jy}/${String(t.jm).padStart(2, '0')}/${String(t.jd).padStart(2, '0')}`;
  const persianFull = toPersianDigits(`${weekday} ${t.jd} ${monthName} ${t.jy}`);
  const gregorian = `${t.gy}-${String(t.gm).padStart(2, '0')}-${String(t.gd).padStart(2, '0')}`;

  return {
    now: nowDate,
    unixNow,
    persianFull,
    jalaliSlash,
    jalali: { jy: t.jy, jm: t.jm, jd: t.jd },
    weekday,
    tehranTime,
    gregorian,
  };
}

/**
 * Deterministically computes Unix timestamp (seconds) and human-readable dueAt string
 * from structured AI output or natural Persian date/time text.
 */
export function computeDueTimestamp(input = {}, nowUnix = Math.floor(Date.now() / 1000)) {
  const {
    relativeMinutes,
    jalaliDate,
    gregorianDate,
    timeStr,
    dueAt,
    dueTimestamp,
  } = input;

  const nowTehran = unixSecondsToTehran(nowUnix);

  // Helper to parse "HH:MM" or Persian time string
  function parseTime(str, defaultHour = 9, defaultMin = 0) {
    if (!str) return { hour: defaultHour, minute: defaultMin, found: false };
    const clean = toEnglishDigits(String(str));
    const colonMatch = clean.match(/(\d{1,2})\s*:\s*(\d{1,2})/);
    if (colonMatch) {
      let h = parseInt(colonMatch[1], 10);
      const m = parseInt(colonMatch[2], 10);
      if (/عصر|شب|بعد\s*از\s*ظهر/.test(clean) && h < 12) h += 12;
      return { hour: Math.min(23, Math.max(0, h)), minute: Math.min(59, Math.max(0, m)), found: true };
    }
    const hourOnlyMatch = clean.match(/(?:ساعت\s*)?(\d{1,2})(?:\s*(صبح|عصر|شب|ظهر|بعد\s*از\s*ظهر))?/);
    if (hourOnlyMatch) {
      let h = parseInt(hourOnlyMatch[1], 10);
      const period = hourOnlyMatch[2] || '';
      if (/عصر|شب|بعد\s*از\s*ظهر/.test(period) && h < 12) h += 12;
      return { hour: Math.min(23, Math.max(0, h)), minute: 0, found: true };
    }
    return { hour: defaultHour, minute: defaultMin, found: false };
  }

  // 1. Explicit relativeMinutes (e.g. 3 minutes from now, 120 minutes from now)
  if (relativeMinutes !== undefined && relativeMinutes !== null && Number(relativeMinutes) > 0) {
    const targetUnix = nowUnix + Math.round(Number(relativeMinutes) * 60);
    return {
      dueTimestamp: targetUnix,
      dueAt: formatPersianDate(targetUnix),
    };
  }

  // 2. Explicit Jalali Date ("1405/08/20" or "08/20" or "۲۰ آبان")
  if (jalaliDate) {
    const cleanJ = toEnglishDigits(String(jalaliDate)).trim();
    const slashMatch = cleanJ.match(/(?:(\d{4})[\/\-])?(\d{1,2})[\/\-](\d{1,2})/);
    if (slashMatch) {
      const jy = slashMatch[1] ? parseInt(slashMatch[1], 10) : nowTehran.jy;
      const jm = parseInt(slashMatch[2], 10);
      const jd = parseInt(slashMatch[3], 10);
      const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
      const t = parseTime(timeStr || dueAt, 9, 0);
      const targetUnix = tehranToUnixSeconds(gy, gm, gd, t.hour, t.minute);
      return {
        dueTimestamp: targetUnix,
        dueAt: formatPersianDate(targetUnix),
      };
    }

    // Check Named Persian Month (e.g. "20 آبان")
    for (let i = 0; i < JALALI_MONTH_NAMES.length; i++) {
      const mName = JALALI_MONTH_NAMES[i];
      if (cleanJ.includes(mName)) {
        const dayMatch = cleanJ.match(/(\d{1,2})/);
        const jd = dayMatch ? parseInt(dayMatch[1], 10) : 1;
        const jm = i + 1;
        let jy = nowTehran.jy;
        if (jm < nowTehran.jm || (jm === nowTehran.jm && jd < nowTehran.jd)) {
          jy += 1;
        }
        const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
        const t = parseTime(timeStr || dueAt, 9, 0);
        const targetUnix = tehranToUnixSeconds(gy, gm, gd, t.hour, t.minute);
        return {
          dueTimestamp: targetUnix,
          dueAt: formatPersianDate(targetUnix),
        };
      }
    }
  }

  // 3. Explicit Gregorian Date ("2026-11-24")
  if (gregorianDate) {
    const cleanG = toEnglishDigits(String(gregorianDate)).trim();
    const gMatch = cleanG.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (gMatch) {
      const gy = parseInt(gMatch[1], 10);
      const gm = parseInt(gMatch[2], 10);
      const gd = parseInt(gMatch[3], 10);
      const t = parseTime(timeStr || dueAt, 9, 0);
      const targetUnix = tehranToUnixSeconds(gy, gm, gd, t.hour, t.minute);
      return {
        dueTimestamp: targetUnix,
        dueAt: formatPersianDate(targetUnix),
      };
    }
  }

  // 4. Parse natural Persian text in dueAt or timeStr
  const combinedText = toEnglishDigits(`${dueAt || ''} ${timeStr || ''}`).trim();
  if (combinedText) {
    // Check relative minutes/hours in text
    const minMatch = combinedText.match(/(\d+)\s*دقیقه/);
    if (minMatch) {
      const mins = parseInt(minMatch[1], 10);
      const targetUnix = nowUnix + mins * 60;
      return { dueTimestamp: targetUnix, dueAt: formatPersianDate(targetUnix) };
    }

    const hrMatch = combinedText.match(/(\d+)\s*ساعت\s*(?:دیگه|دیگر|بعد)/);
    if (hrMatch) {
      const hrs = parseInt(hrMatch[1], 10);
      const targetUnix = nowUnix + hrs * 3600;
      return { dueTimestamp: targetUnix, dueAt: formatPersianDate(targetUnix) };
    }

    // Check Named Persian Month inside dueAt
    for (let i = 0; i < JALALI_MONTH_NAMES.length; i++) {
      const mName = JALALI_MONTH_NAMES[i];
      if (combinedText.includes(mName)) {
        const dayMatch = combinedText.match(/(\d{1,2})\s*' + mName/) || combinedText.match(/(\d{1,2})/);
        const jd = dayMatch ? parseInt(dayMatch[1], 10) : 1;
        const jm = i + 1;
        let jy = nowTehran.jy;
        if (jm < nowTehran.jm || (jm === nowTehran.jm && jd < nowTehran.jd)) {
          jy += 1;
        }
        const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
        const t = parseTime(combinedText, 9, 0);
        const targetUnix = tehranToUnixSeconds(gy, gm, gd, t.hour, t.minute);
        return { dueTimestamp: targetUnix, dueAt: formatPersianDate(targetUnix) };
      }
    }

    // Check "پس‌فردا" / "فردا" / "امروز" / "امشب" or time of day
    let dayOffset = 0;
    if (/پس\s*فردا/.test(combinedText)) {
      dayOffset = 2;
    } else if (/فردا/.test(combinedText)) {
      dayOffset = 1;
    }

    const t = parseTime(combinedText, 9, 0);
    if (dayOffset > 0 || t.found) {
      const baseDate = new Date(Date.UTC(nowTehran.gy, nowTehran.gm - 1, nowTehran.gd + dayOffset));
      let targetUnix = tehranToUnixSeconds(
        baseDate.getUTCFullYear(),
        baseDate.getUTCMonth() + 1,
        baseDate.getUTCDate(),
        t.hour,
        t.minute
      );
      // If user said a time today that has already passed, schedule for tomorrow
      if (dayOffset === 0 && targetUnix <= nowUnix) {
        targetUnix += 86400;
      }
      return {
        dueTimestamp: targetUnix,
        dueAt: formatPersianDate(targetUnix),
      };
    }
  }

  // 5. Valid explicit future dueTimestamp from AI
  if (dueTimestamp && Number(dueTimestamp) > nowUnix) {
    const ts = Math.floor(Number(dueTimestamp));
    return {
      dueTimestamp: ts,
      dueAt: dueAt || formatPersianDate(ts),
    };
  }

  // 6. Default fallback: if it's a task without specific time, schedule 1 hour ahead or keep readable dueAt
  const fallbackTs = nowUnix + 3600;
  return {
    dueTimestamp: fallbackTs,
    dueAt: dueAt || formatPersianDate(fallbackTs),
  };
}

/**
 * Deterministic Iranian Bank SMS Parser & Rial-to-Toman Converter
 * Detects standard Iranian bank SMS formats (where amounts and balances are in Rials)
 * and extracts normalized Toman amounts (divided by 10) to prevent 10x accounting errors.
 */
export function parseIranianBankSms(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const norm = normalizePersianText(rawText);

  // Check if message looks like an Iranian bank SMS
  const hasBankKeyword =
    /(?:مانده|موجودی)\s*[:\-]?\s*[\d,٬]+/i.test(norm) &&
    /(?:برداشت|واریز|خرید|انتقال|حساب|کارت|بانک|بلو|ریال)/i.test(norm);

  if (!hasBankKeyword) return null;

  const isExplicitRial = /ریال|ريال|rial/i.test(norm);
  const isExplicitToman = /تومان|تومن/i.test(norm);
  // In Iranian bank SMS, if 'مانده:' is present and 'تومان' is not explicitly written, currency is Rials
  const divideByTen = isExplicitRial || !isExplicitToman;

  const parseNum = (str) => {
    if (!str) return null;
    const digits = str.replace(/[^\d]/g, '');
    if (!digits) return null;
    const val = Number(digits);
    if (!isFinite(val) || val <= 0) return null;
    return divideByTen ? Math.round(val / 10) : val;
  };

  // Extract remaining balance (مانده / موجودی)
  const balMatch = norm.match(/(?:مانده|موجودی)\s*[:\-]?\s*([\d,٬.]+)/);
  const balanceTomans = balMatch ? parseNum(balMatch[1]) : null;

  // Determine transaction type (income vs expense)
  const isIncome = /(?:واریز|بستانکار|افزایش|\+\s*[\d,٬]{4,})/.test(norm) && !/برداشت|خرید|کسر|بدهکار/.test(norm);
  const type = isIncome ? 'income' : 'expense';

  // Extract transaction amount
  let amountTomans = null;
  const amtMatch =
    norm.match(/(?:مبلغ|برداشت|واریز|خرید|کسر|انتقال)\s*[:\-]?\s*([\d,٬.]+)\s*(?:ریال|تومان)?/) ||
    norm.match(/([+\-]\s*[\d,٬.]{4,})/);

  if (amtMatch) {
    amountTomans = parseNum(amtMatch[1]);
  }

  // Detect bank name
  const banks = [
    'بلو', 'سامان', 'ملت', 'ملی', 'صادرات', 'تجارت', 'سپه', 'پاسارگاد',
    'پارسیان', 'خاورمیانه', 'سینا', 'کشاورزی', 'مسکن', 'رسالت', 'مهر ایران',
    'آینده', 'شهر', 'گردشگری', 'رفاه', 'کارآفرین',
  ];
  let bankName = null;
  for (const b of banks) {
    if (norm.includes(normalizePersianText(b))) {
      bankName = b;
      break;
    }
  }

  if (!amountTomans && !balanceTomans) return null;

  return {
    isBankSms: true,
    bankName,
    type,
    amountTomans,
    balanceTomans,
    wasRialConverted: divideByTen,
  };
}

