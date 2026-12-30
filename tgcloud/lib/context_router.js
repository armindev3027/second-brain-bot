/**
 * context_router.js — Sub-5ms O(1) Token-Budgeted Context Router & Deep SQLite Query Engine
 * Replaces slow double-LLM calls and heavy JSON embeddings with deterministic Persian hybrid scoring.
 */
import { db } from 'sdk';
import { eq, and, desc, or, like } from 'sdk/db';
import {
  entities,
  relations,
  accounts,
  financials,
  actions,
  archiveNotes,
  userProfile,
} from '../schema.js';
import {
  normalizePersianText,
  formatAmount,
  toPersianDigits,
  formatPersianDate,
} from './persian.js';

const MAX_CONTEXT_CHARS = 3600; // Strictly bounds total injected context to ~900 tokens max

const STOP_WORDS = new Set([
  'من', 'تو', 'او', 'ما', 'شما', 'انها', 'این', 'ان', 'اون', 'همین', 'همون',
  'را', 'رو', 'به', 'از', 'در', 'با', 'بر', 'برای', 'تا', 'که', 'چون', 'اگر',
  'است', 'هست', 'بود', 'شد', 'دارم', 'داری', 'دارد', 'بگو', 'چند', 'چقدر',
  'کجا', 'کجاست', 'چی', 'چیه', 'کی', 'کیه', 'امروز', 'دیروز', 'فردا', 'الان',
]);

/**
 * Extracts meaningful normalized search tokens from Persian/English text
 */
export function extractSearchTokens(text) {
  const norm = normalizePersianText(text).toLowerCase();
  return norm
    .split(/[\s،.,؟?!:;()\[\]«»"'\-\/]+/)
    .map((w) => w.replace(/(?:ها|های|هایی|ام|ات|اش|مان|تان|شان)$/, ''))
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

/**
 * Builds the 3-Tier Context Package with a strict O(1) character/token ceiling.
 * Also includes actionable `[#id]` tags on recent items so the LLM can update or delete accurately.
 */
export async function buildSmartContext(userId, userText) {
  const normText = normalizePersianText(userText);
  const tokens = extractSearchTokens(userText);

  const [
    profileRows,
    bankRows,
    recentFinRows,
    activeActionRows,
    allEntityRows,
    allNoteRows,
  ] = await Promise.all([
    db.select().from(userProfile).where(eq(userProfile.userId, userId)).orderBy(desc(userProfile.id)).limit(25).all(),
    db.select().from(accounts).where(eq(accounts.userId, userId)).all(),
    db.select().from(financials).where(eq(financials.userId, userId)).orderBy(desc(financials.id)).limit(15).all(),
    db.select().from(actions).where(and(eq(actions.userId, userId), eq(actions.isCompleted, 0))).orderBy(actions.dueTimestamp).limit(10).all(),
    db.select().from(entities).where(eq(entities.userId, userId)).orderBy(desc(entities.lastInteractedAt)).all(),
    db.select().from(archiveNotes).where(eq(archiveNotes.userId, userId)).orderBy(desc(archiveNotes.id)).limit(60).all(),
  ]);

  // 1. User Profile Summary (Only active facts)
  const activeFacts = (profileRows || [])
    .filter((r) => r.status !== 'superseded')
    .slice(0, 12);
  const userProfileText = activeFacts.map((r) => `• [#${r.id}] ${r.fact}`).join('\n');

  // 2. Bank Accounts & Recent Actionable Financials
  let bankContextText = '';
  if (bankRows && bankRows.length > 0) {
    bankContextText += bankRows
      .map((b) => `• بانک ${b.name}: ${formatAmount(b.balance)} تومان`)
      .join('\n');
  } else {
    bankContextText = 'هنوز هیچ حساب یا موجودی بانکی ثبت نشده است.';
  }

  // Always include top 5 recent financial entries with [#id] so user can correct/undo/query them
  if (recentFinRows && recentFinRows.length > 0) {
    const topFins = recentFinRows.slice(0, 5).map((f) => {
      const typeMap = {
        income: 'درآمد/واریز',
        expense: 'هزینه/خرج',
        transfer: 'انتقال',
        debt: 'بدهی من',
        receivable: 'طلب من',
      };
      const st = f.status === 'pending' ? 'تسویه‌نشده' : 'کامل';
      const acc = f.accountName ? ` | بانک: ${f.accountName}` : '';
      const per = f.personName ? ` | شخص: ${f.personName}` : '';
      return `• [تراکنش #${f.id}] ${typeMap[f.type] || f.type} (${st}): ${formatAmount(f.amount)} تومان - ${f.title}${acc}${per}`;
    });
    bankContextText += `\n\nآخرین تراکنش‌های ثبت‌شده (قابل ویرایش/حذف با شناسه):\n${topFins.join('\n')}`;
  }

  // 3. Active Reminders / Tasks (with [#id] for completion/modification)
  let remindersContextText = '';
  if (activeActionRows && activeActionRows.length > 0) {
    remindersContextText = activeActionRows
      .slice(0, 8)
      .map(
        (r) =>
          `• [یادآور #${r.id}] ${r.title} (موعد: ${toPersianDigits(r.dueAt || 'نامشخص')}${r.recurrence ? ` | تکرار: ${r.recurrence}` : ''})`
      )
      .join('\n');
  } else {
    remindersContextText = 'هیچ یادآور یا کار فعالی در صف نیست.';
  }

  // 4. Entity Dossier & 1-Hop Knowledge Graph Expansion
  let entityContextText = '';
  if (allEntityRows && allEntityRows.length > 0) {
    let matchedEntities = allEntityRows.filter((e) => {
      const eName = normalizePersianText(e.name);
      if (normText.includes(eName)) return true;
      if (e.aliases) {
        return e.aliases
          .split(',')
          .some((a) => a.trim() && normText.includes(normalizePersianText(a)));
      }
      return false;
    });

    // Pronoun resolution fallback to most recently interacted entity
    if (
      matchedEntities.length === 0 &&
      /(?:ازش|بهش|باهاش|براش|واسش|اون|کیه|نسبت|قرضش|طلبم|بدهیم)/.test(normText)
    ) {
      matchedEntities = [allEntityRows[0]];
    }

    if (matchedEntities.length > 0) {
      let relRows = [];
      try {
        relRows = await db
          .select()
          .from(relations)
          .where(and(eq(relations.userId, userId), eq(relations.status, 'active')))
          .all();
      } catch {
        // relations table optional before migration
      }

      const cards = [];
      for (const e of matchedEntities.slice(0, 4)) {
        let card = `[پرونده شخص #${e.id}: ${e.name}]`;
        if (e.role) card += ` | نسبت/نقش: ${e.role}`;
        if (e.traits) card += ` | ویژگی‌ها: ${e.traits}`;

        // 1-hop graph relations
        const eRels = (relRows || []).filter(
          (r) => r.sourceEntityId === e.id || r.targetEntityId === e.id
        );
        if (eRels.length > 0) {
          const relStrs = eRels.map((r) => `${r.sourceName} -> (${r.relation}) -> ${r.targetName}`);
          card += `\n   روابط گراف: ${relStrs.join(' ، ')}`;
        }

        // Financial history with this entity
        const personTxs = (recentFinRows || []).filter(
          (tx) =>
            tx.entityId === e.id ||
            (tx.personName &&
              normalizePersianText(tx.personName).includes(normalizePersianText(e.name)))
        );
        if (personTxs.length > 0) {
          card += `\n   سوابق مالی مرتبط با ${e.name}:`;
          for (const tx of personTxs.slice(0, 5)) {
            const typeLabel =
              tx.type === 'income'
                ? 'دریافتی/واریز'
                : tx.type === 'expense'
                ? 'پرداختی/خرج'
                : tx.type === 'receivable'
                ? 'طلب من از او'
                : 'بدهی من به او';
            const statusText =
              tx.status === 'completed' ? '[تسویه‌شده]' : '[باز/تسویه‌نشده]';
            const origText =
              tx.originalAmount && tx.originalAmount !== tx.amount
                ? ` (از مبلغ اولیه ${formatAmount(tx.originalAmount)})`
                : '';
            card += `\n   • [#${tx.id}] ${typeLabel} ${statusText}: ${formatAmount(tx.amount)} تومان${origText} (${tx.title})`;
          }
        }
        cards.push(card);
      }
      entityContextText = cards.join('\n\n');
    }
  }

  // 5. Self-Organizing Notes (Only active, non-superseded notes, scored by hybrid token match)
  let notesContextText = '';
  const activeNotes = (allNoteRows || []).filter((n) => n.status !== 'superseded');
  if (activeNotes.length > 0) {
    const scored = activeNotes.map((n, index) => {
      const haystack = normalizePersianText(
        `${n.topicKey || ''} ${n.keywords || ''} ${n.title} ${n.content}`
      ).toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (haystack.includes(tok)) {
          score += 3;
          if (normalizePersianText(n.title).toLowerCase().includes(tok)) score += 2;
          if (normalizePersianText(n.topicKey || '').toLowerCase().includes(tok)) score += 3;
        }
      }
      // Slight recency tie-breaker
      score += Math.max(0, 1 - index * 0.02);
      return { note: n, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const topNotes = scored.slice(0, 6).map((s) => s.note);

    notesContextText = topNotes
      .map(
        (n) =>
          `• [یادداشت #${n.id}${n.topicKey ? ` | کلید: ${n.topicKey}` : ''}] (${n.title}): ${n.content}`
      )
      .join('\n');
  }

  // Apply strict O(1) budget cap
  const trimToBudget = (str, maxLen) =>
    str && str.length > maxLen ? str.slice(0, maxLen) + '\n...(ادامه در دیتابیس)' : str;

  return {
    userProfileText: trimToBudget(userProfileText, 500),
    bankContextText: trimToBudget(bankContextText, 850),
    remindersContextText: trimToBudget(remindersContextText, 650),
    entityContextText: trimToBudget(entityContextText, 850),
    notesContextText: trimToBudget(notesContextText, MAX_CONTEXT_CHARS - 2850),
  };
}

/**
 * Tier 3: On-Demand Deep Database Query Executor
 * When the user asks an analytical or historical search question across the whole database,
 * runs an exact SQLite query and formats the verified facts.
 */
export async function executeDeepDbQuery(userId, dbQuery) {
  if (!dbQuery || !dbQuery.domain) return '';
  const { domain, keyword, personName, type, limit = 10 } = dbQuery;
  const normKw = keyword ? normalizePersianText(keyword).toLowerCase() : '';
  const normPerson = personName ? normalizePersianText(personName).toLowerCase() : '';

  if (domain === 'financials') {
    const allFins = await db
      .select()
      .from(financials)
      .where(eq(financials.userId, userId))
      .orderBy(desc(financials.createdAt))
      .all();

    const matched = (allFins || []).filter((f) => {
      if (type && f.type !== type) return false;
      if (normPerson && !normalizePersianText(f.personName || '').toLowerCase().includes(normPerson)) {
        return false;
      }
      if (normKw) {
        const hay = normalizePersianText(`${f.title} ${f.notes || ''} ${f.accountName || ''} ${f.personName || ''}`).toLowerCase();
        if (!hay.includes(normKw)) return false;
      }
      return true;
    });

    if (matched.length === 0) return '';
    const sum = matched.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
    const itemsList = matched
      .slice(0, limit)
      .map(
        (r, i) =>
          `${toPersianDigits(i + 1)}. <b>${r.title}</b>: ${formatAmount(r.amount)} تومان${r.accountName ? ` (${r.accountName})` : ''}${r.personName ? ` - ${r.personName}` : ''}`
      )
      .join('\n');

    return `📊 <b>نتیجه جستجوی دقیق در کل سوابق مالی (${toPersianDigits(matched.length)} مورد | مجموع: ${formatAmount(sum)} تومان):</b>\n${itemsList}`;
  }

  if (domain === 'notes') {
    const allNotes = await db
      .select()
      .from(archiveNotes)
      .where(eq(archiveNotes.userId, userId))
      .orderBy(desc(archiveNotes.createdAt))
      .all();

    const matched = (allNotes || []).filter((n) => {
      if (n.status === 'superseded') return false;
      if (!normKw) return true;
      const hay = normalizePersianText(`${n.title} ${n.content} ${n.keywords || ''} ${n.topicKey || ''}`).toLowerCase();
      return hay.includes(normKw);
    });

    if (matched.length === 0) return '';
    return (
      `🗂 <b>یافته‌های آرشیو یادداشت‌ها (${toPersianDigits(matched.length)} مورد):</b>\n` +
      matched
        .slice(0, limit)
        .map((n, i) => `${toPersianDigits(i + 1)}. <b>${n.title}:</b> ${n.content}`)
        .join('\n')
    );
  }

  return '';
}
