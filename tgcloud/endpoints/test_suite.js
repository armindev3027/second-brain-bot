// endpoints/test_suite.js — Isolated, Owner-Guarded Automated Stress Testing for Second Brain
import { db, api } from 'sdk';
import { eq, and } from 'sdk/db';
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
  items,
} from '../schema.js';
import { processUserMessageWithAI } from '../lib/gemini.js';
import {
  getActionsPaginatedReport,
  getDebtsPaginatedReport,
  getFinancialSummaryPaginated,
  startNewSession,
} from '../lib/archivist.js';
import { assertAuthorizedEndpoint } from '../lib/config.js';

const TEST_USER_ID = 99999999;

/**
 * Safely wipes ONLY the isolated test user's rows — NEVER touches real owner data!
 */
export async function wipeTestUserData(testUid = TEST_USER_ID) {
  await Promise.all([
    db.delete(entities).where(eq(entities.userId, testUid)).run(),
    db.delete(projects).where(eq(projects.userId, testUid)).run(),
    db.delete(accounts).where(eq(accounts.userId, testUid)).run(),
    db.delete(financials).where(eq(financials.userId, testUid)).run(),
    db.delete(actions).where(eq(actions.userId, testUid)).run(),
    db.delete(archiveNotes).where(eq(archiveNotes.userId, testUid)).run(),
    db.delete(conversations).where(eq(conversations.userId, testUid)).run(),
    db.delete(userProfile).where(eq(userProfile.userId, testUid)).run(),
    db.delete(tokenUsage).where(eq(tokenUsage.userId, testUid)).run(),
    db.delete(items).where(eq(items.userId, testUid)).run(),
  ]);
  try {
    await db.delete(relations).where(eq(relations.userId, testUid)).run();
  } catch {
    // optional before migration
  }
}

export default async function (input, ctx) {
  // Require owner authorization
  await assertAuthorizedEndpoint(ctx, true);

  const userId = TEST_USER_ID;
  const chatId = TEST_USER_ID;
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

  const suite = input?.suite || 'all';

  if (suite === 'wipe') {
    await wipeTestUserData(userId);
    return { ok: true, message: 'Isolated test user data wiped.' };
  }

  await wipeTestUserData(userId);

  try {
    if (suite === 'all' || suite === 'banks') {
      await step('Bank 1: Initial Deposit Saman', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'امروز ۲.۵ میلیون حقوقم ریخته شد به بانک سامان، قبلاً هم ۱ میلیون توش داشتم'
        );
        const acc = await db
          .select()
          .from(accounts)
          .where(and(eq(accounts.userId, userId), eq(accounts.name, 'سامان')))
          .all();
        return { reply: res.reply, accounts: acc };
      });

      await step('Bank 2: Transfer Saman to Blu', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          '۵۰۰ هزار تومن از بانک سامان انتقال دادم به بلو بانک'
        );
        return { reply: res.reply };
      });

      await step('Bank 3: Query Saman & Blu balances', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'الان توی سامان چقدر دارم و توی بلو چقدر؟'
        );
        return { reply: res.reply };
      });

      await step('Bank 4: Query Unregistered Bank Sina (Zero Preach)', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'موجودی حدودی بانک سینا رو بگو');
        const hasPreach =
          /اپلیکیشن|اینترنت‌بانک|اینترنت بانک|دسترسی مستقیم ندارم|نمی‌تونم چک کنم/i.test(res.reply);
        if (hasPreach) {
          throw new Error(`Bot gave unsolicited advice: "${res.reply}"`);
        }
        return { reply: res.reply, clean: true };
      });
    }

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
    }

    if (suite === 'all' || suite === 'memory') {
      await step('Memory 1: Store physical location', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'سوییچ زاپاس ماشین رو گذاشتم تو کشوی اول میز کارم'
        );
        return { reply: res.reply };
      });

      await step('Memory 2: Start New Session (/new)', async () => {
        await startNewSession(userId);
        return { newSession: true };
      });

      await step('Memory 3: Recall physical location after session reset', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'سوییچ زاپاس ماشین رو کجا گذاشته بودم؟'
        );
        if (!res.reply.includes('کشوی اول') && !res.reply.includes('میز')) {
          throw new Error(`Failed to recall spare key location: "${res.reply}"`);
        }
        return { reply: res.reply };
      });
    }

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

    await wipeTestUserData(userId);

    return {
      ok: true,
      suite,
      totalPassed: logs.filter((l) => l.status === 'PASS').length,
      totalFailed: logs.filter((l) => l.status === 'FAIL').length,
      logs,
    };
  } catch (fatalErr) {
    await wipeTestUserData(userId);
    return {
      ok: false,
      suite,
      fatalError: fatalErr.message,
      logs,
    };
  }
}
