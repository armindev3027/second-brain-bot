/**
 * telegram.js — Bulletproof HTML Messaging, Binary/Base64 Utilities & Keyboards
 */

/**
 * Escapes arbitrary user or AI text so it can be safely embedded inside Telegram HTML
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Converts common Markdown bold/code produced by LLMs into safe Telegram HTML,
 * while escaping stray '<', '>', and '&' that would crash Telegram's parser.
 */
export function toSafeTelegramHtml(rawText) {
  if (!rawText) return '';
  let text = String(rawText);

  // Escape raw &, <, > first, then restore intentional safe tags if present
  text = escapeHtml(text);

  // Restore basic safe HTML tags if the caller or template explicitly used them
  text = text
    .replace(/&lt;(\/?(?:b|i|u|s|code|pre|blockquote))&gt;/gi, '<$1>')
    .replace(/&lt;a href=&quot;([^&]+)&quot;&gt;([\s\S]*?)&lt;\/a&gt;/gi, '<a href="$1">$2</a>');

  // Convert Markdown **bold** or *bold* and `code` if present
  text = text
    .replace(/\*\*([^\n*]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>');

  return text;
}

/**
 * Strips all HTML tags for fallback plain-text sending
 */
export function stripHtmlTags(htmlText) {
  if (!htmlText) return '';
  return String(htmlText)
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

/**
 * Sends a message using HTML parse_mode with automatic fallback to plain text
 * if Telegram rejects malformed entities (Zero-Crash Guarantee).
 */
export async function sendSafeMessage(api, params) {
  const safeHtml = toSafeTelegramHtml(params.text || '');
  try {
    return await api.sendMessage({
      ...params,
      text: safeHtml,
      parse_mode: 'HTML',
    });
  } catch (err) {
    // Fallback to plain text if entity parsing failed
    const plain = stripHtmlTags(safeHtml);
    const { parse_mode, ...rest } = params;
    return await api.sendMessage({
      ...rest,
      text: plain,
    });
  }
}

/**
 * Edits a message using HTML parse_mode with automatic fallback and ignore for "message is not modified"
 */
export async function editSafeMessage(api, params) {
  const safeHtml = toSafeTelegramHtml(params.text || '');
  try {
    return await api.editMessageText({
      ...params,
      text: safeHtml,
      parse_mode: 'HTML',
    });
  } catch (err) {
    if (err?.description && /message is not modified/i.test(err.description)) {
      return null;
    }
    try {
      const plain = stripHtmlTags(safeHtml);
      const { parse_mode, ...rest } = params;
      return await api.editMessageText({
        ...rest,
        text: plain,
      });
    } catch {
      return null;
    }
  }
}

/**
 * Pure JS Uint8Array -> Base64 encoder (Safe for serverless V8 isolates without Node Buffer)
 */
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function uint8ArrayToBase64(bytes) {
  if (!bytes || bytes.length === 0) return '';
  const uint8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let result = '';
  const len = uint8.length;
  let i = 0;

  while (i < len) {
    const a = uint8[i++];
    const b = i < len ? uint8[i++] : 0;
    const c = i < len ? uint8[i++] : 0;
    const triplet = (a << 16) | (b << 8) | c;

    result += B64_CHARS[(triplet >> 18) & 0x3f];
    result += B64_CHARS[(triplet >> 12) & 0x3f];
    result += i - 2 < len ? B64_CHARS[(triplet >> 6) & 0x3f] : '=';
    result += i - 1 < len ? B64_CHARS[triplet & 0x3f] : '=';
  }

  // Fix padding accurately based on remainder
  const rem = len % 3;
  if (rem === 1) {
    result = result.slice(0, -2) + '==';
  } else if (rem === 2) {
    result = result.slice(0, -1) + '=';
  }
  return result;
}

/**
 * Native Telegram Reply Keyboard for personal companion
 */
export function getCompanionKeyboard(miniAppUrl = '') {
  const rows = [
    [{ text: '🔄 چت جدید' }, { text: '📊 خلاصه مالی' }],
    [{ text: '⏰ موعدها و کارها' }, { text: '🤝 بدهی‌ها و طلب‌ها' }],
    [{ text: '👥 اشخاص و یادداشت‌ها' }, { text: '⚡ مدل و مصرف توکن' }],
  ];

  // Note: We use a regular text button on the Reply Keyboard instead of a reply-keyboard web_app,
  // because Telegram does NOT pass `initData` to reply-keyboard web_apps (only to Inline Keyboard web_app and ChatMenuButton).
  if (miniAppUrl && String(miniAppUrl).startsWith('https://')) {
    rows.unshift([{ text: '📱 داشبورد گرافیکی مغز دوم' }]);
  }

  return {
    keyboard: rows,
    resize_keyboard: true,
    is_persistent: true,
  };
}
