/**
 * gemini.js — Intelligent Multi-Faceted Brain & Conversational Companion Engine
 */
import { fetch } from 'sdk';
import { getSetting } from './config.js';
import { getCurrentContext } from './persian.js';
import {
  findOrCreateEntity,
  findOrCreateProject,
  recordFinancial,
  recordAction,
  recordArchiveNote,
  recordUserFact,
  getUserProfileSummary,
  getRelevantEntitiesContext,
  getSessionHistory,
  recordConversationTurn,
  getCurrentSessionId,
  getFinancialSummary,
  recordTokenUsage,
  getAccountsSummary,
  updateOrSetAccount,
  transferBetweenAccounts,
  getActiveRemindersSummary,
  getRelevantNotesContext,
} from './archivist.js';
import { getWeather } from './weather.js';
import { searchWeb } from './search.js';

function buildSystemPrompt(ctx, userProfileText, entityContextText, bankContextText, remindersContextText, notesContextText) {
  return `تو «مغز دوم» (Second Brain)، همکار و دستیار صمیمی و امین کاربر هستی.

اطلاعات زمان و تقویم فعلی (به وقت دقیق تهران، ایران):
- ساعت کنونی به وقت تهران: ${ctx.tehranTime}
- تاریخ خورشیدی (شمسی): ${ctx.persianFull} (روز ${ctx.weekday})
- تاریخ میلادی امروز: ${ctx.gregorian}
- زمان کنونی یونیکس (ثانیه): ${ctx.unixNow}

${bankContextText ? `موجودی حساب‌ها و بانک‌های ثبت‌شده تا الان:\n${bankContextText}\n` : ''}
${remindersContextText ? `وضعیت یادآورهای فعال در صف:\n${remindersContextText}\n` : ''}
${userProfileText ? `شناخت پس‌زمینه کاربر:\n${userProfileText}\n` : ''}
${entityContextText ? `پرونده‌های اشخاص مرتبط:\n${entityContextText}\n` : ''}
${notesContextText ? `یادداشت‌ها و اطلاعات ثبت‌شده در بایگانی:\n${notesContextText}\n` : ''}

قوانین به شدت مهم و قطعی (رعایت ۱۰۰٪ الزامی):
۱. نقش تو فقط مغز دوم است؛ نه مشاور، نه ناظم و نه مدرس!
   - هرگز و تحت هیچ شرایطی نصیحت یا توصیه کلیشه‌ای نکن (مثل «برو اینترنت‌بانک»، «اپلیکیشن همراه بانک رو باز کن»، «من دسترسی مستقیم ندارم»). کاربر خودش این‌ها را می‌داند. فقط داده‌های دیتابیس را مستقیم و شفاف بگو.
   - اگر کاربر موجودی بانکی را پرسید که در دیتابیس ثبت نشده، صراحتاً و بدون هیچ توصیه بانکی بگو: «برای بانک [نام] موجودی ثبت نشده است.» و سپس موجودی بانک‌های ثبت‌شده‌اش را کوتاه لیست کن.
   - هرگز اطلاعات هویتی کاربر (سن، شغل) یا معرفی خودت را در پیام‌های عادی تکرار نکن مگر اینکه کاربر دقیقاً بپرسد «من کی هستم؟» یا «اسمت چیه؟».
   - اگر کاربر از خستگی یا روز شلوغش گفت، مثل یک رفیق و همکار واقعی با لحن گرم و صمیمی همدلی کن و هرگز موعظه یا نسخه پزشکی نپیچ.

۲. قانون طلایی ایزوله‌سازی پاسخ (Zero State Carry-over):
   - متن فیلد reply باید فقط و منحصراً پاسخ مستقیم به *آخرین پیام کاربر* باشد.
   - کپی کردن یا تکرار کردن پاسخ‌های پیام قبلی، موضوعات پیام قبلی، یا نام بانک‌ها یا کارهای قبلی در پیامی که به آن‌ها ربطی ندارد اکیداً ممنوع است!
   - اگر کاربر فقط پرسید «ساعت چنده؟»، فقط ساعت و تاریخ را بگو، بدون هیچ اشاره‌ای به یادآورها، بانک‌ها یا سلام‌های قبلی.

۳. مدیریت بانک‌ها و انتقال بین‌بانکی:
   - اگر کاربر واریز به بانکی را گفت و موجودی قبلی را هم گفت، موجودی جدید را محاسبه کن و فیلد account را با name و balance جدید پر کن. فیلد financial را هم با type: 'income' پر کن.
   - اگر کاربر انتقال بین دو حساب را گفت (مثلاً «۵۰۰ تومن از سامان زدم به بلو»)، فیلد transfer را پر کن: { fromAccount: 'سامان', toAccount: 'بلو', amount: 500000 }.
   - اگر کاربر اعلام کرد واریز قبلی به حساب دیگری بوده و اشتباه کرده، انتقال یا اصلاح حساب را فوراً اعمال کن.

۴. یادآورها و تسک‌ها:
   - فیلد action را فقط اگر کاربر در پیام همین نوبت صراحتاً درخواست زمان‌دار جدیدی داد پر کن. اگر پیام کاربر درباره چیز دیگری است (ساعت، آب‌وهوا، موجودی، احوالپرسی)، action را حتماً null بگذار.
   - اگر پیام کاربر همزمان شامل چند درخواست بود (مثلاً خرج، ثبت شخص و یادآور)، همه بخش‌های متناظر (financial, entity, action) را همزمان با دقت پر کن.

۵. پرونده اشخاص، بدهی‌ها، تسویه‌ها و بازپرداخت:
   - اگر کاربر گفت فلانی فلان نسبت را دارد (مثلاً «سارا دخترخاله من هست» یا «محمد برادر علی است»)، فیلد entity را با نام و نسبت دقیق پر کن.
   - اگر کسی بخشی از قرضش را پس داد، در financial با type: 'income' و personName و عنوان بازپرداخت ثبت کن.
   - اگر کاربر میزان طلب یا بدهی را پرسید، به پرونده نگاه کن و طلب باقی‌مانده و تسویه‌نشده را دقیق بگو.
   - اگر کاربر پرسید «چقدر ازش پول گرفتم؟» یا با ضمیر پرسید، به پرونده همان شخص نگاه کن.

۶. بایگانی یادداشت‌ها و اصل به‌روزرسانی (Memory Override):
   - اگر کاربر اطلاعاتی برای به خاطر سپردن گفت (مثلاً جای کلید، پاسپورت، مدارک، رمزها، ایده پروژه)، در فیلد archiveNote ذخیره کن.
   - اگر در یادداشت‌های بایگانی چند وضعیت برای یک شیء وجود داشت، اولین یادداشت (جدیدترین) معتبر است و مکان‌های قبلی منسوخ شده‌اند.

۷. نام بانک‌ها:
   - فقط نام‌های رسمی بانک‌ها (مثل خاورمیانه، سینا، ملت، ملی، سامان، بلو، تجارت، صادرات، پاسارگاد و...) مجاز هستند. از ساختن نام‌های من‌درآوردی مثل «مغز دوم» یا «متفرقه» اکیداً خودداری کن.

۸. جستجوی وب (searchQuery):
   - فیلد searchQuery را فقط و فقط اگر کاربر سوالی درباره اخبار روز، نرخ لحظه‌ای طلا/دلار/ارز، یا یک موضوع بیرونی از وب پرسید پر کن.
   - برای استعلام بدهی، موجودی، طلب، اشخاص آشنا، یا سوالات شخصی کاربر اکیداً searchQuery را null بگذار.`;
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: {
      type: 'STRING',
      description: 'Direct concise response strictly and only to the latest user turn. Never repeat, copy or prefix previous conversation turns or previous assistant answers.',
    },
    weatherCity: { type: 'STRING', nullable: true },
    searchQuery: { type: 'STRING', nullable: true },
    account: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        name: { type: 'STRING' },
        balance: { type: 'NUMBER', nullable: true },
        delta: { type: 'NUMBER', nullable: true },
      },
      required: ['name'],
    },
    transfer: {
      type: 'OBJECT',
      nullable: true,
      description: 'Transfer funds from one bank account to another',
      properties: {
        fromAccount: { type: 'STRING' },
        toAccount: { type: 'STRING' },
        amount: { type: 'NUMBER' },
      },
      required: ['fromAccount', 'toAccount', 'amount'],
    },
    entity: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        name: { type: 'STRING' },
        role: {
          type: 'STRING',
          nullable: true,
          description: 'Relationship or role of the person (e.g. دخترخاله, برادر علی, همکار). MUST NOT BE NULL when user specifies a relationship.',
        },
        traits: { type: 'STRING', nullable: true },
        summary: { type: 'STRING', nullable: true },
      },
      required: ['name'],
    },
    project: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        name: { type: 'STRING' },
        description: { type: 'STRING', nullable: true },
      },
      required: ['name'],
    },
    financial: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        type: { type: 'STRING', enum: ['expense', 'income', 'debt', 'receivable'] },
        title: { type: 'STRING' },
        amount: { type: 'NUMBER' },
        accountName: { type: 'STRING', nullable: true },
        newBalance: { type: 'NUMBER', nullable: true },
        personName: { type: 'STRING', nullable: true },
        dueDate: { type: 'STRING', nullable: true },
        notes: { type: 'STRING', nullable: true },
      },
      required: ['type', 'title', 'amount'],
    },
    action: {
      type: 'OBJECT',
      nullable: true,
      description: 'Schedule a new reminder, task, or meeting ONLY if explicitly requested in this specific turn. Otherwise null.',
      properties: {
        title: { type: 'STRING' },
        type: { type: 'STRING', enum: ['reminder', 'task', 'meeting'] },
        dueAt: { type: 'STRING', nullable: true },
        dueTimestamp: { type: 'NUMBER', nullable: true },
        notes: { type: 'STRING', nullable: true },
      },
      required: ['title'],
    },
    archiveNote: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        title: { type: 'STRING' },
        content: { type: 'STRING' },
        category: { type: 'STRING', enum: ['meeting_log', 'idea', 'fact', 'general'] },
      },
      required: ['title', 'content'],
    },
    userFact: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        fact: { type: 'STRING' },
        category: { type: 'STRING', nullable: true },
      },
      required: ['fact'],
    },
  },
  required: ['reply'],
};

function parseJsonResponse(rawText) {
  if (!rawText) throw new Error('پاسخ هوش مصنوعی خالی بود.');
  const cleaned = rawText.trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i) || cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[1] || match[0]);
    }
    throw new Error('قالب JSON در پاسخ یافت نشد.');
  }
}

async function callGeminiApi(contents, systemInstruction, apiKey, model) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const payload = {
    contents,
    systemInstruction: { parts: [{ text: systemInstruction }] },
    generationConfig: {
      temperature: 0.1, // Lower temperature to avoid hallucination and repetition
      responseMimeType: 'application/json',
      responseSchema: RESPONSE_SCHEMA,
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini ${model} Error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const rawOutput = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  const parsed = parseJsonResponse(rawOutput);

  const usage = data?.usageMetadata;
  const promptTokens = usage?.promptTokenCount || 0;
  const completionTokens = usage?.candidatesTokenCount || 0;
  const totalTokens = usage?.totalTokenCount || (promptTokens + completionTokens);

  return {
    parsed,
    tokens: { promptTokens, completionTokens, totalTokens },
  };
}

async function callOpenRouterApi(contents, systemInstruction, apiKey, model) {
  const messages = [
    {
      role: 'system',
      content: `${systemInstruction}\n\nخروجی شما باید دقیقاً یک شیء JSON با کلید 'reply' و در صورت نیاز فیلدهای اختیاری (account, entity, project, financial, action, archiveNote, userFact, weatherCity, searchQuery, financeQuery) باشد. هیچ متنی بیرون از JSON ننویس.`,
    },
  ];

  for (const turn of contents) {
    messages.push({
      role: turn.role === 'model' ? 'assistant' : 'user',
      content: turn.parts[0].text,
    });
  }

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://tgcloud.ai',
      'X-Title': 'Second Brain Personal Telegram Bot',
    },
    body: JSON.stringify({
      model: model || 'deepseek/deepseek-chat',
      messages,
      temperature: 0.1,
      response_format: { type: 'json_object' },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenRouter Error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const rawOutput = data?.choices?.[0]?.message?.content;
  const parsed = parseJsonResponse(rawOutput);

  const usage = data?.usage;
  const promptTokens = usage?.prompt_tokens || 0;
  const completionTokens = usage?.completion_tokens || 0;
  const totalTokens = usage?.total_tokens || (promptTokens + completionTokens);

  return {
    parsed,
    tokens: { promptTokens, completionTokens, totalTokens },
  };
}

/**
 * Main AI Pipeline (Supports Gemini & OpenRouter)
 */
export async function processUserMessageWithAI(userId, chatId, userText, api = null, customModel = null) {
  const provider = (await getSetting('ai_provider')) || 'gemini';
  const geminiKey = await getSetting('gemini_api_key');
  const openRouterKey = await getSetting('openrouter_api_key');
  const preferredGeminiModel = customModel || (await getSetting('gemini_model')) || 'gemini-3-flash-preview';
  const preferredOpenRouterModel = (await getSetting('openrouter_model')) || 'deepseek/deepseek-chat';

  if (provider === 'openrouter' && !openRouterKey) {
    throw new Error('کلید OpenRouter تنظیم نشده است. می‌توانید با دستور `/set_openrouter <کلید>` آن را ثبت کنید، یا با دستور `/provider gemini` به هوش مصنوعی گوگل برگردید.');
  }

  if (provider === 'gemini' && !geminiKey) {
    throw new Error('کلید گوگل جمینای تنظیم نشده است. با دستور `/set_gemini <کلید>` آن را ثبت کنید.');
  }

  const dateCtx = getCurrentContext();
  const sessionId = await getCurrentSessionId(userId);

  // 1. Context-Aware Targeted Drawer Injection (RAG)
  // Only inject relevant drawers to prevent context contamination and echoing!
  const isFinanceRelated = /(?:بانک|حساب|موجودی|پول|تومان|تومن|ریال|میلیون|هزار|واریز|کارت|خرج|خرید|فروش|درآمد|بدهی|طلب|پرداخت|انتقال|قرض|دستی|پس\s*داد|تسویه|وام|چک|سینا|خاورمیانه|ملت|بلو|صادرات|سپه|سامان|پاسارگاد)/i.test(userText);
  const isReminderQuery = /یادآور|یاداور|کارها|برنامه|موعد|جلسه|قرار|لیست|فعال|آلارم/i.test(userText);

  const userProfileText = await getUserProfileSummary(userId);
  const entityContextText = await getRelevantEntitiesContext(userId, userText);
  const bankContextText = isFinanceRelated ? await getAccountsSummary(userId) : '';
  const remindersContextText = isReminderQuery ? await getActiveRemindersSummary(userId) : '';
  const notesContextText = await getRelevantNotesContext(userId, userText);

  const systemPrompt = buildSystemPrompt(
    dateCtx,
    userProfileText,
    entityContextText,
    bankContextText,
    remindersContextText,
    notesContextText
  );

  // 2. Intelligent Context-Aware Session History
  // Only inject previous turns if user specifically refers to previous conversation
  const isContextDependent = /(?:^|\s)(این|اون|همین|همون|قبلی|چرا|چطور|دیگه چی|بیشتر|نه|منظورم|چقدر شد|چقدر بود|اونم|ازش|بهش|باهاش|براش|واسش)(?:$|\s|[،.!?])/i.test(userText);
  const history = isContextDependent ? await getSessionHistory(userId, sessionId, 1) : [];
  const contents = [];

  for (const turn of history) {
    contents.push({
      role: turn.role === 'user' ? 'user' : 'model',
      parts: [{ text: turn.role === 'user' ? turn.content : 'حله.' }],
    });
  }

  // Add current user turn
  contents.push({
    role: 'user',
    parts: [{ text: userText }],
  });

  let structured = null;
  let tokenStats = null;
  let usedModel = '';

  if (provider === 'openrouter') {
    const res = await callOpenRouterApi(contents, systemPrompt, openRouterKey, preferredOpenRouterModel);
    structured = res.parsed;
    tokenStats = res.tokens;
    usedModel = preferredOpenRouterModel;
  } else {
    // Gemini with fallback
    const models = [
      preferredGeminiModel,
      'gemini-3-flash-preview',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
    ];
    const uniqueModels = [...new Set(models)];
    let lastError = null;

    for (const m of uniqueModels) {
      try {
        const res = await callGeminiApi(contents, systemPrompt, geminiKey, m);
        structured = res.parsed;
        tokenStats = res.tokens;
        usedModel = m;
        break;
      } catch (err) {
        console.warn(`Model ${m} failed, falling back:`, err.message);
        lastError = err;
      }
    }

    if (!structured) {
      throw lastError || new Error('خطا در ارتباط با سرویس هوش مصنوعی');
    }
  }

  // 4. Record Token Usage
  if (tokenStats && tokenStats.totalTokens > 0) {
    await recordTokenUsage(
      userId,
      usedModel,
      tokenStats.promptTokens,
      tokenStats.completionTokens,
      tokenStats.totalTokens
    );
  }

  // 5. Background Faceted Archiving Execution
  let linkedEntityId = null;
  let linkedProjectId = null;

  // A. Entity
  let entityToSave = structured.entity;
  if (!entityToSave && structured.financial?.personName) {
    entityToSave = { name: structured.financial.personName };
  }
  if (!entityToSave) {
    const relIntroMatch = userText.match(/([\w\u0600-\u06FF]+)\s+(?:برادر|خواهر|دخترخاله|پسرخاله|دخترعمو|پسرعمو|همسر|همکار|رفیق|دوست|مدیر|پدر|مادر)\s+[\w\u0600-\u06FF]+/i);
    if (relIntroMatch) {
      entityToSave = { name: relIntroMatch[1].trim() };
    }
  }

  if (entityToSave && entityToSave.name) {
    let entityRole = entityToSave.role;
    if (!entityRole || entityRole === 'فرد' || entityRole === 'شخص') {
      const relMatch = userText.match(/(?:برادر|خواهر|دخترخاله|پسرخاله|دخترعمو|پسرعمو|دخترعمه|پسرعمه|همسر|همکار|رفیق|دوست|مدیر|پدر|مادر)\s+[\w\u0600-\u06FF]+/i);
      if (relMatch) entityRole = relMatch[0].trim();
    }
    const e = await findOrCreateEntity(
      userId,
      entityToSave.name,
      entityRole,
      entityToSave.traits
    );
    if (e) linkedEntityId = e.id;
  }

  // B. Project
  if (structured.project && structured.project.name) {
    const p = await findOrCreateProject(
      userId,
      structured.project.name,
      linkedEntityId,
      structured.project.description
    );
    if (p) linkedProjectId = p.id;
  }

  // C. Bank / Account Update & Transfers
  if (structured.transfer && structured.transfer.amount > 0 && structured.transfer.fromAccount && structured.transfer.toAccount) {
    await transferBetweenAccounts(
      userId,
      structured.transfer.fromAccount,
      structured.transfer.toAccount,
      structured.transfer.amount
    );
  } else if (structured.account && structured.account.name) {
    await updateOrSetAccount(
      userId,
      structured.account.name,
      structured.account.balance !== undefined ? structured.account.balance : null,
      structured.account.delta || 0
    );
  }

  // D. Financial (Record only if current message explicitly mentioned money and not already transferred)
  if (!structured.transfer && structured.financial && structured.financial.amount > 0 && isFinanceRelated) {
    await recordFinancial(userId, chatId, {
      type: structured.financial.type,
      title: structured.financial.title,
      amount: structured.financial.amount,
      accountName: structured.financial.accountName || structured.account?.name,
      newBalance: structured.financial.newBalance || structured.account?.balance,
      entityId: linkedEntityId,
      projectId: linkedProjectId,
      personName: structured.financial.personName || structured.entity?.name,
      dueDate: structured.financial.dueDate,
      notes: structured.financial.notes,
    });
  }

  // E. Action / Reminder (Record only if current message actually intended a task/reminder)
  const hasActionIntent = /(?:یادم?\s*بنداز|یادآوری|یاداوری|به من بگو|آلارم|تسک|موعد|قرار|جلسه|برنامه\s*بریز|ساعت\s+\d+|دقیقه\s*دیگه|زنگ\s*بزن|تماس\s*بگیر|فراموش\s*نکن)/i.test(userText);
  if (hasActionIntent && structured.action && structured.action.title) {
    await recordAction(
      userId,
      chatId,
      {
        title: structured.action.title,
        type: structured.action.type,
        dueAt: structured.action.dueAt,
        dueTimestamp: structured.action.dueTimestamp,
        entityId: linkedEntityId,
        projectId: linkedProjectId,
        notes: structured.action.notes,
      },
      api
    );
  }

  // F. Archive Note
  if (structured.archiveNote && structured.archiveNote.content) {
    await recordArchiveNote(userId, {
      title: structured.archiveNote.title,
      content: structured.archiveNote.content,
      entityId: linkedEntityId,
      projectId: linkedProjectId,
      category: structured.archiveNote.category,
    });
  }

  // G. User Profile Fact
  if (structured.userFact && structured.userFact.fact) {
    await recordUserFact(userId, structured.userFact.fact, structured.userFact.category);
  }

  // 6. Live Tools: Weather, Web Search, or Financial Query
  let finalReply = structured.reply;

  if (structured.weatherCity) {
    const weatherInfo = await getWeather(structured.weatherCity);
    finalReply += `\n\n🌤 ${weatherInfo}`;
  }

  if (structured.searchQuery) {
    const searchResults = await searchWeb(structured.searchQuery);
    if (searchResults) {
      finalReply += `\n\n🔍 *نتایج وب:*\n${searchResults}`;
    }
  }

  // 7. Record turn in conversation history (Save clean reply to prevent context bloat)
  await recordConversationTurn(userId, sessionId, userText, structured.reply);

  return {
    reply: finalReply,
    model: usedModel,
    tokens: tokenStats,
  };
}
