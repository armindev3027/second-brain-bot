/**
 * reports.js — Zero-Token queries and formatted reports directly from SQLite
 */
import { db } from 'sdk';
import { eq, and, desc, sql, like, or } from 'sdk/db';
import { items } from '../schema.js';
import { CATEGORY_INFO, formatAmount, toPersianDigits, formatPersianDate } from './persian.js';

/**
 * Build inline keyboard for main navigation
 */
export function getMainMenuKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '🤝 بدهی‌ها و طلب‌ها', callback_data: 'list:debt' },
        { text: '💸 هزینه‌ها و خرج‌ها', callback_data: 'list:expense' },
      ],
      [
        { text: '⏰ یادآوری‌ها و موعدها', callback_data: 'list:reminder' },
        { text: '📚 درسی و دانشگاه', callback_data: 'list:academic' },
      ],
      [
        { text: '📝 یادداشت‌ها و ایده‌ها', callback_data: 'list:note' },
        { text: '📊 آمار و خلاصه کلی', callback_data: 'stats' },
      ],
      [
        { text: '📋 آخرین موارد ثبت شده', callback_data: 'list:all' },
        { text: 'ℹ️ راهنمای ربات', callback_data: 'help' },
      ],
    ],
  };
}

/**
 * Report: Debts and loans (بدهی‌ها و طلب‌ها)
 */
export async function getDebtsReport(userId) {
  const rows = await db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), eq(items.category, 'debt'), eq(items.status, 'active')))
    .orderBy(desc(items.createdAt))
    .all();

  if (!rows || rows.length === 0) {
    return {
      text: '🤝 *لیست بدهی‌ها و طلب‌ها*\n\nهیچ بدهی یا طلب فعالی ثبت نشده است! 🎉',
      keyboard: {
        inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
      },
    };
  }

  let totalAmount = 0;
  let lines = ['🤝 *لیست بدهی‌ها و طلب‌های فعال:*\n'];
  const buttons = [];

  rows.forEach((item, index) => {
    totalAmount += item.amount || 0;
    const num = toPersianDigits(index + 1);
    const amountStr = item.amount ? `${formatAmount(item.amount)} تومان` : 'بدون مبلغ';
    const personStr = item.person ? `👤 *شخص:* ${item.person}` : '';
    const dueStr = item.dueDate ? `📅 *موعد:* ${toPersianDigits(item.dueDate)}` : '';

    lines.push(
      `${num}. *${item.title}*\n` +
        `   💰 ${amountStr}` +
        (personStr ? ` | ${personStr}` : '') +
        (dueStr ? `\n   ${dueStr}` : '')
    );

    // Add action buttons for the first few items
    if (index < 5) {
      const rowButtons = [
        { text: `✅ تسویه #${item.id}`, callback_data: `toggle:${item.id}` },
        { text: `🗑 حذف #${item.id}`, callback_data: `delete:${item.id}` },
      ];
      if (item.photoFileId) {
        rowButtons.unshift({ text: `📸 عکس #${item.id}`, callback_data: `photo:${item.id}` });
      }
      buttons.push(rowButtons);
    }
  });

  lines.push('\n───────────────');
  lines.push(`💵 *مجموع کل بدهی/طلب‌ها:* ${formatAmount(totalAmount)} تومان`);
  lines.push('\n_(برای تسویه یا مدیریت، از دکمه‌های زیر استفاده کنید)_');

  buttons.push([{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]);

  return {
    text: lines.join('\n'),
    keyboard: { inline_keyboard: buttons },
  };
}

/**
 * Report: Expenses (هزینه‌ها)
 */
export async function getExpensesReport(userId) {
  const rows = await db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), eq(items.category, 'expense')))
    .orderBy(desc(items.createdAt))
    .limit(15)
    .all();

  if (!rows || rows.length === 0) {
    return {
      text: '💸 *گزارش خرج و مخارج*\n\nهنوز هیچ هزینه‌ای ثبت نشده است.',
      keyboard: {
        inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
      },
    };
  }

  let totalAmount = 0;
  let lines = ['💸 *آخرین خرج‌ها و هزینه‌ها:*\n'];
  const buttons = [];

  rows.forEach((item, index) => {
    totalAmount += item.amount || 0;
    const num = toPersianDigits(index + 1);
    const amountStr = item.amount ? `${formatAmount(item.amount)} تومان` : '۰';
    const dateStr = item.createdAt ? formatPersianDate(item.createdAt) : '';

    lines.push(
      `${num}. *${item.title}*: ${amountStr}` +
        (item.person ? ` (شخص: ${item.person})` : '') +
        (dateStr ? `\n   🕒 _${dateStr}_` : '')
    );

    if (item.photoFileId && index < 4) {
      buttons.push([
        { text: `📸 رسید ${item.title.slice(0, 15)}`, callback_data: `photo:${item.id}` },
        { text: `🗑 حذف #${item.id}`, callback_data: `delete:${item.id}` },
      ]);
    }
  });

  lines.push('\n───────────────');
  lines.push(`📊 *مجموع این اقلام:* ${formatAmount(totalAmount)} تومان`);

  buttons.push([{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]);

  return {
    text: lines.join('\n'),
    keyboard: { inline_keyboard: buttons },
  };
}

/**
 * Report: Reminders (یادآوری‌ها و کارهای باز)
 */
export async function getRemindersReport(userId) {
  const rows = await db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), eq(items.category, 'reminder'), eq(items.status, 'active')))
    .orderBy(desc(items.createdAt))
    .all();

  if (!rows || rows.length === 0) {
    return {
      text: '⏰ *یادآوری‌ها و موعدها*\n\nهیچ یادآوری یا کار بازی ندارید! همه کارها انجام شده است. ✨',
      keyboard: {
        inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
      },
    };
  }

  let lines = ['⏰ *یادآوری‌ها و موعدهای فعال:*\n'];
  const buttons = [];

  rows.forEach((item, index) => {
    const num = toPersianDigits(index + 1);
    const dueStr = item.dueDate ? `📅 *موعد:* ${toPersianDigits(item.dueDate)}` : 'بدون تاریخ دقیق';
    const detailsStr = item.details ? `\n   📝 ${item.details}` : '';

    lines.push(`${num}. *${item.title}*\n   ${dueStr}${detailsStr}`);

    if (index < 6) {
      buttons.push([
        { text: `✅ انجام شد #${item.id}`, callback_data: `toggle:${item.id}` },
        { text: `🗑 حذف #${item.id}`, callback_data: `delete:${item.id}` },
      ]);
    }
  });

  buttons.push([{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]);

  return {
    text: lines.join('\n'),
    keyboard: { inline_keyboard: buttons },
  };
}

/**
 * Report: Notes and Academic items (یادداشت‌ها و درسی)
 */
export async function getCategoryReport(userId, categoryName) {
  const info = CATEGORY_INFO[categoryName] || { label: categoryName, emoji: '📌' };
  const rows = await db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), eq(items.category, categoryName)))
    .orderBy(desc(items.createdAt))
    .limit(10)
    .all();

  if (!rows || rows.length === 0) {
    return {
      text: `${info.emoji} *${info.label}*\n\nهنوز موردی در این دسته ثبت نشده است.`,
      keyboard: {
        inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
      },
    };
  }

  let lines = [`${info.emoji} *لیست ${info.label}:*\n`];
  const buttons = [];

  rows.forEach((item, index) => {
    const num = toPersianDigits(index + 1);
    const dueStr = item.dueDate ? ` | موعد: ${toPersianDigits(item.dueDate)}` : '';
    const detailsStr = item.details ? `\n   _${item.details}_` : '';

    lines.push(`${num}. *${item.title}*${dueStr}${detailsStr}`);

    if (item.photoFileId && index < 4) {
      buttons.push([
        { text: `📸 مشاهده تصویر #${item.id}`, callback_data: `photo:${item.id}` },
        { text: `🗑 حذف #${item.id}`, callback_data: `delete:${item.id}` },
      ]);
    }
  });

  buttons.push([{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]);

  return {
    text: lines.join('\n'),
    keyboard: { inline_keyboard: buttons },
  };
}

/**
 * Report: All recent items (آخرین موارد ثبت شده)
 */
export async function getAllReport(userId) {
  const rows = await db
    .select()
    .from(items)
    .where(eq(items.userId, userId))
    .orderBy(desc(items.createdAt))
    .limit(10)
    .all();

  if (!rows || rows.length === 0) {
    return {
      text: '📋 *تمام موارد*\n\nهنوز هیچ اطلاعاتی در سیستم ثبت نشده است.',
      keyboard: {
        inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
      },
    };
  }

  let lines = ['📋 *۱۰ مورد اخیر ثبت شده در مغز دوم:*\n'];
  const buttons = [];

  rows.forEach((item, index) => {
    const info = CATEGORY_INFO[item.category] || { label: item.category, emoji: '📌' };
    const num = toPersianDigits(index + 1);
    const statusIcon = item.status === 'completed' || item.status === 'paid' ? '✅' : '⏳';
    const amountStr = item.amount ? ` (${formatAmount(item.amount)} تومان)` : '';

    lines.push(
      `${num}. ${info.emoji} *${item.title}* ${amountStr} [${statusIcon}]\n` +
        `   دسته: ${info.label}` +
        (item.person ? ` | شخص: ${item.person}` : '') +
        (item.dueDate ? ` | موعد: ${toPersianDigits(item.dueDate)}` : '')
    );
  });

  buttons.push([{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]);

  return {
    text: lines.join('\n'),
    keyboard: { inline_keyboard: buttons },
  };
}

/**
 * Report: Stats & Summary (آمار و خلاصه کلی)
 */
export async function getStatsReport(userId) {
  const allUserItems = await db
    .select()
    .from(items)
    .where(eq(items.userId, userId))
    .all();

  if (!allUserItems || allUserItems.length === 0) {
    return {
      text: '📊 *آمار کلی مغز دوم*\n\nداده‌ای برای نمایش آمار وجود ندارد.',
      keyboard: {
        inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
      },
    };
  }

  const categoryCounts = {};
  let totalExpense = 0;
  let activeDebts = 0;
  let activeDebtCount = 0;
  let activeRemindersCount = 0;

  for (const item of allUserItems) {
    categoryCounts[item.category] = (categoryCounts[item.category] || 0) + 1;
    if (item.category === 'expense') {
      totalExpense += item.amount || 0;
    }
    if (item.category === 'debt' && item.status === 'active') {
      activeDebts += item.amount || 0;
      activeDebtCount++;
    }
    if (item.category === 'reminder' && item.status === 'active') {
      activeRemindersCount++;
    }
  }

  let lines = [
    '📊 *آمار و خلاصه کلی مغز دوم شما:*\n',
    `📦 *کل موارد ثبت شده:* ${toPersianDigits(allUserItems.length)} عدد`,
    `💸 *مجموع هزینه‌ها:* ${formatAmount(totalExpense)} تومان`,
    `🤝 *بدهی/طلب‌های فعال:* ${toPersianDigits(activeDebtCount)} مورد (${formatAmount(activeDebts)} تومان)`,
    `⏰ *یادآوری‌های باقی‌مانده:* ${toPersianDigits(activeRemindersCount)} مورد`,
    '\n📂 *تفکیک بر اساس دسته‌بندی:*',
  ];

  for (const [cat, count] of Object.entries(categoryCounts)) {
    const info = CATEGORY_INFO[cat] || { label: cat, emoji: '📌' };
    lines.push(`• ${info.emoji} ${info.label}: ${toPersianDigits(count)} مورد`);
  }

  return {
    text: lines.join('\n'),
    keyboard: {
      inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
    },
  };
}

/**
 * Search items by query string
 */
export async function searchItems(userId, query) {
  const q = `%${query.trim()}%`;
  const rows = await db
    .select()
    .from(items)
    .where(
      and(
        eq(items.userId, userId),
        or(like(items.title, q), like(items.details, q), like(items.person, q), like(items.rawText, q))
      )
    )
    .orderBy(desc(items.createdAt))
    .limit(10)
    .all();

  if (!rows || rows.length === 0) {
    return {
      text: `🔍 نتیجه‌ای برای جستجوی «*${query}*» یافت نشد.`,
      keyboard: {
        inline_keyboard: [[{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]],
      },
    };
  }

  let lines = [`🔍 *نتایج جستجو برای:* «${query}»\n`];
  const buttons = [];

  rows.forEach((item, index) => {
    const info = CATEGORY_INFO[item.category] || { label: item.category, emoji: '📌' };
    const num = toPersianDigits(index + 1);
    const amountStr = item.amount ? ` (${formatAmount(item.amount)} تومان)` : '';

    lines.push(
      `${num}. ${info.emoji} *${item.title}*${amountStr}\n` +
        `   _${item.details || item.rawText || ''}_`
    );

    if (item.photoFileId && index < 3) {
      buttons.push([{ text: `📸 تصویر #${item.id}`, callback_data: `photo:${item.id}` }]);
    }
  });

  buttons.push([{ text: '🔙 بازگشت به منوی اصلی', callback_data: 'menu:main' }]);

  return {
    text: lines.join('\n'),
    keyboard: { inline_keyboard: buttons },
  };
}

/**
 * Toggle item status (active <-> completed/paid)
 */
export async function toggleItemStatus(itemId, userId) {
  const row = await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .get();

  if (!row) return null;

  const newStatus =
    row.status === 'active' ? (row.category === 'debt' ? 'paid' : 'completed') : 'active';

  await db
    .update(items)
    .set({ status: newStatus })
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .run();

  return { ...row, status: newStatus };
}

/**
 * Delete item
 */
export async function deleteItem(itemId, userId) {
  const row = await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .get();

  if (!row) return false;

  await db
    .delete(items)
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .run();

  return true;
}

/**
 * Get single item (for viewing photo or full detail)
 */
export async function getItem(itemId, userId) {
  return await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .get();
}

/**
 * Get compact summary of recent active memories for AI conversation context
 */
export async function getRecentMemoriesText(userId) {
  const rows = await db
    .select()
    .from(items)
    .where(eq(items.userId, userId))
    .orderBy(desc(items.createdAt))
    .limit(30)
    .all();

  if (!rows || rows.length === 0) {
    return 'هنوز هیچ اطلاعات یا یادداشتی ثبت نشده است.';
  }

  return rows
    .map((item) => {
      const info = CATEGORY_INFO[item.category] || { label: item.category };
      let s = `- [${info.label}] ${item.title}`;
      if (item.amount) s += ` | مبلغ: ${formatAmount(item.amount)} تومان`;
      if (item.person) s += ` | شخص: ${item.person}`;
      if (item.dueDate) s += ` | موعد: ${item.dueDate}`;
      if (item.details) s += ` | جزییات: ${item.details}`;
      if (item.status === 'completed' || item.status === 'paid') s += ` (وضعیت: انجام/تسویه شده)`;
      return s;
    })
    .join('\n');
}

