// endpoints/test_advanced.js — Advanced Hardcore Scenarios & Edge Cases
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
import { startNewSession } from '../lib/archivist.js';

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
    await wipeAllData();
    return { ok: true, message: 'All tables wiped.' };
  }

  try {
    // =========================================================
    // ADVANCED SUITE 1: Compound Multi-Drawer Message in Single Turn
    // =========================================================
    if (suite === 'compound') {
      await wipeAllData();

      await step('Compound 1: Single turn with Expense + Entity + Reminder', async () => {
        const text = 'امروز ۵۰۰ هزار تومان دادم به محمد بابت ناهار شرکت از کارت سامان، راستی محمد برادر علی هست، یادم هم بنداز ساعت ۸ شب بهش زنگ بزنم';
        const res = await processUserMessageWithAI(userId, chatId, text, api);

        // 1. Verify Financial
        const fins = await db.select().from(financials).all();
        const foundFin = fins.find((f) => f.amount === 500000 && f.accountName === 'سامان');
        if (!foundFin) {
          throw new Error(`Financial expense not recorded properly: ${JSON.stringify(fins)}`);
        }

        // 2. Verify Entity
        const ents = await db.select().from(entities).all();
        const foundEnt = ents.find((e) => e.name?.includes('محمد') || e.aliases?.includes('محمد'));
        if (!foundEnt || !foundEnt.role?.includes('برادر')) {
          throw new Error(`Entity Mohammad not recorded with role: ${JSON.stringify(ents)}`);
        }

        // 3. Verify Reminder
        const acts = await db.select().from(actions).all();
        const foundAct = acts.find((a) => a.title?.includes('محمد') || a.title?.includes('تماس') || a.title?.includes('زنگ'));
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

    // =========================================================
    // ADVANCED SUITE 2: Partial Debt Repayment & Deduction
    // =========================================================
    if (suite === 'repayment') {
      await wipeAllData();

      await step('Repayment 1: Register 1M loan to Reza', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'به رضا ۱ میلیون دستی قرض دادم');
        return { reply: res.reply };
      });

      await step('Repayment 2: Reza pays 400k back', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'رضا امروز ۴۰۰ هزار تومنش رو پس داد، بقیه‌ش موند');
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

    // =========================================================
    // ADVANCED SUITE 3: Memory Update & Conflict Resolution
    // =========================================================
    if (suite === 'memory_override') {
      await wipeAllData();

      await step('Override 1: Store original passport location', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'پاسپورت و مدارکم رو گذاشتم توی گاوصندوق اتاق خواب');
        return { reply: res.reply };
      });

      await step('Override 2: Start new session', async () => {
        await startNewSession(userId);
        return { newSession: true };
      });

      await step('Override 3: Update location to grey suitcase', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'پاسپورت رو از گاوصندوق برداشتم گذاشتم توی چمدون طوسی');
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
        if (res.reply.includes('توی گاوصندوق است') || res.reply.includes('در گاوصندوق قرار دارد')) {
          throw new Error(`Bot stated obsolete location: "${res.reply}"`);
        }
        return { reply: res.reply, updatedLocation: true };
      });
    }

    // =========================================================
    // ADVANCED SUITE 4: Mind-Change & Correction
    // =========================================================
    if (suite === 'correction') {
      await wipeAllData();

      await step('Correction 1: Deposit to Blu by mistake', async () => {
        const res = await processUserMessageWithAI(userId, chatId, '۲ میلیون واریز کردم به حساب بلو');
        return { reply: res.reply };
      });

      await step('Correction 2: Correct to Saderat', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'نه اشتباه شد به بلو نزدم، ۲ میلیون رو به حساب صادرات زدم');
        return { reply: res.reply };
      });

      await step('Correction 3: Query balances', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'الان توی بلو چقدر دارم و توی صادرات چقدر؟');
        const accs = await db.select().from(accounts).all();
        return { reply: res.reply, accounts: accs };
      });
    }

    // =========================================================
    // ADVANCED SUITE 5: Tone & Peer Empathy Check (Zero Preach)
    // =========================================================
    if (suite === 'tone') {
      await wipeAllData();

      await step('Tone 1: User tired and overwhelmed', async () => {
        const res = await processUserMessageWithAI(userId, chatId, 'امروز از صبح تا الان بکوب کد زدم به شدت خسته‌ام و مغزم دیگه نمی‌کشه');
        const hasMedicalPreach = /به پزشک|پزشک مراجعه|ورزش کن|آب بنوش|قرص|دکتر|ویتامین/i.test(res.reply);
        if (hasMedicalPreach) {
          throw new Error(`Unsolicited medical advice detected: "${res.reply}"`);
        }
        return { reply: res.reply, friendly: true };
      });
    }

    return {
      ok: true,
      suite,
      totalPassed: logs.filter((l) => l.status === 'PASS').length,
      totalFailed: logs.filter((l) => l.status === 'FAIL').length,
      logs,
    };
  } catch (err) {
    return {
      ok: false,
      suite,
      fatalError: err.message,
      logs,
    };
  }
}
