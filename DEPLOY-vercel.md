# النشر على Vercel

القيم أدناه مأخوذة من ملفات المشروع نفسها، لا من إعدادات عامة.

## الإعدادات بالضبط

| الإعداد | القيمة | من أين |
|---|---|---|
| Framework Preset | **Vite** | `vite` في `package.json` — Vercel يكتشفه تلقائيًا |
| Install Command | **npm install** (الافتراضي) | `package-lock.json` موجود، و`npm ci` يعمل منه |
| Build Command | **npm run build** | `package.json` → `tsc -b && vite build` |
| Output Directory | **dist** | `vite.config.ts` بلا `build.outDir`، فالافتراضي `dist` |
| Node.js Version | لا يوجد تثبيت في `package.json` ولا `.nvmrc`، فالمستخدم هو الافتراضي الذي يضبطه Vercel لحسابك. المشروع يحتاج 18 أو أحدث (Vite 6). لتثبيت رقم صريح: أضف `"engines": { "node": "22.x" }` في `package.json` أو اضبطه من إعدادات المشروع | `package.json` / `vite.config.ts` |
| Root Directory | إن لم يكن `package.json` في جذر المستودع (مثلًا نسخت مجلد `quran-app` داخل المستودع)، اجعله **quran-app** | بنية المجلد |

لا يحتاج المشروع `vercel.json` ولا rewrites: التطبيق صفحة واحدة بلا مسارات
(`react-router` غير مستخدم)، وكل الطلبات إلى واجهات خارجية مباشرة.

## قبل أول نشر

- ارفع هذه الملفات والمجلدات: `index.html`, `package.json`, `package-lock.json`,
  `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`,
  `eslint.config.js`, `public/`, `src/`, `.gitignore`, `README.md`.
- **لا ترفع** `node_modules` ولا `dist` (مستبعدان في `.gitignore`).
- لا تغيّر Install Command إلى `npm ci --omit=dev` ولا تضبط `NODE_ENV=production`:
  أمر البناء يبدأ بـ `tsc`، وحزمة `typescript` في `devDependencies`. بدونها
  يفشل البناء برسالة `tsc: not found`.
- لا تُرفع ملفات التسليم المرقّمة (`1-...txt`, `2-...txt` ... إلخ)؛ هي نسخ
  للقراءة فقط، ومكانها ليس المستودع.

## الشيء الوحيد الذي يسبب مشكلة فعلية

**عامل الخدمة `public/sw.js`.** يُسجَّل في الإنتاج فقط (`src/main.tsx`)،
ويحمل نسخة ثابتة داخلية `VERSION = "v1"`، ويستخدم `cache-first` لكل ملف ثابت
من نفس الموقع. النتيجة:

- أول نشر يعمل عادي.
- بعد أي تعديل، قد ترى على هاتفك النسخة القديمة حتى لو النشر نجح، لأن الصفحة
  تُخدَم من ذاكرة عامل الخدمة عند أي تعطّل في الشبكة.
- الملفات غير المُجزّأة (`icon.svg`, `manifest.webmanifest`,
  `pray-night-islam-svgrepo-com.svg`) تبقى في الذاكرة ولا تتحدّث أبدًا ما دام
  `VERSION` كما هو.

ما تفعله: ارفع `VERSION` في `public/sw.js` (مثلًا `v2`) مع كل نشر مهم، أو امسح
بيانات الموقع مرة واحدة من المتصفح (Site settings → Clear data) بعد النشر.
ولو أردت استبعاد العامل مؤقتًا، احذف كتلة تسجيله من `src/main.tsx`. ولا تحذف
`sw.js` من `public/` مع إبقاء التسجيل، لأن الطلب سيرجع 404.

## ما لا يسبب مشكلة (تم فحصه)

- لا شيء يعمل على `localhost` فقط: لا يوجد وسيط تطوير ولا مسار `/api` محلي.
  كل الطلبات `https` مباشرة (`api.quran.com`, `api.alquran.cloud`,
  `www.everyayah.com`).
- لا محتوى مختلط: كل الروابط في `index.html` و`src` تستخدم `https`.
- `npm ci` ثم `npm run build` نجحا في مجلد نظيف بلا `node_modules`، وناتج
  `dist` عمل على خادم ثابت عادي (127 كلمة ظهرت لصفحة ٢٩٣، وعامل الخدمة سُجّل).
- الميكروفون يعمل على Vercel لأن الرابط `https`، ويحتاج Chrome أو Edge.

## فحص سريع بعد النشر

1. افتح الموقع: تظهر صفحة (آخر ما قرأت أو صفحة ١) وأرقام الآيات ظاهرة.
2. اسم السورة → تاب «السور» → البقرة: تفتح صفحة ٢ وأول آية مختارة.
3. تاب «صفحة» → ٣٠٠: تفتح صفحة ٣٠٠ فاضية.
4. استماع → اضغط آية: يشتغل الصوت ويتوقف عند نهاية الآية.
5. تسميع → اضغط كلمات آية ثم «سمّع»: يطلب الميكروفون ويبدأ الكشف مع تلاوتك.
