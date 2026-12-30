/**
 * finance.js — Deterministic Double-Entry Financial & Bank Account Ledger Engine
 * Fixes double balance application, separates internal transfers from expenses,
 * preserves original loan amounts on partial repayments, and supports full Undo/Rollback.
 */
import { db } from 'sdk';
import { eq, and, like } from 'sdk/db';
import { accounts, financials } from '../schema.js';
import { normalizePersianText } from './persian.js';

export const KNOWN_BANKS = [
  'ملی',
  'صادرات',
  'ملت',
  'تجارت',
  'سپه',
  'کشاورزی',
  'مسکن',
  'سامان',
  'پاسارگاد',
  'پارسیان',
  'خاورمیانه',
  'سینا',
  'بلو',
  'رسالت',
  'مهر ایران',
  'آینده',
  'شهر',
  'دی',
  'ایران زمین',
  'گردشگری',
  'سرمایه',
  'کارآفرین',
  'پست بانک',
  'توسعه تعاون',
  'رفاه',
  'نقدی',
  'کیف پول',
];

export function normalizeAccountName(rawName) {
  if (!rawName) return null;
  let clean = normalizePersianText(rawName)
    .replace(/^بانک\s+/, '')
    .replace(/^حساب\s+/, '')
    .replace(/^کارت\s+/, '')
    .replace(/\s+بانک$/, '')
    .replace(/\s+من$/, '')
    .trim();

  if (!clean) return null;

  const garbage = [
    'مغز دوم',
    'متفرقه',
    'اصلاح',
    'تراکنش',
    'بانک',
    'حساب',
    'نامشخص',
    'دستیار',
    'کارت',
    'null',
    'undefined',
  ];
  if (garbage.includes(clean)) return null;

  for (const b of KNOWN_BANKS) {
    const normB = normalizePersianText(b);
    if (clean === normB || clean.includes(normB) || normB.includes(clean)) {
      return b;
    }
  }
  return clean;
}

/**
 * Atomically updates or sets a bank account balance.
 * If newBalance is explicitly provided (not null/undefined), sets the exact balance.
 * Otherwise applies delta (+ or -) to current balance.
 */
export async function updateOrSetAccount(userId, accountName, newBalance = null, delta = 0) {
  const cleanName = normalizeAccountName(accountName);
  if (!cleanName) return null;

  const existing = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.name, cleanName)))
    .get();

  const hasExplicitBalance =
    newBalance !== null && newBalance !== undefined && !isNaN(Number(newBalance));

  if (existing) {
    const finalBalance = hasExplicitBalance
      ? Number(newBalance)
      : Number(existing.balance || 0) + Number(delta || 0);

    await db
      .update(accounts)
      .set({ balance: finalBalance, updatedAt: new Date() })
      .where(eq(accounts.id, existing.id))
      .run();

    return { ...existing, balance: finalBalance, previousBalance: existing.balance };
  }

  const initialBalance = hasExplicitBalance ? Number(newBalance) : Number(delta || 0);
  const [created] = await db
    .insert(accounts)
    .values({
      userId,
      name: cleanName,
      balance: initialBalance,
      currency: 'تومان',
      updatedAt: new Date(),
    })
    .returning()
    .run();

  return { ...created, previousBalance: 0 };
}

/**
 * Executes an internal bank-to-bank transfer.
 * Recorded with type = 'transfer' so it NEVER inflates totalExpenses or totalIncome.
 */
export async function executeTransfer(userId, chatId, data) {
  const cleanFrom = normalizeAccountName(data.fromAccount);
  const cleanTo = normalizeAccountName(data.toAccount);
  const numAmount = Math.abs(Number(data.amount) || 0);

  if (!cleanFrom || !cleanTo || numAmount <= 0) return null;

  const fromAcc = await updateOrSetAccount(userId, cleanFrom, null, -numAmount);
  const toAcc = await updateOrSetAccount(userId, cleanTo, null, numAmount);

  const [created] = await db
    .insert(financials)
    .values({
      userId,
      chatId: chatId || userId,
      type: 'transfer',
      title: data.title || `انتقال از ${cleanFrom} به ${cleanTo}`,
      amount: numAmount,
      originalAmount: numAmount,
      accountName: cleanFrom,
      toAccountName: cleanTo,
      status: 'completed',
      photoFileId: data.photoFileId || null,
      notes: data.notes || `انتقال وجه بین‌بانکی از ${cleanFrom} به ${cleanTo}`,
    })
    .returning()
    .run();

  return {
    transaction: created,
    fromAccount: fromAcc,
    toAccount: toAcc,
  };
}

/**
 * Executes a financial entry (income, expense, debt, receivable, or repayment)
 * with strict single-application of bank balance adjustments.
 */
export async function executeFinancialEntry(userId, chatId, data) {
  const {
    type = 'expense',
    title,
    amount,
    accountName,
    toAccountName,
    newBalance,
    entityId,
    projectId,
    personName,
    dueDate,
    photoFileId,
    notes,
  } = data;

  const numAmount = Math.abs(Number(amount) || 0);
  if (numAmount <= 0) return null;

  // Redirect transfers cleanly
  if (type === 'transfer' || (accountName && toAccountName)) {
    return executeTransfer(userId, chatId, {
      fromAccount: accountName,
      toAccount: toAccountName,
      amount: numAmount,
      title,
      notes,
      photoFileId,
    });
  }

  const combinedDesc = normalizePersianText(`${title || ''} ${notes || ''}`);
  const isReceivableRepayment =
    type === 'receivable_repayment' ||
    (personName && type === 'income' && /پس داد|تسویه|طلب|بازپرداخت|برگردوند/.test(combinedDesc));
  const isDebtRepayment =
    type === 'debt_repayment' ||
    (personName && type === 'expense' && /پس دادم|تسویه|بدهی|قرضم|برگردوندم/.test(combinedDesc));

  // 1. If someone paid back money they owed us (Receivable Repayment)
  if (isReceivableRepayment && personName) {
    const pendingReceivables = await db
      .select()
      .from(financials)
      .where(
        and(
          eq(financials.userId, userId),
          eq(financials.type, 'receivable'),
          eq(financials.status, 'pending'),
          like(financials.personName, `%${personName.trim()}%`)
        )
      )
      .orderBy(financials.createdAt)
      .all();

    let remainingToDeduct = numAmount;
    for (const rec of pendingReceivables) {
      if (remainingToDeduct <= 0) break;
      const origAmt = rec.originalAmount || rec.amount;
      if (rec.amount <= remainingToDeduct) {
        remainingToDeduct -= rec.amount;
        await db
          .update(financials)
          .set({ status: 'completed', originalAmount: origAmt })
          .where(eq(financials.id, rec.id))
          .run();
      } else {
        const newRem = rec.amount - remainingToDeduct;
        remainingToDeduct = 0;
        await db
          .update(financials)
          .set({ amount: newRem, originalAmount: origAmt })
          .where(eq(financials.id, rec.id))
          .run();
      }
    }
  }

  // 2. If we paid back money we owed someone (Debt Repayment)
  if (isDebtRepayment && personName) {
    const pendingDebts = await db
      .select()
      .from(financials)
      .where(
        and(
          eq(financials.userId, userId),
          eq(financials.type, 'debt'),
          eq(financials.status, 'pending'),
          like(financials.personName, `%${personName.trim()}%`)
        )
      )
      .orderBy(financials.createdAt)
      .all();

    let remainingToDeduct = numAmount;
    for (const debt of pendingDebts) {
      if (remainingToDeduct <= 0) break;
      const origAmt = debt.originalAmount || debt.amount;
      if (debt.amount <= remainingToDeduct) {
        remainingToDeduct -= debt.amount;
        await db
          .update(financials)
          .set({ status: 'completed', originalAmount: origAmt })
          .where(eq(financials.id, debt.id))
          .run();
      } else {
        const newRem = debt.amount - remainingToDeduct;
        remainingToDeduct = 0;
        await db
          .update(financials)
          .set({ amount: newRem, originalAmount: origAmt })
          .where(eq(financials.id, debt.id))
          .run();
      }
    }
  }

  // 3. Determine normalized type & status for the ledger row
  const finalType = isReceivableRepayment
    ? 'income'
    : isDebtRepayment
    ? 'expense'
    : type;

  // Only open debts and receivables start as 'pending'; actual incomes/expenses/repayments are 'completed'
  const finalStatus =
    finalType === 'debt' || finalType === 'receivable' ? 'pending' : 'completed';

  // 4. Single atomic bank account update
  let cleanAccountName = normalizeAccountName(accountName);
  let updatedAccount = null;

  if (cleanAccountName) {
    const hasExplicitNewBalance =
      newBalance !== null &&
      newBalance !== undefined &&
      !isNaN(Number(newBalance)) &&
      Number(newBalance) >= 0;

    if (hasExplicitNewBalance) {
      updatedAccount = await updateOrSetAccount(userId, cleanAccountName, Number(newBalance), 0);
    } else {
      // income or borrowing (debt deposited into bank) increases bank balance
      // expense or lending (receivable paid from bank) decreases bank balance
      const isPositiveFlow = finalType === 'income' || finalType === 'debt';
      const delta = isPositiveFlow ? numAmount : -numAmount;
      updatedAccount = await updateOrSetAccount(userId, cleanAccountName, null, delta);
    }
  }

  const [created] = await db
    .insert(financials)
    .values({
      userId,
      chatId: chatId || userId,
      type: finalType,
      title: title || 'تراکنش مالی',
      amount: numAmount,
      originalAmount: numAmount,
      accountName: cleanAccountName || null,
      toAccountName: null,
      entityId: entityId || null,
      projectId: projectId || null,
      personName: personName ? personName.trim() : null,
      status: finalStatus,
      dueDate: dueDate || null,
      photoFileId: photoFileId || null,
      notes: notes || null,
    })
    .returning()
    .run();

  return {
    transaction: created,
    account: updatedAccount,
  };
}

/**
 * Reverses the bank balance impact of a financial row and deletes it from the database.
 * Used for 1-click Undo button and natural-language deletion/correction.
 */
export async function undoOrDeleteFinancial(userId, financialId) {
  const existing = await db
    .select()
    .from(financials)
    .where(and(eq(financials.userId, userId), eq(financials.id, Number(financialId))))
    .get();

  if (!existing) return null;

  const amt = Number(existing.amount) || 0;

  // Reverse bank balance impact
  if (existing.type === 'transfer') {
    if (existing.accountName) {
      await updateOrSetAccount(userId, existing.accountName, null, +amt);
    }
    if (existing.toAccountName) {
      await updateOrSetAccount(userId, existing.toAccountName, null, -amt);
    }
  } else if (existing.accountName && amt > 0) {
    const wasPositiveFlow = existing.type === 'income' || existing.type === 'debt';
    const reverseDelta = wasPositiveFlow ? -amt : +amt;
    await updateOrSetAccount(userId, existing.accountName, null, reverseDelta);
  }

  await db
    .delete(financials)
    .where(and(eq(financials.userId, userId), eq(financials.id, existing.id)))
    .run();

  return existing;
}

/**
 * Updates an existing financial entry (e.g. changing amount, bank account, or title)
 * and automatically reconciles bank balances!
 */
export async function updateFinancialEntry(userId, financialId, patch = {}) {
  const existing = await db
    .select()
    .from(financials)
    .where(and(eq(financials.userId, userId), eq(financials.id, Number(financialId))))
    .get();

  if (!existing) return null;

  const oldAmt = Number(existing.amount) || 0;

  // 1. Reverse old bank balance effect
  if (existing.type === 'transfer') {
    if (existing.accountName) await updateOrSetAccount(userId, existing.accountName, null, +oldAmt);
    if (existing.toAccountName) await updateOrSetAccount(userId, existing.toAccountName, null, -oldAmt);
  } else if (existing.accountName && oldAmt > 0) {
    const wasPos = existing.type === 'income' || existing.type === 'debt';
    await updateOrSetAccount(userId, existing.accountName, null, wasPos ? -oldAmt : +oldAmt);
  }

  // 2. Prepare new fields
  const nextType = patch.type || existing.type;
  const nextAmt = patch.amount !== undefined && patch.amount !== null ? Math.abs(Number(patch.amount)) : oldAmt;
  const nextAcc =
    patch.accountName !== undefined
      ? normalizeAccountName(patch.accountName)
      : existing.accountName;
  const nextToAcc =
    patch.toAccountName !== undefined
      ? normalizeAccountName(patch.toAccountName)
      : existing.toAccountName;
  const nextTitle = patch.title || existing.title;
  const nextPerson = patch.personName !== undefined ? patch.personName : existing.personName;
  const nextStatus = patch.status || existing.status;

  // 3. Apply new bank balance effect
  let updatedAccount = null;
  if (nextType === 'transfer') {
    if (nextAcc) await updateOrSetAccount(userId, nextAcc, null, -nextAmt);
    if (nextToAcc) updatedAccount = await updateOrSetAccount(userId, nextToAcc, null, +nextAmt);
  } else if (nextAcc && nextAmt > 0) {
    const isPos = nextType === 'income' || nextType === 'debt';
    updatedAccount = await updateOrSetAccount(userId, nextAcc, null, isPos ? +nextAmt : -nextAmt);
  }

  await db
    .update(financials)
    .set({
      type: nextType,
      title: nextTitle,
      amount: nextAmt,
      accountName: nextAcc,
      toAccountName: nextToAcc,
      personName: nextPerson,
      status: nextStatus,
    })
    .where(eq(financials.id, existing.id))
    .run();

  return {
    transaction: {
      ...existing,
      type: nextType,
      title: nextTitle,
      amount: nextAmt,
      accountName: nextAcc,
      toAccountName: nextToAcc,
      personName: nextPerson,
      status: nextStatus,
    },
    account: updatedAccount,
  };
}
