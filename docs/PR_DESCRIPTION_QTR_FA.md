# هستهٔ Q/T/R و گونهبندی K-T-R: kernel بهعنوان تنها منبع عدد (طرح پیادهسازی نسخهٔ ۷)

**شاخه:** `feature/qtr-kernel` → `main` · **حالت پیشفرض پس از merge:** `ARA_QTR_SOURCE=shadow` (رفتار کارتها برای کاربر عوض نمیشود)

## خلاصه
محاسبات «حکم» مشخصات — Q/T/R، K، تیپ K-T-R، عدالت، اولویت، یادگیری S-I-F-A-M، ناترازی D(t) و شاخصهای حفاظتی SI/GI/IRI — به یک ماژول kernel نسخهدار، قطعی و آزمودهشده منتقل شد. لایهٔ TypeScript دیگر برای ترکیب تعریفنشده تیپ نمیسازد، برای دادهٔ گروهی ناکافی شکاف صفر جعل نمیکند و در حالت `kernel` فقط عدد هسته را نمایش، ذخیره و توضیح میدهد. هر جزء بیپوشش `null` + دلیل در `abstentions` است.

۳۴ فایل جدید و ۳۲ فایل اصلاحشده (+4805 / −123 سطر).

## چرا
- Q/T/R در `qualityMetrics.ts` ضرایبی (۰٫۵، ۰٫۳، ۰٫۲۵…) داشت که در مشخصات نیست؛ kernel (§۵.۳) هر کدام را میانگین شاخصهای برچسبخوردهٔ خودش میگیرد.
- `diagnoseType` برای ۲۲ از ۲۷ ترکیب K-T-R بیصدا `A` یا `B` برمیگرداند.
- `computeEquityGaps` با یک گروه `gap: 0, verdict: 'equal'` میداد؛ `averageChainStage` مرحلهٔ بیداده را ۰ میکرد؛ میانگین هندسی یادگیری برای دادهٔ ناقص غلط بود؛ شاخهٔ dD/dt دستنیافتنی بود.
- SI/GI/IRI و ورودی یادگیری هیچ مسیر دادهای نداشتند.

## تغییرات به تفکیک لایه

### هسته (Python)
- `kernel/engine/qtr_typology.py` (`QTR-v0.7`): K/Q/T/R جدا، K مستقل از T/R (حداقل ۶ از ۸ سرمایه، فقط G/R غایب)، تیپ با `UNCLASSIFIED`، پروفایل C-A-U-E-O + «کمبود پایه اول»، عدالت با امتناع، اولویت، یادگیری، D(t)، SI/GI/IRI، هشدارهای قاعدهمحور، باند کسریامن.
- `kernel/engine/safeguards.py` (`SAFE-v1.1`): پنج فیلتر عدممداخله (ورودی نامعلوم = `REVIEW`)، `si_observed`، و شناسنامهٔ دهجزئی اقدام.
- `kernel/engine/stability.py`: بوتاسترپ + بازهٔ ۹۵٪، حساسیت L/U و آستانه، leave-one-out.
- `kernel/gis/areal.py`: تجمیع بلوک → محله با Σصورت/Σمخرج در UTM.
- `kernel/text_fa.py`: معادل بایتبهبایت `normalizeFa` (بردارهای مشترک).
- رجیستریها: `qtr_role_map_v1.json` (`QRM-v1.5`، استخراج خودکار ۱:۱ از `algorithmIndicators.ts`)، `priority_factors_v1.json`، `stability_criteria_v1.json`.
- سرویس: `GET /v1/qtr/role-map`، `POST /v1/qtr/assess | priority | no-harm | profile/validate | stability`.

### سرور (TypeScript)
- `server/qtrBridge.ts`: توابع خالص ساخت درخواست، تفسیر، امتناعها، بازنویسی جملهٔ نهایی، `buildNoHarmInputs`.
- `server/neighborhood/orchestrator.ts`: فراخوانی kernel مستقل از موتور TS؛ سه حالت `shadow | kernel | legacy`؛ فیلتر عدممداخله روی ۸ اقدام اول با SI سنجیدهٔ همان اقدام؛ در حالت kernel بازنویسی کارت داخلی، روند و طرح ارزیابی.
- `server/decisionRunStore.ts`: `applyKernelQuality`، روند فقط بین اجراهای همان منبع عدد، `not_comparable` برای null.
- `server/survey/qtrMonitoring.ts` + مسیرهای `/qtr-monitoring/*`: ورود SI، GI، IRI، S-I-F-A-M و D(t).
- `server/qtrShadowReport.ts`، `server/qtrRouter.ts` (`/api/decision-support/qtr/*`)، `server/cardSummary.ts` (`/explain` با `runId`).

### لایهٔ الگوریتم TS
- `types.ts`: `DiagnosticType += 'UNCLASSIFIED'`، `JusticeGap.gap: number | null`، `DecisionCard.qualityVerdict: NullableQualityTriad`، `qtrSource`، `QualityTriadTrend.direction += 'not_comparable'`.
- اصلاح «صفر جعلی»: `statusBands`، `equityMapper`، `capitalScoring` (`insufficient`)، `chainScoring` (`averageChainStageOrNull`)، `learningEngine`.
- `interventionMapper.ts`: `PRIORITY_FACTORS` (برابر رجیستری، رفتار عددی بدون تغییر) و **شناسهٔ پایدار** `IV-<سرمایه>-<از>-<به>` بهجای `INT-00n`.

### رابط کاربری
- `KernelQtrPanel.tsx`: K/Q/T/R، تیپ، گلوگاه، SI/GI/IRI، دروازهٔ یادگیری، D(t)، هشدارها، وضعیت عدممداخلهٔ هر اقدام.
- `DecisionSupportPage.tsx`، `NeighborhoodComparison.tsx`، `EquityMap.tsx`، `reportGenerator.ts`: «صادر نشد / —» بهجای ۰ یا باند بحرانی.
- مرکز گردآوری: برگهٔ «پایش ایمنی و یادگیری» (`QtrMonitoringPanel.tsx`).

### اسکریپتها، CI و مستندات
- `scripts/official/split_blocks_to_hoods.py`، `scripts/stability_report.py`، `scripts/check_data_access_ir.py`، `scripts/qtr_shadow_report.ts`.
- `package.json`: `kernel:test:qtr`، `test:qtr`، `qtr:shadow-report`، `stability:report`، `data:access-ir`؛ `test:all` آنها را شامل میشود.
- `.github/workflows/ci.yml`: مرحلهٔ `test:qtr` و آزمونهای kernel جدید.
- `docs/QTR_KERNEL_INTEGRATION_FA.md` (راهنمای کامل، بخشهای ۱ تا ۱۱)، `docs/DATA_ACCESS_IR.md`، `.env.qtr.example`.

## تغییرات رفتاری که بازبین باید بداند
1. **پیشفرض `shadow`:** اعداد کارت مثل قبل از TS است؛ kernel موازی اجرا و اختلاف تیپ در `ara_qtr_shadow_type_mismatch` شمرده میشود.
2. **`diagnoseType` در TS** اکنون میتواند `UNCLASSIFIED` برگرداند (با امتناع صریح در کارت). پیشتر بیصدا A/B بود.
3. **عدالت با کمتر از دو گروه:** `gap: null`، `verdict: 'insufficient'`.
4. **شناسهٔ اقدامها عوض شد:** `INT-001…` → `IV-P-ACCESS-USE`. اگر جایی بیرون از مخزن به شناسهٔ قدیمی تکیه دارد، باید بهروز شود. دادهٔ ذخیرهشدهٔ قبلی دستنخورده میماند.
5. **کلید `qtrSource` در نسخههای کارت:** اولین اجرا پس از ارتقا (و هر تغییر حالت) بخش «روند» را یک بار با «نسخه متفاوت است» میبندد.
6. **در حالت `kernel`:** اقدامهای `REJECT` فیلتر عدممداخله به انتهای سبد میروند؛ هشدارهای stop/warn به جملهٔ نهایی اضافه میشوند.
7. **kernel خاموش:** کارت با امتناع کامل `qtr` ساخته میشود؛ خطای ۵۰۰ نمیدهد و به عدد TS برنمیگردد.

## آزمونها

| مجموعه | نتیجه در محیط توسعه |
|---|---|
| `test_qtr_typology.py` | ۷۹/۷۹ |
| `test_safeguards_stability.py` | ۳۴/۳۴ |
| `test_text_fa.py` · `test_areal.py` (بخش ریاضی) | ۲۴/۲۴ · ۱۰/۱۰ (بخش هندسی به shapely نیاز دارد → CI) |
| `qtrBridge.test.ts` | ۱۴/۱۴ + ۱ آزمون یکپارچه با kernel واقعی (CI) |
| `decisionRunStore.qtr.test.ts` · `qtrShadowReport.test.ts` · `qtrMonitoring.test.ts` | ۲/۲ · ۳/۳ · ۶/۶ |
| `decisionEngines.test.ts` (۱۶ قدیمی + ۹ جدید) · `textParity.test.ts` | ۲۵/۲۵ · ۲۱/۲۱ |
| tsc 5.8.3 با tsconfig مخزن، مقایسه با `main` | ۰ خطای تازه |
| tsc با `strictNullChecks`، مقایسه با `main` | ۰ خطای تازه |

**اجرا نشده در محیط توسعه (پوشش در CI):** `test_kernel_service.py` روی سرور HTTP واقعی (منطق مسیرها جداگانه آزموده شد)، آزمون یکپارچهٔ `qtrBridge`، بخش هندسی `test_areal.py`، `npm run build` و بقیهٔ `test:all`.

## نحوهٔ بازبینی و اجرا
```bash
npm ci && python -m pip install -r kernel/requirements.txt
npm run lint
npm run kernel:test:qtr && python kernel/service/test_kernel_service.py
npm run test:qtr && npm run test:all
ARA_QTR_SOURCE=shadow npm run sci:server     # پیشفرض
ARA_QTR_SOURCE=kernel npm run sci:server     # بررسی دستی حالت kernel
npm run qtr:shadow-report                     # پس از چند اجرای سایه
```

## چکلیست بازبینی
**روششناسی**
- [ ] نگاشت نقش→گروه (`qtr_role_map_v1.json`) با جدول §۴ مشخصات یکی است (آزمون برابری با `algorithmIndicators.ts` سبز است).
- [ ] تصمیمهای Q-01 تا Q-05 درست اعمال شدهاند (جدول بخش ۵ راهنما).
- [ ] پیشفرضهای باز Q-06 تا Q-14 قابل قبولاند یا تصمیم جدید ثبت شده است.
- [ ] برچسب `calibrated:false` روی همهٔ آستانهها، ضرایب اولویت و معیارهای پایداری مانده است.

**صداقت عدد**
- [ ] هیچ مسیری null یا وضعیت غیرعددی را به ۰ تبدیل نمیکند (kernel: `Measurement` guard؛ TS: `numOrNull`، `isScore`).
- [ ] در حالت kernel، کارت V2، کارت داخلی، پایگاه اجراها و `/explain` عدد یکسان نشان میدهند.
- [ ] جملهٔ نهایی وقتی Q/T/R کامل نیست، حکم سهگانه نمیسازد.
- [ ] kernel خاموش ⇒ امتناع، نه عدد TS.

**سازگاری**
- [ ] مصرفکنندههای `qualityVerdict` و `trend` با null کار میکنند (UI، گزارش، مقایسهٔ محلات).
- [ ] تغییر شناسهٔ اقدامها برای یکپارچگیهای بیرونی مشکلی ایجاد نمیکند.
- [ ] `ARA_QTR_SOURCE` در محیط تولید تنظیم شده (یا پیشفرض `shadow` پذیرفته است).

**عملیات**
- [ ] CI سبز است (lint، test:typology، test:methodology، test:neighborhood، test:qtr، kernel، build).
- [ ] متریکهای `ara_qtr_*` در `/metrics` دیده میشوند.
- [ ] مسیرهای نوشتن `/qtr-monitoring/*` تحت قاعدهٔ نقش `analyst` (قاعدهٔ عمومی POST) پذیرفتنی است.

## گامهای بعد از merge
1. اجرای حالت سایه روی محلات تهران دارای کارت `PROVISIONAL` و بازبینی `npm run qtr:shadow-report`.
2. تصمیم گام ۶: تغییر پیشفرض به `kernel`.
3. اجرای `npm run data:access-ir` روی سرور داخل ایران (گام ۰).
4. پیمایش پایلوت (گام ۱۱) و کالیبراسیون (گام ۱۲).

## محدودیتهای شناختهشده
- با دادهٔ باز بهتنهایی K، Q، T و R صادر نمیشوند (رفتار درست).
- K برای G و R پس از حذف نقشهای تبدیل/بازتولید تکشاخصی است.
- کلید «خرم آباد» در `citySlug` پس از نرمالسازی هرگز مطابق نمیشود؛ برای حفظ شناسهها دستنخورده ماند.
- `services/mahalat-engine` و موتور میراثی P/B/N دستنخوردهاند.
