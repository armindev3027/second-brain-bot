// handlers/callback_query.js — Handles inline keyboard button clicks with safe HTML & full CRUD
import { api, db } from 'sdk';
import { eq, and } from 'sdk/db';
import { archiveNotes } from '../schema.js';
import {
  startNewSession,
  getTokenUsageReport,
  getActionsPaginatedReport,
  toggleActionCompleted,
  deleteAction,
  snoozeAction,
  getDebtsPaginatedReport,
  toggleFinancialSettled,
  deleteFinancial,
  undoOrDeleteFinancial,
  getFinancialSummaryPaginated,
  getPeopleAndNotesPaginatedReport,
} from '../lib/archivist.js';
import { setSetting, isUserAuthorized } from '../lib/config.js';
import { sendSafeMessage, editSafeMessage } from '../lib/telegram.js';

export default async function (query, ctx) {
  if (!query || !query.data) return;

  const data = query.data;
  const userId = query.from ? query.from.id : query.message?.chat?.id;
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;

  const auth = await isUserAuthorized(userId);
  if (!auth.authorized) {
    // Stealth Mode: Silent drop for unauthorized inline button clicks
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
      await sendSafeMessage(api, {
        chat_id: chatId,
        text: `🔄 <b>جلسه گفتگوی جدید آغاز شد! (#${nextSession})</b>\n\nحافظه کوتاه‌مدت قبلی ریست شد. سوابق و پرونده‌های شما در دیتابیس محفوظ است. بفرمایید!`,
      });
      return;
    }

    // 0.1 One-Click Undo Callback (from Voice/Photo/Financial auto-commit)
    if (data.startsWith('undo:')) {
      const [, targetType, rawId] = data.split(':');
      const id = parseInt(rawId, 10);

      if (targetType === 'fin') {
        const undone = await undoOrDeleteFinancial(userId, id);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: undone ? '↩️ تراکنش لغو شد و موجودی بانک به حالت قبل برگشت.' : 'قبلاً حذف شده است.',
        });
      } else if (targetType === 'act') {
        await deleteAction(userId, id);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: '↩️ یادآور ثبت‌شده لغو و حذف شد.',
        });
      } else if (targetType === 'note') {
        await db
          .delete(archiveNotes)
          .where(and(eq(archiveNotes.userId, userId), eq(archiveNotes.id, id)))
          .run();
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: '↩️ یادداشت ثبت‌شده حذف شد.',
        });
      }

      await editSafeMessage(api, {
        chat_id: chatId,
        message_id: messageId,
        text: `↩️ <b>ثبت قبلی با موفقیت لغو و از دیتابیس برگشت داده شد.</b>`,
      });
      return;
    }

    // 1. Model Switcher Callback (Owner only)
    if (data.startsWith('model:')) {
      if (!auth.isOwner) {
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: '⛔ فقط مالک ربات می‌تواند مدل هوش مصنوعی را تغییر دهد.',
        });
        return;
      }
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
      await editSafeMessage(api, {
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        reply_markup: rep.keyboard,
      });
      return;
    }

    // ==========================================
    // 2. Actions / Reminders Paginated Callbacks
    // ==========================================
    if (data.startsWith('act:')) {
      const parts = data.split(':');
      const actionType = parts[1]; // done, reopen, del, snooze, page, tab

      if (actionType === 'snooze') {
        const id = parseInt(parts[2], 10);
        const mins = parseInt(parts[3], 10) || 15;
        const snoozed = await snoozeAction(userId, id, mins);
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: `💤 یادآور به ${mins} دقیقه دیگر موکول شد.`,
        });
        if (snoozed) {
          const rep = await getActionsPaginatedReport(userId, 1, 'active');
          await editSafeMessage(api, {
            chat_id: chatId,
            message_id: messageId,
            text: rep.text,
            reply_markup: rep.keyboard,
          });
        }
        return;
      }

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
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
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
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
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
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'page') {
        const page = parseInt(parts[2], 10) || 1;
        const filter = parts[3] || 'active';
        await api.answerCallbackQuery({ callback_query_id: query.id });
        const rep = await getActionsPaginatedReport(userId, page, filter);
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'tab') {
        const filter = parts[2] || 'active';
        const page = parseInt(parts[3], 10) || 1;
        await api.answerCallbackQuery({ callback_query_id: query.id });
        const rep = await getActionsPaginatedReport(userId, page, filter);
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          reply_markup: rep.keyboard,
        });
        return;
      }
    }

    // ==========================================
    // 3. Debts & Receivables Paginated Callbacks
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
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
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
          text: '🗑 مورد حذف شد و اثر مالی آن برگشت خورد.',
        });
        const rep = await getDebtsPaginatedReport(userId, page, filter);
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'page') {
        const page = parseInt(parts[2], 10) || 1;
        const filter = parts[3] || 'all';
        await api.answerCallbackQuery({ callback_query_id: query.id });
        const rep = await getDebtsPaginatedReport(userId, page, filter);
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'tab') {
        const filter = parts[2] || 'all';
        const page = parseInt(parts[3], 10) || 1;
        await api.answerCallbackQuery({ callback_query_id: query.id });
        const rep = await getDebtsPaginatedReport(userId, page, filter);
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          reply_markup: rep.keyboard,
        });
        return;
      }
    }

    // ==========================================
    // 4. Financial Summary Paginated Transactions
    // ==========================================
    if (data.startsWith('summary:page:')) {
      const page = parseInt(data.replace('summary:page:', ''), 10) || 1;
      await api.answerCallbackQuery({ callback_query_id: query.id });
      const rep = await getFinancialSummaryPaginated(userId, page);
      await editSafeMessage(api, {
        chat_id: chatId,
        message_id: messageId,
        text: rep.text,
        reply_markup: rep.keyboard,
      });
      return;
    }

    // ==========================================
    // 5. Knowledge Graph (People & Notes) Callbacks
    // ==========================================
    if (data.startsWith('kn:')) {
      const parts = data.split(':');
      const actionType = parts[1]; // tab, page, delnote

      if (actionType === 'delnote') {
        const noteId = parseInt(parts[2], 10);
        const page = parseInt(parts[3], 10) || 1;
        await db
          .delete(archiveNotes)
          .where(and(eq(archiveNotes.userId, userId), eq(archiveNotes.id, noteId)))
          .run();
        await api.answerCallbackQuery({
          callback_query_id: query.id,
          text: '🗑 یادداشت حذف شد.',
        });
        const rep = await getPeopleAndNotesPaginatedReport(userId, page, 'notes');
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          reply_markup: rep.keyboard,
        });
        return;
      }

      if (actionType === 'tab' || actionType === 'page') {
        const tab = parts[2] || 'people';
        const page = parseInt(parts[3], 10) || 1;
        await api.answerCallbackQuery({ callback_query_id: query.id });
        const rep = await getPeopleAndNotesPaginatedReport(userId, page, tab);
        await editSafeMessage(api, {
          chat_id: chatId,
          message_id: messageId,
          text: rep.text,
          reply_markup: rep.keyboard,
        });
        return;
      }
    }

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
