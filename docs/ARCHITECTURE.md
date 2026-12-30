# 🏗 معماری Second Brain v2

این سند نگاه فنی و کامل به اجزای پروژه، جریان داده، لایه‌های حافظه، مدل داده و تصمیم‌های طراحی دارد.

## ۱. نمای کلی

```mermaid
flowchart TB
    subgraph Telegram["تلگرام"]
        U[کاربر]
        MA[Telegram Mini App]
    end

    subgraph Cloud["Telegram Cloud Serverless"]
        H[handlers/message.js]
        CQ[handlers/callback_query.js]
        API[lib/telegram.js]
        G[lib/gemini.js]
        CR[lib/context_router.js]
        A[lib/archivist.js]
        F[lib/finance.js]
        GR[lib/graph.js]
        P[lib/persian.js]
        W[lib/weather.js]
        S[lib/search.js]
        D[lib/diagnostics.js]
        CFG[lib/config.js]
        EP1[endpoints/api_dashboard.js]
        EP2[endpoints/cron.js]
        EP3[endpoints/health.js]
        EP4[endpoints/test_suite.js]
        EP5[endpoints/test_advanced.js]
        WEB["webapp/ (HTML+CSS+JS)"]
    end

    subgraph Data["ذخیره‌سازی"]
        DB[(Cloud SQLite)]
    end

    subgraph External["سرویس‌های بیرونی (اختیاری/کلید کاربر)"]
        AI[Gemini / OpenRouter]
        GH[GitHub Actions cron]
    end

    U -->|پیام متنی/ویس/عکس/فایل| H
    U -->|دکمه شیشه‌ای| CQ
    MA --> WEB
    WEB -->|Serverless.call| EP1
    H --> CFG
    CQ --> A
    H --> CR
    CR --> DB
    H --> G
    G --> AI
    H --> A
    A --> F
    A --> GR
    A --> P
    A --> DB
    EP1 --> A
    EP1 --> F
    EP1 --> GR
    EP1 --> DB
    GH --> EP2
    EP2 --> DB
    EP2 --> AI
    EP3 --> DB
    EP4 --> G
    EP5 --> G
```

## ۲. جدول‌های دیتابیس (`tgcloud/schema.js`)

| جدول | نقش |
|---|---|
| `settings` | تنظیمات سراسری: کلید AI، ارائه‌دهنده، مدل، مالک، کاربران مجاز، آدرس مینی‌اپ، شهر پیش‌فرض |
| `userSettings` | تنظیمات per-user با fallback به سراسری |
| `processedUpdates` | محافظت Idempotency برای آپدیت‌های تکراری تلگرام (پاک‌سازی بعد از ۴۸ ساعت) |
| `userProfile` | فکت‌های بلندمدت درباره کاربر (شغل، علایق، ...) با `topicKey` |
| `entities` | اشخاص، شرکت‌ها، پروژه‌ها با نقش/ویژگی‌ها |
| `relations` | یال‌های گراف دانش بین موجودیت‌ها |
| `projects` | پروژه‌ها و وضعیت آن‌ها |
| `accounts` | حساب‌های بانکی و موجودی‌ها |
| `financials` | تراکنش‌های مالی دوطرفه (درآمد، هزینه، انتقال، طلب، بدهی) |
| `actions` | کارها و یادآورها با `dueTimestamp`، تکرار، وضعیت انجام/تعویق |
| `archiveNotes` | یادداشت‌های خودسازمان‌دهنده با `topicKey` و `superseded` |
| `conversations` | تاریخچه گفتگو برای حافظه کوتاه‌مدت |
| `tokenUsage` | آمار مصرف توکن هر درخواست |
| `items` | آیتم‌های ساختاریافته عمومی |

> پلتفرم از foreign key پشتیبانی نمی‌کند؛ یکپارچگی در کد مدیریت می‌شود.

## ۳. لایه‌های حافظه

1. **حافظه کوتاه‌مدت (Session):** آخرین نوبت‌های گفتگو در `conversations`؛ با `/new` ریست می‌شود.
2. **پروفایل کاربر (`userProfile`):** فکت‌های پایدار مثل شغل و ترجیحات؛ با `topicKey` به‌روز می‌شود.
3. **بایگانی هوشمند (`archiveNotes`):** یادداشت‌ها و مکان اشیاء؛ اگر اطلاعات جدید درباره همان موضوع بیاید، نسخه قبلی `superseded` شده و فقط آخرین حقیقت معتبر وارد کانتکست می‌شود.
4. **گراف دانش (`entities` + `relations`):** اشخاص/شرکت‌ها/پروژه‌ها و روابط بین‌شان، برای پاسخ‌هایی مثل «همکارای شرکت X کی بودن؟».
5. **دفترچه مالی ساختاریافته (`accounts` + `financials`):** داده‌های عددی هرگز از حافظه متنی خوانده نمی‌شوند؛ همیشه از DB و با کد قطعی محاسبه می‌شوند.

### روتر کانتکست (`lib/context_router.js`)

قبل از فراخوانی مدل، پیام کاربر با نرمال‌سازی فارسی توکنایز می‌شود و با تطبیق هیبریدی (کلیدواژه + بازه زمانی + موجودیت‌ها) فقط رکوردهای مرتبط از DB بیرون کشیده می‌شوند. نتیجه:

- پرامپت ارسالی به مدل کوچک و کنترل‌شده می‌ماند (بودجه ثابت توکن، مستقل از رشد داده).
- هزینهٔ هر پیام در سقف رایگان قابل پیش‌بینی است.

## ۴. جریان پردازش یک پیام

```mermaid
sequenceDiagram
    participant U as کاربر
    participant H as handlers/message
    participant C as config
    participant R as context_router
    participant AI as gemini/openrouter
    participant A as archivist

    U->>H: پیام/ویس/عکس
    H->>C: بررسی مجاز بودن + idempotency
    H->>A: تحویل یادآورهای عقب‌افتاده (in-band)
    H->>H: پردازش دستور یا تشخیص رسانه (base64/متن)
    H->>R: ساخت کانتکست مرتبط
    R-->>H: رکوردهای مرتبط + تاریخ/ساعت تهران
    H->>AI: درخواست خروجی ساختاریافته (JSON)
    AI-->>H: intentها و فیلدها
    H->>A: ثبت قطعی (مالی/کار/گراف/نوت) با کد
    A-->>H: نتیجه + شناسه برای Undo
    H->>U: پاسخ + دکمه Undo (در صورت رسانه)
```

## ۵. قطعیت در برابر مدل

- **تاریخ شمسی:** تبدیل و محاسبه موعد در `lib/persian.js` با الگوریتم جلالی و منطقهٔ زمانی تهران (UTC+03:30) — بدون اتکا به مدل.
- **مالی:** ثبت دوطرفه، انتقال، تسویه بدهی و محاسبه مانده در `lib/finance.js`؛ پارس پیامک بانک هم قطعی است.
- **مدل AI** فقط برای فهم زبان طبیعی، دسته‌بندی و استخراج فیلدها به کار می‌رود؛ خروجی آن قبل از ذخیره اعتبارسنجی/نرمال‌سازی می‌شود (`normalizeStructuredOutput`).

## ۶. زمان‌بندی و یادآورها

دو مسیر تحویل:

1. **cron:** `endpoints/cron.js` با GitHub Actions (`cron.yml`) هر ۵ دقیقه؛ موارد سررسید را با دکمه‌های انجام شد/تعویق می‌فرستد.
2. **in-band:** در ابتدای هر پیام، `checkAndDeliverDueReminders` اجرا می‌شود تا اگر Actions در تأخیر یا غیرفعال بود، یادآورها با اولین تعامل کاربر ارسال شوند.

## ۷. مینی‌اپ

- `webapp/` یک اپ تک‌صفحه‌ای بدون فریم‌ورک (HTML/CSS/JS) است که `scripts/build-webapp.js` آن را در `dist/` کپی می‌کند.
- ارتباط با سرور فقط از طریق `Telegram.WebApp.Serverless.call('api_dashboard', payload, cb)` است.
- در `endpoints/api_dashboard.js` هویت با `ctx.initData.user.id` (تأییدشده توسط پلتفرم) بررسی می‌شود و کاربر باید در allowlist باشد.
- اگر مینی‌اپ بیرون تلگرام باز شود، حالت دموی داخلی (`getLocalDemoData`) نمایش داده می‌شود — همین امکان برای اسکرین‌شات‌ها و دموی عمومی استفاده شده است.

## ۸. امنیت

مدل تهدید و مرز داده در [`../SECURITY.md`](../SECURITY.md) آمده است. خلاصه:

- ورودی غریبه در حالت نامرئی کاملاً نادیده گرفته می‌شود.
- HTML پیام‌ها escape می‌شود و خروجی مدل قبل از ارسال پاک‌سازی می‌شود.
- endpointها initData امنیتی دارند؛ endpointهای تست فقط owner.
- کلیدهای AI در `settings` به‌صورت متن ساده در دیتابیس ابری ذخیره می‌شوند (محدودیت شناخته‌شده).

## ۹. تصمیم‌های طراحی

| تصمیم | دلیل |
|---|---|
| Telegram Cloud Serverless | هزینه صفر، بدون سرور/دامنه، مدیریت وب‌هوک و دیتابیس آماده |
| بدون وابستگی npm در زمان اجرا | سازگاری با V8 isolate و بیلد سریع |
| محاسبات قطعی در کد | جلوگیری از خطای مدل در عدد و تاریخ |
| `topicKey` + `superseded` | جلوگیری از انباشت تناقض در حافظه |
| cron + in-band delivery | مقاومت در برابر تأخیر/غیرفعال شدن GitHub Actions |
| مینی‌اپ بدون فریم‌ورک | حجم کم، استقرار استاتیک ساده، بدون build پیچیده |
| کلید AI کاربر | مدل هزینه‌ای «مالکیت داده و هزینه» به‌جای سرویس مرکزی |
