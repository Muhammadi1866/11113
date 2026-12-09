# O‘zbekiston arxeologiyasi tarixshunosligi

Android мобил илова (Flutter) + веб администратор панели (React) + офлайн маълумотлар базаси (SQLite) + сервер (Supabase).

```
arxeologiya/
├── app/                  Flutter Android илова
│   ├── assets/db/        Excel'дан тайёрланган офлайн база (arxeologiya.db)
│   ├── lib/core/         созлама, дизайн, номларни нормаллаштириш
│   ├── lib/data/         SQLite, Supabase синхронлаш
│   ├── lib/ui/           экранлар
│   └── test/             тестлар
├── admin/                Администратор панели (React + Vite)
├── supabase/
│   ├── migrations/       001_schema.sql (жадваллар, RLS), 002_email_webhook.sql
│   └── functions/notify/ электрон почта хабарномалари (Edge Function)
├── tools/import_excel.py Excel → SQLite / seed.sql / JSON импорт скрипти
├── data/                 импорт натижалари (seed.sql, tekshirish.csv, json/)
└── .github/workflows/    APK'ни автоматик йиғиш
```

## 1. Маълумотлар (Excel импорти)

Асосий манба — **«loyiha_uchun.xlsx»**:

| Варақ | Ёзувлар | Базадаги жадвал |
|---|---|---|
| 1. Arxeologik yodgorliklar nomi | 444 та археология ёдгорлиги, 13 туман | `objects`, `districts` |
| 2. adabiyot va manzilgoh | 544 та нашр | `publications` (source = `adabiyotlar`) |

Қўшимча варақлар «Surxondaryo arxeologiya 1.xlsx» дан олинади: «Ўзбекистон археологияси» (54),
«Археологические исследования» (89), ИМКУ (69), диссертациялар (21).

### Адабиёт ↔ ёдгорлик бириктириш
**1-варақдаги ўзбекча ном асосий ҳисобланади.** Нашрдаги русча, инглизча ва лотинча шакллар
(Кара-тепе, Kampyrtepa, Джаркутан, Халчаян…) шу номга келтирилади ва `site_name_uz` майдонида сақланади.
Манба: нашрнинг «манзилгоҳ номи» устуни ва нашр сарлавҳаси.

Натижа (2-варақ, 544 нашр): **428 та тўлиқ, 47 та қисман бириктирилди, 69 таси «Текшириш талаб этилади»**.
Қарорлар қоидалари `tools/manzilgoh_qarorlar.py` да, ҳар бир қарор сабаби билан `data/biriktirish_hisoboti.csv` да.

Excel янгиланса:
```bash
pip install openpyxl
python3 tools/import_excel.py "loyiha_uchun.xlsx" "Surxondaryo arxeologiya 1.xlsx" data/
cp data/arxeologiya.db app/assets/db/
# app/lib/core/config.dart → assetDbVersion ни 1 га оширинг
```

## 2. Сервер (Supabase) — бир марта созланади

1. [supabase.com](https://supabase.com) да янги лойиҳа очинг.
2. **SQL Editor** → `supabase/migrations/001_schema.sql` ни ишга туширинг, кейин `data/seed.sql` ни (444 ёдгорлик, 756 нашр, 1197 тасдиқланган боғланиш).
3. **Authentication → Users → Add user**: администратор e-mail ва паролини яратинг, кейин SQL Editor'да:
   ```sql
   insert into admins(user_id) select id from auth.users where email = 'admin@example.uz';
   ```
4. **Project Settings → API** дан `Project URL` ва `anon public` калитини олинг.

### Электрон почта хабарномалари
Юборилган маълумот келганда администраторга, ҳолат ўзгарганда (қабул/рад) юборувчига хат кетади.
```bash
supabase functions deploy notify --no-verify-jwt
supabase secrets set WEBHOOK_SECRET=<узун-тасодифий-сатр> ADMIN_EMAIL=admin@example.uz \
  MAIL_FROM="Arxeologiya <noreply@сизнинг-домен.uz>" RESEND_API_KEY=<resend.com калити>
# ёки RESEND ўрнига: SMTP_HOST=smtp.gmail.com SMTP_PORT=465 SMTP_USER=... SMTP_PASS=...
```
Кейин `supabase/migrations/002_email_webhook.sql` даги `<PROJECT-REF>` ва `WEBHOOK_SECRET` ни алмаштириб, SQL Editor'да ишга туширинг.

## 3. Администратор панели

```bash
cd admin
cp .env.example .env      # URL ва anon калитни ёзинг
npm install
npm run dev               # маҳаллий: http://localhost:5173
npm run build             # dist/ — Netlify, Vercel ёки GitHub Pages'га жойлаш мумкин
```
Бўлимлар: бош саҳифа (статистика), объектлар (координата, фото юклаш, ўрганилиш тарихи, боғланган адабиётлар), адабиётлар, диссертациялар, **Текшириш талаб этилади**, юборилган маълумотлар, туман ва вилоятлар. Ўчирилган ёзувлар «юмшоқ» ўчирилади ва тиклаш мумкин.

## 4. APK йиғиш

### А) GitHub орқали (компьютерга ҳеч нарса ўрнатмасдан)
1. Бу папкани GitHub'га янги репозиторий сифатида юкланг.
2. **Settings → Secrets and variables → Actions** да қўшинг:
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY` (бўлмаса илова тўлиқ офлайн ишлайди)
   - `CONTACT_EMAIL` (ихтиёрий)
   - Google Play учун имзо (ихтиёрий): `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
3. **Actions → APK yig'ish → Run workflow**. ~10 дақиқадан сўнг **Artifacts** бўлимидан `arxeologiya-tarixshunosligi.apk` ни юклаб олинг.

### Б) Ўз компьютерингизда
Flutter SDK 3.35+ ва Android Studio керак.
```bash
cd app
flutter create --platforms=android --org uz.arxeologiya --project-name arxeologiya_tarixshunosligi .
python3 tool/patch_android.py
flutter pub get
dart run flutter_launcher_icons
flutter build apk --release --dart-define=SUPABASE_URL=https://xxxx.supabase.co --dart-define=SUPABASE_ANON_KEY=eyJ...
# натижа: build/app/outputs/flutter-apk/app-release.apk
```

## 5. Илова имкониятлари

- **Бош саҳифа**: логотип, ном, қидирув, Ўзбекистон харитаси, бўлимлар, ҳудудлар рўйхати.
- **Ҳудудий тизим**: Ўзбекистон → вилоят (Қорақалпоғистон, 12 вилоят, Тошкент ш.) → туман → объект. Сурхондарё тўлиқ маълумот билан.
- **Объект саҳифаси**: ID, тури, даври, вилояти, тумани, манзили, кўчмас мулк ҳуқуқи, координата ва харита, қисқача маълумот, илмий ўрганилиш тарихи (киритилмаган бўлса — тасдиқланган нашрлар асосидаги хронология), тадқиқот даражаси, фото, изоҳ, тасдиқланган адабиётлар ва «Текшириш талаб этилади» белгили эҳтимолий нашрлар.
- **Илмий адабиётлар**: манба варақлари бўйича бўлимлар, сноскани бир босишда нусхалаш.
- **Тадқиқотлар**: нашрларнинг ўн йилликлар бўйича динамикаси, диссертациялар, адабиёти бириктирилмаган объектлар (келгуси тадқиқот йўналишлари).
- **Қидирув**: кирилл/лотин ва турли транслитерацияларни бир хил топади.
- **Маълумот юбориш**: янги объект, тузатиш, адабиёт, координата, расм илова қилиш; интернет бўлмаса навбатга қўйилади.
- **Офлайн**: барча асосий маълумотлар интернетсиз; интернет бўлганда сервердаги ўзгаришлар автоматик юкланади (тортиб янгилаш ёки 🔄 тугмаси).
- **Сараланганлар**.

## Хавфсизлик
- Барча жадвалларда Row Level Security: ҳамма ўқийди, фақат `admins` рўйхатидагилар ўзгартиради.
- Фойдаланувчилар фақат `submissions` жадвалига янги ёзув қўша олади, бошқаларнинг юборганини кўра олмайди.
- Юборилган расмлар ёпиқ `submissions` бакетида; объект расмлари очиқ `media` бакетида.
- Анон калит иловада бўлиши хавфсиз; `service_role` калитни ҳеч қаерга ёзманг.
