/**
 * archivist.js — Core Faceted Filing and Retrieval Engine
 * Manages Entities, Projects, Financials, Actions/Reminders, Archive Notes & Conversations
 */
import { db } from 'sdk';
import { eq, and, desc, sql, like, or } from 'sdk/db';
import {
  entities,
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
import { lte } from 'sdk/db';
import { formatAmount, toPersianDigits } from './persian.js';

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
  await db.insert(conversations).values({
    userId,
    sessionId: next,
    role: 'model',
    content: 'جلسه گفتگوی جدید آغاز شد.',
  }).run();
  return next;
}

export async function getSessionHistory(userId, sessionId, limit = 8) {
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
    await db.insert(conversations).values({
      userId,
      sessionId,
      role: 'user',
      content: userText,
    }).run();
  }
  if (modelReply) {
    await db.insert(conversations).values({
      userId,
      sessionId,
      role: 'model',
      content: modelReply,
    }).run();
  }
}

// ==========================================
// 2. User Profile (شناخت شما و ترجیحات)
// ==========================================

export async function recordUserFact(userId, fact, category = 'general') {
  if (!fact) return;
  await db.insert(userProfile).values({
    userId,
    fact: fact.trim(),
    category,
  }).run();
}

export async function getUserProfileSummary(userId) {
  const rows = await db
    .select()
    .from(userProfile)
    .where(eq(userProfile.userId, userId))
    .orderBy(desc(userProfile.createdAt))
    .limit(15)
    .all();

  if (!rows || rows.length === 0) return '';
  return rows.map((r) => `• ${r.fact}`).join('\n');
}

// ==========================================
// 3. Entities (شناسنامه افراد، همکاران، مدیران)
// ==========================================

export async function findOrCreateEntity(userId, name, role = null, traits = null) {
  if (!name) return null;
  const cleanName = name.trim();

  const existing = await db
    .select()
    .from(entities)
    .where(
      and(
        eq(entities.userId, userId),
        or(
          eq(entities.name, cleanName),
          like(entities.aliases, `%${cleanName}%`)
        )
      )
    )
    .get();

  if (existing) {
    const updates = { lastInteractedAt: new Date() };
    if (role && role !== 'فرد' && role !== 'شخص' && role !== 'person') {
      updates.role = role;
      updates.summary = `نقش: ${role}`;
    }
    if (traits) {
      updates.traits = existing.traits ? `${existing.traits} | ${traits}` : traits;
    }
    await db.update(entities).set(updates).where(eq(entities.id, existing.id)).run();
    return { ...existing, ...updates };
  }

  const cleanRole = (role && role !== 'فرد' && role !== 'شخص' && role !== 'person') ? role : null;
  const [created] = await db
    .insert(entities)
    .values({
      userId,
      name: cleanName,
      aliases: cleanName,
      type: 'person',
      role: cleanRole,
      traits: traits || null,
      summary: cleanRole ? `نقش: ${cleanRole}` : null,
      lastInteractedAt: new Date(),
    })
    .returning()
    .run();

  return created;
}

export async function getRelevantEntitiesContext(userId, text) {
  const allEntities = await db
    .select()
    .from(entities)
    .where(eq(entities.userId, userId))
    .all();

  if (!allEntities || allEntities.length === 0) return '';

  let matched = allEntities.filter((e) => {
    if (text.includes(e.name)) return true;
    if (e.aliases && e.aliases.split(',').some((a) => a.trim() && text.includes(a.trim()))) {
      return true;
    }
    return false;
  });

  // Pronoun resolution: if user used pronouns like "ازش", "بهش", "براش", fallback to the most recently interacted entity!
  if (matched.length === 0 && /(?:ازش|بهش|باهاش|براش|واسش|اون|کیه|نسبت)/i.test(text)) {
    const mostRecent = await db
      .select()
      .from(entities)
      .where(eq(entities.userId, userId))
      .orderBy(desc(entities.lastInteractedAt))
      .limit(1)
      .get();
    if (mostRecent) {
      matched = [mostRecent];
    }
  }

  if (matched.length === 0) return '';

  const cards = [];
  for (const e of matched) {
    let card = `[پرونده شخص: ${e.name}]`;
    if (e.role) card += ` | نسبت/نقش: ${e.role}`;
    if (e.traits) card += ` | ویژگی‌ها: ${e.traits}`;
    if (e.summary) card += ` | خلاصه: ${e.summary}`;

    // Fetch financial transactions with this person
    const personTxs = await db
      .select()
      .from(financials)
      .where(and(eq(financials.userId, userId), eq(financials.personName, e.name)))
      .orderBy(desc(financials.createdAt))
      .limit(5)
      .all();

    if (personTxs && personTxs.length > 0) {
      card += `\n   تراکنش‌های مالی مرتبط با ${e.name}:`;
      personTxs.forEach((tx) => {
        const typeLabel = tx.type === 'income' ? 'دریافتی/واریز' : (tx.type === 'expense' ? 'پرداختی/خرج' : (tx.type === 'receivable' ? 'طلب' : 'بدهی'));
        const statusText = tx.status === 'completed' ? ' [تسویه‌شده/کامل]' : ' [در صف/تسویه‌نشده]';
        card += `\n   • ${typeLabel}${statusText}: ${formatAmount(tx.amount)} تومان (${tx.title})`;
      });
    }
    cards.push(card);
  }

  return cards.join('\n\n');
}

// ==========================================
// 4. Projects (پروژه‌ها)
// ==========================================

export async function findOrCreateProject(userId, name, entityId = null, description = null) {
  if (!name) return null;
  const cleanName = name.trim();

  const existing = await db
    .select()
    .from(projects)
    .where(and(eq(projects.userId, userId), eq(projects.name, cleanName)))
    .get();

  if (existing) {
    if (entityId && !existing.entityId) {
      await db.update(projects).set({ entityId }).where(eq(projects.id, existing.id)).run();
    }
    return existing;
  }

  const [created] = await db
    .insert(projects)
    .values({
      userId,
      name: cleanName,
      entityId: entityId || null,
      description: description || null,
      status: 'active',
    })
    .returning()
    .run();

  return created;
}

// ==========================================
// 5. Accounts & Banks (بانک‌ها و موجودی حساب‌ها با نرمال‌سازی دقیق)
// ==========================================

const KNOWN_BANKS = [
  'ملی', 'صادرات', 'ملت', 'تجارت', 'سپه', 'کشاورزی', 'مسکن',
  'سامان', 'پاسارگاد', 'پارسیان', 'خاورمیانه', 'سینا', 'بلو',
  'رسالت', 'مهر ایران', 'آینده', 'شهر', 'دی', 'ایران زمین',
  'گردشگری', 'سرمایه', 'کارآفرین', 'پست بانک', 'توسعه تعاون', 'رفاه'
];

export function normalizeAccountName(rawName) {
  if (!rawName) return null;
  let clean = rawName.trim().replace(/^بانک\s+/, '').replace(/\s+من$/, '').replace(/^حساب\s+/, '');
  
  // Reject garbage names generated by confused LLMs
  const garbage = ['مغز دوم', 'متفرقه', 'اصلاح', 'تراکنش', 'بانک', 'حساب', 'نامشخص', 'دستیار'];
  if (garbage.includes(clean)) return null;

  for (const b of KNOWN_BANKS) {
    if (clean.includes(b) || b.includes(clean)) {
      return b;
    }
  }
  return clean;
}

export async function updateOrSetAccount(userId, accountName, newBalance = null, delta = 0) {
  const cleanName = normalizeAccountName(accountName);
  if (!cleanName) return null;

  const existing = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.name, cleanName)))
    .get();

  if (existing) {
    const finalBalance = newBalance !== null ? Number(newBalance) : (existing.balance + delta);
    await db
      .update(accounts)
      .set({ balance: finalBalance, updatedAt: new Date() })
      .where(eq(accounts.id, existing.id))
      .run();
    return { ...existing, balance: finalBalance };
  }

  const initialBalance = newBalance !== null ? Number(newBalance) : delta;
  const [created] = await db
    .insert(accounts)
    .values({
      userId,
      name: cleanName,
      balance: initialBalance,
      currency: 'تومان',
    })
    .returning()
    .run();

  return created;
}

export async function transferBetweenAccounts(userId, fromBank, toBank, amount) {
  const cleanFrom = normalizeAccountName(fromBank);
  const cleanTo = normalizeAccountName(toBank);
  const numAmount = Number(amount);
  if (!cleanFrom || !cleanTo || isNaN(numAmount) || numAmount <= 0) return null;

  // 1. Deduct from source bank
  await updateOrSetAccount(userId, cleanFrom, null, -numAmount);
  // 2. Add to destination bank
  await updateOrSetAccount(userId, cleanTo, null, numAmount);

  // 3. Record financial transaction
  const [created] = await db
    .insert(financials)
    .values({
      userId,
      chatId: userId,
      type: 'expense',
      title: `انتقال از ${cleanFrom} به ${cleanTo}`,
      amount: numAmount,
      accountName: cleanFrom,
      status: 'completed',
      notes: `انتقال وجه بین بانکی از حساب ${cleanFrom} به ${cleanTo}`,
    })
    .returning()
    .run();

  return created;
}

export async function getAccountsSummary(userId, requestedBank = null) {
  const rows = await db.select().from(accounts).where(eq(accounts.userId, userId)).all();

  if (!rows || rows.length === 0) {
    if (requestedBank) {
      return `برای بانک ${requestedBank} موجودی یا حسابی ثبت نکردی. هنوز حسابی در سیستم نداری.`;
    }
    return `هنوز هیچ حساب یا موجودی بانکی ثبت نکرده‌ای.`;
  }

  if (requestedBank) {
    const matched = rows.find((r) => r.name.includes(requestedBank) || requestedBank.includes(r.name));
    if (matched) {
      return `🏦 موجودی ثبت‌شده بانک ${matched.name}: ${formatAmount(matched.balance)} تومان است.`;
    } else {
      const otherBanks = rows.map((r) => `• بانک ${r.name}: ${formatAmount(r.balance)} تومان`).join('\n');
      return `برای بانک ${requestedBank} موجودی یا حسابی ثبت نکردی.\n\nموجودی حساب‌های ثبت‌شده شما:\n${otherBanks}`;
    }
  }

  let text = '🏦 *موجودی حساب‌ها و بانک‌های شما:*\n';
  rows.forEach((r) => {
    text += `\n• *بانک ${r.name}:* ${formatAmount(r.balance)} تومان`;
  });
  return text;
}

// ==========================================
// 6. Financials (حساب و کتاب، خرج، بدهی، طلب)
// ==========================================

export async function recordFinancial(userId, chatId, data) {
  const { type, title, amount, entityId, projectId, personName, accountName, newBalance, dueDate, notes } = data;
  const numAmount = Number(amount) || 0;

  // Handle debt / receivable repayments & settlements
  if (personName && (type === 'receivable_repayment' || (type === 'income' && /پس داد|تسویه|طلب|بازپرداخت/i.test(title || notes || '')))) {
    // Someone paid back money they owed us: reduce pending receivables
    const pendingReceivables = await db
      .select()
      .from(financials)
      .where(
        and(
          eq(financials.userId, userId),
          eq(financials.type, 'receivable'),
          eq(financials.status, 'pending'),
          like(financials.personName, `%${personName}%`)
        )
      )
      .orderBy(financials.createdAt)
      .all();

    let remainingToDeduct = numAmount;
    for (const rec of pendingReceivables) {
      if (remainingToDeduct <= 0) break;
      if (rec.amount <= remainingToDeduct) {
        remainingToDeduct -= rec.amount;
        await db.update(financials).set({ status: 'completed' }).where(eq(financials.id, rec.id)).run();
      } else {
        const newRem = rec.amount - remainingToDeduct;
        remainingToDeduct = 0;
        await db.update(financials).set({ amount: newRem }).where(eq(financials.id, rec.id)).run();
      }
    }
  } else if (personName && (type === 'debt_repayment' || (type === 'expense' && /پس دادم|تسویه|بدهی|قرضم/i.test(title || notes || '')))) {
    // We paid back money we owed someone: reduce pending debts
    const pendingDebts = await db
      .select()
      .from(financials)
      .where(
        and(
          eq(financials.userId, userId),
          eq(financials.type, 'debt'),
          eq(financials.status, 'pending'),
          like(financials.personName, `%${personName}%`)
        )
      )
      .orderBy(financials.createdAt)
      .all();

    let remainingToDeduct = numAmount;
    for (const debt of pendingDebts) {
      if (remainingToDeduct <= 0) break;
      if (debt.amount <= remainingToDeduct) {
        remainingToDeduct -= debt.amount;
        await db.update(financials).set({ status: 'completed' }).where(eq(financials.id, debt.id)).run();
      } else {
        const newRem = debt.amount - remainingToDeduct;
        remainingToDeduct = 0;
        await db.update(financials).set({ amount: newRem }).where(eq(financials.id, debt.id)).run();
      }
    }
  }

  // If bank/account mentioned, update account balance with normalized bank name
  let cleanAccountName = null;
  if (accountName) {
    cleanAccountName = normalizeAccountName(accountName);
    if (cleanAccountName) {
      if (newBalance !== null && newBalance !== undefined && Number(newBalance) > 0) {
        await updateOrSetAccount(userId, cleanAccountName, Number(newBalance));
      } else if (Number(amount) > 0) {
        const delta = type === 'income' ? Number(amount) : -Number(amount);
        await updateOrSetAccount(userId, cleanAccountName, null, delta);
      }
    }
  }

  const isRepayment = type === 'receivable_repayment' || type === 'debt_repayment' || /پس داد|تسویه/i.test(title || '');

  const [created] = await db
    .insert(financials)
    .values({
      userId,
      chatId,
      type: (type === 'receivable_repayment' ? 'income' : (type === 'debt_repayment' ? 'expense' : (type || 'expense'))),
      title: title || 'تراکنش مالی',
      amount: numAmount,
      accountName: cleanAccountName || null,
      entityId: entityId || null,
      projectId: projectId || null,
      personName: personName || null,
      status: isRepayment ? 'completed' : 'pending',
      dueDate: dueDate || null,
      notes: notes || null,
    })
    .returning()
    .run();

  return created;
}

export async function getFinancialSummary(userId, personName = null) {
  const rows = await db.select().from(financials).where(eq(financials.userId, userId)).all();
  const bankRows = await db.select().from(accounts).where(eq(accounts.userId, userId)).all();

  let totalIncome = 0; // واریزی‌ها و درآمد
  let totalExpenses = 0; // هزینه‌ها و خرج‌ها
  let totalDebts = 0; // بدهی من به دیگران
  let totalReceivables = 0; // طلب من از دیگران

  for (const r of rows) {
    if (personName && r.personName && !r.personName.includes(personName)) continue;
    if (r.type === 'income') totalIncome += r.amount;
    if (r.type === 'expense') totalExpenses += r.amount;
    if (r.type === 'debt' && r.status === 'pending') totalDebts += r.amount;
    if (r.type === 'receivable' && r.status === 'pending') totalReceivables += r.amount;
  }

  const balance = totalIncome - totalExpenses;
  const balanceSign = balance >= 0 ? '+' : '';

  let text = '📊 *خلاصه حساب‌وکتاب مالی:*';
  if (personName) text = `📊 *خلاصه مالی مرتبط با ${personName}:*`;
  text += `\n💰 *مجموع ورودی‌ها / درآمد:* ${formatAmount(totalIncome)} تومان`;
  text += `\n💸 *مجموع هزینه‌ها / خرج:* ${formatAmount(totalExpenses)} تومان`;
  text += `\n💳 *مانده و تراز حساب:* ${balanceSign}${formatAmount(balance)} تومان`;

  if (bankRows && bankRows.length > 0) {
    text += `\n\n🏦 *موجودی تفکیکی بانک‌ها:*`;
    bankRows.forEach((b) => {
      text += `\n• بانک ${b.name}: ${formatAmount(b.balance)} تومان`;
    });
  }

  text += `\n──────────────────`;
  text += `\n🟢 *طلب‌های وصول‌نشده:* ${formatAmount(totalReceivables)} تومان`;
  text += `\n🔴 *بدهی‌های پرداخت‌نشده:* ${formatAmount(totalDebts)} تومان`;
  return text;
}

// ==========================================
// 7. Actions (موعدها و یادآوری‌های سر ساعت با رفع تکرار و زمان‌بندی تلگرام)
// ==========================================

export async function recordAction(userId, chatId, data, api = null) {
  const { title, type, dueAt, dueTimestamp, entityId, projectId, notes } = data;
  if (!title) return null;

  const cleanTitle = title.trim();
  const nowUnix = Math.floor(Date.now() / 1000);
  let calculatedTimestamp = dueTimestamp;

  // Calculate timestamp from relative text if needed
  if (!calculatedTimestamp || calculatedTimestamp <= nowUnix) {
    if (dueAt && dueAt.includes('دقیقه')) {
      const minMatch = dueAt.match(/(\d+)\s*دقیقه/);
      const mins = minMatch ? parseInt(minMatch[1], 10) : 3;
      calculatedTimestamp = nowUnix + mins * 60;
    } else if (dueAt && dueAt.includes('ساعت')) {
      const hrMatch = dueAt.match(/(\d+)\s*ساعت/);
      const hrs = hrMatch ? parseInt(hrMatch[1], 10) : 1;
      calculatedTimestamp = nowUnix + hrs * 3600;
    } else {
      calculatedTimestamp = nowUnix + 180; // 3 minutes default
    }
  }

  // Deduplication check: Do not insert if an active similar reminder already exists!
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
    // If same title and scheduled within 1 hour
    if (!calculatedTimestamp || !ex.dueTimestamp) return true;
    if (Math.abs((ex.dueTimestamp || 0) - calculatedTimestamp) < 3600) {
      return true;
    }
    return false;
  });

  if (isDuplicate) {
    console.log(`Action "${cleanTitle}" already exists, skipping duplicate.`);
    return existingList[0];
  }

  // Native Telegram Scheduled Message Delivery!
  let telegramScheduled = false;
  if (api && calculatedTimestamp > nowUnix + 5) {
    try {
      await api.sendMessage({
        chat_id: chatId,
        text: `⏰ *یادآوری سر موعد:*\n\n📌 *${cleanTitle}*${notes ? `\n📝 ${notes}` : ''}`,
        parse_mode: 'Markdown',
        schedule_date: calculatedTimestamp,
      });
      telegramScheduled = true;
    } catch (schedErr) {
      console.warn('Native Telegram scheduling fallback to DB queue:', schedErr.message);
    }
  }

  const [created] = await db
    .insert(actions)
    .values({
      userId,
      chatId,
      title: cleanTitle,
      type: type || 'reminder',
      dueAt: dueAt || 'به زودی',
      dueTimestamp: calculatedTimestamp,
      entityId: entityId || null,
      projectId: projectId || null,
      isNotified: telegramScheduled ? 1 : 0,
      isCompleted: 0,
      notes: notes || null,
    })
    .returning()
    .run();

  return created;
}

export async function getActiveRemindersSummary(userId) {
  const nowUnix = Math.floor(Date.now() / 1000);
  const rows = await db
    .select()
    .from(actions)
    .where(
      and(
        eq(actions.userId, userId),
        eq(actions.isCompleted, 0),
        or(
          sql`${actions.dueTimestamp} IS NULL`,
          sql`${actions.dueTimestamp} > ${nowUnix}`
        )
      )
    )
    .orderBy(actions.dueTimestamp)
    .limit(10)
    .all();

  if (!rows || rows.length === 0) {
    return 'در حال حاضر هیچ یادآور یا موعد فعالی در لیست نداری.';
  }

  let text = '⏰ *یادآورها و موعدهای فعال شما:*\n';
  rows.forEach((r, idx) => {
    text += `\n${toPersianDigits(idx + 1)}. *${r.title}* (موعد: ${toPersianDigits(r.dueAt || 'نامشخص')})`;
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
        sql`${actions.dueTimestamp} IS NOT NULL`,
        lte(actions.dueTimestamp, now)
      )
    )
    .all();

  for (const item of due) {
    try {
      let text = `⏰ *یادآوری سر موعد:*\n\n📌 *${item.title}*`;
      if (item.dueAt) text += `\n📅 موعد: ${item.dueAt}`;
      if (item.notes) text += `\n📝 ${item.notes}`;

      await api.sendMessage({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
      });

      await db
        .update(actions)
        .set({ isNotified: 1 })
        .where(eq(actions.id, item.id))
        .run();
    } catch (err) {
      console.warn('Error delivering in-band reminder:', err);
    }
  }
}

// ==========================================
// 7. Archive Notes (جلسات و نکات مذاکرات و حافظه آزاد)
// ==========================================

export async function recordArchiveNote(userId, data) {
  const { title, content, entityId, projectId, category } = data;

  const [created] = await db
    .insert(archiveNotes)
    .values({
      userId,
      title: title || 'یادداشت',
      content: content || '',
      entityId: entityId || null,
      projectId: projectId || null,
      category: category || 'general',
    })
    .returning()
    .run();

  return created;
}

export async function getRelevantNotesContext(userId, text) {
  const notes = await db
    .select()
    .from(archiveNotes)
    .where(eq(archiveNotes.userId, userId))
    .orderBy(desc(archiveNotes.createdAt))
    .limit(20)
    .all();

  if (!notes || notes.length === 0) return '';

  const words = text
    .split(/\s+/)
    .map((w) => w.trim().replace(/[؟?!.,،]/g, ''))
    .filter((w) => w.length > 2);

  const matched = notes.filter((n) => {
    const combined = `${n.title} ${n.content}`.toLowerCase();
    return words.some((w) => combined.includes(w.toLowerCase()));
  });

  const results = matched.length > 0 ? matched.slice(0, 5) : (/(?:کجا|چی بود|کجاست|یادداشت|ایده|سوییچ|کلید|پاسپورت|مدارک|چمدون|گاوصندوق|رمز|پسورد|پروژه)/i.test(text) ? notes.slice(0, 5) : []);

  if (results.length === 0) return '';

  return results
    .map((n) => `• [یادداشت: ${n.title}] ${n.content}`)
    .join('\n');
}

// ==========================================
// 8. Quick Reports & Interactive Pagination (گزارش‌های تفکیکی و صفحه‌بندی‌شده)
// ==========================================

export async function toggleActionCompleted(userId, actionId, targetStatus = null) {
  const existing = await db
    .select()
    .from(actions)
    .where(and(eq(actions.userId, userId), eq(actions.id, actionId)))
    .get();

  if (!existing) return null;

  const nextStatus = targetStatus !== null ? targetStatus : (existing.isCompleted ? 0 : 1);
  await db
    .update(actions)
    .set({ isCompleted: nextStatus })
    .where(eq(actions.id, actionId))
    .run();

  return { ...existing, isCompleted: nextStatus };
}

export async function deleteAction(userId, actionId) {
  await db
    .delete(actions)
    .where(and(eq(actions.userId, userId), eq(actions.id, actionId)))
    .run();
}

export async function getActionsPaginatedReport(userId, page = 1, filter = 'active') {
  const PAGE_SIZE = 4;
  page = Math.max(1, parseInt(page, 10) || 1);

  // Total counts for badges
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
    // default 'active'
    whereCond = and(eq(actions.userId, userId), eq(actions.isCompleted, 0));
    orderCond = actions.dueTimestamp;
    filterTitle = 'در صف و فعال ⏳';
  }

  const currentCount = filter === 'completed' ? totalCompleted : (filter === 'all' ? totalAll : totalActive);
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
    `⏰ *کارها، اعلان‌ها و موعدها*\n\n` +
    `📊 *آمار:* ${toPersianDigits(totalActive)} فعال | ${toPersianDigits(totalCompleted)} انجام‌شده\n` +
    `🏷 *نمایش:* ${filterTitle}\n` +
    `──────────────────\n`;

  if (!rows || rows.length === 0) {
    text += `\n_هیچ موردی در این دسته‌بندی وجود ندارد._\n`;
  } else {
    rows.forEach((r, idx) => {
      const itemNum = toPersianDigits(offset + idx + 1);
      const isDone = r.isCompleted === 1;
      const statusIcon = isDone ? '✅' : (r.isNotified === 1 ? '🔔' : '⏳');
      const statusText = isDone ? 'انجام شد' : (r.isNotified === 1 ? 'ارسال‌شده به تلگرام' : 'در صف موعد');

      text += `\n${itemNum}. ${statusIcon} *${r.title}*`;
      if (r.dueAt) text += `\n   📅 موعد: ${toPersianDigits(r.dueAt)}`;
      text += `\n   وضعیت: _${statusText}_`;
      if (r.notes) text += `\n   📝 ${r.notes}`;
      text += '\n';
    });
  }

  text += `──────────────────\n📄 *صفحه ${toPersianDigits(page)} از ${toPersianDigits(totalPages)}* (مجموع: ${toPersianDigits(currentCount)} مورد)`;

  const inline_keyboard = [];

  // Item actions
  if (rows && rows.length > 0) {
    for (const r of rows) {
      const btnRow = [];
      if (r.isCompleted === 0) {
        btnRow.push({ text: `✅ انجام شد #${r.id}`, callback_data: `act:done:${r.id}:${page}:${filter}` });
      } else {
        btnRow.push({ text: `↩️ فعال‌سازی #${r.id}`, callback_data: `act:reopen:${r.id}:${page}:${filter}` });
      }
      btnRow.push({ text: `🗑 حذف #${r.id}`, callback_data: `act:del:${r.id}:${page}:${filter}` });
      inline_keyboard.push(btnRow);
    }
  }

  // Pagination controls
  if (totalPages > 1) {
    const navRow = [];
    if (page < totalPages) {
      navRow.push({ text: '◀️ بعدی', callback_data: `act:page:${page + 1}:${filter}` });
    }
    navRow.push({ text: `📄 ${toPersianDigits(page)} / ${toPersianDigits(totalPages)}`, callback_data: `act:page:${page}:${filter}` });
    if (page > 1) {
      navRow.push({ text: 'قبلی ▶️', callback_data: `act:page:${page - 1}:${filter}` });
    }
    inline_keyboard.push(navRow);
  }

  // Tabs
  const tabRow = [
    { text: (filter === 'active' ? '• ' : '') + '⏳ در صف', callback_data: `act:tab:active:1` },
    { text: (filter === 'completed' ? '• ' : '') + '✅ انجام‌شده', callback_data: `act:tab:completed:1` },
    { text: (filter === 'all' ? '• ' : '') + '📋 همه', callback_data: `act:tab:all:1` },
  ];
  inline_keyboard.push(tabRow);

  return { text, keyboard: { inline_keyboard } };
}

// Legacy alias
export async function getActiveActionsReport(userId) {
  const rep = await getActionsPaginatedReport(userId, 1, 'active');
  return rep.text;
}

// Debts and Receivables Management
export async function toggleFinancialSettled(userId, financialId) {
  const existing = await db
    .select()
    .from(financials)
    .where(and(eq(financials.userId, userId), eq(financials.id, financialId)))
    .get();

  if (!existing) return null;

  const nextStatus = existing.status === 'completed' ? 'pending' : 'completed';
  await db
    .update(financials)
    .set({ status: nextStatus })
    .where(eq(financials.id, financialId))
    .run();

  return { ...existing, status: nextStatus };
}

export async function deleteFinancial(userId, financialId) {
  await db
    .delete(financials)
    .where(and(eq(financials.userId, userId), eq(financials.id, financialId)))
    .run();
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
    `🤝 *مدیریت بدهی‌ها و طلب‌ها*\n\n` +
    `🟢 *طلب‌های وصول‌نشده:* ${formatAmount(totalReceivable)} تومان\n` +
    `🔴 *بدهی‌های پرداخت‌نشده:* ${formatAmount(totalDebt)} تومان\n` +
    `📊 *تعداد:* ${toPersianDigits(pendingCount)} جاری | ${toPersianDigits(settledCount)} تسویه‌شده\n` +
    `🏷 *نمایش:* ${filterTitle}\n` +
    `──────────────────\n`;

  if (pageRows.length === 0) {
    text += `\n_هیچ موردی در این دسته‌بندی یافت نشد._\n`;
  } else {
    pageRows.forEach((r, idx) => {
      const itemNum = toPersianDigits(offset + idx + 1);
      const isReceivable = r.type === 'receivable';
      const isSettled = r.status === 'completed' || r.status === 'cleared';
      const typeIcon = isSettled ? '⚪' : (isReceivable ? '🟢' : '🔴');
      const typeLabel = isReceivable ? 'طلب از' : 'بدهی به';

      text += `\n${itemNum}. ${typeIcon} *${typeLabel} ${r.personName || 'شخص'}:*`;
      text += `\n   💰 مبلغ: *${formatAmount(r.amount)} تومان*`;
      text += `\n   📌 موضوع: ${r.title}`;
      if (r.dueDate) text += `\n   📅 موعد: ${toPersianDigits(r.dueDate)}`;
      text += `\n   وضعیت: _${isSettled ? 'تسویه‌شده' : 'در انتظار تسویه'}_\n`;
    });
  }

  text += `──────────────────\n📄 *صفحه ${toPersianDigits(page)} از ${toPersianDigits(totalPages)}* (مجموع: ${toPersianDigits(currentCount)} مورد)`;

  const inline_keyboard = [];

  if (pageRows.length > 0) {
    for (const r of pageRows) {
      const isSettled = r.status === 'completed' || r.status === 'cleared';
      const btnRow = [];
      if (!isSettled) {
        btnRow.push({ text: `✅ تسویه #${r.id}`, callback_data: `fin:done:${r.id}:${page}:${filter}` });
      } else {
        btnRow.push({ text: `↩️ بازگشت #${r.id}`, callback_data: `fin:done:${r.id}:${page}:${filter}` });
      }
      btnRow.push({ text: `🗑 حذف #${r.id}`, callback_data: `fin:del:${r.id}:${page}:${filter}` });
      inline_keyboard.push(btnRow);
    }
  }

  if (totalPages > 1) {
    const navRow = [];
    if (page < totalPages) {
      navRow.push({ text: '◀️ بعدی', callback_data: `fin:page:${page + 1}:${filter}` });
    }
    navRow.push({ text: `📄 ${toPersianDigits(page)} / ${toPersianDigits(totalPages)}`, callback_data: `fin:page:${page}:${filter}` });
    if (page > 1) {
      navRow.push({ text: 'قبلی ▶️', callback_data: `fin:page:${page - 1}:${filter}` });
    }
    inline_keyboard.push(navRow);
  }

  const tabRow = [
    { text: (filter === 'receivable' ? '• ' : '') + '🟢 طلب‌ها', callback_data: `fin:tab:receivable:1` },
    { text: (filter === 'debt' ? '• ' : '') + '🔴 بدهی‌ها', callback_data: `fin:tab:debt:1` },
    { text: (filter === 'all' ? '• ' : '') + '⏳ جاری', callback_data: `fin:tab:all:1` },
    { text: (filter === 'settled' ? '• ' : '') + '⚪ تسویه', callback_data: `fin:tab:settled:1` },
  ];
  inline_keyboard.push(tabRow);

  return { text, keyboard: { inline_keyboard } };
}

// Legacy alias
export async function getDebtsAndReceivablesReport(userId) {
  const rep = await getDebtsPaginatedReport(userId, 1, 'all');
  return rep.text;
}

// Financial Summary with Paginated Transactions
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

  const transactions = allFinRows.filter((r) => r.type === 'income' || r.type === 'expense');
  const currentCount = transactions.length;
  const totalPages = Math.max(1, Math.ceil(currentCount / PAGE_SIZE));
  if (page > totalPages) page = totalPages;

  const offset = (page - 1) * PAGE_SIZE;
  const pageTx = transactions.slice(offset, offset + PAGE_SIZE);

  let text = `📊 *خلاصه وضعیت و تراز مالی*\n\n`;

  if (bankRows && bankRows.length > 0) {
    text += `🏦 *موجودی به تفکیک بانک‌ها:*\n`;
    bankRows.forEach((b) => {
      text += `• بانک *${b.name}*: ${formatAmount(b.balance)} تومان\n`;
    });
    text += `──────────────────\n`;
  }

  text +=
    `💰 *مجموع ورودی‌ها / درآمد:* ${formatAmount(totalIncome)} تومان\n` +
    `💸 *مجموع هزینه‌ها / خرج:* ${formatAmount(totalExpenses)} تومان\n` +
    `💳 *مانده و تراز حساب:* ${balanceSign}${formatAmount(balance)} تومان\n` +
    `🟢 *طلب‌های وصول‌نشده:* ${formatAmount(totalReceivables)} تومان\n` +
    `🔴 *بدهی‌های پرداخت‌نشده:* ${formatAmount(totalDebts)} تومان\n` +
    `──────────────────\n` +
    `🧾 *ریز تراکنش‌های مالی اخیر:*\n`;

  if (pageTx.length === 0) {
    text += `\n_هنوز تراکنش درآمد یا هزینه‌ای ثبت نشده است._\n`;
  } else {
    pageTx.forEach((tx, idx) => {
      const num = toPersianDigits(offset + idx + 1);
      const isIncome = tx.type === 'income';
      const icon = isIncome ? '📥' : '📤';
      const label = isIncome ? 'ورودی' : 'خروجی';

      text += `\n${num}. ${icon} *${tx.title}* (${label})`;
      text += `\n   مبلغ: ${isIncome ? '+' : '-'}${formatAmount(tx.amount)} تومان`;
      if (tx.accountName) text += ` | بانک: ${tx.accountName}`;
      if (tx.personName) text += ` | شخص: ${tx.personName}`;
      text += '\n';
    });
  }

  text += `──────────────────\n📄 *صفحه ${toPersianDigits(page)} از ${toPersianDigits(totalPages)}* (مجموع: ${toPersianDigits(currentCount)} تراکنش)`;

  const inline_keyboard = [];
  if (totalPages > 1) {
    const navRow = [];
    if (page < totalPages) {
      navRow.push({ text: '◀️ تراکنش‌های قبلی', callback_data: `summary:page:${page + 1}` });
    }
    navRow.push({ text: `📄 ${toPersianDigits(page)} / ${toPersianDigits(totalPages)}`, callback_data: `summary:page:${page}` });
    if (page > 1) {
      navRow.push({ text: 'تراکنش‌های جدیدتر ▶️', callback_data: `summary:page:${page - 1}` });
    }
    inline_keyboard.push(navRow);
  }

  return { text, keyboard: { inline_keyboard } };
}

// ==========================================
// 9. Token Usage & Model Metrics (مانند هرمس)
// ==========================================

export async function recordTokenUsage(userId, model, promptTokens, completionTokens, totalTokens) {
  if (!totalTokens) return;
  await db.insert(tokenUsage).values({
    userId,
    model: model || 'unknown',
    promptTokens: promptTokens || 0,
    completionTokens: completionTokens || 0,
    totalTokens: totalTokens || 0,
  }).run();
}

export async function getTokenUsageReport(userId) {
  const rows = await db.select().from(tokenUsage).where(eq(tokenUsage.userId, userId)).all();
  const currentProviderRow = await db.select().from(settings).where(eq(settings.key, 'ai_provider')).get();
  const currentGeminiModelRow = await db.select().from(settings).where(eq(settings.key, 'gemini_model')).get();
  const currentOpenRouterModelRow = await db.select().from(settings).where(eq(settings.key, 'openrouter_model')).get();
  
  const activeProvider = currentProviderRow?.value || 'gemini';
  const activeModel = activeProvider === 'openrouter'
    ? (currentOpenRouterModelRow?.value || 'deepseek/deepseek-chat')
    : (currentGeminiModelRow?.value || 'gemini-3-flash-preview');

  let totalPrompt = 0;
  let totalComp = 0;
  let total = 0;
  let requestsCount = (rows || []).length;

  for (const r of rows) {
    totalPrompt += r.promptTokens;
    totalComp += r.completionTokens;
    total += r.totalTokens;
  }

  // Cost estimate: ~$0.10/1M input, ~$0.40/1M output
  const estimatedUsd = (totalPrompt * 0.0000001) + (totalComp * 0.0000004);
  const estimatedTomans = Math.round(estimatedUsd * 160000); // approx exchange rate

  const providerTitle = activeProvider === 'openrouter' ? '🌐 OpenRouter' : '✨ Google Gemini';

  const text =
    `⚡ *وضعیت مصرف توکن و مدل هوش مصنوعی:*\n\n` +
    `🏢 *ارائه‌دهنده فعال:* ${providerTitle}\n` +
    `🤖 *مدل فعال کنونی:* \`${activeModel}\`\n` +
    `📨 *تعداد پیام‌های پردازش‌شده:* ${toPersianDigits(requestsCount)}\n` +
    `📥 *توکن‌های ورودی (پرامپت):* ${formatAmount(totalPrompt)}\n` +
    `📤 *توکن‌های خروجی (پاسخ):* ${formatAmount(totalComp)}\n` +
    `📊 *مجموع کل توکن‌ها:* ${formatAmount(total)}\n` +
    `💵 *هزینه تخمینی:* \$${estimatedUsd.toFixed(5)} (~ ${formatAmount(estimatedTomans)} تومان)\n\n` +
    `_برای تغییر سریع مدل روی دکمه‌های زیر کلیک کنید:_`;

  const keyboard = {
    inline_keyboard: [
      [
        { text: (activeModel === 'gemini-3-flash-preview' ? '✅ ' : '') + '🚀 Gemini 3 Flash (هوشمند و دقیق)', callback_data: 'model:gemini-3-flash-preview' },
      ],
      [
        { text: (activeModel === 'gemini-3.5-flash-lite' ? '✅ ' : '') + '⚡ Gemini 3.5 Flash Lite (سریع)', callback_data: 'model:gemini-3.5-flash-lite' },
      ],
      [
        { text: (activeModel === 'deepseek/deepseek-chat' ? '✅ ' : '') + '🇨🇳 DeepSeek V3 (OpenRouter)', callback_data: 'model:openrouter:deepseek/deepseek-chat' },
      ],
      [
        { text: (activeModel === 'meta-llama/llama-3.3-70b-instruct' ? '✅ ' : '') + '🦙 Llama 3.3 70B (OpenRouter)', callback_data: 'model:openrouter:meta-llama/llama-3.3-70b-instruct' },
      ],
      [
        { text: (activeModel === 'anthropic/claude-3.5-sonnet' ? '✅ ' : '') + '🎭 Claude 3.5 Sonnet (OpenRouter)', callback_data: 'model:openrouter:anthropic/claude-3.5-sonnet' },
      ],
    ],
  };

  return { text, keyboard };
}
