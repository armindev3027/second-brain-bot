// endpoints/api_dashboard.js — Unified Secure Backend & Admin Control Center API for Second Brain Mini App
import { db, api, EndpointError } from 'sdk';
import { eq, and, desc } from 'sdk/db';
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
} from '../schema.js';
import {
  assertAuthorizedEndpoint,
  getSetting,
  setSetting,
  getUserSetting,
  setUserSetting,
  getOwnerId,
} from '../lib/config.js';
import { getWeatherDetails, IRAN_CITIES_LIST } from '../lib/weather.js';
import {
  updateOrSetAccount,
  executeFinancialEntry,
  executeTransfer,
  undoOrDeleteFinancial,
  updateFinancialEntry,
  toggleFinancialSettled,
  recordAction,
  updateActionEntry,
  toggleActionCompleted,
  snoozeAction,
  deleteAction,
  findOrCreateEntity,
  linkEntityRelation,
  upsertSmartNote,
  upsertSmartUserFact,
  exportUserBackupJson,
  importUserBackupJson,
  consolidateJevMemory,
  generateDailyBriefing,
} from '../lib/archivist.js';
import { getCurrentContext } from '../lib/persian.js';
import { sendSafeMessage } from '../lib/telegram.js';

export default async function (input = {}, ctx) {
  const auth = await assertAuthorizedEndpoint(ctx, false);
  const { userId, isOwner } = auth;
  const action = input.action || 'overview';

  // 1. Overview: Load all dashboard drawers & admin analytics in one round-trip
  if (action === 'overview') {
    const [
      bankRows,
      finRows,
      actionRows,
      entityRows,
      noteRows,
      profileRows,
      tokenRows,
      convCount,
      aiProvider,
      geminiModel,
      openRouterModel,
      geminiKey,
      openRouterKey,
      ownerId,
      allowedUsersRaw,
      defaultCity,
      briefingHour,
    ] = await Promise.all([
      db.select().from(accounts).where(eq(accounts.userId, userId)).all(),
      db.select().from(financials).where(eq(financials.userId, userId)).orderBy(desc(financials.id)).limit(60).all(),
      db.select().from(actions).where(eq(actions.userId, userId)).orderBy(actions.dueTimestamp).limit(60).all(),
      db.select().from(entities).where(eq(entities.userId, userId)).orderBy(desc(entities.lastInteractedAt)).all(),
      db.select().from(archiveNotes).where(eq(archiveNotes.userId, userId)).orderBy(desc(archiveNotes.id)).limit(60).all(),
      db.select().from(userProfile).where(eq(userProfile.userId, userId)).orderBy(desc(userProfile.id)).limit(40).all(),
      db.select().from(tokenUsage).where(eq(tokenUsage.userId, userId)).all(),
      db.$count(conversations, eq(conversations.userId, userId)),
      getSetting('ai_provider'),
      getSetting('gemini_model'),
      getSetting('openrouter_model'),
      getSetting('gemini_api_key'),
      getSetting('openrouter_api_key'),
      getOwnerId(),
      getSetting('allowed_users'),
      getUserSetting(userId, 'default_city'),
      getSetting('briefing_hour'),
    ]);

    const userCity = defaultCity || 'تهران';
    const liveWeather = await getWeatherDetails(userCity);

    let relRows = [];
    try {
      relRows = await db
        .select()
        .from(relations)
        .where(and(eq(relations.userId, userId), eq(relations.status, 'active')))
        .all();
    } catch {
      // optional
    }

    let totalIncome = 0;
    let totalExpenses = 0;
    let totalDebts = 0;
    let totalReceivables = 0;
    let totalTransfers = 0;

    for (const r of finRows || []) {
      if (r.type === 'income') totalIncome += r.amount;
      if (r.type === 'expense') totalExpenses += r.amount;
      if (r.type === 'transfer') totalTransfers += r.amount;
      if (r.type === 'debt' && r.status === 'pending') totalDebts += r.amount;
      if (r.type === 'receivable' && r.status === 'pending') totalReceivables += r.amount;
    }

    const totalBankBalance = (bankRows || []).reduce((acc, b) => acc + (Number(b.balance) || 0), 0);

    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalTokens = 0;
    for (const t of tokenRows || []) {
      totalPromptTokens += Number(t.promptTokens) || 0;
      totalCompletionTokens += Number(t.completionTokens) || 0;
      totalTokens += Number(t.totalTokens) || 0;
    }

    // Build detailed allowed users list for Admin Panel
    const allowedUserIds = String(allowedUsersRaw || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const allowedUsersDetails = [];
    if (isOwner) {
      for (const uidStr of allowedUserIds) {
        const uidNum = Number(uidStr);
        if (!isNaN(uidNum) && uidNum > 0) {
          const [uFins, uActs, uNotes] = await Promise.all([
            db.$count(financials, eq(financials.userId, uidNum)),
            db.$count(actions, eq(actions.userId, uidNum)),
            db.$count(archiveNotes, eq(archiveNotes.userId, uidNum)),
          ]);
          allowedUsersDetails.push({
            userId: uidStr,
            financialsCount: uFins,
            actionsCount: uActs,
            notesCount: uNotes,
          });
        }
      }
    }

    const activeNotes = (noteRows || []).filter((n) => n.status !== 'superseded');
    const supersededNotesCount = (noteRows || []).filter((n) => n.status === 'superseded').length;
    const activeProfile = (profileRows || []).filter((p) => p.status !== 'superseded');

    return {
      ok: true,
      userId,
      isOwner,
      userFirstName: ctx?.initData?.user?.first_name || 'کاربر',
      userUsername: ctx?.initData?.user?.username || '',
      dateContext: getCurrentContext(),
      summary: {
        totalBankBalance,
        totalIncome,
        totalExpenses,
        totalTransfers,
        netFlow: totalIncome - totalExpenses,
        totalDebts,
        totalReceivables,
        activeActionsCount: (actionRows || []).filter((a) => a.isCompleted === 0).length,
        completedActionsCount: (actionRows || []).filter((a) => a.isCompleted === 1).length,
        entitiesCount: (entityRows || []).length,
        relationsCount: (relRows || []).length,
        activeNotesCount: activeNotes.length,
        supersededNotesCount,
        profileFactsCount: activeProfile.length,
        conversationsCount: convCount,
        totalPromptTokens,
        totalCompletionTokens,
        totalTokens,
        totalRequests: (tokenRows || []).length,
      },
      accounts: bankRows || [],
      financials: finRows || [],
      actions: actionRows || [],
      entities: entityRows || [],
      relations: relRows || [],
      notes: activeNotes,
      profile: activeProfile,
      weather: liveWeather,
      iranCities: IRAN_CITIES_LIST,
      config: {
        aiProvider: aiProvider || 'gemini',
        geminiModel: geminiModel || 'gemini-3-flash-preview',
        openRouterModel: openRouterModel || 'deepseek/deepseek-chat',
        hasGeminiKey: Boolean(geminiKey),
        hasOpenRouterKey: Boolean(openRouterKey),
        maskedGeminiKey: geminiKey ? `${geminiKey.slice(0, 6)}...${geminiKey.slice(-4)}` : '',
        maskedOpenRouterKey: openRouterKey
          ? `${openRouterKey.slice(0, 8)}...${openRouterKey.slice(-4)}`
          : '',
        ownerId: ownerId || String(userId),
        allowedUsers: isOwner ? allowedUsersRaw : '',
        allowedUsersList: allowedUsersDetails,
        defaultCity: defaultCity || 'تهران',
        briefingHour: briefingHour || '8',
      },
    };
  }

  // 1.5 Live City Weather Switcher (Saves per-user default city & returns instant weather + forecast)
  if (action === 'change_weather_city') {
    const city = String(input.city || 'تهران').trim();
    await setUserSetting(userId, 'default_city', city);
    if (isOwner) {
      await setSetting('default_city', city);
    }
    const weather = await getWeatherDetails(city);
    return { ok: true, city: weather.city || city, weather };
  }

  // 2. Account Operations
  if (action === 'upsert_account') {
    if (!input.name) throw new EndpointError('نام بانک الزامی است.', { code: 'INVALID_INPUT' });
    const acc = await updateOrSetAccount(userId, input.name, Number(input.balance || 0), 0);
    return { ok: true, account: acc };
  }

  if (action === 'delete_account') {
    await db
      .delete(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.id, Number(input.id))))
      .run();
    return { ok: true };
  }

  // 3. Financial Operations
  if (action === 'add_financial') {
    if (!input.title || !input.amount) {
      throw new EndpointError('عنوان و مبلغ تراکنش الزامی است.', { code: 'INVALID_INPUT' });
    }
    if (input.type === 'transfer') {
      const res = await executeTransfer(userId, userId, {
        fromAccount: input.accountName,
        toAccount: input.toAccountName,
        amount: Number(input.amount),
        title: input.title,
        notes: input.notes,
      });
      return { ok: true, result: res };
    }
    const res = await executeFinancialEntry(userId, userId, {
      type: input.type || 'expense',
      title: input.title,
      amount: Number(input.amount),
      accountName: input.accountName || null,
      personName: input.personName || null,
      dueDate: input.dueDate || null,
      notes: input.notes || null,
    });
    return { ok: true, result: res };
  }

  if (action === 'settle_financial') {
    const res = await toggleFinancialSettled(userId, Number(input.id));
    return { ok: true, financial: res };
  }

  if (action === 'delete_financial') {
    const res = await undoOrDeleteFinancial(userId, Number(input.id));
    return { ok: true, deleted: res };
  }

  if (action === 'edit_financial') {
    if (!input.id) throw new EndpointError('شناسه تراکنش الزامی است.', { code: 'INVALID_INPUT' });
    const res = await updateFinancialEntry(userId, Number(input.id), {
      title: input.title,
      amount: input.amount !== undefined ? Number(input.amount) : undefined,
      accountName: input.accountName,
      personName: input.personName,
    });
    return { ok: true, result: res };
  }

  // 4. Actions / Reminders Operations
  if (action === 'add_action') {
    if (!input.title)
      throw new EndpointError('عنوان کار یا یادآور الزامی است.', { code: 'INVALID_INPUT' });
    const created = await recordAction(userId, userId, {
      title: input.title,
      type: input.type || 'reminder',
      jalaliDate: input.jalaliDate || null,
      timeStr: input.timeStr || null,
      dueAt: input.dueAt || null,
      recurrence: input.recurrence || null,
      notes: input.notes || null,
    });
    return { ok: true, action: created };
  }

  if (action === 'toggle_action') {
    const updated = await toggleActionCompleted(userId, Number(input.id));
    return { ok: true, action: updated };
  }

  if (action === 'snooze_action') {
    const updated = await snoozeAction(userId, Number(input.id), Number(input.minutes || 60));
    return { ok: true, action: updated };
  }

  if (action === 'delete_action') {
    await deleteAction(userId, Number(input.id));
    return { ok: true };
  }

  if (action === 'edit_action') {
    if (!input.id) throw new EndpointError('شناسه یادآور الزامی است.', { code: 'INVALID_INPUT' });
    const updated = await updateActionEntry(userId, Number(input.id), {
      title: input.title,
      dueAt: input.dueAt,
      jalaliDate: input.jalaliDate,
      timeStr: input.timeStr,
      notes: input.notes,
    });
    return { ok: true, action: updated };
  }

  if (action === 'clear_completed_actions') {
    await db
      .delete(actions)
      .where(and(eq(actions.userId, userId), eq(actions.isCompleted, 1)))
      .run();
    return { ok: true };
  }

  // 5. Knowledge Graph, Notes & Profile Facts Operations
  if (action === 'add_entity') {
    if (!input.name)
      throw new EndpointError('نام شخص یا شرکت الزامی است.', { code: 'INVALID_INPUT' });
    const ent = await findOrCreateEntity(userId, input.name, input.role, input.traits);
    if (input.relationTarget && input.role) {
      await linkEntityRelation(userId, input.name, input.relationTarget, input.role);
    }
    return { ok: true, entity: ent };
  }

  if (action === 'delete_entity') {
    await db
      .delete(entities)
      .where(and(eq(entities.userId, userId), eq(entities.id, Number(input.id))))
      .run();
    return { ok: true };
  }

  if (action === 'edit_entity') {
    if (!input.id) throw new EndpointError('شناسه شخص الزامی است.', { code: 'INVALID_INPUT' });
    const updates = { lastInteractedAt: new Date() };
    if (input.name) updates.name = input.name.trim();
    if (input.role !== undefined) updates.role = input.role ? input.role.trim() : null;
    if (input.traits !== undefined) updates.traits = input.traits ? input.traits.trim() : null;
    await db
      .update(entities)
      .set(updates)
      .where(and(eq(entities.userId, userId), eq(entities.id, Number(input.id))))
      .run();
    return { ok: true };
  }

  if (action === 'delete_relation') {
    await db
      .delete(relations)
      .where(and(eq(relations.userId, userId), eq(relations.id, Number(input.id))))
      .run();
    return { ok: true };
  }

  if (action === 'add_note') {
    if (!input.title && !input.content) {
      throw new EndpointError('متن یادداشت الزامی است.', { code: 'INVALID_INPUT' });
    }
    const note = await upsertSmartNote(userId, {
      title: input.title || input.content.slice(0, 30),
      content: input.content || input.title,
      topicKey: input.topicKey || null,
      category: input.category || 'general',
    });
    return { ok: true, note };
  }

  if (action === 'edit_note') {
    if (!input.id) throw new EndpointError('شناسه یادداشت الزامی است.', { code: 'INVALID_INPUT' });
    const note = await upsertSmartNote(userId, {
      targetId: Number(input.id),
      operation: 'supersede',
      title: input.title,
      content: input.content,
      topicKey: input.topicKey || null,
    });
    return { ok: true, note };
  }

  if (action === 'delete_note') {
    await db
      .delete(archiveNotes)
      .where(and(eq(archiveNotes.userId, userId), eq(archiveNotes.id, Number(input.id))))
      .run();
    return { ok: true };
  }

  if (action === 'add_profile_fact') {
    if (!input.fact) throw new EndpointError('متن ویژگی یا فکت الزامی است.', { code: 'INVALID_INPUT' });
    const created = await upsertSmartUserFact(
      userId,
      input.fact,
      input.category || 'general',
      input.topicKey || null
    );
    return { ok: true, fact: created };
  }

  if (action === 'delete_profile_fact') {
    await db
      .delete(userProfile)
      .where(and(eq(userProfile.userId, userId), eq(userProfile.id, Number(input.id))))
      .run();
    return { ok: true };
  }

  // 6. Admin User Management & System Controls (Owner Only)
  if (action === 'add_allowed_user') {
    if (!isOwner) {
      throw new EndpointError('فقط مالک ربات می‌تواند کاربر جدید اضافه کند.', { code: 'OWNER_ONLY' });
    }
    const targetId = String(input.targetUserId || '').trim();
    if (!targetId || !/^\d+$/.test(targetId)) {
      throw new EndpointError('شناسه کاربری تلگرام باید یک عدد معتبر باشد.', { code: 'INVALID_INPUT' });
    }
    const current = (await getSetting('allowed_users')) || '';
    const list = current
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!list.includes(targetId)) {
      list.push(targetId);
      await setSetting('allowed_users', list.join(','));
    }
    return { ok: true, allowedUsers: list.join(',') };
  }

  if (action === 'remove_allowed_user') {
    if (!isOwner) {
      throw new EndpointError('فقط مالک ربات می‌تواند دسترسی کاربر را لغو کند.', { code: 'OWNER_ONLY' });
    }
    const targetId = String(input.targetUserId || '').trim();
    const current = (await getSetting('allowed_users')) || '';
    const list = current
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== targetId);
    await setSetting('allowed_users', list.join(','));
    return { ok: true, allowedUsers: list.join(',') };
  }

  if (action === 'transfer_ownership') {
    if (!isOwner) {
      throw new EndpointError('فقط مالک فعلی می‌تواند مالکیت را منتقل کند.', { code: 'OWNER_ONLY' });
    }
    const newOwnerId = String(input.newOwnerId || '').trim();
    if (!newOwnerId || !/^\d+$/.test(newOwnerId)) {
      throw new EndpointError('شناسه مالک جدید باید عدد معتبر باشد.', { code: 'INVALID_INPUT' });
    }
    await setSetting('owner_id', newOwnerId);
    return { ok: true, newOwnerId };
  }

  if (action === 'save_settings') {
    if (!isOwner) {
      throw new EndpointError('فقط مالک ربات می‌تواند تنظیمات هسته را تغییر دهد.', {
        code: 'OWNER_ONLY',
      });
    }
    if (input.aiProvider) await setSetting('ai_provider', input.aiProvider);
    if (input.geminiModel) await setSetting('gemini_model', input.geminiModel);
    if (input.openRouterModel) await setSetting('openrouter_model', input.openRouterModel.trim());
    if (input.geminiKey && input.geminiKey.trim()) {
      await setSetting('gemini_api_key', input.geminiKey.trim());
    }
    if (input.openRouterKey && input.openRouterKey.trim()) {
      await setSetting('openrouter_api_key', input.openRouterKey.trim());
    }
    if (input.defaultCity && input.defaultCity.trim()) {
      await setSetting('default_city', input.defaultCity.trim());
    }
    if (input.briefingHour !== undefined && input.briefingHour !== '') {
      await setSetting('briefing_hour', String(input.briefingHour).trim());
    }
    if (input.allowedUsers !== undefined) {
      await setSetting('allowed_users', String(input.allowedUsers).trim());
    }
    return { ok: true };
  }

  // 7. Maintenance, Briefing & Backup Actions
  if (action === 'run_jev_consolidation') {
    await consolidateJevMemory(userId);
    return { ok: true };
  }

  if (action === 'send_briefing_now') {
    const city = (await getSetting('default_city')) || 'تهران';
    const text = await generateDailyBriefing(userId, city);
    await sendSafeMessage(api, {
      chat_id: userId,
      text,
    });
    return { ok: true };
  }

  if (action === 'clear_chat_history') {
    await db.delete(conversations).where(eq(conversations.userId, userId)).run();
    return { ok: true };
  }

  if (action === 'reset_token_stats') {
    await db.delete(tokenUsage).where(eq(tokenUsage.userId, userId)).run();
    return { ok: true };
  }

  if (action === 'export_backup') {
    const backup = await exportUserBackupJson(userId);
    return { ok: true, backup };
  }

  if (action === 'import_backup') {
    if (!input.backupData) {
      throw new EndpointError('داده بکاپ ارسال نشده است.', { code: 'INVALID_INPUT' });
    }
    const res = await importUserBackupJson(userId, input.backupData);
    return res;
  }

  throw new EndpointError(`عملیات ناشناخته: ${action}`, { code: 'UNKNOWN_ACTION' });
}
