// endpoints/health.js — Serverless health verification for Second Brain
import { db } from 'sdk';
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
import { getCurrentContext } from '../lib/persian.js';

import { processUserMessageWithAI } from '../lib/gemini.js';
import { getActionsPaginatedReport, getDebtsPaginatedReport, getFinancialSummaryPaginated } from '../lib/archivist.js';
import { api, fetch } from 'sdk';
import { getSetting, setSetting } from '../lib/config.js';

export default async function (input, ctx) {
  const targetUserId = input?.userId || ctx?.initData?.user?.id || 1;

  if (input && input.setGemini3) {
    await setSetting('gemini_model', 'gemini-3-flash-preview');
    return { ok: true, model: 'gemini-3-flash-preview' };
  }

  if (input && input.testAIWithModel) {
    const res = await processUserMessageWithAI(targetUserId, targetUserId, input.text, null, input.model);
    return res;
  }
  if (input && input.testReports) {
    const actRep = await getActionsPaginatedReport(targetUserId, 1, 'active');
    const debRep = await getDebtsPaginatedReport(targetUserId, 1, 'all');
    const finRep = await getFinancialSummaryPaginated(targetUserId, 1);
    return { ok: true, actRep, debRep, finRep };
  }

  if (input && input.testScheduleDate) {
    try {
      const now = Math.floor(Date.now() / 1000);
      const res = await api.sendMessage({
        chat_id: targetUserId,
        text: 'تست یادآور زمان‌بندی شده تلگرام',
        schedule_date: now + 120, // 2 minutes in future
      });
      return { ok: true, scheduled: res };
    } catch (err) {
      return { ok: false, error: err.message, code: err.code };
    }
  }

  if (input && input.testMessage) {
    const res = await processUserMessageWithAI(targetUserId, targetUserId, input.testMessage);
    return res;
  }
  
  if (input && input.wipe === true) {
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

  const [
    totalEntities,
    totalProjects,
    totalAccounts,
    totalFinancials,
    totalActions,
    totalNotes,
    totalConversations,
    totalProfile,
    totalTokensLogged,
    totalItems,
    lastActions,
    lastConvs,
    lastFinancials,
  ] = await Promise.all([
    db.$count(entities),
    db.$count(projects),
    db.$count(accounts),
    db.$count(financials),
    db.$count(actions),
    db.$count(archiveNotes),
    db.$count(conversations),
    db.$count(userProfile),
    db.$count(tokenUsage),
    db.$count(items),
    db.select().from(actions).all(),
    db.select().from(conversations).all(),
    db.select().from(financials).all(),
  ]);

  const dateCtx = getCurrentContext();

  return {
    ok: true,
    lastActions,
    lastFinancials,
    allEntities: await db.select().from(entities).all(),
    allAccounts: await db.select().from(accounts).all(),
    allProfile: await db.select().from(userProfile).all(),
    recentConvs: lastConvs.slice(-20),
    stats: {
      entities: totalEntities,
      projects: totalProjects,
      accounts: totalAccounts,
      financials: totalFinancials,
      actions: totalActions,
      notes: totalNotes,
      conversations: totalConversations,
      userProfile: totalProfile,
      tokenRecords: totalTokensLogged,
      legacyItems: totalItems,
    },
    dateContext: dateCtx,
  };
}
