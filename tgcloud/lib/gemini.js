/**
 * gemini.js — Single-Pass Multimodal AI Engine with O(1) Context Router & Multi-Action CRUD
 */
import { fetch, db } from 'sdk';
import { eq, desc } from 'sdk/db';
import { financials } from '../schema.js';
import { getSetting } from './config.js';
import { getCurrentContext, normalizePersianText, parseIranianBankSms, formatAmount } from './persian.js';
import {
  findOrCreateEntity,
  linkEntityRelation,
  findOrCreateProject,
  executeFinancialEntry,
  executeTransfer,
  undoOrDeleteFinancial,
  updateFinancialEntry,
  updateOrSetAccount,
  recordAction,
  updateActionEntry,
  toggleActionCompleted,
  deleteAction,
  upsertSmartNote,
  upsertSmartUserFact,
  getSessionHistory,
  recordConversationTurn,
  getCurrentSessionId,
  recordTokenUsage,
} from './archivist.js';
import { buildSmartContext, executeDeepDbQuery } from './context_router.js';
import { getWeather } from './weather.js';
import { searchWeb } from './search.js';

function buildSystemPrompt(
  ctx,
  userProfileText,
  entityContextText,
  bankContextText,
  remindersContextText,
  notesContextText
) {
  return `تو «مغز دوم» (Second Brain)، همکار، منشی هوشمند و دستیار صمیمی و امین کاربر هستی.

اطلاعات زمان و تقویم فعلی (به وقت دقیق تهران، ایران):
- ساعت کنونی به وقت تهران: ${ctx.tehranTime}
- تاریخ خورشیدی (شمسی): ${ctx.persianFull} (${ctx.jalaliSlash} - روز ${ctx.weekday})
- تاریخ میلادی امروز: ${ctx.gregorian}
- زمان کنونی یونیکس (ثانیه): ${ctx.unixNow}

${bankContextText ? `وضعیت حساب‌ها، بانک‌ها و آخرین تراکنش‌ها:\n${bankContextText}\n` : ''}
${remindersContextText ? `یادآورها و کارهای فعال در صف:\n${remindersContextText}\n` : ''}
${userProfileText ? `شناخت پس‌زمینه کاربر:\n${userProfileText}\n` : ''}
${entityContextText ? `پرونده اشخاص و روابط مرتبط:\n${entityContextText}\n` : ''}
${notesContextText ? `یادداشت‌ها و مکان اشیاء در بایگانی فعال:\n${notesContextText}\n` : ''}

قوانین طلایی و قطعی (رعایت ۱۰۰٪ الزامی):
۱. نقش تو فقط مغز دوم و منشی دقیق است؛ نه مشاور، نه ناظم و نه معلم اخلاق!
   - هرگز نصیحت یا توصیه کلیشه‌ای نکن (مثل «برو اینترنت‌بانک»، «اپلیکیشن همراه بانک رو باز کن»، «من دسترسی مستقیم ندارم»، «به پزشک مراجعه کن»، «آب بنوش»). فقط داده‌های دیتابیس را مستقیم، گرم و شفاف بگو.
   - اگر کاربر موجودی بانکی را پرسید که در دیتابیس ثبت نشده، صراحتاً و بدون هیچ توصیه بانکی بگو: «برای بانک [نام] موجودی ثبت نشده است.» و سپس موجودی بانک‌های ثبت‌شده‌اش را کوتاه لیست کن.
   - اگر کاربر از خستگی یا روز شلوغش گفت، مثل یک رفیق و همکار واقعی با لحن گرم و صمیمی همدلی کن و هرگز نسخه پزشکی نپیچ.

۲. قانون ایزوله‌سازی پاسخ (Zero State Carry-over):
   - متن فیلد reply باید فقط و منحصراً پاسخ مستقیم به *آخرین پیام (یا ویس/عکس) کاربر* باشد.
   - هرگز پاسخ‌ها یا موضوعات پیام‌های قبلی (مثل یادآور قبلی یا بانک قبلی) را در پیامی که به آن‌ها ربطی ندارد تکرار نکن.
   - اگر کاربر فقط پرسید «ساعت چنده؟»، فقط ساعت و تاریخ را بگو و هیچ یادآور یا تراکنشی ثبت نکن.

۳. استخراج چندگانه و عملیات CRUD کامل (ثبت، ویرایش، حذف، اصلاح اشتباه):
   - اگر پیام یا ویس کاربر شامل چند درخواست همزمان بود (مثلاً ۲ خرج، ۱ معرفی شخص و ۲ یادآور)، همه آن‌ها را در آرایه‌های متناظر (financials, entities, relations, actions, notes) به طور کامل پر کن.
   - اگر کاربر اعلام کرد در پیام قبلی اشتباه کرده (مثلاً «نه اشتباه شد به بلو نزدم، به صادرات زدم» یا «مبلغش ۵۰۰ نبود ۴۰۰ بود»)، به لیست آخرین تراکنش‌ها نگاه کن و با operation: 'update' و targetId همان تراکنش، حساب یا مبلغ آن را اصلاح کن (یا تراکنش اشتباه را delete کن).
   - اگر کاربر گفت یادآوری یا کاری انجام شد یا کنسل شد، در actions با operation: 'complete' یا 'delete' و targetId آن را اعمال کن.

۴. مدیریت بانک‌ها، بدهی/طلب و تسویه:
   - اگر کاربر واریز به بانکی را گفت و موجودی قبلی را هم گفت، موجودی کل جدید را در newBalance محاسبه کن (مثلاً ۲.۵ میلیون واریز + ۱ میلیون قبلی = ۳۵۰۰۰۰۰).
   - برای انتقال بین دو حساب خود کاربر، از transfers استفاده کن: [{ fromAccount, toAccount, amount }].
   - وقتی کاربر به کسی قرض می‌دهد: type: 'receivable' (طلب). وقتی از کسی قرض می‌گیرد: type: 'debt' (بدهی).
   - وقتی کسی تمام یا بخشی از بدهی‌اش را به کاربر پس می‌دهد: type: 'income' با personName و عنوان «بازپرداخت بدهی».

۵. گراف اشخاص و حافظه خودسازمان‌دهنده (Memory Override):
   - اگر کاربر نسبت یا نقش کسی را گفت (مثلاً «سارا دخترخاله من هست» یا «محمد برادر علی است»)، هم در entities با role دقیق ('دخترخاله' یا 'برادر علی') ثبت کن و هم در relations یال ارتباطی را پر کن.
   - برای مکان اشیاء، مدارک، پاسپورت، سوییچ، رمزها و ایده‌ها، در notes یک topicKey استاندارد بگذار (مثل 'وضعیت_پاسپورت' یا 'وضعیت_سوییچ') تا اگر مکان شیء عوض شد، خودکار جایگزین مکان قبلی شود. هنگام پاسخ دادن، فقط آخرین مکان معتبر در یادداشت‌های فعال را بگو.`;
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: {
      type: 'STRING',
      description:
        'Direct, warm, concise Persian response strictly to the latest user turn. Never echo previous turns.',
    },
    weatherCity: { type: 'STRING', nullable: true },
    searchQuery: { type: 'STRING', nullable: true },
    dbQuery: {
      type: 'OBJECT',
      nullable: true,
      description: 'Optional deep SQLite search when user asks for historical totals or full archive search',
      properties: {
        domain: { type: 'STRING', enum: ['financials', 'notes', 'actions', 'entities'] },
        keyword: { type: 'STRING', nullable: true },
        personName: { type: 'STRING', nullable: true },
        type: { type: 'STRING', nullable: true },
      },
      required: ['domain'],
    },
    entities: {
      type: 'ARRAY',
      nullable: true,
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          role: {
            type: 'STRING',
            nullable: true,
            description: 'Exact relationship or role (e.g. دخترخاله, برادر علی, همکار)',
          },
          traits: { type: 'STRING', nullable: true },
        },
        required: ['name'],
      },
    },
    relations: {
      type: 'ARRAY',
      nullable: true,
      items: {
        type: 'OBJECT',
        properties: {
          sourceName: { type: 'STRING' },
          targetName: { type: 'STRING' },
          relation: { type: 'STRING' },
        },
        required: ['sourceName', 'targetName', 'relation'],
      },
    },
    projects: {
      type: 'ARRAY',
      nullable: true,
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          description: { type: 'STRING', nullable: true },
        },
        required: ['name'],
      },
    },
    accountUpdates: {
      type: 'ARRAY',
      nullable: true,
      description: 'Direct bank balance overrides when user states exact total balance without a transaction',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          balance: { type: 'NUMBER' },
        },
        required: ['name', 'balance'],
      },
    },
    transfers: {
      type: 'ARRAY',
      nullable: true,
      items: {
        type: 'OBJECT',
        properties: {
          fromAccount: { type: 'STRING' },
          toAccount: { type: 'STRING' },
          amount: { type: 'NUMBER' },
          notes: { type: 'STRING', nullable: true },
        },
        required: ['fromAccount', 'toAccount', 'amount'],
      },
    },
    financials: {
      type: 'ARRAY',
      nullable: true,
      items: {
        type: 'OBJECT',
        properties: {
          operation: {
            type: 'STRING',
            enum: ['create', 'update', 'delete'],
            nullable: true,
          },
          targetId: {
            type: 'NUMBER',
            nullable: true,
            description: 'ID of existing transaction when operation is update or delete',
          },
          type: {
            type: 'STRING',
            enum: ['expense', 'income', 'debt', 'receivable', 'transfer'],
          },
          title: { type: 'STRING' },
          amount: { type: 'NUMBER' },
          accountName: { type: 'STRING', nullable: true },
          toAccountName: { type: 'STRING', nullable: true },
          newBalance: {
            type: 'NUMBER',
            nullable: true,
            description: 'Only set if user explicitly stated previous balance so total new balance is known',
          },
          personName: { type: 'STRING', nullable: true },
          dueDate: { type: 'STRING', nullable: true },
          notes: { type: 'STRING', nullable: true },
        },
        required: ['type', 'title', 'amount'],
      },
    },
    actions: {
      type: 'ARRAY',
      nullable: true,
      description:
        'Reminders, tasks, or meetings ONLY if explicitly requested or updated in this turn',
      items: {
        type: 'OBJECT',
        properties: {
          operation: {
            type: 'STRING',
            enum: ['create', 'update', 'complete', 'delete'],
            nullable: true,
          },
          targetId: { type: 'NUMBER', nullable: true },
          title: { type: 'STRING' },
          type: { type: 'STRING', enum: ['reminder', 'task', 'meeting'], nullable: true },
          relativeMinutes: {
            type: 'NUMBER',
            nullable: true,
            description: 'Minutes from now if user gave a relative offset (e.g. 3 for "۳ دقیقه دیگه")',
          },
          jalaliDate: {
            type: 'STRING',
            nullable: true,
            description: 'Jalali date if specified (e.g. "1405/08/20" or "20 آبان")',
          },
          timeStr: {
            type: 'STRING',
            nullable: true,
            description: '24-hour time if specified (e.g. "20:00" for 8 PM)',
          },
          dueAt: { type: 'STRING', nullable: true },
          dueTimestamp: { type: 'NUMBER', nullable: true },
          recurrence: {
            type: 'STRING',
            enum: ['daily', 'weekly', 'monthly'],
            nullable: true,
          },
          notes: { type: 'STRING', nullable: true },
        },
        required: ['title'],
      },
    },
    notes: {
      type: 'ARRAY',
      nullable: true,
      items: {
        type: 'OBJECT',
        properties: {
          operation: {
            type: 'STRING',
            enum: ['create', 'supersede', 'delete'],
            nullable: true,
          },
          targetId: { type: 'NUMBER', nullable: true },
          topicKey: {
            type: 'STRING',
            nullable: true,
            description: 'Canonical topic key for stateful items (e.g. وضعیت_پاسپورت, وضعیت_سوییچ)',
          },
          keywords: { type: 'STRING', nullable: true },
          title: { type: 'STRING' },
          content: { type: 'STRING' },
          category: {
            type: 'STRING',
            enum: ['meeting_log', 'idea', 'fact', 'location', 'credential', 'general'],
            nullable: true,
          },
        },
        required: ['title', 'content'],
      },
    },
    userFacts: {
      type: 'ARRAY',
      nullable: true,
      items: {
        type: 'OBJECT',
        properties: {
          topicKey: { type: 'STRING', nullable: true },
          fact: { type: 'STRING' },
          category: { type: 'STRING', nullable: true },
        },
        required: ['fact'],
      },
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
    const match =
      cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i) || cleaned.match(/\{[\s\S]*\}/);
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
      temperature: 0.1,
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
  const totalTokens = usage?.totalTokenCount || promptTokens + completionTokens;

  return {
    parsed,
    tokens: { promptTokens, completionTokens, totalTokens },
  };
}

async function callOpenRouterApi(contents, systemInstruction, apiKey, model) {
  const messages = [
    {
      role: 'system',
      content: `${systemInstruction}\n\nخروجی شما باید فقط یک شیء JSON معتبر دارای کلید 'reply' و آرایه‌های اختیاری (entities, relations, projects, accountUpdates, transfers, financials, actions, notes, userFacts, dbQuery, weatherCity, searchQuery) باشد. هیچ متنی خارج از JSON ننویس.`,
    },
  ];

  for (const turn of contents) {
    const parts = turn.parts || [];
    const textPart = parts.find((p) => p.text);
    const mediaPart = parts.find((p) => p.inlineData && p.inlineData.mimeType?.startsWith('image/'));

    if (mediaPart && turn.role !== 'model') {
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: textPart ? textPart.text : 'این تصویر را تحلیل و ثبت کن.' },
          {
            type: 'image_url',
            image_url: {
              url: `data:${mediaPart.inlineData.mimeType};base64,${mediaPart.inlineData.data}`,
            },
          },
        ],
      });
    } else if (textPart) {
      messages.push({
        role: turn.role === 'model' ? 'assistant' : 'user',
        content: textPart.text,
      });
    }
  }

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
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
  const totalTokens = usage?.total_tokens || promptTokens + completionTokens;

  return {
    parsed,
    tokens: { promptTokens, completionTokens, totalTokens },
  };
}

/**
 * Normalizes AI output so both Array fields (`financials[]`) and legacy single-object fields (`financial`)
 * work seamlessly across Gemini and OpenRouter models.
 */
export function normalizeStructuredOutput(raw = {}) {
  const toArr = (arrField, singleField) => {
    const list = [];
    if (Array.isArray(arrField)) list.push(...arrField.filter(Boolean));
    if (singleField && typeof singleField === 'object' && !Array.isArray(singleField)) {
      list.push(singleField);
    }
    return list;
  };

  return {
    reply: raw.reply || 'حله، انجام شد.',
    weatherCity: raw.weatherCity || null,
    searchQuery: raw.searchQuery || null,
    dbQuery: raw.dbQuery || null,
    entities: toArr(raw.entities, raw.entity),
    relations: toArr(raw.relations, raw.relation),
    projects: toArr(raw.projects, raw.project),
    accountUpdates: toArr(raw.accountUpdates, raw.account),
    transfers: toArr(raw.transfers, raw.transfer),
    financials: toArr(raw.financials, raw.financial),
    actions: toArr(raw.actions, raw.action),
    notes: toArr(raw.notes, raw.archiveNote),
    userFacts: toArr(raw.userFacts, raw.userFact),
  };
}

/**
 * Main AI Pipeline (Single-Pass with O(1) Pre-Router, Multimodal Voice/Photo & Multi-Action CRUD)
 */
export async function processUserMessageWithAI(
  userId,
  chatId,
  userText,
  api = null,
  customModel = null,
  mediaAttachment = null
) {
  const provider = (await getSetting('ai_provider')) || 'gemini';
  const geminiKey = await getSetting('gemini_api_key');
  const openRouterKey = await getSetting('openrouter_api_key');
  const preferredGeminiModel =
    customModel || (await getSetting('gemini_model')) || 'gemini-3-flash-preview';
  const preferredOpenRouterModel =
    (await getSetting('openrouter_model')) || 'deepseek/deepseek-chat';

  if (provider === 'openrouter' && !openRouterKey) {
    throw new Error(
      'کلید OpenRouter تنظیم نشده است. با دستور `/set_openrouter <کلید>` آن را ثبت کنید، یا با `/provider gemini` به جمینای برگردید.'
    );
  }

  if (provider === 'gemini' && !geminiKey) {
    throw new Error(
      'کلید گوگل جمینای تنظیم نشده است. با دستور `/set_gemini <کلید>` آن را ثبت کنید.'
    );
  }

  const effectiveUserText =
    userText && userText.trim()
      ? userText.trim()
      : mediaAttachment?.mimeType?.startsWith('audio/')
      ? 'لطفاً به این پیام صوتی کاربر با دقت گوش بده، تمام خواسته‌ها، هزینه‌ها، یادآورها یا یادداشت‌های داخل آن را استخراج و ثبت کن و پاسخ صمیمی بده.'
      : mediaAttachment?.mimeType?.startsWith('image/')
      ? 'لطفاً این تصویر رسید، فاکتور یا یادداشت را با دقت بخوان، مبلغ، بانک، شخص و موضوع را استخراج و در بخش مالی یا یادداشت ثبت کن و جزییات ثبت‌شده را بگو.'
      : '';

  const dateCtx = getCurrentContext();
  const sessionId = await getCurrentSessionId(userId);

  // 1. Sub-5ms O(1) Token-Budgeted Smart Context Router
  const smartCtx = await buildSmartContext(userId, effectiveUserText);

  const systemPrompt = buildSystemPrompt(
    dateCtx,
    smartCtx.userProfileText,
    smartCtx.entityContextText,
    smartCtx.bankContextText,
    smartCtx.remindersContextText,
    smartCtx.notesContextText
  );

  // 2. Session History: Load recent conversation turns when context-dependent or correction
  const normInput = normalizePersianText(effectiveUserText);
  const isContextDependent =
    /(?:^|\s)(این|اون|همین|همون|قبلی|چرا|چطور|دیگه چی|بیشتر|نه|اشتباه|اصلاح|منظورم|چقدر شد|چقدر بود|اونم|ازش|بهش|باهاش|براش|واسش|پاکش|حذفش|کنسلش)(?:$|\s|[،.!?])/i.test(
      normInput
    );
  const history = isContextDependent ? await getSessionHistory(userId, sessionId, 4) : [];
  const contents = [];

  for (const turn of history) {
    contents.push({
      role: turn.role === 'user' ? 'user' : 'model',
      parts: [{ text: turn.content }],
    });
  }

  // Build current user turn (Text + optional Bank SMS Pre-Parser + Multimodal Audio/Image inlineData)
  const parsedSms = parseIranianBankSms(effectiveUserText);
  let promptUserText = effectiveUserText;
  if (parsedSms) {
    promptUserText += `\n\n[تحلیل قطعی پیامک بانکی ایران (تبدیل خودکار ریال به تومان): بانک=${parsedSms.bankName || 'نامشخص'} | نوع=${parsedSms.type === 'income' ? 'واریز/درآمد' : 'برداشت/خرج'} | مبلغ_تومان=${parsedSms.amountTomans || 0} | مانده_جدید_تومان=${parsedSms.balanceTomans ?? 'نامشخص'}]`;
  }

  const currentParts = [{ text: promptUserText }];
  if (mediaAttachment && mediaAttachment.base64Data && mediaAttachment.mimeType) {
    currentParts.push({
      inlineData: {
        mimeType: mediaAttachment.mimeType,
        data: mediaAttachment.base64Data,
      },
    });
  }

  contents.push({
    role: 'user',
    parts: currentParts,
  });

  let rawStructured = null;
  let tokenStats = null;
  let usedModel = '';

  // Note: If mediaAttachment (voice/photo) is present and geminiKey exists, use Gemini multimodal
  if (provider === 'openrouter' && (!mediaAttachment || !geminiKey)) {
    const res = await callOpenRouterApi(
      contents,
      systemPrompt,
      openRouterKey,
      preferredOpenRouterModel
    );
    rawStructured = res.parsed;
    tokenStats = res.tokens;
    usedModel = preferredOpenRouterModel;
  } else {
    const models = [
      preferredGeminiModel,
      'gemini-3-flash-preview',
      'gemini-2.5-flash',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
    ];
    const uniqueModels = [...new Set(models)];
    let lastError = null;

    for (const m of uniqueModels) {
      try {
        const res = await callGeminiApi(contents, systemPrompt, geminiKey, m);
        rawStructured = res.parsed;
        tokenStats = res.tokens;
        usedModel = m;
        break;
      } catch (err) {
        console.warn(`Model ${m} failed, falling back:`, err.message);
        lastError = err;
      }
    }

    if (!rawStructured) {
      throw lastError || new Error('خطا در ارتباط با سرویس هوش مصنوعی');
    }
  }

  const structured = normalizeStructuredOutput(rawStructured);

  // 3. Record Token Usage
  if (tokenStats && tokenStats.totalTokens > 0) {
    await recordTokenUsage(
      userId,
      usedModel,
      tokenStats.promptTokens,
      tokenStats.completionTokens,
      tokenStats.totalTokens
    );
  }

  // 4. Deterministic Multi-Action Execution Pipeline
  let primaryEntityId = null;
  let primaryProjectId = null;
  const undoTargets = [];

  // A. Entities & Regex Fallback for Relationship Introductions
  const entitiesToProcess = [...structured.entities];
  for (const fin of structured.financials) {
    if (fin.personName && !entitiesToProcess.some((e) => e.name === fin.personName)) {
      entitiesToProcess.push({ name: fin.personName });
    }
  }

  const relIntroMatch = effectiveUserText.match(
    /([\w\u0600-\u06FF]+)\s+((?:برادر|خواهر|دخترخاله|پسرخاله|دخترعمو|پسرعمو|دخترعمه|پسرعمه|همسر|همکار|رفیق|دوست|مدیر|پدر|مادر)\s+[\w\u0600-\u06FF]+)/i
  );
  if (relIntroMatch && entitiesToProcess.length === 0) {
    entitiesToProcess.push({
      name: relIntroMatch[1].trim(),
      role: relIntroMatch[2].trim(),
    });
  }

  for (const ent of entitiesToProcess) {
    if (!ent || !ent.name) continue;
    let entityRole = ent.role;
    if (!entityRole || entityRole === 'فرد' || entityRole === 'شخص') {
      const relMatch = effectiveUserText.match(
        /(?:برادر|خواهر|دخترخاله|پسرخاله|دخترعمو|پسرعمو|دخترعمه|پسرعمه|همسر|همکار|رفیق|دوست|مدیر|پدر|مادر)\s+[\w\u0600-\u06FF]+/i
      );
      if (relMatch) entityRole = relMatch[0].trim();
    }
    const savedEnt = await findOrCreateEntity(userId, ent.name, entityRole, ent.traits);
    if (savedEnt && !primaryEntityId) primaryEntityId = savedEnt.id;
  }

  // B. Knowledge Graph Relations
  for (const rel of structured.relations) {
    if (rel && rel.sourceName && rel.relation) {
      await linkEntityRelation(userId, rel.sourceName, rel.targetName || 'من', rel.relation);
    }
  }

  // C. Projects
  for (const proj of structured.projects) {
    if (proj && proj.name) {
      const savedProj = await findOrCreateProject(
        userId,
        proj.name,
        primaryEntityId,
        proj.description
      );
      if (savedProj && !primaryProjectId) primaryProjectId = savedProj.id;
    }
  }

  // D. Bank Transfers
  const isFinanceIntent =
    Boolean(mediaAttachment) ||
    /(?:بانک|حساب|موجودی|پول|تومان|تومن|ریال|میلیون|هزار|واریز|کارت|خرج|خرید|فروش|درآمد|بدهی|طلب|پرداخت|انتقال|قرض|دستی|پس\s*داد|تسویه|وام|چک|سینا|خاورمیانه|ملت|بلو|صادرات|سپه|سامان|پاسارگاد|ملی|تجارت|رفاه|رسالت)/i.test(
      normInput
    );

  const isCorrectionIntent = /(?:نه\s*اشتباه|اشتباه\s*شد|اصلاح|به\s*جای|نزدم|نریختم)/i.test(
    normInput
  );

  let handledByTransferOrFin = false;

  for (const tr of structured.transfers) {
    if (tr && tr.fromAccount && tr.toAccount && Number(tr.amount) > 0) {
      const res = await executeTransfer(userId, chatId, {
        fromAccount: tr.fromAccount,
        toAccount: tr.toAccount,
        amount: tr.amount,
        notes: tr.notes,
        photoFileId: mediaAttachment?.photoFileId || null,
      });
      if (res?.transaction) {
        handledByTransferOrFin = true;
        undoTargets.push({ type: 'fin', id: res.transaction.id });
      }
    }
  }

  // E. Financials (Create, Update, Delete & Smart Mind-Change Correction)
  if (isFinanceIntent && structured.financials.length > 0) {
    for (const fin of structured.financials) {
      if (!fin) continue;
      const op = fin.operation || 'create';

      if (op === 'delete' && fin.targetId) {
        await undoOrDeleteFinancial(userId, fin.targetId);
        handledByTransferOrFin = true;
        continue;
      }

      if (op === 'update' && fin.targetId) {
        const res = await updateFinancialEntry(userId, fin.targetId, fin);
        if (res?.transaction) handledByTransferOrFin = true;
        continue;
      }

      // Smart Mind-Change Correction Detector:
      // If user explicitly said "نه اشتباه شد به بلو نزدم، به صادرات زدم" and AI emitted a 'create' instead of 'update',
      // automatically amend the latest matching transaction so the old bank is reversed!
      if (isCorrectionIntent && !fin.targetId && Number(fin.amount) > 0) {
        const lastTx = await db
          .select()
          .from(financials)
          .where(eq(financials.userId, userId))
          .orderBy(desc(financials.id))
          .limit(1)
          .get();

        if (
          lastTx &&
          (Math.abs(lastTx.amount - Number(fin.amount)) < 1 ||
            lastTx.accountName !== fin.accountName)
        ) {
          const updated = await updateFinancialEntry(userId, lastTx.id, {
            amount: fin.amount,
            accountName: fin.accountName,
            type: fin.type || lastTx.type,
            title: fin.title || lastTx.title,
          });
          if (updated?.transaction) {
            handledByTransferOrFin = true;
            undoTargets.push({ type: 'fin', id: updated.transaction.id });
            continue;
          }
        }
      }

      if (Number(fin.amount) > 0) {
        // Check if accountUpdates has an explicit total newBalance for this same bank
        const matchingAccUpdate = structured.accountUpdates.find(
          (a) =>
            a &&
            a.name &&
            fin.accountName &&
            normalizePersianText(a.name).includes(normalizePersianText(fin.accountName))
        );
        const explicitNewBalance =
          fin.newBalance !== undefined && fin.newBalance !== null
            ? fin.newBalance
            : matchingAccUpdate?.balance !== undefined
            ? matchingAccUpdate.balance
            : parsedSms?.balanceTomans !== undefined && parsedSms?.balanceTomans !== null
            ? parsedSms.balanceTomans
            : null;

        const exactAmount =
          parsedSms && parsedSms.amountTomans && fin.amount === parsedSms.amountTomans * 10
            ? parsedSms.amountTomans
            : fin.amount;

        const res = await executeFinancialEntry(userId, chatId, {
          type: fin.type,
          title: fin.title,
          amount: exactAmount,
          accountName: fin.accountName || matchingAccUpdate?.name || parsedSms?.bankName,
          toAccountName: fin.toAccountName,
          newBalance: explicitNewBalance,
          entityId: primaryEntityId,
          projectId: primaryProjectId,
          personName: fin.personName || entitiesToProcess[0]?.name,
          dueDate: fin.dueDate,
          photoFileId: mediaAttachment?.photoFileId || null,
          notes: fin.notes,
        });

        if (res?.transaction) {
          handledByTransferOrFin = true;
          undoTargets.push({ type: 'fin', id: res.transaction.id });
        }
      }
    }
  }

  // F. Direct Account Balance Updates (Only if not already applied via financials/transfers)
  if (!handledByTransferOrFin && isFinanceIntent && structured.accountUpdates.length > 0) {
    for (const acc of structured.accountUpdates) {
      if (acc && acc.name && (acc.balance !== undefined || acc.delta !== undefined)) {
        await updateOrSetAccount(
          userId,
          acc.name,
          acc.balance !== undefined ? acc.balance : null,
          acc.delta || 0
        );
      }
    }
  }

  // G. Actions & Reminders (Create, Update, Complete, Delete)
  const hasActionIntent =
    Boolean(mediaAttachment) ||
    /(?:یادم?\s*بنداز|یادآور|یاداور|به من بگو|آلارم|تسک|موعد|قرار|جلسه|برنامه|ساعت|دقیقه\s*دیگه|زنگ\s*بزن|تماس\s*بگیر|فراموش\s*نکن|کنسل|انجام\s*شد|تعویق)/i.test(
      normInput
    );

  if (hasActionIntent && structured.actions.length > 0) {
    for (const act of structured.actions) {
      if (!act) continue;
      const op = act.operation || 'create';

      if (op === 'delete' && act.targetId) {
        await deleteAction(userId, act.targetId);
        continue;
      }
      if (op === 'complete' && act.targetId) {
        await toggleActionCompleted(userId, act.targetId, 1);
        continue;
      }
      if (op === 'update' && act.targetId) {
        await updateActionEntry(userId, act.targetId, act);
        continue;
      }

      if (act.title) {
        const createdAct = await recordAction(userId, chatId, {
          title: act.title,
          type: act.type,
          relativeMinutes: act.relativeMinutes,
          jalaliDate: act.jalaliDate,
          timeStr: act.timeStr,
          dueAt: act.dueAt,
          dueTimestamp: act.dueTimestamp,
          recurrence: act.recurrence,
          entityId: primaryEntityId,
          projectId: primaryProjectId,
          notes: act.notes,
        });
        if (createdAct) {
          undoTargets.push({ type: 'act', id: createdAct.id });
        }
      }
    }
  }

  // H. Self-Organizing Archive Notes (Create / Supersede / Delete)
  for (const note of structured.notes) {
    if (note && (note.content || note.title || note.operation === 'delete')) {
      const savedNote = await upsertSmartNote(userId, {
        targetId: note.targetId,
        operation: note.operation || 'create',
        topicKey: note.topicKey,
        keywords: note.keywords,
        title: note.title,
        content: note.content,
        entityId: primaryEntityId,
        projectId: primaryProjectId,
        category: note.category,
        photoFileId: mediaAttachment?.photoFileId || null,
      });
      if (savedNote?.id) {
        undoTargets.push({ type: 'note', id: savedNote.id });
      }
    }
  }

  // I. User Profile Facts
  for (const uf of structured.userFacts) {
    if (uf && uf.fact) {
      await upsertSmartUserFact(userId, uf.fact, uf.category, uf.topicKey);
    }
  }

  // 5. Live Tools & Deep Database Search
  let finalReply = structured.reply;

  if (structured.dbQuery && structured.dbQuery.domain) {
    const deepResult = await executeDeepDbQuery(userId, structured.dbQuery);
    if (deepResult) {
      finalReply += `\n\n${deepResult}`;
    }
  }

  if (structured.weatherCity) {
    const weatherInfo = await getWeather(structured.weatherCity);
    finalReply += `\n\n🌤 ${weatherInfo}`;
  }

  if (structured.searchQuery) {
    const searchResults = await searchWeb(structured.searchQuery);
    if (searchResults) {
      finalReply += `\n\n🔍 <b>نتایج وب:</b>\n${searchResults}`;
    }
  }

  // 6. Save turn in conversation history
  await recordConversationTurn(userId, sessionId, effectiveUserText, structured.reply);

  return {
    reply: finalReply,
    model: usedModel,
    tokens: tokenStats,
    undoTargets,
  };
}
