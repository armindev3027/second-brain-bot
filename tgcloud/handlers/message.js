// handlers/message.js — Personal Companion & Intelligent Second Brain
import { api, db } from 'sdk';
import { items } from '../schema.js';
import { setSetting, getSetting, getOwnerId, isUserAuthorized } from '../lib/config.js';
import { processUserMessageWithAI } from '../lib/gemini.js';
import {
  startNewSession,
  getFinancialSummaryPaginated,
  getActionsPaginatedReport,
  getDebtsPaginatedReport,
  getTokenUsageReport,
  checkAndDeliverDueReminders,
} from '../lib/archivist.js';

/**
 * Native Telegram Reply Keyboard for personal companion
 */
export function getCompanionKeyboard() {
  return {
    keyboard: [
      [{ text: '🔄 چت جدید' }, { text: '📊 خلاصه مالی' }],
      [{ text: '⏰ موعدها و کارها' }, { text: '🤝 بدهی‌ها و طلب‌ها' }],
      [{ text: '⚡ مدل و مصرف توکن' }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

export default async function (message, ctx) {
  if (!message || !message.chat) return;

  const chatId = message.chat.id;
  const userId = message.from ? message.from.id : chatId;
  const rawText = (message.text || message.caption || '').trim();

  // 1. Authorization check (Single owner & whitelist protection)
  const auth = await isUserAuthorized(userId);
  if (!auth.authorized) {
    // Stealth Mode: Complete silent drop for strangers / unauthorized users.
    // Do not respond, do not acknowledge, to eliminate curiosity and probing.
    return;
  }

  // First-run automatic owner claim
  if (auth.unconfigured) {
    await setSetting('owner_id', String(userId));
    await api.sendMessage({
      chat_id: chatId,
      text: `👑 *تبریک!*\nشما به عنوان مالک این ربات ثبت شدید (شناسه: \`${userId}\`).\nاز این پس ربات فقط و فقط به شما پاسخ می‌دهد.`,
      parse_mode: 'Markdown',
    });
  }

  // ID command (only for authorized users)
  if (rawText === '/myid' || rawText === '/id') {
    await api.sendMessage({
      chat_id: chatId,
      text: `🆔 شناسه تلگرام شما:\n\`${userId}\``,
      parse_mode: 'Markdown',
    });
    return;
  }

  // 0. Instant in-band check for overdue reminders
  try {
    await checkAndDeliverDueReminders(api, userId, chatId);
  } catch (remErr) {
    console.warn('In-band reminder check error:', remErr);
  }

  // Extract photo if attached
  let photoFileId = null;
  if (Array.isArray(message.photo) && message.photo.length > 0) {
    photoFileId = message.photo[message.photo.length - 1].file_id;
  }

  // 1. Fast Native Telegram Button Actions
  if (rawText === '🔄 چت جدید') {
    const nextSession = await startNewSession(userId);
    await api.sendMessage({
      chat_id: chatId,
      text: `حله! حافظه موقت پاک شد. بریم سراغ موضوع جدید، بفرما.`,
      reply_markup: getCompanionKeyboard(),
    });
    return;
  }

  if (rawText === '📊 خلاصه مالی') {
    const rep = await getFinancialSummaryPaginated(userId, 1);
    await api.sendMessage({
      chat_id: chatId,
      text: rep.text,
      parse_mode: 'Markdown',
      reply_markup: rep.keyboard,
    });
    return;
  }

  if (rawText === '⏰ موعدها و کارها') {
    const rep = await getActionsPaginatedReport(userId, 1, 'active');
    await api.sendMessage({
      chat_id: chatId,
      text: rep.text,
      parse_mode: 'Markdown',
      reply_markup: rep.keyboard,
    });
    return;
  }

  if (rawText === '🤝 بدهی‌ها و طلب‌ها') {
    const rep = await getDebtsPaginatedReport(userId, 1, 'all');
    await api.sendMessage({
      chat_id: chatId,
      text: rep.text,
      parse_mode: 'Markdown',
      reply_markup: rep.keyboard,
    });
    return;
  }

  if (rawText === '⚡ مدل و مصرف توکن') {
    const report = await getTokenUsageReport(userId);
    await api.sendMessage({
      chat_id: chatId,
      text: report.text,
      parse_mode: 'Markdown',
      reply_markup: report.keyboard,
    });
    return;
  }

  // 2. Command Handlers
  if (rawText.startsWith('/')) {
    const parts = rawText.split(/\s+/);
    const command = parts[0].toLowerCase();
    const args = rawText.slice(parts[0].length).trim();

    // Start / Help (Friendly Colleague Greeting)
    if (command === '/start' || command === '/help') {
      try {
        await api.setMyCommands({
          commands: [
            { command: 'new', description: 'شروع گفتگوی جدید (ریست حافظه موقت)' },
            { command: 'finances', description: 'خلاصه حساب‌وکتاب مالی' },
            { command: 'reminders', description: 'کارها و یادآوری‌ها' },
            { command: 'debts', description: 'بدهی‌ها و طلب‌ها' },
            { command: 'status', description: 'وضعیت هوش مصنوعی' },
          ],
        });
      } catch {
        // non-fatal
      }

      await api.sendMessage({
        chat_id: chatId,
        text: `سلام! همه‌چیز ردیفه و آماده‌ام. چه خبر؟ کاری هست ثبت کنم یا قراری داریم؟`,
        reply_markup: getCompanionKeyboard(),
      });
      return;
    }

    // New Session
    if (command === '/new' || command === '/reset') {
      const nextSession = await startNewSession(userId);
      await api.sendMessage({
        chat_id: chatId,
        text: `حله! حافظه موقت پاک شد. بریم سراغ موضوع جدید، بفرما.`,
        reply_markup: getCompanionKeyboard(),
      });
      return;
    }

    // Finances
    if (command === '/finances' || command === '/expenses') {
      const rep = await getFinancialSummaryPaginated(userId, 1);
      await api.sendMessage({
        chat_id: chatId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    // Reminders
    if (command === '/reminders') {
      const rep = await getActionsPaginatedReport(userId, 1, 'active');
      await api.sendMessage({
        chat_id: chatId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    // Debts
    if (command === '/debts') {
      const rep = await getDebtsPaginatedReport(userId, 1, 'all');
      await api.sendMessage({
        chat_id: chatId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    // Usage & Models
    if (command === '/usage' || command === '/models' || command === '/model') {
      const report = await getTokenUsageReport(userId);
      await api.sendMessage({
        chat_id: chatId,
        text: report.text,
        parse_mode: 'Markdown',
        reply_markup: report.keyboard,
      });
      return;
    }

    // Set Gemini Key (Owner only)
    if (command === '/set_gemini') {
      if (!auth.isOwner) {
        await api.sendMessage({ chat_id: chatId, text: '⛔ فقط مالک ربات می‌تواند کلید هوش مصنوعی را تغییر دهد.' });
        return;
      }
      if (!args) {
        await api.sendMessage({
          chat_id: chatId,
          text: `کلید گوگل جمینای را همراه دستور بفرستید:\n\`/set_gemini AIza...\``,
          parse_mode: 'Markdown',
        });
        return;
      }
      await setSetting('gemini_api_key', args);
      await api.sendMessage({
        chat_id: chatId,
        text: `✅ کلید گوگل جمینای ذخیره شد.`,
      });
      return;
    }

    // Set OpenRouter Key (Owner only)
    if (command === '/set_openrouter') {
      if (!auth.isOwner) {
        await api.sendMessage({ chat_id: chatId, text: '⛔ فقط مالک ربات می‌تواند کلید هوش مصنوعی را تغییر دهد.' });
        return;
      }
      if (!args) {
        await api.sendMessage({
          chat_id: chatId,
          text: `کلید OpenRouter را همراه دستور بفرستید:\n\`/set_openrouter sk-or-v1-...\``,
          parse_mode: 'Markdown',
        });
        return;
      }
      await setSetting('openrouter_api_key', args);
      await setSetting('ai_provider', 'openrouter');
      await api.sendMessage({
        chat_id: chatId,
        text: `✅ کلید OpenRouter ذخیره شد و ارائه‌دهنده فعال روی OpenRouter تنظیم شد.`,
      });
      return;
    }

    // Switch Provider (Owner only)
    if (command === '/provider') {
      if (!auth.isOwner) {
        await api.sendMessage({ chat_id: chatId, text: '⛔ فقط مالک ربات می‌تواند ارائه‌دهنده را تغییر دهد.' });
        return;
      }
      const targetProvider = args.toLowerCase();
      if (targetProvider === 'openrouter' || targetProvider === 'gemini') {
        await setSetting('ai_provider', targetProvider);
        await api.sendMessage({
          chat_id: chatId,
          text: `✅ ارائه‌دهنده هوش مصنوعی به **${targetProvider === 'openrouter' ? 'OpenRouter' : 'Google Gemini'}** تغییر یافت.`,
          parse_mode: 'Markdown',
          reply_markup: getCompanionKeyboard(),
        });
        return;
      }
      await api.sendMessage({
        chat_id: chatId,
        text: `برای تغییر ارائه‌دهنده از دستور زیر استفاده کنید:\n\`/provider gemini\` یا \`/provider openrouter\``,
        parse_mode: 'Markdown',
      });
      return;
    }

    // Status
    if (command === '/status') {
      const provider = (await getSetting('ai_provider')) || 'gemini';
      const geminiModel = (await getSetting('gemini_model')) || 'gemini-3.5-flash-lite';
      const openRouterModel = (await getSetting('openrouter_model')) || 'deepseek/deepseek-chat';
      const activeModel = provider === 'openrouter' ? openRouterModel : geminiModel;
      const ownerId = await getOwnerId();

      await api.sendMessage({
        chat_id: chatId,
        text: `🤖 *وضعیت سیستم Second Brain:*\n• ارائه‌دهنده فعال: *${provider}*\n• مدل فعال: \`${activeModel}\`\n• مالک ربات: \`${ownerId || 'ثبت نشده'}\`\n• وضعیت سرور: آنلاین و سرورلس`,
        parse_mode: 'Markdown',
        reply_markup: getCompanionKeyboard(),
      });
      return;
    }

    // Owner and Allowed Users Info
    if (command === '/owner' || command === '/users') {
      const ownerId = await getOwnerId();
      const allowed = (await getSetting('allowed_users')) || '';
      const allowedText = allowed
        ? allowed.split(',').map((id) => `\`${id.trim()}\``).join(', ')
        : 'هیچ کاربری افزوده نشده است.';
      await api.sendMessage({
        chat_id: chatId,
        text: `👑 *مالک ربات:* \`${ownerId || 'تعیین نشده'}\`\n👥 *کاربران مجاز دیگر:*\n${allowedText}\n\n⚙️ *دستورات مدیریت دسترسی:*\n• افزودن کاربر: \`/add_user <user_id>\`\n• حذف کاربر: \`/remove_user <user_id>\`\n• انتقال مالکیت: \`/set_owner <user_id>\``,
        parse_mode: 'Markdown',
      });
      return;
    }

    // Add Allowed User (Owner only)
    if (command === '/add_user') {
      if (!auth.isOwner) {
        await api.sendMessage({ chat_id: chatId, text: '⛔ فقط مالک ربات می‌تواند کاربر جدید اضافه کند.' });
        return;
      }
      if (!args) {
        await api.sendMessage({
          chat_id: chatId,
          text: 'شناسه عددی تلگرام کاربر را ارسال کنید:\n`/add_user 12345678`',
          parse_mode: 'Markdown',
        });
        return;
      }
      const targetId = args.trim();
      const current = (await getSetting('allowed_users')) || '';
      const list = current.split(',').map((s) => s.trim()).filter(Boolean);
      if (!list.includes(targetId)) {
        list.push(targetId);
        await setSetting('allowed_users', list.join(','));
      }
      await api.sendMessage({
        chat_id: chatId,
        text: `✅ کاربر با شناسه \`${targetId}\` به لیست مجاز افزوده شد.`,
        parse_mode: 'Markdown',
      });
      return;
    }

    // Remove Allowed User (Owner only)
    if (command === '/remove_user') {
      if (!auth.isOwner) {
        await api.sendMessage({ chat_id: chatId, text: '⛔ فقط مالک ربات می‌تواند کاربر را حذف کند.' });
        return;
      }
      if (!args) {
        await api.sendMessage({
          chat_id: chatId,
          text: 'شناسه عددی کاربر را ارسال کنید:\n`/remove_user 12345678`',
          parse_mode: 'Markdown',
        });
        return;
      }
      const targetId = args.trim();
      const current = (await getSetting('allowed_users')) || '';
      const list = current.split(',').map((s) => s.trim()).filter((s) => s && s !== targetId);
      await setSetting('allowed_users', list.join(','));
      await api.sendMessage({
        chat_id: chatId,
        text: `✅ کاربر \`${targetId}\` از لیست مجاز حذف شد.`,
        parse_mode: 'Markdown',
      });
      return;
    }

    // Transfer Ownership (Owner only)
    if (command === '/set_owner') {
      if (!auth.isOwner) {
        await api.sendMessage({ chat_id: chatId, text: '⛔ فقط مالک فعلی می‌تواند مالکیت ربات را انتقال دهد.' });
        return;
      }
      if (!args) {
        await api.sendMessage({
          chat_id: chatId,
          text: 'شناسه عددی مالک جدید را وارد کنید:\n`/set_owner 12345678`',
          parse_mode: 'Markdown',
        });
        return;
      }
      const newOwnerId = args.trim();
      await setSetting('owner_id', newOwnerId);
      await api.sendMessage({
        chat_id: chatId,
        text: `✅ مالکیت ربات به شناسه \`${newOwnerId}\` منتقل شد.`,
        parse_mode: 'Markdown',
      });
      return;
    }
  }

  // 3. Photo without text
  if (photoFileId && !rawText) {
    await api.sendMessage({
      chat_id: chatId,
      text: `عکس رسید یا فاکتور دریافت شد. این عکس مربوط به چیه تا ثبتش کنم؟`,
      reply_markup: getCompanionKeyboard(),
    });
    return;
  }

  // 4. Natural Conversation & Faceted Memory (The Companion Experience)
  if (!rawText) return;

  try {
    try {
      await api.sendChatAction({ chat_id: chatId, action: 'typing' });
    } catch {
      // non-fatal
    }

    const result = await processUserMessageWithAI(userId, chatId, rawText, api);

    // If a photo was attached, also save in legacy items
    if (photoFileId) {
      await db.insert(items).values({
        userId,
        chatId,
        category: 'note',
        title: rawText.slice(0, 30),
        rawText,
        photoFileId,
        status: 'active',
      }).run();
    }

    await api.sendMessage({
      chat_id: chatId,
      text: result.reply,
      parse_mode: 'Markdown',
      reply_markup: getCompanionKeyboard(),
    });
  } catch (err) {
    console.error('Error handling message:', err);
    await api.sendMessage({
      chat_id: chatId,
      text: `مشکلی در ارتباط با هوش مصنوعی رخ داد:\n${err.message || 'خطای سرور'}`,
      reply_markup: getCompanionKeyboard(),
    });
  }
}
