/**
 * diagnostics.js — `/doctor` self-check for Second Brain v2
 *
 * Runs cheap, read-only checks and returns a beautifully formatted
 * Telegram HTML report so any new user can verify their setup in one tap.
 */
import { api, db } from 'sdk';
import { eq, and, sql } from 'sdk/db';
import { settings, actions, financials, entities, archiveNotes } from '../schema.js';
import { getSetting, getOwnerId } from './config.js';
import { escapeHtml } from './telegram.js';
import { getCurrentContext, toPersianDigits } from './persian.js';

/**
 * @param {number} userId - caller id (not used for reads, kept for future checks)
 * @param {number} chatId - chat id (not used for reads, kept for future checks)
 * @returns {Promise<string>} Telegram-safe HTML report
 */
export async function runDoctor(userId, chatId) {
  const checks = [];
  const add = (ok, title, detail, hint) => {
    checks.push({ ok, title, detail, hint });
  };

  // 1) Database connectivity & schema migration
  try {
    const [settingRow, actionsCount, financesCount, entitiesCount, notesCount] = await Promise.all([
      db.select().from(settings).limit(1).all(),
      db.$count(actions),
      db.$count(financials),
      db.$count(entities),
      db.$count(archiveNotes),
    ]);
    const totalRows =
      (actionsCount || 0) + (financesCount || 0) + (entitiesCount || 0) + (notesCount || 0);
    add(
      true,
      'دیتابیس و جداول',
      `متصل است • ${toPersianDigits(totalRows)} رکورد فعال`,
      null
    );
    void settingRow;
  } catch (err) {
    add(
      false,
      'دیتابیس و جداول',
      'اتصال یا جداول برقرار نیست',
      'یک بار <code>npm run migrate</code> را اجرا کن و دوباره تست کن.'
    );
  }

  // 2) Telegram Bot API
  let botUsername = '';
  try {
    const me = await api.getMe();
    botUsername = me?.username ? `@${me.username}` : 'ربات';
    add(true, 'اتصال به Bot API تلگرام', `فعال • ${escapeHtml(botUsername)}`, null);
  } catch (err) {
    add(
      false,
      'اتصال به Bot API تلگرام',
      'پاسخ نداد',
      'توکن ربات یا اتصال سرورلس را بررسی کن.'
    );
  }

  // 3) Webhook health (if available)
  try {
    const info = await api.getWebhookInfo({});
    const pending = Number(info?.pending_update_count || 0);
    const hasError = Boolean(info?.last_error_message);
    if (hasError) {
      add(
        false,
        'وب‌هوک تلگرام',
        `خطای اخیر: ${escapeHtml(String(info.last_error_message).slice(0, 80))}`,
        'دستور <code>npx tgcloud webhook sync</code> را اجرا کن.'
      );
    } else {
      add(
        true,
        'وب‌هوک تلگرام',
        `سالم • ${toPersianDigits(pending)} آپدیت در صف`,
        null
      );
    }
  } catch (err) {
    // Non-fatal: some runtimes may not expose getWebhookInfo
  }

  // 4) AI provider & key
  try {
    const provider = (await getSetting('ai_provider')) || 'gemini';
    const geminiKey = await getSetting('gemini_api_key');
    const openRouterKey = await getSetting('openrouter_api_key');
    const model =
      provider === 'openrouter'
        ? (await getSetting('openrouter_model')) || 'deepseek/deepseek-chat'
        : (await getSetting('gemini_model')) || 'gemini-3-flash-preview';

    const hasKey = provider === 'openrouter' ? Boolean(openRouterKey) : Boolean(geminiKey);
    if (hasKey) {
      add(
        true,
        'هوش مصنوعی',
        `${escapeHtml(provider)} • مدل <code>${escapeHtml(model)}</code> • کلید ثبت شده`,
        provider === 'openrouter' && !geminiKey
          ? 'ویس و عکس فقط با کلید Gemini کار می‌کنند؛ برای منشی چندوجهی <code>/set_gemini &lt;KEY&gt;</code> را هم ثبت کن.'
          : null
      );
    } else {
      add(
        false,
        'هوش مصنوعی',
        `کلید ${escapeHtml(provider)} تنظیم نشده`,
        'کلید رایگان Gemini را از Google AI Studio بگیر و با <code>/set_gemini &lt;KEY&gt;</code> ثبت کن.'
      );
    }
  } catch (err) {
    add(
      false,
      'هوش مصنوعی',
      'خواندن تنظیمات ممکن نشد',
      'با <code>/status</code> وضعیت را بررسی کن.'
    );
  }

  // 5) Owner & access control
  try {
    const ownerId = await getOwnerId();
    add(
      Boolean(ownerId),
      'کنترل دسترسی',
      ownerId ? `مالک: <code>${escapeHtml(ownerId)}</code>` : 'مالک ثبت نشده',
      ownerId ? null : 'یک بار در چت خصوصی <code>/start</code> بفرست.'
    );
  } catch (err) {
    add(false, 'کنترل دسترسی', 'نامشخص', 'settings را بررسی کن.');
  }

  // 6) Mini App URL
  try {
    const miniUrl = await getSetting('mini_app_url');
    if (miniUrl && String(miniUrl).startsWith('https://')) {
      add(true, 'داشبورد مینی‌اپ', `تنظیم شده • ${escapeHtml(miniUrl)}`, null);
    } else {
      add(
        false,
        'داشبورد مینی‌اپ',
        'آدرس ثبت نشده',
        'آدرس چاپ‌شده در خروجی <code>npm run deploy</code> را با <code>/set_miniapp &lt;URL&gt;</code> ثبت کن.'
      );
    }
  } catch (err) {
    add(false, 'داشبورد مینی‌اپ', 'نامشخص', null);
  }

  // 7) Reminders queue
  try {
    const now = Math.floor(Date.now() / 1000);
    const [pending, due] = await Promise.all([
      db.$count(actions, eq(actions.isCompleted, 0)),
      db.$count(
        actions,
        and(
          eq(actions.isCompleted, 0),
          eq(actions.isNotified, 0),
          sql`${actions.dueTimestamp} IS NOT NULL`,
          sql`${actions.dueTimestamp} <= ${now}`
        )
      ),
    ]);
    add(
      true,
      'یادآورها و کارها',
      `${toPersianDigits(pending || 0)} کار باز • ${toPersianDigits(due || 0)} سررسید گذشته در صف ارسال`,
      due > 0
        ? 'ارسال in-band با اولین پیام یا cron بعدی انجام می‌شود؛ برای ارسال خودکار، workflow <code>cron.yml</code> را فعال نگه دار.'
        : null
    );
  } catch (err) {
    add(false, 'یادآورها و کارها', 'خواندن صف ممکن نشد', 'جداول را migrate کن.');
  }

  // 8) Scheduler workflow reminder
  add(
    true,
    'زمان‌بندی خودکار',
    'یادآورها با GitHub Actions (هر ۵ دقیقه) + ارسال in-band',
    'اگر ورک‌فلو <code>cron.yml</code> غیرفعال باشد، یادآورها با اولین پیام بعدی ارسال می‌شوند.'
  );

  // Build report
  let dateCtx = null;
  try {
    dateCtx = getCurrentContext();
  } catch {
    // ignore
  }

  const okCount = checks.filter((c) => c.ok).length;
  const failCount = checks.length - okCount;
  const header = failCount === 0
    ? `🩺 <b>گزارش سلامت Second Brain v2</b> — همه‌چیز سبز است ✅`
    : `🩺 <b>گزارش سلامت Second Brain v2</b> — ${toPersianDigits(failCount)} مورد نیاز به بررسی`;

  const lines = checks.map((c) => {
    const icon = c.ok ? '✅' : '⚠️';
    const detail = c.detail ? ` — ${c.detail}` : '';
    const hint = !c.ok && c.hint ? `\n   ↳ <i>${c.hint}</i>` : '';
    return `${icon} <b>${c.title}</b>${detail}${hint}`;
  });

  const footerParts = [];
  if (dateCtx?.persianFull) footerParts.push(`🗓 ${escapeHtml(dateCtx.persianFull)}`);
  if (dateCtx?.tehranTime) footerParts.push(`🕒 ${escapeHtml(dateCtx.tehranTime)}`);
  const footer = footerParts.length ? `\n\n<i>${footerParts.join(' • ')}</i>` : '';

  return `${header}\n\n${lines.join('\n')}${footer}`;
}
