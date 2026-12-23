# وكيل خدمة عملاء عربي للعيادات

تطبيق ويب يجيب عن أسئلة المراجعين من ملفات العيادة، ويحجز المواعيد، ويحوّل ما لا يعرفه إلى موظف.
العيادة وبياناتها خيالية لغرض العرض.

التقنيات: Next.js، TypeScript، PostgreSQL، Claude API.

## التشغيل

```bash
npm install
npm run dev
```

ثم افتح http://localhost:3000. يعمل التطبيق افتراضيًا في وضع تجريبي بردود مبنية على قواعد، دون مفتاح أو تكلفة.

## تفعيل Claude

انسخ `.env.example` إلى `.env.local` واضبط `AGENT_MODE=claude`، ثم وفّر بيانات الدخول:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

الاستخدام مدفوع حسب الاستهلاك.

## لوحة التحكم

صفحة `/dashboard` تعرض المواعيد القادمة وطلبات التواصل والأسئلة التي لم يجد المساعد إجابة لها.
اضبط `ADMIN_PASSWORD` في `.env.local` لحمايتها، واسم المستخدم `admin`. دون كلمة مرور تُفتح أثناء التطوير فقط، وتُقفل في نسخة النشر.

## النشر على Vercel

1. ارفع المشروع إلى مستودع GitHub. ملفات `.env.local` و`data/` مستثناة من الرفع.
2. أنشئ قاعدة PostgreSQL (مثل Neon) وانسخ رابط الاتصال المجمّع (pooled).
3. استورد المستودع في Vercel، وأضف متغيرات البيئة:

| المتغير | القيمة |
|---|---|
| `DATABASE_URL` | رابط قاعدة البيانات |
| `ADMIN_PASSWORD` | كلمة مرور طويلة وعشوائية للوحة التحكم |
| `AGENT_MODE` | `demo`، أو `claude` للردود الحقيقية |
| `ANTHROPIC_API_KEY` | مطلوب مع `claude` فقط |
| `CLAUDE_DAILY_MESSAGES` | اختياري، والافتراضي 200 رسالة يوميًا لكل الزوار |

4. اضغط Deploy. تُنشأ الجداول تلقائيًا عند أول رسالة.

كل زائر محدود بـ30 رسالة كل 10 دقائق. يعتمد الحد على ترويسة `x-forwarded-for` التي يضبطها Vercel، فراجعها عند النشر على منصة أخرى.

## كيف يعمل

| الملف | دوره |
|---|---|
| `content/clinic/*.md` | معلومات العيادة، وتعديلها يغيّر الإجابات |
| `src/lib/knowledge.ts` | البحث في الملفات مع توحيد الإملاء العربي |
| `src/lib/claude-agent.ts` | الوكيل وأدواته الأربع |
| `src/lib/demo-agent.ts` | الوضع التجريبي |
| `src/lib/store.ts` | المواعيد وطلبات التحويل |
| `src/lib/db.ts` | الاتصال بقاعدة PostgreSQL وإنشاء الجداول |
| `src/lib/rate-limit.ts` | حد عدد الطلبات |
| `src/app/dashboard/` | لوحة التحكم |
| `src/lib/admin.ts` | حماية اللوحة |
| `src/app/chat.tsx` | واجهة المحادثة |

## الاختبارات

```bash
npm test
npm run typecheck
```

## حدود النسخة الحالية

- لا يصل المراجع إشعار عند الحجز أو الإلغاء.
- سقف رسائل Claude يحسب الرسائل لا التكلفة، فاضبط أيضًا حد إنفاق في Claude Console.
