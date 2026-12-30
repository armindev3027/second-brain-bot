# 🤝 راهنمای مشارکت (Contributing)

از اینکه می‌خواهی به Second Brain v2 کمک کنی ممنونیم! این پروژه عمداً **ساده، بدون وابستگی اجرایی و سرورلس** نگه داشته می‌شود.

## راه‌اندازی محیط توسعه

```bash
git clone https://github.com/armindev3027/second-brain-bot.git
cd second-brain-bot
npm install
npm test        # اجرای تست‌های واحد
npm run build   # ساخت dist/ برای مینی‌اپ
```

برای اجرای محلی مینی‌اپ (حالت دمو، بدون تلگرام):

```bash
node -e "const h=require('http'),f=require('fs'),p=require('path');h.createServer((q,s)=>{let u=(q.url||'/').split('?')[0];if(u==='/')u='/index.html';f.readFile(p.join('webapp',u),(e,d)=>{if(e){s.writeHead(404);return s.end()}s.writeHead(200,{'Content-Type':u.endsWith('.js')?'text/javascript; charset=utf-8':u.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8'});s.end(d)})}).listen(8080)"
# سپس http://localhost:8080 را باز کنید
```

## قوانین کد

- فقط جاوااسکریپت استاندارد (ESM)، بدون فریم‌ورک و بدون وابستگی npm جدید در `tgcloud/`.
- قوانین پلتفرم: import نسبی با پسوند `.js`، بدون فایل‌سیستم، بدون import از بیرون `tgcloud/`.
- تغییر در `tgcloud/schema.js` نیاز به `npx tgcloud migrate` دارد و نباید FK اضافه کند (پلتفرم پشتیبانی نمی‌کند).
- تاریخ و عدد را همیشه در کد قطعی محاسبه کن (از `lib/persian.js` و `lib/finance.js`)، نه با اتکا به مدل.
- متن‌های فارسی داخل HTML تلگرام را با `escapeHtml` امن کن.
- هر قابلیت جدید باید تست واحد یا تست‌پذیر داشته باشد (`tests/*.test.js`).
- دستورها و اسناد را همزمان به‌روزرسانی کن (README، README.en، docs/ARCHITECTURE).

## جریان کار

1. یک Issue باز کن یا در Issue موجود اعلام کن که روی چه چیزی کار می‌کنی.
2. برنچ جدید بساز: `feat/...` یا `fix/...`.
3. Commitها کوچک و با پیام واضح (ترجیحاً Conventional Commits: `feat:`, `fix:`, `docs:`...).
4. `npm test` و بررسی سینتکس `node --check` همهٔ فایل‌ها را اجرا کن.
5. Pull Request بزن — قالب PR را پر کن.

## ایده‌های مشارکت

- جستجوی معنایی هیبریدی با Embedding رایگان Gemini + پاسخ با ارجاع به منبع
- خروجی Markdown/Obsidian و CSV + ایمپورت از Saved Messages تلگرام
- حافظهٔ قابل ویرایش، ادغام و Audit Log
- بودجه/هدف پس‌انداز/اقساط و تراکنش‌های تکرارشونده
- تب «اتصال‌های اختیاری» (سرویس‌ها با کلید خود کاربر)
- تست‌های بیشتر برای handlerها، endpointها و مینی‌اپ
- بهبود مستندات، ترجمه به انگلیسی یا افزودن صفحهٔ دموی GitHub Pages
