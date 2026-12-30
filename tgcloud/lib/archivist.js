/**
 * archivist.js — Core Faceted Filing, Retrieval, Reminders & Zero-Token HTML Reports Engine
 */
import { db } from 'sdk';
import { eq, and, desc, sql, like, or, lte } from 'sdk/db';
import {
  entities,
  relations,
  projects,
  accounts,
  financials,
  actions,
  archiveNotes,
  conversations,
  userProfile,
  tokenUsage,
  settings,
} from '../schema.js';
import {
  formatAmount,
  toPersianDigits,
  formatPersianDate,
  computeDueTimestamp,
  normalizePersianText,
  normalizeTopicKey,
  getCurrentContext,
} from './persian.js';
import { getWeather } from './weather.js';
import { escapeHtml, sendSafeMessage } from './telegram.js';
import {
  KNOWN_BANKS,
  normalizeAccountName,
  updateOrSetAccount,
  executeTransfer,
  executeFinancialEntry,
  undoOrDeleteFinancial,
  updateFinancialEntry,
} from './finance.js';
import {
  findOrCreateEntity,
  linkEntityRelation,
  findOrCreateProject,
  upsertSmartNote,
  upsertSmartUserFact,
} from './graph.js';
import { buildSmartContext } from './context_router.js';

export {
  KNOWN_BANKS,
  normalizeAccountName,
  updateOrSetAccount,
  executeTransfer,
  executeFinancialEntry,
  undoOrDeleteFinancial,
  updateFinancialEntry,
  findOrCreateEntity,
  linkEntityRelation,
  findOrCreateProject,
  upsertSmartNote,
  upsertSmartUserFact,
};

// ==========================================
// 1. Session & Conversation Memory Management
// ==========================================

export async function getCurrentSessionId(userId) {
  const row = await db
    .select({ sessionId: conversations.sessionId })
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.id))
    .limit(1)
    .get();

  return row ? row.sessionId : 1;
}

export async function startNewSession(userId) {
  const current = await getCurrentSessionId(userId);
  const next = current + 1;
  await db
    .insert(conversations)
    .values({
      userId,
      sessionId: next,
      role: 'model',
      content: 'جلسه گفتگوی جدید آغاز شد.',
    })
    .run();
  return next;
}

export async function getSessionHistory(userId, sessionId, limit = 6) {
  const rows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.userId, userId), eq(conversations.sessionId, sessionId)))
    .orderBy(desc(conversations.id))
    .limit(limit)
    .all();

  return (rows || []).reverse();
}

export async function recordConversationTurn(userId, sessionId, userText, modelReply) {
  if (userText) {
    await db
      .insert(conversations)
      .values({
        userId,
        sessionId,
        role: 'user',
        content: userText,
      })
      .run();
  }
  if (modelReply) {
    await db
      .insert(conversations)
      .values({
        userId,
        sessionId,
        role: 'model',
        content: modelReply,
      })
      .run();
  }
}

// ==========================================
// 2. User Profile & Entities Compatibility Wrappers
// ==========================================

export async function recordUserFact(userId, fact, category = 'general', topicKey = null) {
  return upsertSmartUserFact(userId, fact, category, topicKey);
}

export async function getUserProfileSummary(userId) {
  const ctx = await buildSmartContext(userId, '');
  return ctx.userProfileText;
}

export async function getRelevantEntitiesContext(userId, text) {
  const ctx = await buildSmartContext(userId, text || '');
  return ctx.entityContextText;
}

export async function recordArchiveNote(userId, data) {
  return upsertSmartNote(userId, data);
}

export async function getRelevantNotesContext(userId, text) {
  const ctx = await buildSmartContext(userId, text || '');
  return ctx.notesContextText;
}

// ==========================================
// 3. Accounts & Financials Compatibility Wrappers
// ==========================================

export async function transferBetweenAccounts(userId, fromBank, toBank, amount) {
  const res = await executeTransfer(userId, userId, {
    fromAccount: fromBank,
    toAccount: toBank,
    amount,
  });
  return res ? res.transaction : null;
}

export async function recordFinancial(userId, chatId, data) {
  const res = await executeFinancialEntry(userId, chatId, data);
  return res ? res.transaction : null;
}

export async function getAccountsSummary(userId, requestedBank = null) {
  const rows = await db.select().from(accounts).where(eq(accounts.userId, userId)).all();

  if (!rows || rows.length === 0) {
    if (requestedBank) {
      return `برای بانک ${escapeHtml(requestedBank)} موجودی ثبت نشده است. هنوز حسابی در سیستم نداری.`;
    }
    return `هنوز هیچ حساب یا موجودی بانکی ثبت نکرده‌ای.`;
  }

  if (requestedBank) {
    const matched = rows.find(
      (r) => r.name.includes(requestedBank) || requestedBank.includes(r.name)
    );
    if (matched) {
      return `🏦 موجودی ثبت‌شده بانک <b>${escapeHtml(matched.name)}</b>: <b>${formatAmount(matched.balance)} تومان</b> است.`;
    } else {
      const otherBanks = rows
        .map((r) => `• بانک ${escapeHtml(r.name)}: ${formatAmount(r.balance)} تومان`)
        .join('\n');
      return `برای بانک ${escapeHtml(requestedBank)} موجودی ثبت نشده است.\n\nموجودی حساب‌های ثبت‌شده شما:\n${otherBanks}`;
    }
  }

  let text = '🏦 <b>موجودی حساب‌ها و بانک‌های شما:</b>\n';
  rows.forEach((r) => {
    text += `\n• <b>بانک ${escapeHtml(r.name)}:</b> ${formatAmount(r.balance)} تومان`;
  });
  return text;
}

export async function getFinancialSummary(userId, personName = null) {
  const rows = await db.select().from(financials).where(eq(financials.userId, userId)).all();
  const bankRows = await db.select().from(accounts).where(eq(accounts.userId, userId)).all();

  let totalIncome = 0;
  let totalExpenses = 0;
  let totalDebts = 0;
  let totalReceivables = 0;

  for (const r of rows) {
    if (personName && r.personName && !r.personName.includes(personName)) continue;
    // Note: type === 'transfer' is excluded from income & expenses!
    if (r.type === 'income') totalIncome += r.amount;
    if (r.type === 'expense') totalExpenses += r.amount;
    if (r.type === 'debt' && r.status === 'pending') totalDebts += r.amount;
    if (r.type === 'receivable' && r.status === 'pending') totalReceivables += r.amount;
  }

  const balance = totalIncome - totalExpenses;
  const balanceSign = balance >= 0 ? '+' : '';

  let text = '📊 <b>خلاصه حساب‌وکتاب مالی:</b>';
  if (personName) text = `📊 <b>خلاصه مالی مرتبط با ${escapeHtml(personName)}:</b>`;
  text += `\n💰 <b>مجموع ورودی‌ها / درآمد:</b> ${formatAmount(totalIncome)} تومان`;
  text += `\n💸 <b>مجموع هزینه‌ها / خرج:</b> ${formatAmount(totalExpenses)} تومان`;
  text += `\n💳 <b>مانده تراز (درآمد منهای خرج):</b> ${balanceSign}${formatAmount(balance)} تومان`;

  if (bankRows && bankRows.length > 0) {
    text += `\n\n🏦 <b>موجودی تفکیکی بانک‌ها:</b>`;
    bankRows.forEach((b) => {
      text += `\n• بانک ${escapeHtml(b.name)}: ${formatAmount(b.balance)} تومان`;
    });
  }

  text += `\n──────────────────`;
  text += `\n🟢 <b>طلب‌های وصول‌نشده:</b> ${formatAmount(totalReceivables)} تومان`;
  text += `\n🔴 <b>بدهی‌های پرداخت‌نشده:</b> ${formatAmount(totalDebts)} تومان`;
  return text;
}

// ==========================================
// 4. Actions & Reminders (Deterministic Jalali & Queue Scheduling)
// ==========================================

export async function recordAction(userId, chatId, data) {
  const {
    title,
    type = 'reminder',
    dueAt,
    dueTimestamp,
    relativeMinutes,
    jalaliDate,
    gregorianDate,
    timeStr,
    recurrence = null,
    entityId,
    projectId,
    notes,
  } = data;

  if (!title || !title.trim()) return null;
  const cleanTitle = title.trim();
  const nowUnix = Math.floor(Date.now() / 1000);

  const computed = computeDueTimestamp(
    {
      relativeMinutes,
      jalaliDate,
      gregorianDate,
      timeStr,
      dueAt,
      dueTimestamp,
    },
    nowUnix
  );

  const calculatedTimestamp = computed.dueTimestamp;
  const readableDueAt = dueAt && !/^\d+$/.test(dueAt) ? dueAt : computed.dueAt;

  // Deduplication check: avoid duplicate active reminder with same title within 1 hour
  const existingList = await db
    .select()
    .from(actions)
    .where(
      and(
        eq(actions.userId, userId),
        eq(actions.isCompleted, 0),
        like(actions.title, `%${cleanTitle}%`)
      )
    )
    .all();

  const isDuplicate = (existingList || []).some((ex) => {
    if (!calculatedTimestamp || !ex.dueTimestamp) return true;
    return Math.abs((ex.dueTimestamp || 0) - calculatedTimestamp) < 3600;
  });

  if (isDuplicate) {
    return existingList[0];
  }

  // IMPORTANT: Never call api.sendMessage with schedule_date (Telegram Bot API ignores schedule_date
  // and sends immediately!). Instead, store with isNotified = 0 so cron / in-band delivery handles it at the due time.
  let created;
  try {
    [created] = await db
      .insert(actions)
      .values({
        userId,
        chatId: chatId || userId,
        title: cleanTitle,
        type: type || 'reminder',
        dueAt: readableDueAt,
        dueTimestamp: calculatedTimestamp,
        recurrence: recurrence || null,
        entityId: entityId || null,
        projectId: projectId || null,
        isNotified: 0,
        isCompleted: 0,
        notes: notes || null,
      })
      .returning()
      .run();
  } catch {
    // Fallback if recurrence column isn't migrated yet
    [created] = await db
      .insert(actions)
      .values({
        userId,
        chatId: chatId || userId,
        title: cleanTitle,
        type: type || 'reminder',
        dueAt: readableDueAt,
        dueTimestamp: calculatedTimestamp,
        entityId: entityId || null,
        projectId: projectId || null,
        isNotified: 0,
        isCompleted: 0,
        notes: notes || null,
      })
      .returning()
      .run();
  }

  return created;
}

export async function updateActionEntry(userId, actionId, patch = {}) {
  const existing = await db
    .select()
    .from(actions)
    .where(and(eq(actions.userId, userId), eq(actions.id, Number(actionId))))
    .get();

  if (!existing) return null;

  const nowUnix = Math.floor(Date.now() / 1000);
  let nextDueTimestamp = existing.dueTimestamp;
  let nextDueAt = patch.dueAt || existing.dueAt;

  if (
    patch.relativeMinutes ||
    patch.jalaliDate ||
    patch.gregorianDate ||
    patch.timeStr ||
    patch.dueAt ||
    patch.dueTimestamp
  ) {
    const computed = computeDueTimestamp(patch, nowUnix);
    nextDueTimestamp = computed.dueTimestamp;
    nextDueAt = patch.dueAt || computed.dueAt;
  }

  const updates = {
    title: patch.title ? patch.title.trim() : existing.title,
    dueAt: nextDueAt,
    dueTimestamp: nextDueTimestamp,
    isCompleted:
      patch.isCompleted !== undefined ? Number(patch.isCompleted) : existing.isCompleted,
    isNotified: nextDueTimestamp > nowUnix ? 0 : existing.isNotified,
    notes: patch.notes !== undefined ? patch.notes : existing.notes,
  };

  await db.update(actions).set(updates).where(eq(actions.id, existing.id)).run();
  return { ...existing, ...updates };
}

export async function snoozeAction(userId, actionId, minutes = 15) {
  const existing = await db
    .select()
    .from(actions)
    .where(and(eq(actions.userId, userId), eq(actions.id, Number(actionId))))
    .get();

  if (!existing) return null;

  const nowUnix = Math.floor(Date.now() / 1000);
  const nextTs = nowUnix + Number(minutes) * 60;
  const nextDueAt = formatPersianDate(nextTs);

  await db
    .update(actions)
    .set({
      dueTimestamp: nextTs,
      dueAt: nextDueAt,
      isNotified: 0,
      isCompleted: 0,
    })
    .where(eq(actions.id, existing.id))
    .run();

  return { ...existing, dueTimestamp: nextTs, dueAt: nextDueAt, isNotified: 0 };
}

export async function getActiveRemindersSummary(userId) {
  const rows = await db
    .select()
    .from(actions)
    .where(and(eq(actions.userId, userId), eq(actions.isCompleted, 0)))
    .orderBy(actions.dueTimestamp)
    .limit(10)
    .all();

  if (!rows || rows.length === 0) {
    return 'در حال حاضر هیچ یادآور یا موعد فعالی در لیست نداری.';
  }

  let text = '⏰ <b>یادآورها و موعدهای فعال شما:</b>\n';
  rows.forEach((r, idx) => {
    text += `\n${toPersianDigits(idx + 1)}. <b>${escapeHtml(r.title)}</b> (موعد: ${toPersianDigits(escapeHtml(r.dueAt || 'نامشخص'))})`;
  });
  return text;
}

export async function checkAndDeliverDueReminders(api, userId, chatId) {
  const now = Math.floor(Date.now() / 1000);
  const due = await db
    .select()
    .from(actions)
    .where(
      and(
        eq(actions.userId, userId),
        eq(actions.isNotified, 0),
        eq(actions.isCompleted, 0),
        sql`${actions.dueTimestamp} IS NOT NULL`,
        lte(actions.dueTimestamp, now)
      )
    )
    .all();

  for (const item of due) {
    try {
      let text = `⏰ <b>یادآوری سر موعد:</b>\n\n📌 <b>${escapeHtml(item.title)}</b>`;
      if (item.dueAt) text += `\n📅 موعد: ${escapeHtml(toPersianDigits(item.dueAt))}`;
      if (item.notes) text += `\n📝 ${escapeHtml(item.notes)}`;

      const keyboard = {
        inline_keyboard: [
          [
            { text: '✅ انجام شد', callback_data: `act:done:${item.id}:1:active` },
            { text: '💤 تعویق ۱۵ دقیقه', callback_data: `act:snooze:${item.id}:15` },
            { text: '💤 ۱ ساعت', callback_data: `act:snooze:${item.id}:60` },
          ],
        ],
      };

      await sendSafeMessage(api, {
        chat_id: chatId || item.chatId,
        text,
        reply_markup: keyboard,
      });

      // Handle recurring reminders automatically
      if (item.recurrence === 'daily') {
        const nextTs = (item.dueTimestamp || now) + 86400;
        await db
          .update(actions)
          .set({ dueTimestamp: nextTs, dueAt: formatPersianDate(nextTs), isNotified: 0 })
          .where(eq(actions.id, item.id))
          .run();
      } else if (item.recurrence === 'weekly') {
        const nextTs = (item.dueTimestamp || now) + 7 * 86400;
        await db
          .update(actions)
          .set({ dueTimestamp: nextTs, dueAt: formatPersianDate(nextTs), isNotified: 0 })
          .where(eq(actions.id, item.id))
          .run();
      } else if (item.recurrence === 'monthly') {
        const nextTs = (item.dueTimestamp || now) + 30 * 86400;
        await db
          .update(actions)
          .set({ dueTimestamp: nextTs, dueAt: formatPersianDate(nextTs), isNotified: 0 })
          .where(eq(actions.id, item.id))
          .run();
      } else {
        await db
          .update(actions)
          .set({ isNotified: 1 })
          .where(eq(actions.id, item.id))
          .run();
      }
    } catch (err) {
      console.warn('Error delivering in-band reminder:', err);
    }
  }
}

// ==========================================
// 5. Interactive Paginated HTML Reports (Zero-Token)
// ==========================================

export async function toggleActionCompleted(userId, actionId, targetStatus = null) {
  const existing = await db
    .select()
    .from(actions)
    .where(and(eq(actions.userId, userId), eq(actions.id, Number(actionId))))
    .get();

  if (!existing) return null;

  const nextStatus = targetStatus !== null ? targetStatus : existing.isCompleted ? 0 : 1;
  await db
    .update(actions)
    .set({ isCompleted: nextStatus })
    .where(eq(actions.id, existing.id))
    .run();

  return { ...existing, isCompleted: nextStatus };
}

export async function deleteAction(userId, actionId) {
  await db
    .delete(actions)
    .where(and(eq(actions.userId, userId), eq(actions.id, Number(actionId))))
    .run();
}

export async function getActionsPaginatedReport(userId, page = 1, filter = 'active') {
  const PAGE_SIZE = 4;
  page = Math.max(1, parseInt(page, 10) || 1);

  const [totalActive, totalCompleted, totalAll] = await Promise.all([
    db.$count(actions, and(eq(actions.userId, userId), eq(actions.isCompleted, 0))),
    db.$count(actions, and(eq(actions.userId, userId), eq(actions.isCompleted, 1))),
    db.$count(actions, eq(actions.userId, userId)),
  ]);

  let whereCond;
  let orderCond;
  let filterTitle = 'در صف و فعال ⏳';

  if (filter === 'completed') {
    whereCond = and(eq(actions.userId, userId), eq(actions.isCompleted, 1));
    orderCond = desc(actions.createdAt);
    filterTitle = 'تکمیل‌شده ✅';
  } else if (filter === 'all') {
    whereCond = eq(actions.userId, userId);
    orderCond = desc(actions.createdAt);
    filterTitle = 'همه موارد 📋';
  } else {
    whereCond = and(eq(actions.userId, userId), eq(actions.isCompleted, 0));
    orderCond = actions.dueTimestamp;
    filterTitle = 'در صف و فعال ⏳';
  }

  const currentCount =
    filter === 'completed' ? totalCompleted : filter === 'all' ? totalAll : totalActive;
  const totalPages = Math.max(1, Math.ceil(currentCount / PAGE_SIZE));
  if (page > totalPages) page = totalPages;

  const offset = (page - 1) * PAGE_SIZE;
  const rows = await db
    .select()
    .from(actions)
    .where(whereCond)
    .orderBy(orderCond)
    .limit(PAGE_SIZE)
    .offset(offset)
    .all();

  let text =
    `⏰ <b>کارها، اعلان‌ها و موعدها</b>\n\n` +
    `📊 <b>آمار:</b> ${toPersianDigits(totalActive)} فعال | ${toPersianDigits(totalCompleted)} انجام‌شده\n` +
    `🏷 <b>نمایش:</b> ${filterTitle}\n` +
    `──────────────────\n`;

  if (!rows || rows.length === 0) {
    text += `\n<i>هیچ موردی در این دسته‌بندی وجود ندارد.</i>\n`;
  } else {
    rows.forEach((r, idx) => {
      const itemNum = toPersianDigits(offset + idx + 1);
      const isDone = r.isCompleted === 1;
      const statusIcon = isDone ? '✅' : r.isNotified === 1 ? '🔔' : '⏳';
      const statusText = isDone
        ? 'انجام شد'
        : r.isNotified === 1
        ? 'اعلام‌شده'
        : 'در صف موعد';

      text += `\n${itemNum}. ${statusIcon} <b>${escapeHtml(r.title)}</b> <code>[#${r.id}]</code>`;
      if (r.dueAt) text += `\n   📅 موعد: ${escapeHtml(toPersianDigits(r.dueAt))}`;
      if (r.recurrence) text += ` (تکرار: ${escapeHtml(r.recurrence)})`;
      text += `\n   وضعیت: <i>${statusText}</i>`;
      if (r.notes) text += `\n   📝 ${escapeHtml(r.notes)}`;
      text += '\n';
    });
  }

  text += `──────────────────\n📄 <b>صفحه ${toPersianDigits(page)} از ${toPersianDigits(totalPages)}</b> (مجموع: ${toPersianDigits(currentCount)} مورد)`;

  const inline_keyboard = [];

  if (rows && rows.length > 0) {
    for (const r of rows) {
      const btnRow = [];
      if (r.isCompleted === 0) {
        btnRow.push({
          text: `✅ انجام شد #${r.id}`,
          callback_data: `act:done:${r.id}:${page}:${filter}`,
        });
        btnRow.push({
          text: `💤 +۱ ساعت`,
          callback_data: `act:snooze:${r.id}:60`,
        });
      } else {
        btnRow.push({
          text: `↩️ فعال‌سازی #${r.id}`,
          callback_data: `act:reopen:${r.id}:${page}:${filter}`,
        });
      }
      btnRow.push({
        text: `🗑 حذف #${r.id}`,
        callback_data: `act:del:${r.id}:${page}:${filter}`,
      });
      inline_keyboard.push(btnRow);
    }
  }

  if (totalPages > 1) {
    const navRow = [];
    if (page < totalPages) {
      navRow.push({ text: '◀️ بعدی', callback_data: `act:page:${page + 1}:${filter}` });
    }
    navRow.push({
      text: `📄 ${toPersianDigits(page)} / ${toPersianDigits(totalPages)}`,
      callback_data: `act:page:${page}:${filter}`,
    });
    if (page > 1) {
      navRow.push({ text: 'قبلی ▶️', callback_data: `act:page:${page - 1}:${filter}` });
    }
    inline_keyboard.push(navRow);
  }

  inline_keyboard.push([
    { text: (filter === 'active' ? '• ' : '') + '⏳ در صف', callback_data: `act:tab:active:1` },
    {
      text: (filter === 'completed' ? '• ' : '') + '✅ انجام‌شده',
      callback_data: `act:tab:completed:1`,
    },
    { text: (filter === 'all' ? '• ' : '') + '📋 همه', callback_data: `act:tab:all:1` },
  ]);

  return { text, keyboard: { inline_keyboard } };
}

export async function toggleFinancialSettled(userId, financialId) {
  const existing = await db
    .select()
    .from(financials)
    .where(and(eq(financials.userId, userId), eq(financials.id, Number(financialId))))
    .get();

  if (!existing) return null;

  const nextStatus = existing.status === 'completed' ? 'pending' : 'completed';
  await db
    .update(financials)
    .set({ status: nextStatus })
    .where(eq(financials.id, existing.id))
    .run();

  return { ...existing, status: nextStatus };
}

export async function deleteFinancial(userId, financialId) {
  return undoOrDeleteFinancial(userId, financialId);
}

export async function getDebtsPaginatedReport(userId, page = 1, filter = 'all') {
  const PAGE_SIZE = 4;
  page = Math.max(1, parseInt(page, 10) || 1);

  const allRows = await db
    .select()
    .from(financials)
    .where(
      and(
        eq(financials.userId, userId),
        or(eq(financials.type, 'debt'), eq(financials.type, 'receivable'))
      )
    )
    .orderBy(desc(financials.createdAt))
    .all();

  let totalReceivable = 0;
  let totalDebt = 0;
  let pendingCount = 0;
  let settledCount = 0;

  for (const r of allRows) {
    if (r.status === 'pending') {
      pendingCount++;
      if (r.type === 'receivable') totalReceivable += r.amount;
      if (r.type === 'debt') totalDebt += r.amount;
    } else {
      settledCount++;
    }
  }

  let filtered = allRows;
  let filterTitle = 'تسویه‌نشده‌ها (جاری) ⏳';

  if (filter === 'receivable') {
    filtered = allRows.filter((r) => r.type === 'receivable' && r.status === 'pending');
    filterTitle = 'فقط طلب‌ها (طلب من از دیگران) 🟢';
  } else if (filter === 'debt') {
    filtered = allRows.filter((r) => r.type === 'debt' && r.status === 'pending');
    filterTitle = 'فقط بدهی‌ها (بدهی من به دیگران) 🔴';
  } else if (filter === 'settled') {
    filtered = allRows.filter((r) => r.status === 'completed' || r.status === 'cleared');
    filterTitle = 'تسویه‌شده‌ها ⚪';
  } else {
    filtered = allRows.filter((r) => r.status === 'pending');
    filterTitle = 'تسویه‌نشده‌ها (جاری) ⏳';
  }

  const currentCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(currentCount / PAGE_SIZE));
  if (page > totalPages) page = totalPages;

  const offset = (page - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(offset, offset + PAGE_SIZE);

  let text =
    `🤝 <b>مدیریت بدهی‌ها و طلب‌ها</b>\n\n` +
    `🟢 <b>طلب‌های وصول‌نشده:</b> ${formatAmount(totalReceivable)} تومان\n` +
    `🔴 <b>بدهی‌های پرداخت‌نشده:</b> ${formatAmount(totalDebt)} تومان\n` +
    `📊 <b>تعداد:</b> ${toPersianDigits(pendingCount)} جاری | ${toPersianDigits(settledCount)} تسویه‌شده\n` +
    `🏷 <b>نمایش:</b> ${filterTitle}\n` +
    `──────────────────\n`;

  if (pageRows.length === 0) {
    text += `\n<i>هیچ موردی در این دسته‌بندی یافت نشد.</i>\n`;
  } else {
    pageRows.forEach((r, idx) => {
      const itemNum = toPersianDigits(offset + idx + 1);
      const isReceivable = r.type === 'receivable';
      const isSettled = r.status === 'completed' || r.status === 'cleared';
      const typeIcon = isSettled ? '⚪' : isReceivable ? '🟢' : '🔴';
      const typeLabel = isReceivable ? 'طلب از' : 'بدهی به';
      const origNote =
        r.originalAmount && r.originalAmount !== r.amount
          ? ` <i>(از ${formatAmount(r.originalAmount)})</i>`
          : '';

      text += `\n${itemNum}. ${typeIcon} <b>${typeLabel} ${escapeHtml(r.personName || 'شخص')}:</b> <code>[#${r.id}]</code>`;
      text += `\n   💰 مانده: <b>${formatAmount(r.amount)} تومان</b>${origNote}`;
      text += `\n   📌 موضوع: ${escapeHtml(r.title)}`;
      if (r.dueDate) text += `\n   📅 موعد: ${escapeHtml(toPersianDigits(r.dueDate))}`;
      text += `\n   وضعیت: <i>${isSettled ? 'تسویه‌شده' : 'در انتظار تسویه'}</i>\n`;
    });
  }

  text += `──────────────────\n📄 <b>صفحه ${toPersianDigits(page)} از ${toPersianDigits(totalPages)}</b> (مجموع: ${toPersianDigits(currentCount)} مورد)`;

  const inline_keyboard = [];

  if (pageRows.length > 0) {
    for (const r of pageRows) {
      const isSettled = r.status === 'completed' || r.status === 'cleared';
      const btnRow = [];
      if (!isSettled) {
        btnRow.push({
          text: `✅ تسویه #${r.id}`,
          callback_data: `fin:done:${r.id}:${page}:${filter}`,
        });
      } else {
        btnRow.push({
          text: `↩️ بازگشت #${r.id}`,
          callback_data: `fin:done:${r.id}:${page}:${filter}`,
        });
      }
      btnRow.push({
        text: `🗑 حذف #${r.id}`,
        callback_data: `fin:del:${r.id}:${page}:${filter}`,
      });
      inline_keyboard.push(btnRow);
    }
  }

  if (totalPages > 1) {
    const navRow = [];
    if (page < totalPages) {
      navRow.push({ text: '◀️ بعدی', callback_data: `fin:page:${page + 1}:${filter}` });
    }
    navRow.push({
      text: `📄 ${toPersianDigits(page)} / ${toPersianDigits(totalPages)}`,
      callback_data: `fin:page:${page}:${filter}`,
    });
    if (page > 1) {
      navRow.push({ text: 'قبلی ▶️', callback_data: `fin:page:${page - 1}:${filter}` });
    }
    inline_keyboard.push(navRow);
  }

  inline_keyboard.push([
    {
      text: (filter === 'receivable' ? '• ' : '') + '🟢 طلب‌ها',
      callback_data: `fin:tab:receivable:1`,
    },
    { text: (filter === 'debt' ? '• ' : '') + '🔴 بدهی‌ها', callback_data: `fin:tab:debt:1` },
    { text: (filter === 'all' ? '• ' : '') + '⏳ جاری', callback_data: `fin:tab:all:1` },
    { text: (filter === 'settled' ? '• ' : '') + '⚪ تسویه', callback_data: `fin:tab:settled:1` },
  ]);

  return { text, keyboard: { inline_keyboard } };
}

export async function getFinancialSummaryPaginated(userId, page = 1) {
  const PAGE_SIZE = 4;
  page = Math.max(1, parseInt(page, 10) || 1);

  const bankRows = await db.select().from(accounts).where(eq(accounts.userId, userId)).all();
  const allFinRows = await db
    .select()
    .from(financials)
    .where(eq(financials.userId, userId))
    .orderBy(desc(financials.createdAt))
    .all();

  let totalIncome = 0;
  let totalExpenses = 0;
  let totalDebts = 0;
  let totalReceivables = 0;

  for (const r of allFinRows) {
    if (r.type === 'income') totalIncome += r.amount;
    if (r.type === 'expense') totalExpenses += r.amount;
    if (r.type === 'debt' && r.status === 'pending') totalDebts += r.amount;
    if (r.type === 'receivable' && r.status === 'pending') totalReceivables += r.amount;
  }

  const balance = totalIncome - totalExpenses;
  const balanceSign = balance >= 0 ? '+' : '';

  const transactions = allFinRows.filter(
    (r) => r.type === 'income' || r.type === 'expense' || r.type === 'transfer'
  );
  const currentCount = transactions.length;
  const totalPages = Math.max(1, Math.ceil(currentCount / PAGE_SIZE));
  if (page > totalPages) page = totalPages;

  const offset = (page - 1) * PAGE_SIZE;
  const pageTx = transactions.slice(offset, offset + PAGE_SIZE);

  let text = `📊 <b>خلاصه وضعیت و تراز مالی</b>\n\n`;

  if (bankRows && bankRows.length > 0) {
    text += `🏦 <b>موجودی به تفکیک بانک‌ها:</b>\n`;
    bankRows.forEach((b) => {
      text += `• بانک <b>${escapeHtml(b.name)}</b>: ${formatAmount(b.balance)} تومان\n`;
    });
    text += `──────────────────\n`;
  }

  text +=
    `💰 <b>مجموع ورودی‌ها / درآمد:</b> ${formatAmount(totalIncome)} تومان\n` +
    `💸 <b>مجموع هزینه‌ها / خرج:</b> ${formatAmount(totalExpenses)} تومان\n` +
    `💳 <b>مانده تراز (درآمد - هزینه):</b> ${balanceSign}${formatAmount(balance)} تومان\n` +
    `🟢 <b>طلب‌های وصول‌نشده:</b> ${formatAmount(totalReceivables)} تومان\n` +
    `🔴 <b>بدهی‌های پرداخت‌نشده:</b> ${formatAmount(totalDebts)} تومان\n` +
    `──────────────────\n` +
    `🧾 <b>ریز تراکنش‌های مالی اخیر:</b>\n`;

  if (pageTx.length === 0) {
    text += `\n<i>هنوز تراکنش درآمد یا هزینه‌ای ثبت نشده است.</i>\n`;
  } else {
    pageTx.forEach((tx, idx) => {
      const num = toPersianDigits(offset + idx + 1);
      const isIncome = tx.type === 'income';
      const isTransfer = tx.type === 'transfer';
      const icon = isTransfer ? '🔄' : isIncome ? '📥' : '📤';
      const label = isTransfer ? 'انتقال بین‌بانکی' : isIncome ? 'ورودی' : 'خروجی';
      const sign = isTransfer ? '' : isIncome ? '+' : '-';

      text += `\n${num}. ${icon} <b>${escapeHtml(tx.title)}</b> (${label}) <code>[#${tx.id}]</code>`;
      text += `\n   مبلغ: ${sign}${formatAmount(tx.amount)} تومان`;
      if (tx.accountName) text += ` | بانک: ${escapeHtml(tx.accountName)}`;
      if (tx.toAccountName) text += ` ⬅️ ${escapeHtml(tx.toAccountName)}`;
      if (tx.personName) text += ` | شخص: ${escapeHtml(tx.personName)}`;
      text += '\n';
    });
  }

  text += `──────────────────\n📄 <b>صفحه ${toPersianDigits(page)} از ${toPersianDigits(totalPages)}</b> (مجموع: ${toPersianDigits(currentCount)} تراکنش)`;

  const inline_keyboard = [];
  if (totalPages > 1) {
    const navRow = [];
    if (page < totalPages) {
      navRow.push({ text: '◀️ تراکنش‌های قبلی', callback_data: `summary:page:${page + 1}` });
    }
    navRow.push({
      text: `📄 ${toPersianDigits(page)} / ${toPersianDigits(totalPages)}`,
      callback_data: `summary:page:${page}`,
    });
    if (page > 1) {
      navRow.push({ text: 'تراکنش‌های جدیدتر ▶️', callback_data: `summary:page:${page - 1}` });
    }
    inline_keyboard.push(navRow);
  }

  return { text, keyboard: { inline_keyboard } };
}

/**
 * Paginated Knowledge Graph (People & Notes) Report
 */
export async function getPeopleAndNotesPaginatedReport(userId, page = 1, tab = 'people') {
  const PAGE_SIZE = 4;
  page = Math.max(1, parseInt(page, 10) || 1);

  const [allEnts, allNotes] = await Promise.all([
    db.select().from(entities).where(eq(entities.userId, userId)).orderBy(desc(entities.lastInteractedAt)).all(),
    db.select().from(archiveNotes).where(eq(archiveNotes.userId, userId)).orderBy(desc(archiveNotes.id)).all(),
  ]);

  const activeNotes = (allNotes || []).filter((n) => n.status !== 'superseded');

  if (tab === 'notes') {
    const totalCount = activeNotes.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    if (page > totalPages) page = totalPages;
    const offset = (page - 1) * PAGE_SIZE;
    const pageRows = activeNotes.slice(offset, offset + PAGE_SIZE);

    let text =
      `🗂 <b>بایگانی هوشمند یادداشت‌ها و مکان اشیاء</b>\n\n` +
      `📊 <b>تعداد یادداشت‌های فعال:</b> ${toPersianDigits(totalCount)} مورد\n` +
      `──────────────────\n`;

    if (pageRows.length === 0) {
      text += `\n<i>هنوز یادداشتی ثبت نشده است.</i>\n`;
    } else {
      pageRows.forEach((n, idx) => {
        const num = toPersianDigits(offset + idx + 1);
        text += `\n${num}. 📝 <b>${escapeHtml(n.title)}</b> <code>[#${n.id}]</code>`;
        if (n.topicKey) text += ` <i>(${escapeHtml(n.topicKey)})</i>`;
        text += `\n   ${escapeHtml(n.content)}\n`;
      });
    }

    text += `──────────────────\n📄 <b>صفحه ${toPersianDigits(page)} از ${toPersianDigits(totalPages)}</b>`;

    const inline_keyboard = [];
    for (const n of pageRows) {
      inline_keyboard.push([
        { text: `🗑 حذف یادداشت #${n.id}`, callback_data: `kn:delnote:${n.id}:${page}` },
      ]);
    }

    if (totalPages > 1) {
      const navRow = [];
      if (page < totalPages) navRow.push({ text: '◀️ بعدی', callback_data: `kn:page:notes:${page + 1}` });
      navRow.push({ text: `📄 ${toPersianDigits(page)}/${toPersianDigits(totalPages)}`, callback_data: `kn:page:notes:${page}` });
      if (page > 1) navRow.push({ text: 'قبلی ▶️', callback_data: `kn:page:notes:${page - 1}` });
      inline_keyboard.push(navRow);
    }

    inline_keyboard.push([
      { text: '👥 پرونده اشخاص', callback_data: 'kn:tab:people:1' },
      { text: '• 🗂 یادداشت‌های فعال', callback_data: 'kn:tab:notes:1' },
    ]);

    return { text, keyboard: { inline_keyboard } };
  }

  // Default: People & Entities tab
  let relRows = [];
  try {
    relRows = await db
      .select()
      .from(relations)
      .where(and(eq(relations.userId, userId), eq(relations.status, 'active')))
      .all();
  } catch {
    // ignore
  }

  const totalCount = (allEnts || []).length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (page > totalPages) page = totalPages;
  const offset = (page - 1) * PAGE_SIZE;
  const pageRows = (allEnts || []).slice(offset, offset + PAGE_SIZE);

  let text =
    `👥 <b>پرونده اشخاص، شرکت‌ها و گراف روابط</b>\n\n` +
    `📊 <b>اشخاص ثبت‌شده:</b> ${toPersianDigits(totalCount)} نفر | <b>یادداشت‌ها:</b> ${toPersianDigits(activeNotes.length)}\n` +
    `──────────────────\n`;

  if (pageRows.length === 0) {
    text += `\n<i>هنوز شخص یا شرکتی در حافظه ثبت نشده است.</i>\n`;
  } else {
    pageRows.forEach((e, idx) => {
      const num = toPersianDigits(offset + idx + 1);
      text += `\n${num}. 👤 <b>${escapeHtml(e.name)}</b> <code>[#${e.id}]</code>`;
      if (e.role) text += `\n   🏷 نسبت/نقش: <b>${escapeHtml(e.role)}</b>`;
      if (e.traits) text += `\n   ✨ ویژگی‌ها: ${escapeHtml(e.traits)}`;
      const eRels = (relRows || []).filter(
        (r) => r.sourceEntityId === e.id || r.targetEntityId === e.id
      );
      if (eRels.length > 0) {
        text += `\n   🔗 روابط: ${escapeHtml(eRels.map((r) => `${r.sourceName} (${r.relation}) ${r.targetName}`).join(' ، '))}`;
      }
      text += '\n';
    });
  }

  text += `──────────────────\n📄 <b>صفحه ${toPersianDigits(page)} از ${toPersianDigits(totalPages)}</b>`;

  const inline_keyboard = [];
  if (totalPages > 1) {
    const navRow = [];
    if (page < totalPages) navRow.push({ text: '◀️ بعدی', callback_data: `kn:page:people:${page + 1}` });
    navRow.push({ text: `📄 ${toPersianDigits(page)}/${toPersianDigits(totalPages)}`, callback_data: `kn:page:people:${page}` });
    if (page > 1) navRow.push({ text: 'قبلی ▶️', callback_data: `kn:page:people:${page - 1}` });
    inline_keyboard.push(navRow);
  }

  inline_keyboard.push([
    { text: '• 👥 پرونده اشخاص', callback_data: 'kn:tab:people:1' },
    { text: '🗂 یادداشت‌های فعال', callback_data: 'kn:tab:notes:1' },
  ]);

  return { text, keyboard: { inline_keyboard } };
}

// ==========================================
// 6. Token Usage & Backup Export/Import
// ==========================================

export async function recordTokenUsage(userId, model, promptTokens, completionTokens, totalTokens) {
  if (!totalTokens) return;
  await db
    .insert(tokenUsage)
    .values({
      userId,
      model: model || 'unknown',
      promptTokens: promptTokens || 0,
      completionTokens: completionTokens || 0,
      totalTokens: totalTokens || 0,
    })
    .run();
}

export async function getTokenUsageReport(userId) {
  const rows = await db.select().from(tokenUsage).where(eq(tokenUsage.userId, userId)).all();
  const currentProviderRow = await db.select().from(settings).where(eq(settings.key, 'ai_provider')).get();
  const currentGeminiModelRow = await db.select().from(settings).where(eq(settings.key, 'gemini_model')).get();
  const currentOpenRouterModelRow = await db.select().from(settings).where(eq(settings.key, 'openrouter_model')).get();

  const activeProvider = currentProviderRow?.value || 'gemini';
  const activeModel =
    activeProvider === 'openrouter'
      ? currentOpenRouterModelRow?.value || 'deepseek/deepseek-chat'
      : currentGeminiModelRow?.value || 'gemini-3-flash-preview';

  let totalPrompt = 0;
  let totalComp = 0;
  let total = 0;
  const requestsCount = (rows || []).length;

  for (const r of rows) {
    totalPrompt += r.promptTokens;
    totalComp += r.completionTokens;
    total += r.totalTokens;
  }

  const estimatedUsd = totalPrompt * 0.0000001 + totalComp * 0.0000004;
  const estimatedTomans = Math.round(estimatedUsd * 160000);
  const providerTitle = activeProvider === 'openrouter' ? '🌐 OpenRouter' : '✨ Google Gemini';

  const text =
    `⚡ <b>وضعیت مصرف توکن و مدل هوش مصنوعی:</b>\n\n` +
    `🏢 <b>ارائه‌دهنده فعال:</b> ${providerTitle}\n` +
    `🤖 <b>مدل فعال کنونی:</b> <code>${escapeHtml(activeModel)}</code>\n` +
    `📨 <b>تعداد پیام‌های پردازش‌شده:</b> ${toPersianDigits(requestsCount)}\n` +
    `📥 <b>توکن‌های ورودی (پرامپت):</b> ${formatAmount(totalPrompt)}\n` +
    `📤 <b>توکن‌های خروجی (پاسخ):</b> ${formatAmount(totalComp)}\n` +
    `📊 <b>مجموع کل توکن‌ها:</b> ${formatAmount(total)}\n` +
    `💵 <b>هزینه تخمینی:</b> $${estimatedUsd.toFixed(5)} (~ ${formatAmount(estimatedTomans)} تومان)\n\n` +
    `<i>برای تغییر سریع مدل روی دکمه‌های زیر کلیک کنید:</i>`;

  const keyboard = {
    inline_keyboard: [
      [
        {
          text:
            (activeModel === 'gemini-3-flash-preview' ? '✅ ' : '') +
            '🚀 Gemini 3 Flash (هوشمند و دقیق)',
          callback_data: 'model:gemini-3-flash-preview',
        },
      ],
      [
        {
          text:
            (activeModel === 'gemini-3.5-flash-lite' ? '✅ ' : '') +
            '⚡ Gemini 3.5 Flash Lite (فوق‌سریع و کم‌مصرف)',
          callback_data: 'model:gemini-3.5-flash-lite',
        },
      ],
      [
        {
          text:
            (activeModel === 'deepseek/deepseek-chat' ? '✅ ' : '') +
            '🇨🇳 DeepSeek V3 (OpenRouter)',
          callback_data: 'model:openrouter:deepseek/deepseek-chat',
        },
      ],
      [
        {
          text:
            (activeModel === 'meta-llama/llama-3.3-70b-instruct' ? '✅ ' : '') +
            '🦙 Llama 3.3 70B (OpenRouter)',
          callback_data: 'model:openrouter:meta-llama/llama-3.3-70b-instruct',
        },
      ],
      [
        {
          text:
            (activeModel === 'anthropic/claude-3.5-sonnet' ? '✅ ' : '') +
            '🎭 Claude 3.5 Sonnet (OpenRouter)',
          callback_data: 'model:openrouter:anthropic/claude-3.5-sonnet',
        },
      ],
    ],
  };

  return { text, keyboard };
}

/**
 * Exports all user drawers into a clean JSON backup object
 */
export async function exportUserBackupJson(userId) {
  const [ents, projs, accs, fins, acts, notes, prof] = await Promise.all([
    db.select().from(entities).where(eq(entities.userId, userId)).all(),
    db.select().from(projects).where(eq(projects.userId, userId)).all(),
    db.select().from(accounts).where(eq(accounts.userId, userId)).all(),
    db.select().from(financials).where(eq(financials.userId, userId)).all(),
    db.select().from(actions).where(eq(actions.userId, userId)).all(),
    db.select().from(archiveNotes).where(eq(archiveNotes.userId, userId)).all(),
    db.select().from(userProfile).where(eq(userProfile.userId, userId)).all(),
  ]);

  let rels = [];
  try {
    rels = await db.select().from(relations).where(eq(relations.userId, userId)).all();
  } catch {
    // optional
  }

  return {
    version: '2.0.0',
    exportedAt: new Date().toISOString(),
    userId,
    data: {
      entities: ents || [],
      relations: rels || [],
      projects: projs || [],
      accounts: accs || [],
      financials: fins || [],
      actions: acts || [],
      archiveNotes: notes || [],
      userProfile: prof || [],
    },
  };
}

/**
 * Bulletproof, Zero-Error, Idempotent Backup Restore Engine.
 * - Pre-validates JSON structure before touching the database.
 * - Sanitizes all types, strings, numbers, and timestamps.
 * - Remaps old Entity/Project IDs to actual database IDs.
 * - Strictly deduplicates records so importing the same backup multiple times NEVER duplicates data or corrupts balances.
 */
export async function importUserBackupJson(userId, rawBackupInput) {
  if (!userId) throw new Error('شناسه کاربر برای بازیابی بکاپ نامعتبر است.');

  let parsed = rawBackupInput;
  if (typeof rawBackupInput === 'string') {
    try {
      parsed = JSON.parse(rawBackupInput.trim());
    } catch {
      throw new Error('فایل ارسالی یک JSON معتبر نیست.');
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('ساختار فایل بکاپ نامعتبر است.');
  }

  // Support both { data: { ... } } format and direct overview dump format
  const payload = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;

  const hasValidArrays =
    Array.isArray(payload.accounts) ||
    Array.isArray(payload.financials) ||
    Array.isArray(payload.actions) ||
    Array.isArray(payload.entities) ||
    Array.isArray(payload.archiveNotes) ||
    Array.isArray(payload.notes) ||
    Array.isArray(payload.userProfile) ||
    Array.isArray(payload.profile);

  if (!hasValidArrays) {
    throw new Error('هیچ جدول معتبری در فایل بکاپ یافت نشد.');
  }

  const safeStr = (val, fallback = '') =>
    val !== null && val !== undefined && String(val).trim() ? String(val).trim() : fallback;
  const safeNum = (val, fallback = 0) => {
    const n = Number(val);
    return isFinite(n) ? n : fallback;
  };

  // Load current state for strict deduplication (clone arrays to avoid reference mutation)
  const [rawFins, rawActs, rawNotes, rawProf] = await Promise.all([
    db.select().from(financials).where(eq(financials.userId, userId)).all(),
    db.select().from(actions).where(eq(actions.userId, userId)).all(),
    db.select().from(archiveNotes).where(eq(archiveNotes.userId, userId)).all(),
    db.select().from(userProfile).where(eq(userProfile.userId, userId)).all(),
  ]);
  const existingFins = [...(rawFins || [])];
  const existingActs = [...(rawActs || [])];
  const existingNotes = [...(rawNotes || [])];
  const existingProf = [...(rawProf || [])];

  const counts = {
    accounts: 0,
    entities: 0,
    relations: 0,
    projects: 0,
    financials: 0,
    actions: 0,
    notes: 0,
    userProfile: 0,
    skippedDuplicates: 0,
  };

  const entityIdMap = new Map();
  const projectIdMap = new Map();

  // 1. Restore Accounts (Idempotent upsert by normalized bank name)
  if (Array.isArray(payload.accounts)) {
    for (const acc of payload.accounts) {
      if (!acc || !acc.name) continue;
      const saved = await updateOrSetAccount(userId, safeStr(acc.name), safeNum(acc.balance, 0), 0);
      if (saved) counts.accounts++;
    }
  }

  // 2. Restore Entities (Idempotent upsert + ID mapping)
  if (Array.isArray(payload.entities)) {
    for (const ent of payload.entities) {
      if (!ent || !ent.name) continue;
      const saved = await findOrCreateEntity(
        userId,
        safeStr(ent.name),
        safeStr(ent.role, null),
        safeStr(ent.traits, null),
        safeStr(ent.aliases, null),
        safeStr(ent.type, 'person')
      );
      if (saved) {
        if (ent.id) entityIdMap.set(Number(ent.id), saved.id);
        counts.entities++;
      }
    }
  }

  // 3. Restore Knowledge Graph Relations (Idempotent edge linking)
  if (Array.isArray(payload.relations)) {
    for (const rel of payload.relations) {
      if (!rel || !rel.sourceName || !rel.relation) continue;
      if (rel.status === 'superseded') continue;
      const saved = await linkEntityRelation(
        userId,
        safeStr(rel.sourceName),
        safeStr(rel.targetName, 'من'),
        safeStr(rel.relation),
        safeStr(rel.notes, null)
      );
      if (saved) counts.relations++;
    }
  }

  // 4. Restore Projects (Idempotent upsert + ID mapping)
  if (Array.isArray(payload.projects)) {
    for (const proj of payload.projects) {
      if (!proj || !proj.name) continue;
      const mappedEntId = proj.entityId ? entityIdMap.get(Number(proj.entityId)) || null : null;
      const saved = await findOrCreateProject(
        userId,
        safeStr(proj.name),
        mappedEntId,
        safeStr(proj.description, null)
      );
      if (saved) {
        if (proj.id) projectIdMap.set(Number(proj.id), saved.id);
        counts.projects++;
      }
    }
  }

  // 5. Restore Financials (Strictly deduplicated — does NOT re-trigger bank balance delta since accounts were restored in step 1!)
  if (Array.isArray(payload.financials)) {
    for (const fin of payload.financials) {
      if (!fin || !fin.title) continue;
      const amt = Math.abs(safeNum(fin.amount, 0));
      if (amt <= 0) continue;

      const fType = safeStr(fin.type, 'expense');
      const fTitle = safeStr(fin.title, 'تراکنش مالی');
      const fAcc = normalizeAccountName(fin.accountName);
      const fToAcc = normalizeAccountName(fin.toAccountName);
      const fPerson = safeStr(fin.personName, null);
      const fStatus = safeStr(fin.status, 'completed');

      const isDup = (existingFins || []).some(
        (ex) =>
          ex.type === fType &&
          Math.abs(Number(ex.amount) - amt) < 1 &&
          normalizePersianText(ex.title) === normalizePersianText(fTitle) &&
          (ex.accountName || null) === (fAcc || null) &&
          (ex.personName || null) === (fPerson || null)
      );

      if (isDup) {
        counts.skippedDuplicates++;
        continue;
      }

      const mappedEntId = fin.entityId ? entityIdMap.get(Number(fin.entityId)) || null : null;
      const mappedProjId = fin.projectId ? projectIdMap.get(Number(fin.projectId)) || null : null;

      const [inserted] = await db
        .insert(financials)
        .values({
          userId,
          chatId: userId,
          type: fType,
          title: fTitle,
          amount: amt,
          originalAmount: safeNum(fin.originalAmount, amt),
          accountName: fAcc || null,
          toAccountName: fToAcc || null,
          entityId: mappedEntId,
          projectId: mappedProjId,
          personName: fPerson,
          status: fStatus,
          dueDate: safeStr(fin.dueDate, null),
          photoFileId: safeStr(fin.photoFileId, null),
          notes: safeStr(fin.notes, null),
        })
        .returning()
        .run();

      if (inserted) {
        existingFins.push(inserted);
        counts.financials++;
      }
    }
  }

  // 6. Restore Actions / Reminders (Deduplicated)
  if (Array.isArray(payload.actions)) {
    for (const act of payload.actions) {
      if (!act || !act.title) continue;
      const aTitle = safeStr(act.title);
      const aDueTs = act.dueTimestamp ? safeNum(act.dueTimestamp, null) : null;

      const isDup = (existingActs || []).some(
        (ex) =>
          normalizePersianText(ex.title) === normalizePersianText(aTitle) &&
          Math.abs((ex.dueTimestamp || 0) - (aDueTs || 0)) < 60
      );

      if (isDup) {
        counts.skippedDuplicates++;
        continue;
      }

      const mappedEntId = act.entityId ? entityIdMap.get(Number(act.entityId)) || null : null;
      const mappedProjId = act.projectId ? projectIdMap.get(Number(act.projectId)) || null : null;

      const [inserted] = await db
        .insert(actions)
        .values({
          userId,
          chatId: userId,
          title: aTitle,
          type: safeStr(act.type, 'reminder'),
          dueAt: safeStr(act.dueAt, 'نامشخص'),
          dueTimestamp: aDueTs,
          recurrence: safeStr(act.recurrence, null),
          entityId: mappedEntId,
          projectId: mappedProjId,
          isNotified: safeNum(act.isNotified, 0) ? 1 : 0,
          isCompleted: safeNum(act.isCompleted, 0) ? 1 : 0,
          notes: safeStr(act.notes, null),
        })
        .returning()
        .run();

      if (inserted) {
        existingActs.push(inserted);
        counts.actions++;
      }
    }
  }

  // 7. Restore Archive Notes (Deduplicated & Topic-Key Aware)
  const rawNotesList = Array.isArray(payload.archiveNotes)
    ? payload.archiveNotes
    : Array.isArray(payload.notes)
    ? payload.notes
    : [];

  for (const n of rawNotesList) {
    if (!n || (!n.title && !n.content)) continue;
    if (n.status === 'superseded') continue;

    const nTitle = safeStr(n.title, safeStr(n.content).slice(0, 30));
    const nContent = safeStr(n.content, nTitle);

    const isDup = (existingNotes || []).some(
      (ex) =>
        ex.status !== 'superseded' &&
        normalizePersianText(ex.title) === normalizePersianText(nTitle) &&
        normalizePersianText(ex.content) === normalizePersianText(nContent)
    );

    if (isDup) {
      counts.skippedDuplicates++;
      continue;
    }

    const mappedEntId = n.entityId ? entityIdMap.get(Number(n.entityId)) || null : null;
    const mappedProjId = n.projectId ? projectIdMap.get(Number(n.projectId)) || null : null;

    const saved = await upsertSmartNote(userId, {
      topicKey: safeStr(n.topicKey, null),
      keywords: safeStr(n.keywords, null),
      title: nTitle,
      content: nContent,
      entityId: mappedEntId,
      projectId: mappedProjId,
      category: safeStr(n.category, 'general'),
      photoFileId: safeStr(n.photoFileId, null),
    });

    if (saved) {
      existingNotes.push(saved);
      counts.notes++;
    }
  }

  // 8. Restore User Profile Facts (Deduplicated)
  const rawProfileList = Array.isArray(payload.userProfile)
    ? payload.userProfile
    : Array.isArray(payload.profile)
    ? payload.profile
    : [];

  for (const pf of rawProfileList) {
    if (!pf || !pf.fact) continue;
    if (pf.status === 'superseded') continue;
    const cleanFact = safeStr(pf.fact);

    const isDup = (existingProf || []).some(
      (ex) =>
        ex.status !== 'superseded' &&
        normalizePersianText(ex.fact) === normalizePersianText(cleanFact)
    );

    if (isDup) {
      counts.skippedDuplicates++;
      continue;
    }

    const saved = await upsertSmartUserFact(
      userId,
      cleanFact,
      safeStr(pf.category, 'general'),
      safeStr(pf.topicKey, null)
    );
    if (saved) {
      existingProf.push(saved);
      counts.userProfile++;
    }
  }

  // Run Jev Memory Consolidation after restore to ensure summaries are 100% consistent
  await consolidateJevMemory(userId);

  return {
    ok: true,
    counts,
  };
}

/**
 * Jev-Mem Deterministic Memory Consolidator:
 * - Synthesizes entity dossiers (`summary`) from active graph relations and open debts/receivables.
 * - Supersedes older duplicate topicKey notes so only the newest active truth remains active.
 */
export async function consolidateJevMemory(userId) {
  try {
    const [allEnts, allRels, allFins, allNotes] = await Promise.all([
      db.select().from(entities).where(eq(entities.userId, userId)).all(),
      db.select().from(relations).where(and(eq(relations.userId, userId), eq(relations.status, 'active'))).all(),
      db.select().from(financials).where(and(eq(financials.userId, userId), eq(financials.status, 'pending'))).all(),
      db.select().from(archiveNotes).where(eq(archiveNotes.userId, userId)).orderBy(desc(archiveNotes.id)).all(),
    ]);

    // 1. Deduplicate active notes sharing the exact same topicKey (keep newest active, mark older superseded)
    const seenTopics = new Map();
    for (const note of allNotes || []) {
      if (note.status === 'superseded' || !note.topicKey) continue;
      const normKey = normalizeTopicKey(note.topicKey);
      if (!normKey) continue;
      if (seenTopics.has(normKey)) {
        const newestId = seenTopics.get(normKey);
        if (note.id !== newestId) {
          await db
            .update(archiveNotes)
            .set({ status: 'superseded', supersededBy: newestId })
            .where(eq(archiveNotes.id, note.id))
            .run();
        }
      } else {
        seenTopics.set(normKey, note.id);
      }
    }

    // 2. Synthesize rich entity summaries from relations + open financials
    for (const ent of allEnts || []) {
      const parts = [];
      if (ent.role) parts.push(`نقش: ${ent.role}`);

      const rels = (allRels || []).filter(
        (r) => r.sourceEntityId === ent.id || r.targetEntityId === ent.id
      );
      if (rels.length > 0) {
        parts.push(
          `روابط: ${rels.map((r) => `${r.sourceName} (${r.relation}) ${r.targetName}`).join('، ')}`
        );
      }

      const openFins = (allFins || []).filter(
        (f) =>
          f.entityId === ent.id ||
          (f.personName &&
            normalizePersianText(f.personName) === normalizePersianText(ent.name))
      );
      let recSum = 0;
      let debtSum = 0;
      for (const f of openFins) {
        if (f.type === 'receivable') recSum += f.amount;
        if (f.type === 'debt') debtSum += f.amount;
      }
      if (recSum > 0) parts.push(`طلب باز از او: ${formatAmount(recSum)} تومان`);
      if (debtSum > 0) parts.push(`بدهی باز به او: ${formatAmount(debtSum)} تومان`);

      const newSummary = parts.join(' | ') || null;
      if (newSummary && newSummary !== ent.summary) {
        await db
          .update(entities)
          .set({ summary: newSummary })
          .where(eq(entities.id, ent.id))
          .run();
      }
    }
  } catch (err) {
    console.warn('Jev memory consolidation warning:', err.message);
  }
}

/**
 * Generates a Smart Morning / Daily Briefing Report (Zero AI Tokens, 100% Deterministic)
 */
export async function generateDailyBriefing(userId, city = 'تهران') {
  await consolidateJevMemory(userId);
  const dateCtx = getCurrentContext();

  const [bankRows, activeActions, pendingFins, weatherText] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.userId, userId)).all(),
    db
      .select()
      .from(actions)
      .where(and(eq(actions.userId, userId), eq(actions.isCompleted, 0)))
      .orderBy(actions.dueTimestamp)
      .limit(8)
      .all(),
    db
      .select()
      .from(financials)
      .where(and(eq(financials.userId, userId), eq(financials.status, 'pending')))
      .all(),
    getWeather(city),
  ]);

  const totalBankBalance = (bankRows || []).reduce((acc, b) => acc + (Number(b.balance) || 0), 0);
  let totalRec = 0;
  let totalDebt = 0;
  for (const f of pendingFins || []) {
    if (f.type === 'receivable') totalRec += f.amount;
    if (f.type === 'debt') totalDebt += f.amount;
  }

  let text =
    `☀️ <b>بریفینگ و خلاصه روزانه مغز دوم</b>\n` +
    `📅 <b>امروز:</b> ${dateCtx.persianFull} (ساعت ${dateCtx.tehranTime})\n` +
    `──────────────────\n\n` +
    `🌤 ${weatherText}\n` +
    `──────────────────\n\n` +
    `⏰ <b>برنامه‌ها و کارهای باز شما (${toPersianDigits((activeActions || []).length)} مورد):</b>\n`;

  if (!activeActions || activeActions.length === 0) {
    text += `• <i>هیچ کار یا یادآور فوری در صف نداری. روز آرومی داشته باشی!</i>\n`;
  } else {
    activeActions.forEach((a, idx) => {
      text += `${toPersianDigits(idx + 1)}. 📌 <b>${escapeHtml(a.title)}</b> — <i>${escapeHtml(toPersianDigits(a.dueAt || 'به زودی'))}</i>\n`;
    });
  }

  text +=
    `\n──────────────────\n` +
    `🏦 <b>مجموع نقدینگی بانک‌ها:</b> ${formatAmount(totalBankBalance)} تومان\n` +
    `🟢 <b>طلب‌های وصول‌نشده:</b> ${formatAmount(totalRec)} تومان\n` +
    `🔴 <b>بدهی‌های پرداخت‌نشده:</b> ${formatAmount(totalDebt)} تومان`;

  return text;
}

