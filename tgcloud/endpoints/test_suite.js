// endpoints/test_suite.js — Comprehensive Automated Stress Testing for Second Brain
import { db, api } from 'sdk';
import { eq, and, desc } from 'sdk/db';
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
  items,
} from '../schema.js';
import { processUserMessageWithAI } from '../lib/gemini.js';
import {
  getActionsPaginatedReport,
  getDebtsPaginatedReport,
  getFinancialSummaryPaginated,
  startNewSession,
  getAccountsSummary,
} from '../lib/archivist.js';
import { getCurrentContext } from '../lib/persian.js';

export async function wipeAllData() {
  await Promise.all([
    db.delete(entities).run(),
    db.delete(projects).run(),
    db.delete(accounts).run(),
    db.delete(financials).run(),
    db.delete(actions).run(),
    db.delete(archiveNotes).run(),
    db.delete(conversations).run(),
    db.delete(userProfile).run(),
    db.delete(tokenUsage).run(),
    db.delete(items).run(),
  ]);
}

export default async function (input, ctx) {
  const userId = input?.userId || 99999999;
  const chatId = input?.chatId || 99999999;
  const logs = [];

  async function step(label, fn) {
    const start = Date.now();
    try {
      const res = await fn();
      const ms = Date.now() - start;
      logs.push({ status: 'PASS', label, ms, detail: res });
      return res;
    } catch (err) {
      const ms = Date.now() - start;
      logs.push({ status: 'FAIL', label, ms, error: err.message });
      throw err;
    }
  }

  // Check which test suite to run
  const suite = input?.suite || 'all';

  if (suite === 'wipe') {
    await wipeAllData();
    return { ok: true, message: 'All tables wiped.' };
  }

  await wipeAllData();

  try {
    // =========================================================
    // SCENARIO 1: Multi-Bank Management & Transfers
    // =========================================================
    if (suite === 'all' || suite === 'banks') {
      await step('Bank 1: Initial Deposit Saman', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'امروز ۲.۵ میلیون حقوقم ریخته شد به بانک سامان، قبلاً هم ۱ میلیون توش داشتم');
        const acc = await db.select().from(accounts).where(eq(accounts.name, 'سامان')).all();
        return { reply: res.reply, accounts: acc };
      });

      await step('Bank 2: Transfer Saman to Blu', async () => {
        const res = await processUserMessageWithAI(userId, chatId, '۵۰۰ هزار تومن از بانک سامان انتقال دادم به بلو بانک');
        return { reply: res.reply };
      });

      await step('Bank 3: Query Saman & Blu balances', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'الان توی سامان چقدر دارم و توی بلو چقدر؟');
        return { reply: res.reply };
      });

      await step('Bank 4: Query Unregistered Bank Sina (Zero Preach)', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'موجودی حدودی بانک سینا رو بگو');
        // Verify NO preach/advice words
        const hasPreach = /اپلیکیشن|اینترنت‌بانک|اینترنت بانک|دسترسی مستقیم ندارم|نمی‌تونم چک کنم/i.test(res.reply);
        if (hasPreach) {
          throw new Error(`Bot gave unsolicited advice: "${res.reply}"`);
        }
        return { reply: res.reply, clean: true };
      });

      await step('Bank 5: Query Total Balances', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'الان کل موجودی پولم چقدره؟');
        return { reply: res.reply };
      });
    }

    // =========================================================
    // SCENARIO 2: People, Relatives, Debts & Pronoun Resolution
    // =========================================================
    if (suite === 'all' || suite === 'people') {
      await step('People 1: Register Sara (Cousin) & VPN payment', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'امروز برام ۲.۵ میلیون سارا کارت به کارت کرد به خاورمیانه بابت ۱۰۰ گیگ VPN، برای اینکه بدونی سارا دخترخاله من هست'
        );
        return { reply: res.reply };
      });

      await step('People 2: Query Sara Relationship', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'سارا کیه منه؟');
        if (!res.reply.includes('دخترخاله')) {
          throw new Error(`Expected relationship "دخترخاله", got: "${res.reply}"`);
        }
        return { reply: res.reply };
      });

      await step('People 3: Pronoun Query (ازش)', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'چقدر ازش پول گرفتم؟');
        return { reply: res.reply };
      });

      await step('People 4: Register Ali with loan', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'علی همکارمه در شرکت، ۵۰۰ هزار تومان بهش قرض دادم گفت دوشنبه پس میده');
        return { reply: res.reply };
      });

      await step('People 5: Query Ali loan', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'چقدر از علی طلب دارم؟');
        return { reply: res.reply };
      });
    }

    // =========================================================
    // SCENARIO 3: Free-form Memory & Cross-Session Recall
    // =========================================================
    if (suite === 'all' || suite === 'memory') {
      await step('Memory 1: Store physical location', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'سوییچ زاپاس ماشین رو گذاشتم تو کشوی اول میز کارم');
        return { reply: res.reply };
      });

      await step('Memory 2: Store project idea', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'یادداشت کن ایده پروژه جدید: سیستم خودکار انبارداری هوشمند');
        return { reply: res.reply };
      });

      await step('Memory 3: Start New Session (/new)', async () => {
        await startNewSession(userId);
        return { newSession: true };
      });

      await step('Memory 4: Recall physical location after session reset', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'سوییچ زاپاس ماشین رو کجا گذاشته بودم؟');
        if (!res.reply.includes('کشوی اول') && !res.reply.includes('میز')) {
          throw new Error(`Failed to recall spare key location: "${res.reply}"`);
        }
        return { reply: res.reply };
      });

      await step('Memory 5: Recall project idea after session reset', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'ایده پروژه جدیدم چی بود؟');
        if (!res.reply.includes('انبارداری') && !res.reply.includes('هوشمند')) {
          throw new Error(`Failed to recall project idea: "${res.reply}"`);
        }
        return { reply: res.reply };
      });
    }

    // =========================================================
    // SCENARIO 4: Reminders, Actions & Zero-Echo Stress Test
    // =========================================================
    if (suite === 'all' || suite === 'reminders') {
      await step('Reminders 1: Set 3-min water reminder', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'میگم ۳ دقیقه دیگه یادم بنداز برم آب بخورم', api);
        return { reply: res.reply };
      });

      await step('Echo Stress 1: Time query (must NOT duplicate reminder or echo water)', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'الان ساعت چنده و تاریخ رو بگو');
        // Check actions in database
        const waterActs = await db.select().from(actions).where(eq(actions.title, 'آب خوردن')).all();
        if (waterActs.length > 1) {
          throw new Error(`Duplicate reminder created! Count: ${waterActs.length}`);
        }
        if (res.reply.includes('آب خوردن') || res.reply.includes('تنظیم شد')) {
          throw new Error(`Time response echoed previous reminder: "${res.reply}"`);
        }
        return { reply: res.reply, actionCount: waterActs.length };
      });

      await step('Reminders Query: Active reminders query', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'ایا یاداور فعالی داری؟');
        if (!res.reply.includes('آب خوردن')) {
          throw new Error(`Active reminder was not mentioned: "${res.reply}"`);
        }
        return { reply: res.reply };
      });

      await step('Live Weather: Tehran weather check', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'آب و هوای تهران الان چطوره؟');
        return { reply: res.reply };
      });
    }

    // =========================================================
    // SCENARIO 5: UI Paginated Reports (Zero Token)
    // =========================================================
    if (suite === 'all' || suite === 'reports') {
      await step('UI Report 1: Actions Paginated Report', async () => {
        const rep = await getActionsPaginatedReport(userId, 1, 'active');
        return { textLength: rep.text.length, buttonsCount: rep.keyboard.inline_keyboard.length };
      });

      await step('UI Report 2: Debts Paginated Report', async () => {
        const rep = await getDebtsPaginatedReport(userId, 1, 'all');
        return { textLength: rep.text.length, buttonsCount: rep.keyboard.inline_keyboard.length };
      });

      await step('UI Report 3: Financial Summary Paginated Report', async () => {
        const rep = await getFinancialSummaryPaginated(userId, 1);
        return { textLength: rep.text.length, buttonsCount: rep.keyboard.inline_keyboard.length };
      });
    }

    // Final database statistics
    const [
      allEnts,
      allAccs,
      allFins,
      allActs,
      allNotes,
      allConvs,
    ] = await Promise.all([
      db.select().from(entities).all(),
      db.select().from(accounts).all(),
      db.select().from(financials).all(),
      db.select().from(actions).all(),
      db.select().from(archiveNotes).all(),
      db.select().from(conversations).all(),
    ]);

    return {
      ok: true,
      suite,
      totalPassed: logs.filter((l) => l.status === 'PASS').length,
      totalFailed: logs.filter((l) => l.status === 'FAIL').length,
      logs,
      finalState: {
        entities: allEnts,
        accounts: allAccs,
        financials: allFins,
        actions: allActs,
        archiveNotes: allNotes,
        conversationsCount: allConvs.length,
      },
    };
  } catch (fatalErr) {
    return {
      ok: false,
      suite,
      fatalError: fatalErr.message,
      logs,
    };
  }
}
