// handlers/callback_query.js — Handles inline keyboard button clicks
import { api } from 'sdk';
import {
  startNewSession,
  getTokenUsageReport,
  getActionsPaginatedReport,
  toggleActionCompleted,
  deleteAction,
  getDebtsPaginatedReport,
  toggleFinancialSettled,
  deleteFinancial,
  getFinancialSummaryPaginated,
} from '../lib/archivist.js';
import { setSetting, isUserAuthorized } from '../lib/config.js';
import {
  getMainMenuKeyboard,
  getDebtsReport,
  getExpensesReport,
  getRemindersReport,
  getCategoryReport,
  getAllReport,
  getStatsReport,
  toggleItemStatus,
  deleteItem,
  getItem,
} from '../lib/reports.js';

export default async function (query, ctx) {
  if (!query || !query.data) return;

  const data = query.data;
  const userId = query.from ? query.from.id : query.message?.chat?.id;
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;

  const auth = await isUserAuthorized(userId);
  if (!auth.authorized) {
    // Stealth Mode: Complete silent drop for unauthorized inline button clicks
    try {
      await api.answerCallbackQuery({ callback_query_id: query.id });
    } catch {
      // non-fatal
    }
    return;
  }

  try {
    // 0. New Chat Session
    if (data === 'chat:new') {
      await api.answerCallbackQuery({ callback_query_id: query.id, text: 'چت جدید آغاز شد!' });
      const nextSession = await startNewSession(userId);
      await api.sendMessage({
        chat_id: chatId,
        text: `🔄 *جلسه گفتگوی جدید آغاز شد! (#${nextSession})*\n\nحافظه کوتاه‌مدت قبلی ریست شد. سوابق و پرونده‌های شما در دیتابیس محفوظ است. بفرمایید!`,
        parse_mode: 'Markdown',
      });
      return;
    }

    // Model Switcher Callback
    if (data.startsWith('model:')) {
      const rawTarget = data.replace('model:', '');
      if (rawTarget.startsWith('openrouter:')) {
        const actualModel = rawTarget.replace('openrouter:', '');
        await setSetting('ai_provider', 'openrouter');
        await setSetting('openrouter_model', actualModel);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: `✅ مدل به OpenRouter (${actualModel}) تغییر یافت.`,
        });
      } else {
        await setSetting('ai_provider', 'gemini');
        await setSetting('gemini_model', rawTarget);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: `✅ مدل به Google Gemini (${rawTarget}) تغییر یافت.`,
        });
      }
      const rep = await getTokenUsageReport(userId);
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    // ==========================================
    // Actions / Reminders Paginated Callbacks
    // ==========================================
    if (data.startsWith('act:')) {
      const parts = data.split(':');
      const actionType = parts[1]; // done, reopen, del, page, tab

      if (actionType === 'done') {
        const id = parseInt(parts[2], 10);
        const page = parseInt(parts[3], 10) || 1;
        const filter = parts[4] || 'active';
        await toggleActionCompleted(userId, id, 1);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: '✅ به عنوان انجام‌شده ثبت شد!',
        });
        const rep = await getActionsPaginatedReport(userId, page, filter);
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          parse_mode: 'Markdown',
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'reopen') {
        const id = parseInt(parts[2], 10);
        const page = parseInt(parts[3], 10) || 1;
        const filter = parts[4] || 'completed';
        await toggleActionCompleted(userId, id, 0);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: '↩️ به وضعیت فعال بازگردانده شد.',
        });
        const rep = await getActionsPaginatedReport(userId, page, filter);
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          parse_mode: 'Markdown',
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'del') {
        const id = parseInt(parts[2], 10);
        const page = parseInt(parts[3], 10) || 1;
        const filter = parts[4] || 'active';
        await deleteAction(userId, id);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: '🗑 مورد با موفقیت حذف شد.',
        });
        const rep = await getActionsPaginatedReport(userId, page, filter);
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          parse_mode: 'Markdown',
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'page') {
        const page = parseInt(parts[2], 10) || 1;
        const filter = parts[3] || 'active';
        await api.answerCallbackQuery({ callback_query_id: query.id });
        const rep = await getActionsPaginatedReport(userId, page, filter);
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          parse_mode: 'Markdown',
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'tab') {
        const filter = parts[2] || 'active';
        const page = parseInt(parts[3], 10) || 1;
        await api.answerCallbackQuery({ callback_query_id: query.id });
        const rep = await getActionsPaginatedReport(userId, page, filter);
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          parse_mode: 'Markdown',
          reply_markup: rep.keyboard,
        });
        return;
      }
    }

    // ==========================================
    // Debts & Receivables Paginated Callbacks
    // ==========================================
    if (data.startsWith('fin:')) {
      const parts = data.split(':');
      const actionType = parts[1]; // done, del, page, tab

      if (actionType === 'done') {
        const id = parseInt(parts[2], 10);
        const page = parseInt(parts[3], 10) || 1;
        const filter = parts[4] || 'all';
        await toggleFinancialSettled(userId, id);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: '✅ وضعیت تسویه تغییر کرد.',
        });
        const rep = await getDebtsPaginatedReport(userId, page, filter);
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          parse_mode: 'Markdown',
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'del') {
        const id = parseInt(parts[2], 10);
        const page = parseInt(parts[3], 10) || 1;
        const filter = parts[4] || 'all';
        await deleteFinancial(userId, id);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: '🗑 مورد حذف شد.',
        });
        const rep = await getDebtsPaginatedReport(userId, page, filter);
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          parse_mode: 'Markdown',
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'page') {
        const page = parseInt(parts[2], 10) || 1;
        const filter = parts[3] || 'all';
        await api.answerCallbackQuery({ callback_query_id: query.id });
        const rep = await getDebtsPaginatedReport(userId, page, filter);
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          parse_mode: 'Markdown',
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'tab') {
        const filter = parts[2] || 'all';
        const page = parseInt(parts[3], 10) || 1;
        await api.answerCallbackQuery({ callback_query_id: query.id });
        const rep = await getDebtsPaginatedReport(userId, page, filter);
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          parse_mode: 'Markdown',
          reply_markup: rep.keyboard,
        });
        return;
      }
    }

    // ==========================================
    // Financial Summary Paginated Transactions
    // ==========================================
    if (data.startsWith('summary:page:')) {
      const page = parseInt(data.replace('summary:page:', ''), 10) || 1;
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const rep = await getFinancialSummaryPaginated(userId, page);
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    // 1. Navigation Menus
    if (data === 'menu:main') {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: `🧠 *منوی اصلی مغز دوم*\nلطفاً بخش مورد نظر خود را انتخاب کنید (بدون مصرف توکن):`,
        parse_mode: 'Markdown',
        reply_markup: getMainMenuKeyboard(),
      });
      return;
    }

    if (data === 'list:debt') {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const rep = await getDebtsReport(userId);
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (data === 'list:expense') {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const rep = await getExpensesReport(userId);
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (data === 'list:reminder') {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const rep = await getRemindersReport(userId);
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (data === 'list:academic') {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const rep = await getCategoryReport(userId, 'academic');
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (data === 'list:note') {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const rep = await getCategoryReport(userId, 'note');
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (data === 'list:all') {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const rep = await getAllReport(userId);
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (data === 'stats') {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const rep = await getStatsReport(userId);
      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        parse_mode: 'Markdown',
        reply_markup: rep.keyboard,
      });
      return;
    }

    if (data === 'help') {
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const helpText =
        `ℹ️ *راهنمای استفاده از ربات مغز دوم*\n\n` +
        `📝 *ثبت اطلاعات:*\n` +
        `تنها کافیست هر پیام، خرج، قرض، موعد یا یادداشتی دارید به زبان ساده و محاوره‌ای ارسال کنید.\n` +
        `هوش مصنوعی آن را دسته‌بندی و در SQLite ذخیره می‌کند.\n\n` +
        `⚡ *دستورات مستقیم (بدون توکن):*\n` +
        `• /debts — بدهی‌ها و طلب‌ها\n` +
        `• /expenses — هزینه‌ها و خرج‌ها\n` +
        `• /reminders — یادآوری‌ها و کارها\n` +
        `• /academic — امور درسی و دانشگاه\n` +
        `• /notes — یادداشت‌ها\n` +
        `• /stats — آمار کلی\n` +
        `• /all — موارد اخیر\n` +
        `• /search <متن> — جستجوی سریع\n` +
        `• /key — وضعیت کلید هوش مصنوعی\n` +
        `• /set_key <کلید> — تنظیم کلید Gemini\n\n` +
        `📸 *رسید:* همراه عکس یک توضیح بنویسید تا فاکتور یا رسید مستقیماً در دیتابیس ثبت شود.`;

      await api.editMessageText({
        chat_id: chatId,
        message_id: messageId,
        text: helpText,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
        },
      });
      return;
    }

    // 2. Action: Toggle status
    if (data.startsWith('toggle:')) {
      const id = parseInt(data.split(':')[1], 10);
      const updated = await toggleItemStatus(id, userId);
      if (updated) {
        const statusLabel =
          updated.status === 'active'
            ? 'مورد دوباره فعال شد ⏳'
            : updated.category === 'debt'
            ? 'تسویه شد! ✅'
            : 'تکمیل شد! ✅';

        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: statusLabel,
        });

        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: `📌 *وضعیت مورد #${id} به‌روزرسانی شد:*\n«${updated.title}»\nوضعیت جدید: *${statusLabel}*`,
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '↩️ تغییر مجدد', callback_data: `toggle:${id}` },
                { text: '🗑 حذف', callback_data: `delete:${id}` },
              ],
              [{ text: '🔙 منوی اصلی', callback_data: 'menu:main' }],
            ],
          },
        });
      } else {
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: 'مورد پیدا نشد.',
        });
      }
      return;
    }

    // 3. Action: Delete item
    if (data.startsWith('delete:')) {
      const id = parseInt(data.split(':')[1], 10);
      const success = await deleteItem(id, userId);
      if (success) {
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: 'مورد با موفقیت حذف شد 🗑',
        });
        await api.editMessageText({
          chat_id: chatId,
          message_id: messageId,
          text: `🗑 مورد #${id} با موفقیت از دیتابیس حذف شد.`,
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
          },
        });
      } else {
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: 'مورد یافت نشد یا قبلاً حذف شده است.',
        });
      }
      return;
    }

    // 4. Action: View photo
    if (data.startsWith('photo:')) {
      const id = parseInt(data.split(':')[1], 10);
      const item = await getItem(id, userId);
      if (item && item.photoFileId) {
        await api.answerCallbackQuery({ callback_query_id: query.id });
        await api.sendPhoto({
          chat_id: chatId,
          photo: item.photoFileId,
          caption: `📸 رسید ضمیمه شده برای: *${item.title}*`,
          parse_mode: 'Markdown',
        });
      } else {
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: 'عکسی برای این مورد ذخیره نشده است.',
        });
      }
      return;
    }

    // Default fallback
    await api.answerCallbackQuery({ callback_query_id: query.id });
  } catch (err) {
    console.error('Error handling callback_query:', err);
    try {
      await api.answerCallbackQuery({
        callback_query_id: query.id,
        text: 'خطایی رخ داد.',
      });
    } catch {
      // ignore
    }
  }
}
