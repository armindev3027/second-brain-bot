/**
 * persian.js — Helpers for Persian numerals, currency formatting, and dates
 */

// Category metadata: labels and emojis
export const CATEGORY_INFO = {
  debt: { label: 'بدهی / طلب', emoji: '🤝' },
  expense: { label: 'خرج و هزینه', emoji: '💸' },
  income: { label: 'درآمد / واریزی', emoji: '💰' },
  reminder: { label: 'یادآوری / موعد', emoji: '⏰' },
  academic: { label: 'درسی و دانشگاهی', emoji: '📚' },
  note: { label: 'یادداشت و ایده', emoji: '📝' },
  general: { label: 'عمومی', emoji: '📌' },
};

/**
 * Format numbers with comma separator (e.g. 500000 -> "500,000")
 */
export function formatAmount(num) {
  if (!num || isNaN(num)) return '۰';
  return Number(num).toLocaleString('fa-IR');
}

/**
 * Converts English digits to Persian digits
 */
export function toPersianDigits(str) {
  if (str === null || str === undefined) return '';
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(str).replace(/[0-9]/g, (d) => persianDigits[Number(d)]);
}

/**
 * Format date timestamp to readable Persian string in Tehran timezone
 */
export function formatPersianDate(date) {
  if (!date) return '';
  try {
    const d = typeof date === 'number' ? new Date(date * 1000) : new Date(date);
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return String(date);
  }
}

/**
 * Get current temporal context for AI prompt in Tehran timezone
 */
export function getCurrentContext() {
  const now = new Date();

  let persianFull = '';
  let weekday = '';
  let tehranTime = '';
  let gregorian = '';

  try {
    persianFull = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'Asia/Tehran',
      dateStyle: 'full',
      timeStyle: 'short',
    }).format(now);

    weekday = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'Asia/Tehran',
      weekday: 'long',
    }).format(now);

    tehranTime = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);

    gregorian = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    persianFull = now.toISOString();
    weekday = '';
    tehranTime = '';
    gregorian = now.toISOString().split('T')[0];
  }

  return {
    now,
    unixNow: Math.floor(now.getTime() / 1000),
    persianFull,
    weekday,
    tehranTime,
    gregorian,
  };
}
