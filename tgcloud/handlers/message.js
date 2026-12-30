// handlers/message.js — Personal Companion, Multimodal Secretary & Intelligent Second Brain
import { api, InputFile } from 'sdk';
import {
  setSetting,
  getSetting,
  getOwnerId,
  isUserAuthorized,
  isDuplicateUpdate,
} from '../lib/config.js';
import { processUserMessageWithAI } from '../lib/gemini.js';
import {
  startNewSession,
  getFinancialSummaryPaginated,
  getActionsPaginatedReport,
  getDebtsPaginatedReport,
  getPeopleAndNotesPaginatedReport,
  getTokenUsageReport,
  checkAndDeliverDueReminders,
  exportUserBackupJson,
  importUserBackupJson,
  generateDailyBriefing,
} from '../lib/archivist.js';
import { toPersianDigits } from '../lib/persian.js';
import { getWeather } from '../lib/weather.js';
import { getUserSetting, setUserSetting } from '../lib/config.js';
import {
  escapeHtml,
  sendSafeMessage,
  uint8ArrayToBase64,
  getCompanionKeyboard,
} from '../lib/telegram.js';
import { runDoctor } from '../lib/diagnostics.js';

export { getCompanionKeyboard };

export default async function (message, ctx) {
  if (!message || !message.chat) return;

  const chatId = message.chat.id;
  const userId = message.from ? message.from.id : chatId;
  const updateId = ctx?.update?.update_id;

  // 1. Authorization check (Single owner & whitelist protection)
  const auth = await isUserAuthorized(userId);
  if (!auth.authorized) {
    // Stealth Mode: Complete silent drop for strangers / unauthorized users.
    return;
  }

  // 2. Idempotency Guard: Ignore duplicate webhook retries from Telegram
  if (updateId && (await isDuplicateUpdate(updateId, userId))) {
    return;
  }

  const miniAppUrl = await getSetting('mini_app_url');
  const mainKeyboard = getCompanionKeyboard(miniAppUrl);

  // First-run automatic owner claim
  if (auth.unconfigured) {
    await setSetting('owner_id', String(userId));
    await sendSafeMessage(api, {
      chat_id: chatId,
      text:
        `👑 <b>تبریک!</b>\n` +
        `شما به عنوان مالک انحصاری این مغز دوم ثبت شدید (شناسه: <code>${userId}</code>).\n` +
        `از این پس ربات در حالت خصوصی کامل فقط به شما پاسخ می‌دهد.\n\n` +
        `🔑 <b>گام بعدی:</b> کلید هوش مصنوعی خود را با دستور زیر ثبت کنید:\n` +
        `<code>/set_gemini AIzaSy...</code>`,
      reply_markup: mainKeyboard,
    });
  }

  let rawText = (message.text || message.caption || '').trim();

  // Enrich forwarded messages automatically
  if (
    rawText &&
    (message.forward_origin || message.forward_from || message.forward_from_chat || message.forward_date)
  ) {
    const senderTitle =
      message.forward_from?.first_name ||
      message.forward_from_chat?.title ||
      'منبع دیگر';
    rawText = `[پیام فورواردشده از ${senderTitle}]:\n${rawText}`;
  }

  // ID command
  if (rawText === '/myid' || rawText === '/id') {
    await sendSafeMessage(api, {
      chat_id: chatId,
      text: `🆔 شناسه تلگرام شما:\n<code>${userId}</code>`,
    });
    return;
  }

  // 0. Instant in-band check for overdue reminders
  try {
    await checkAndDeliverDueReminders(api, userId, chatId);
  } catch (remErr) {
    console.warn('In-band reminder check error:', remErr);
  }

  // 1. Fast Zero-Token Reply Keyboard Actions
  if (rawText === '📱 داشبورد گرافیکی مغز دوم' || rawText === '/app' || rawText === '/dashboard') {
    const appUrl = miniAppUrl;
    if (!appUrl) {
      await sendSafeMessage(api, {
        chat_id: chatId,
        text:
          `📱 <b>داشبورد گرافیکی هنوز متصل نشده است.</b>\n\n` +
          `بعد از اولین <code>npm run deploy</code>، آدرسی که در خروجی دستور چاپ می‌شود را با دستور زیر ثبت کنید:\n` +
          `<code>/set_miniapp https://app&lt;APP_ID&gt;.tgcloud.ai/</code>`,
        reply_markup: mainKeyboard,
      });
      return;
    }
    try {
      await api.setChatMenuButton({
        chat_id: chatId,
        menu_button: {
          type: 'web_app',
          text: '📱 مغز دوم',
          web_app: { url: appUrl },
        },
      });
    } catch {
      // non-fatal
    }
    await sendSafeMessage(api, {
      chat_id: chatId,
      text:
        `📱 <b>داشبورد گرافیکی مغز دوم (نسخه وب‌اپ)</b>\n\n` +
        `برای ورود با احراز هویت امن تلگرام، روی دکمه شیشه‌ای زیر کلیک کنید (یا از دکمه آبی <b>«📱 مغز دوم»</b> در کنار کادر پیام استفاده کنید):`,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: '🚀 ورود به داشبورد گرافیکی مغز دوم',
              web_app: { url: appUrl },
            },
          ],
        ],
      },
    });
    return;
  }

  if (rawText === '🔄 چت جدید') {
    await startNewSession(userId);
    await sendSafeMessage(api, {
      chat_id: chatId,
      text: `حله! حافظه موقت پاک شد. بریم سراغ موضوع جدید، بفرما.`,
      reply_markup: mainKeyboard,
    });
    return;
  }

  if (rawText === '📊 خلاصه مالی') {
    const rep = await getFinancialSummaryPaginated(userId, 1);
    await sendSafeMessage(api, {
      chat_id: chatId,
      text: rep.text,
      reply_markup: rep.keyboard,
    });
    return;
  }

  if (rawText === '⏰ موعدها و کارها') {
    const rep = await getActionsPaginatedReport(userId, 1, 'active');
    await sendSafeMessage(api, {
      chat_id: chatId,
      text: rep.text,
      reply_markup: rep.keyboard,
    });
    return;
  }

  if (rawText === '🤝 بدهی‌ها و طلب‌ها') {
    const rep = await getDebtsPaginatedReport(userId, 1, 'all');
    await sendSafeMessage(api, {
      chat_id: chatId,
      text: rep.text,
      reply_markup: rep.keyboard,
    });
    return;
  }

  if (rawText === '👥 اشخاص و یادداشت‌ها') {
    const rep = await getPeopleAndNotesPaginatedReport(userId, 1, 'people');
    await sendSafeMessage(api, {
      chat_id: chatId,
      text: rep.text,
      reply_markup: rep.keyboard,
    });
    return;
  }

  if (rawText === '⚡ مدل و مصرف توکن') {
    const report = await getTokenUsageReport(userId);
    await sendSafeMessage(api, {
      chat_id: chatId,
      text: report.text,
      reply_markup: report.keyboard,
    });
    return;
  }

  // 2. Slash Command Handlers
  if (rawText.startsWith('/')) {
    const parts = rawText.split(/\s+/);
    const command = parts[0].toLowerCase().split('@')[0];
    const args = rawText.slice(parts[0].length).trim();

    if (command === '/start' || command === '/help') {
      try {
        await api.setMyCommands({
          commands: [
            { command: 'app', description: 'باز کردن داشبورد گرافیکی مینی‌اپ' },
            { command: 'new', description: 'شروع گفتگوی جدید (ریست حافظه کوتاه‌مدت)' },
            { command: 'finances', description: 'خلاصه حساب‌وکتاب مالی و بانک‌ها' },
            { command: 'reminders', description: 'کارها و یادآوری‌ها' },
            { command: 'debts', description: 'بدهی‌ها و طلب‌ها' },
            { command: 'people', description: 'پرونده اشخاص و روابط گراف' },
            { command: 'notes', description: 'بایگانی یادداشت‌ها و مکان اشیاء' },
            { command: 'weather', description: 'وضعیت دقیق آب‌وهوا و تغییر شهر' },
            { command: 'briefing', description: 'گزارش و بریفینگ روزانه (کارها، هوا، مالی)' },
            { command: 'backup', description: 'دانلود فایل بکاپ کامل JSON' },
            { command: 'status', description: 'وضعیت سیستم و مدل هوش مصنوعی' },
            { command: 'doctor', description: 'بررسی سلامت کامل ربات و رفع اشکال' },
          ],
        });
        if (miniAppUrl) {
          await api.setChatMenuButton({
            chat_id: chatId,
            menu_button: {
              type: 'web_app',
              text: '📱 مغز دوم',
              web_app: { url: miniAppUrl },
            },
          });
        }
      } catch {
        // non-fatal
      }

      const hasKey =
        Boolean(await getSetting('gemini_api_key')) ||
        Boolean(await getSetting('openrouter_api_key'));

      let welcomeText = `سلام! همه‌چیز ردیفه و آماده‌ام. چه خبر؟ کاری، خرجی، ویسی یا قراری هست ثبت کنم؟`;
      if (!hasKey) {
        welcomeText +=
          `\n\n💡 <b>راهنمای شروع سریع:</b>\n` +
          `هنوز کلید هوش مصنوعی تنظیم نشده است. کلید رایگان Gemini را از Google AI Studio بگیرید و بفرستید:\n` +
          `<code>/set_gemini AIzaSy...</code>`;
      }

      await sendSafeMessage(api, {
        chat_id: chatId,
        text: welcomeText,
        reply_markup: mainKeyboard,
      });
      return;
    }

    if (command === '/new' || command === '/reset') {
      await startNewSession(userId);
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `حله! حافظه موقت پاک شد. بریم سراغ موضوع جدید، بفرما.`,
        reply_markup: mainKeyboard,
      });
      return;
    }

    if (command === '/finances' || command === '/expenses') {
      const rep = await getFinancialSummaryPaginated(userId, 1);
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: rep.text,
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (command === '/reminders' || command === '/tasks') {
      const rep = await getActionsPaginatedReport(userId, 1, 'active');
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: rep.text,
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (command === '/debts') {
      const rep = await getDebtsPaginatedReport(userId, 1, 'all');
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: rep.text,
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (command === '/people' || command === '/entities') {
      const rep = await getPeopleAndNotesPaginatedReport(userId, 1, 'people');
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: rep.text,
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (command === '/notes') {
      const rep = await getPeopleAndNotesPaginatedReport(userId, 1, 'notes');
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: rep.text,
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (command === '/weather' || command === '/hava') {
      const targetCity = args || (await getUserSetting(userId, 'default_city')) || 'تهران';
      if (args) {
        await setUserSetting(userId, 'default_city', args.trim());
        if (auth.isOwner) await setSetting('default_city', args.trim());
      }
      const weatherText = await getWeather(targetCity);
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `🌤 ${weatherText}\n\n<i>(برای تغییر شهر پیش‌فرض: <code>/weather شیراز</code> یا از داخل داشبورد مینی‌اپ شهر خود را انتخاب کنید)</i>`,
        reply_markup: mainKeyboard,
      });
      return;
    }

    if (command === '/briefing' || command === '/daily') {
      const city = (await getSetting('default_city')) || 'تهران';
      const briefingText = await generateDailyBriefing(userId, city);
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: briefingText,
        reply_markup: mainKeyboard,
      });
      return;
    }

    if (command === '/backup' || command === '/export') {
      const backupObj = await exportUserBackupJson(userId);
      const jsonStr = JSON.stringify(backupObj, null, 2);
      const bytes = new TextEncoder().encode(jsonStr);
      const filename = `second-brain-backup-${userId}-${new Date().toISOString().slice(0, 10)}.json`;

      await api.sendDocument({
        chat_id: chatId,
        document: new InputFile(bytes, filename, { type: 'application/json' }),
        caption: `📦 فایل بکاپ کامل مغز دوم شما (نسخه ۲.۰)\nبرای بازیابی، هر زمان کافیست همین فایل را در چت برای ربات بفرستید.`,
      });
      return;
    }

    if (command === '/restore' && !message.document) {
      await sendSafeMessage(api, {
        chat_id: chatId,
        text:
          `📥 <b>بازیابی اطلاعات از فایل بکاپ (Restore):</b>\n\n` +
          `کافیست فایل <code>.json</code> بکاپ خود را مستقیماً در همین چت ارسال کنید (یا از تب تنظیمات در داشبورد Mini App آپلود نمایید).\n` +
          `موتور بازیابی به صورت هوشمند از ثبت موارد تکراری جلوگیری می‌کند.`,
        reply_markup: mainKeyboard,
      });
      return;
    }

    if (command === '/usage' || command === '/models' || command === '/model') {
      const report = await getTokenUsageReport(userId);
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: report.text,
        reply_markup: report.keyboard,
      });
      return;
    }

    if (command === '/set_gemini') {
      if (!auth.isOwner) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: '⛔ فقط مالک ربات می‌تواند کلید هوش مصنوعی را تغییر دهد.',
        });
        return;
      }
      if (!args) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: `کلید گوگل جمینای را همراه دستور بفرستید:\n<code>/set_gemini AIza...</code>`,
        });
        return;
      }
      await setSetting('gemini_api_key', args);
      // Delete the message containing the secret key from chat history for security
      try {
        await api.deleteMessage({ chat_id: chatId, message_id: message.message_id });
      } catch {
        // non-fatal
      }
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `✅ کلید گوگل جمینای ذخیره شد (پیام حاوی کلید برای امنیت شما از چت پاک شد).`,
        reply_markup: mainKeyboard,
      });
      return;
    }

    if (command === '/set_openrouter') {
      if (!auth.isOwner) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: '⛔ فقط مالک ربات می‌تواند کلید هوش مصنوعی را تغییر دهد.',
        });
        return;
      }
      if (!args) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: `کلید OpenRouter را همراه دستور بفرستید:\n<code>/set_openrouter sk-or-v1-...</code>`,
        });
        return;
      }
      await setSetting('openrouter_api_key', args);
      await setSetting('ai_provider', 'openrouter');
      try {
        await api.deleteMessage({ chat_id: chatId, message_id: message.message_id });
      } catch {
        // non-fatal
      }
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `✅ کلید OpenRouter ذخیره شد و ارائه‌دهنده فعال روی OpenRouter تنظیم شد (پیام حاوی کلید پاک شد).`,
        reply_markup: mainKeyboard,
      });
      return;
    }

    if (command === '/set_miniapp') {
      if (!auth.isOwner) return;
      await setSetting('mini_app_url', args);
      const updatedKb = getCompanionKeyboard(args);
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: args
          ? `✅ آدرس داشبورد مینی‌اپ روی <code>${escapeHtml(args)}</code> تنظیم شد.`
          : `✅ دکمه مینی‌اپ از کیبورد برداشته شد.`,
        reply_markup: updatedKb,
      });
      return;
    }

    if (command === '/provider') {
      if (!auth.isOwner) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: '⛔ فقط مالک ربات می‌تواند ارائه‌دهنده را تغییر دهد.',
        });
        return;
      }
      const targetProvider = args.toLowerCase();
      if (targetProvider === 'openrouter' || targetProvider === 'gemini') {
        await setSetting('ai_provider', targetProvider);
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: `✅ ارائه‌دهنده هوش مصنوعی به <b>${
            targetProvider === 'openrouter' ? 'OpenRouter' : 'Google Gemini'
          }</b> تغییر یافت.`,
          reply_markup: mainKeyboard,
        });
        return;
      }
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `برای تغییر ارائه‌دهنده از دستور زیر استفاده کنید:\n<code>/provider gemini</code> یا <code>/provider openrouter</code>`,
      });
      return;
    }

    if (command === '/status') {
      const provider = (await getSetting('ai_provider')) || 'gemini';
      const geminiModel = (await getSetting('gemini_model')) || 'gemini-3-flash-preview';
      const openRouterModel = (await getSetting('openrouter_model')) || 'deepseek/deepseek-chat';
      const activeModel = provider === 'openrouter' ? openRouterModel : geminiModel;
      const ownerId = await getOwnerId();

      await sendSafeMessage(api, {
        chat_id: chatId,
        text:
          `🤖 <b>وضعیت سیستم Second Brain v2:</b>\n` +
          `• ارائه‌دهنده فعال: <b>${escapeHtml(provider)}</b>\n` +
          `• مدل فعال: <code>${escapeHtml(activeModel)}</code>\n` +
          `• مالک ربات: <code>${escapeHtml(ownerId || 'ثبت نشده')}</code>\n` +
          `• معماری حافظه: گراف دانش + روتر $O(1)$\n` +
          `• وضعیت سرور: آنلاین و سرورلس`,
        reply_markup: mainKeyboard,
      });
      return;
    }

    if (command === '/doctor') {
      if (!auth.isOwner) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: '⛔ گزارش تشخیصی فقط برای مالک ربات در دسترس است.',
        });
        return;
      }
      const report = await runDoctor(userId, chatId);
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: report,
        reply_markup: mainKeyboard,
      });
      return;
    }

    if (command === '/owner' || command === '/users') {
      const ownerId = await getOwnerId();
      const allowed = (await getSetting('allowed_users')) || '';
      const allowedText = allowed
        ? allowed
            .split(',')
            .map((id) => `<code>${escapeHtml(id.trim())}</code>`)
            .join(', ')
        : 'هیچ کاربری افزوده نشده است.';
      await sendSafeMessage(api, {
        chat_id: chatId,
        text:
          `👑 <b>مالک ربات:</b> <code>${escapeHtml(ownerId || 'تعیین نشده')}</code>\n` +
          `👥 <b>کاربران مجاز دیگر:</b>\n${allowedText}\n\n` +
          `⚙️ <b>دستورات مدیریت دسترسی:</b>\n` +
          `• افزودن کاربر: <code>/add_user &lt;user_id&gt;</code>\n` +
          `• حذف کاربر: <code>/remove_user &lt;user_id&gt;</code>\n` +
          `• انتقال مالکیت: <code>/set_owner &lt;user_id&gt;</code>`,
      });
      return;
    }

    if (command === '/add_user') {
      if (!auth.isOwner) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: '⛔ فقط مالک ربات می‌تواند کاربر جدید اضافه کند.',
        });
        return;
      }
      if (!args) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: 'شناسه عددی تلگرام کاربر را ارسال کنید:\n<code>/add_user 12345678</code>',
        });
        return;
      }
      const targetId = args.trim();
      const current = (await getSetting('allowed_users')) || '';
      const list = current
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!list.includes(targetId)) {
        list.push(targetId);
        await setSetting('allowed_users', list.join(','));
      }
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `✅ کاربر با شناسه <code>${escapeHtml(targetId)}</code> به لیست مجاز افزوده شد.`,
      });
      return;
    }

    if (command === '/remove_user') {
      if (!auth.isOwner) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: '⛔ فقط مالک ربات می‌تواند کاربر را حذف کند.',
        });
        return;
      }
      if (!args) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: 'شناسه عددی کاربر را ارسال کنید:\n<code>/remove_user 12345678</code>',
        });
        return;
      }
      const targetId = args.trim();
      const current = (await getSetting('allowed_users')) || '';
      const list = current
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && s !== targetId);
      await setSetting('allowed_users', list.join(','));
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `✅ کاربر <code>${escapeHtml(targetId)}</code> از لیست مجاز حذف شد.`,
      });
      return;
    }

    if (command === '/set_owner') {
      if (!auth.isOwner) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: '⛔ فقط مالک فعلی می‌تواند مالکیت ربات را انتقال دهد.',
        });
        return;
      }
      if (!args) {
        await sendSafeMessage(api, {
          chat_id: chatId,
          text: 'شناسه عددی مالک جدید را وارد کنید:\n<code>/set_owner 12345678</code>',
        });
        return;
      }
      const newOwnerId = args.trim();
      await setSetting('owner_id', newOwnerId);
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `✅ مالکیت ربات به شناسه <code>${escapeHtml(newOwnerId)}</code> منتقل شد.`,
      });
      return;
    }
  }

  // 2.5 Backup JSON File Restore Handler (when user uploads a .json document)
  if (
    message.document &&
    (message.document.file_name?.toLowerCase().endsWith('.json') ||
      rawText.toLowerCase().startsWith('/restore'))
  ) {
    try {
      const docBytes = await api.getFileContent(message.document.file_id);
      const jsonText = new TextDecoder('utf-8').decode(docBytes);
      const res = await importUserBackupJson(userId, jsonText);
      const c = res.counts;

      await sendSafeMessage(api, {
        chat_id: chatId,
        text:
          `✅ <b>بازیابی بکاپ با موفقیت و بدون خطا انجام شد!</b>\n\n` +
          `🏦 حساب‌های بانکی بروزشده: <b>${toPersianDigits(c.accounts)}</b>\n` +
          `👥 اشخاص و شرکت‌ها: <b>${toPersianDigits(c.entities)}</b>\n` +
          `🔗 روابط گراف دانش: <b>${toPersianDigits(c.relations)}</b>\n` +
          `💰 تراکنش‌های مالی جدید: <b>${toPersianDigits(c.financials)}</b>\n` +
          `⏰ یادآورها و کارهای جدید: <b>${toPersianDigits(c.actions)}</b>\n` +
          `🗂 یادداشت‌های جدید: <b>${toPersianDigits(c.notes)}</b>\n` +
          `🧠 فکت‌های پروفایل: <b>${toPersianDigits(c.userProfile)}</b>\n` +
          `🛡 موارد تکراری نادیده گرفته‌شده: <b>${toPersianDigits(c.skippedDuplicates)}</b>`,
        reply_markup: mainKeyboard,
      });
    } catch (restoreErr) {
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `⚠️ <b>خطا در بازیابی فایل بکاپ:</b>\n<code>${escapeHtml(restoreErr.message)}</code>\n<i>(هیچ تغییری در دیتابیس فعلی ایجاد نشد)</i>`,
        reply_markup: mainKeyboard,
      });
    }
    return;
  }

  // 3. Multimodal Media Extraction (Voice Notes, Audio, Photo Receipts)
  let mediaAttachment = null;

  if (Array.isArray(message.photo) && message.photo.length > 0) {
    const largestPhoto = message.photo[message.photo.length - 1];
    const photoFileId = largestPhoto.file_id;
    try {
      const bytes = await api.getFileContent(photoFileId);
      const base64Data = uint8ArrayToBase64(bytes);
      mediaAttachment = {
        mimeType: 'image/jpeg',
        base64Data,
        photoFileId,
      };
    } catch (fileErr) {
      console.warn('Could not fetch photo content:', fileErr.message);
    }
  } else if (message.voice || message.audio) {
    const voiceObj = message.voice || message.audio;
    const voiceFileId = voiceObj.file_id;
    try {
      const bytes = await api.getFileContent(voiceFileId);
      const base64Data = uint8ArrayToBase64(bytes);
      mediaAttachment = {
        mimeType: voiceObj.mime_type || 'audio/ogg',
        base64Data,
        photoFileId: null,
      };
    } catch (fileErr) {
      console.warn('Could not fetch voice content:', fileErr.message);
    }
  }

  if (!rawText && !mediaAttachment) return;

  // 4. Natural Conversation, Multimodal OCR/Voice & Faceted Memory
  try {
    try {
      await api.sendChatAction({ chat_id: chatId, action: 'typing' });
    } catch {
      // non-fatal
    }

    const result = await processUserMessageWithAI(
      userId,
      chatId,
      rawText,
      api,
      null,
      mediaAttachment
    );

    // If media (photo/voice) created records, offer a 1-click inline Undo button
    let replyMarkup = mainKeyboard;
    if (mediaAttachment && result.undoTargets && result.undoTargets.length > 0) {
      const firstTarget = result.undoTargets[0];
      replyMarkup = {
        inline_keyboard: [
          [
            {
              text: '↩️ لغو و برگشت این ثبت (Undo)',
              callback_data: `undo:${firstTarget.type}:${firstTarget.id}`,
            },
          ],
        ],
      };
    }

    await sendSafeMessage(api, {
      chat_id: chatId,
      text: result.reply,
      reply_markup: replyMarkup,
    });
  } catch (err) {
    console.error('Error handling message:', err);
    const rawError = String(err?.message || 'خطای سرور');
    let friendlyText;
    if (/429|quota|RESOURCE_EXHAUSTED|rate.?limit|too many requests/i.test(rawError)) {
      friendlyText =
        `⏳ <b>سهمیه رایگان هوش مصنوعی فعلاً پر شده است.</b>\n` +
        `کمی بعد دوباره امتحان کن؛ یا با <code>/provider</code> ارائه‌دهنده/مدل را عوض کن.\n` +
        `<i>جزئیات فنی: ${escapeHtml(rawError.slice(0, 160))}</i>`;
    } else if (/401|403|API.?key|API_KEY|invalid.*key|unauthorized/i.test(rawError)) {
      friendlyText =
        `🔑 <b>کلید هوش مصنوعی معتبر نیست.</b>\n` +
        `کلید را دوباره با <code>/set_gemini &lt;KEY&gt;</code> ثبت کن و با <code>/doctor</code> بررسی کن.`;
    } else {
      friendlyText =
        `مشکلی در ارتباط با هوش مصنوعی رخ داد:\n<code>${escapeHtml(rawError.slice(0, 300))}</code>\n` +
        `برای بررسی وضعیت از <code>/doctor</code> استفاده کن.`;
    }
    await sendSafeMessage(api, {
      chat_id: chatId,
      text: friendlyText,
      reply_markup: mainKeyboard,
    });
  }
}
