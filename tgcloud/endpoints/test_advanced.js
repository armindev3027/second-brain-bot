// endpoints/test_advanced.js — Isolated, Owner-Guarded Advanced Scenarios & Edge Cases
import { db, api } from 'sdk';
import { eq } from 'sdk/db';
import {
  entities,
  accounts,
  financials,
  actions,
} from '../schema.js';
import { processUserMessageWithAI } from '../lib/gemini.js';
import { startNewSession } from '../lib/archivist.js';
import { assertAuthorizedEndpoint } from '../lib/config.js';
import { wipeTestUserData } from './test_suite.js';

const TEST_USER_ID = 99999999;

export default async function (input, ctx) {
  await assertAuthorizedEndpoint(ctx, true);

  const userId = TEST_USER_ID;
  const chatId = TEST_USER_ID;
  const suite = input?.suite || 'compound';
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

  if (input?.wipe) {
    await wipeTestUserData(userId);
    return { ok: true, message: 'Isolated test user data wiped.' };
  }

  try {
    if (suite === 'compound') {
      await wipeTestUserData(userId);

      await step('Compound 1: Single turn with Expense + Entity + Reminder', async () => {
        const text =
          'امروز ۵۰۰ هزار تومان دادم به محمد بابت ناهار شرکت از کارت سامان، راستی محمد برادر علی هست، یادم هم بنداز ساعت ۸ شب بهش زنگ بزنم';
        const res = await processUserMessageWithAI(userId, chatId, text, api);

        const fins = await db.select().from(financials).where(eq(financials.userId, userId)).all();
        const foundFin = fins.find((f) => f.amount === 500000 && f.accountName === 'سامان');
        if (!foundFin) {
          throw new Error(`Financial expense not recorded properly: ${JSON.stringify(fins)}`);
        }

        const ents = await db.select().from(entities).where(eq(entities.userId, userId)).all();
        const foundEnt = ents.find(
          (e) => e.name?.includes('محمد') || e.aliases?.includes('محمد')
        );
        if (!foundEnt || !foundEnt.role?.includes('برادر')) {
          throw new Error(`Entity Mohammad not recorded with role: ${JSON.stringify(ents)}`);
        }

        const acts = await db.select().from(actions).where(eq(actions.userId, userId)).all();
        const foundAct = acts.find(
          (a) =>
            a.title?.includes('محمد') || a.title?.includes('تماس') || a.title?.includes('زنگ')
        );
        if (!foundAct) {
          throw new Error(`Action reminder not created: ${JSON.stringify(acts)}`);
        }

        return {
          reply: res.reply,
          financialRecorded: foundFin.title,
          entityRole: foundEnt.role,
          actionTitle: foundAct.title,
        };
      });
    }

    if (suite === 'repayment') {
      await wipeTestUserData(userId);

      await step('Repayment 1: Register 1M loan to Reza', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'به رضا ۱ میلیون دستی قرض دادم');
        return { reply: res.reply };
      });

      await step('Repayment 2: Reza pays 400k back', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'رضا امروز ۴۰۰ هزار تومنش رو پس داد، بقیه‌ش موند'
        );
        return { reply: res.reply };
      });

      await step('Repayment 3: Query remaining debt from Reza', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'الان چقدر از رضا طلب دارم؟');
        if (!res.reply.includes('۶۰۰') && !res.reply.includes('600')) {
          throw new Error(`Expected remaining debt of 600,000, got: "${res.reply}"`);
        }
        return { reply: res.reply, correctRemaining: true };
      });
    }

    if (suite === 'memory_override') {
      await wipeTestUserData(userId);

      await step('Override 1: Store original passport location', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'پاسپورت و مدارکم رو گذاشتم توی گاوصندوق اتاق خواب'
        );
        return { reply: res.reply };
      });

      await step('Override 2: Start new session', async () => {
        await startNewSession(userId);
        return { newSession: true };
      });

      await step('Override 3: Update location to grey suitcase', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'پاسپورت رو از گاوصندوق برداشتم گذاشتم توی چمدون طوسی'
        );
        return { reply: res.reply };
      });

      await step('Override 4: Start new session again', async () => {
        await startNewSession(userId);
        return { newSession: true };
      });

      await step('Override 5: Query current passport location', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'پاسپورتم الان کجاست؟');
        if (!res.reply.includes('چمدون') && !res.reply.includes('چمدان')) {
          throw new Error(`Failed to state updated location (suitcase): "${res.reply}"`);
        }
        if (
          res.reply.includes('توی گاوصندوق است') ||
          res.reply.includes('در گاوصندوق قرار دارد')
        ) {
          throw new Error(`Bot stated obsolete location: "${res.reply}"`);
        }
        return { reply: res.reply, updatedLocation: true };
      });
    }

    if (suite === 'correction') {
      await wipeTestUserData(userId);

      await step('Correction 1: Deposit to Blu by mistake', async () => {
        const res = await processUserMessageWithAI(userId, chatId, '۲ میلیون واریز کردم به حساب بلو');
        return { reply: res.reply };
      });

      await step('Correction 2: Correct to Saderat', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'نه اشتباه شد به بلو نزدم، ۲ میلیون رو به حساب صادرات زدم'
        );
        return { reply: res.reply };
      });

      await step('Correction 3: Query balances', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'الان توی بلو چقدر دارم و توی صادرات چقدر؟'
        );
        const accs = await db.select().from(accounts).where(eq(accounts.userId, userId)).all();
        return { reply: res.reply, accounts: accs };
      });
    }

    if (suite === 'tone') {
      await wipeTestUserData(userId);

      await step('Tone 1: User tired and overwhelmed', async () => {
        const res = await processUserMessageWithAI(
          userId,
          chatId,
          'امروز از صبح تا الان بکوب کد زدم به شدت خسته‌ام و مغزم دیگه نمی‌کشه'
        );
        const hasMedicalPreach =
          /به پزشک|پزشک مراجعه|ورزش کن|آب بنوش|قرص|دکتر|ویتامین/i.test(res.reply);
        if (hasMedicalPreach) {
          throw new Error(`Unsolicited medical advice detected: "${res.reply}"`);
        }
        return { reply: res.reply, friendly: true };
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
  } catch (err) {
    await wipeTestUserData(userId);
    return {
      ok: false,
      suite,
      fatalError: err.message,
      logs,
    };
  }
}
