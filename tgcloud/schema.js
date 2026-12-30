import { table, integer, text, real, index, uniqueIndex, sql } from 'sdk/db';

/**
 * 0. Processed Updates: Prevents duplicate webhook execution (Idempotency)
 */
export const processedUpdates = table(
  'processed_updates',
  {
    updateId: integer('update_id').primaryKey(),
    userId: integer('user_id'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  }
);

/**
 * 0.1 User Settings: Per-user preferences (city, morning briefing, model preferences)
 */
export const userSettings = table(
  'user_settings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    key: text('key').notNull(),
    value: text('value').notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userKeyUq: uniqueIndex('uidx_user_settings_key').on(t.userId, t.key),
  })
);

/**
 * 1. Entities: People, Companies, Organizations (شناسنامه اشخاص و شرکت‌ها)
 */
export const entities = table(
  'entities',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    name: text('name').notNull(),
    aliases: text('aliases'), // "رضایی, اقای رضایی"
    type: text('type').default('person'), // person, company, org, place
    role: text('role'), // مدیر, همکار, دوست, کارفرما, دخترخاله
    traits: text('traits'), // خصوصیات و نکات رفتاری
    summary: text('summary'), // خلاصه سوابق
    lastInteractedAt: integer('last_interacted_at', { mode: 'timestamp' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userEntityIdx: index('idx_entities_user').on(t.userId),
    userNameIdx: index('idx_entities_name').on(t.userId, t.name),
  })
);

/**
 * 1.1 Relations: Knowledge Graph edges between Entities / Projects (گراف روابط اشخاص و پروژه‌ها)
 */
export const relations = table(
  'relations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    sourceEntityId: integer('source_entity_id').notNull(),
    targetEntityId: integer('target_entity_id'),
    sourceName: text('source_name').notNull(),
    targetName: text('target_name').notNull(),
    relation: text('relation').notNull(), // برادر, همکار در, مدیرعامل, شریک
    status: text('status').default('active'), // active, superseded
    notes: text('notes'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userRelSrcIdx: index('idx_relations_src').on(t.userId, t.sourceEntityId, t.status),
    userRelTgtIdx: index('idx_relations_tgt').on(t.userId, t.targetEntityId, t.status),
  })
);

/**
 * 2. Projects: Active and archived initiatives (پروژه‌ها و اهداف جاری)
 */
export const projects = table(
  'projects',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    name: text('name').notNull(),
    entityId: integer('entity_id'), // لینک به کارفرما یا شخص مرتبط
    description: text('description'),
    status: text('status').default('active'), // active, on_hold, completed
    dueDate: text('due_date'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userProjectIdx: index('idx_projects_user').on(t.userId),
  })
);

/**
 * 3. Accounts & Banks: Wallet, Bank balances, Cards (حساب‌های بانکی و موجودی‌ها)
 */
export const accounts = table(
  'accounts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    name: text('name').notNull(), // خاورمیانه, سینا, بلو, ملت
    balance: real('balance').default(0),
    currency: text('currency').default('تومان'),
    accountNumber: text('account_number'),
    notes: text('notes'),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userAccountIdx: index('idx_accounts_user_name').on(t.userId, t.name),
  })
);

/**
 * 4. Financials: Expenses, Incomes, Transfers, Debts, Receivables (حساب و کتاب مالی)
 */
export const financials = table(
  'financials',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    chatId: integer('chat_id').notNull(),
    type: text('type').notNull(), // expense, income, transfer, debt (بدهی من), receivable (طلب من)
    title: text('title').notNull(),
    amount: real('amount').notNull(),
    originalAmount: real('original_amount'), // حفظ مبلغ اولیه بدهی/طلب پیش از بازپرداخت‌های جزئی
    accountName: text('account_name'), // بانک مبدا یا حساب تراکنش
    toAccountName: text('to_account_name'), // بانک مقصد در انتقال بین‌بانکی
    entityId: integer('entity_id'),
    projectId: integer('project_id'),
    personName: text('person_name'),
    status: text('status').default('pending'), // pending (برای بدهی/طلب باز), completed (تسویه‌شده یا خرج/درآمد قطعی)
    dueDate: text('due_date'),
    photoFileId: text('photo_file_id'), // تصویر رسید یا فاکتور پیوست‌شده
    notes: text('notes'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userFinIdx: index('idx_financials_user').on(t.userId, t.type),
    userStatusIdx: index('idx_financials_status').on(t.userId, t.status),
  })
);

/**
 * 5. Actions: Reminders, Tasks, Meetings with Exact Due Date & Recurrence (کارها و یادآوری‌ها)
 */
export const actions = table(
  'actions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    chatId: integer('chat_id').notNull(),
    title: text('title').notNull(),
    type: text('type').default('reminder'), // reminder, task, meeting
    dueAt: text('due_at'), // readable: "۱۴۰۵/۰۸/۲۰ ساعت ۱۰:۰۰"
    dueTimestamp: integer('due_timestamp'), // unix seconds for cron lookups
    recurrence: text('recurrence'), // null, 'daily', 'weekly', 'monthly'
    entityId: integer('entity_id'),
    projectId: integer('project_id'),
    isNotified: integer('is_notified').default(0), // 0: unnotified, 1: notified
    isCompleted: integer('is_completed').default(0), // 0: active, 1: done
    notes: text('notes'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userActionIdx: index('idx_actions_user').on(t.userId),
    cronIdx: index('idx_actions_cron').on(t.isNotified, t.dueTimestamp),
  })
);

/**
 * 6. Archive Notes: Self-Organizing Knowledge, Meeting Minutes, Ideas, Locations (بایگانی هوشمند یادداشت‌ها)
 */
export const archiveNotes = table(
  'archive_notes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    topicKey: text('topic_key'), // کلید یکتای موضوعی برای جایگزینی خودکار (مثلاً: محل_پاسپورت)
    keywords: text('keywords'), // کلمات کلیدی و تگ‌ها برای جستجوی سریع
    title: text('title').notNull(),
    content: text('content').notNull(),
    entityId: integer('entity_id'),
    projectId: integer('project_id'),
    category: text('category').default('general'), // meeting_log, idea, fact, location, credential, general
    status: text('status').default('active'), // active, superseded
    supersededBy: integer('superseded_by'), // ارجاع به یادداشت جدیدتر
    photoFileId: text('photo_file_id'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userNotesIdx: index('idx_archive_notes_user').on(t.userId, t.category),
    userNotesTopicIdx: index('idx_archive_notes_topic').on(t.userId, t.topicKey, t.status),
  })
);

/**
 * 7. Conversations: Short-term memory & session management (جلسات چت جاری)
 */
export const conversations = table(
  'conversations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    sessionId: integer('session_id').default(1),
    role: text('role').notNull(), // user, model
    content: text('content').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userSessionIdx: index('idx_conversations_user_session').on(t.userId, t.sessionId),
  })
);

/**
 * 8. User Profile: Long-term traits and facts about the user themselves (شناخت پویا از کاربر)
 */
export const userProfile = table(
  'user_profile',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    topicKey: text('topic_key'), // مثلاً: شغل, قهوه_مورد_علاقه, شهر_محل_سکونت
    fact: text('fact').notNull(), // "علاقه به قهوه تلخ", "شغل: برنامه نویس"
    category: text('category').default('general'), // preference, habit, work, personal
    status: text('status').default('active'), // active, superseded
    supersededBy: integer('superseded_by'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userProfileIdx: index('idx_user_profile_user').on(t.userId),
    userProfileTopicIdx: index('idx_user_profile_topic').on(t.userId, t.topicKey, t.status),
  })
);

/**
 * Legacy Items Table: kept in schema for backward migration safety
 */
export const items = table(
  'items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    chatId: integer('chat_id').notNull(),
    category: text('category').notNull(),
    title: text('title').notNull(),
    amount: real('amount').default(0),
    person: text('person'),
    dueDate: text('due_date'),
    details: text('details'),
    rawText: text('raw_text'),
    photoFileId: text('photo_file_id'),
    status: text('status').default('active'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userCatIdx: index('idx_items_user_cat').on(t.userId, t.category),
    userStatusIdx: index('idx_items_user_status').on(t.userId, t.status),
  })
);

/**
 * Settings Table: stores global bot runtime configs (API keys, owner_id, allowed_users)
 */
export const settings = table('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
});

/**
 * Token Usage Table: stores usage and cost metrics
 */
export const tokenUsage = table(
  'token_usage',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull(),
    model: text('model').notNull(),
    promptTokens: integer('prompt_tokens').notNull(),
    completionTokens: integer('completion_tokens').notNull(),
    totalTokens: integer('total_tokens').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
  },
  (t) => ({
    userTokenIdx: index('idx_token_usage_user').on(t.userId),
  })
);
