# یکپارچه‌سازی هستهٔ Q/T/R با پلتفرم (طرح پیاده‌سازی — نسخهٔ ۷)

> **قاعدهٔ اصلی:** `kernel/` تنها منبع عدد است. لایهٔ TypeScript فقط می‌خواند، نمایش می‌دهد و امتناع را اعلام می‌کند.
> داده گمشده هرگز صفر نمی‌شود؛ هر عدد بی‌پوشش به `null` + دلیل در `abstentions` تبدیل می‌شود.

## ۱. چه چیزی اضافه شد

| لایه | فایل | نقش |
|---|---|---|
| هسته | `kernel/engine/qtr_typology.py` (`QTR-v0.6`) | K/Q/T/R جدا (§۵.۳)، K = میانگین ۸ سرمایه بدون نقش‌های تبدیل/بازتولید (Q-04)، تیپ K-T-R با `UNCLASSIFIED` (§۶)، پروفایل C-A-U-E-O + «کمبود پایه اول»، عدالت با امتناع (§۷.۴)، اولویت ۵ عاملی (§۹.۳)، دروازهٔ یادگیری S-I-F-A-M و D(t)/dD/dt (§۱۰)، SI/GI/IRI (§۱۳)، باند کسری‌امن |
| هسته | `kernel/engine/safeguards.py` | پنج فیلتر عدم‌مداخله (§۹.۴؛ ورودی نامعلوم = `REVIEW`) و سنجش شناسنامهٔ ده‌جزئی اقدام (§۹.۵) |
| هسته | `kernel/engine/stability.py` | بوت‌استرپ پیمایش + بازهٔ ۹۵٪ (ALT-3)، حساسیت L/U ±۱۰٪، حساسیت آستانهٔ ۴۰/۶۰، leave-one-out |
| هسته | `kernel/gis/areal.py` | تجمیع بلوک/پیکسل → محله؛ نسبت‌ها با Σصورت/Σمخرج، UTM، رد Web Mercator، `spatial_fit` |
| هسته | `kernel/text_fa.py` | نرمال‌سازی فارسی معادل بایت‌به‌بایت `server/neighborhood/text.ts` |
| رجیستری | `qtr_role_map_v1.json` (`QRM-v1.4`) | نقش/سرمایه/مرحلهٔ ۴۰ شاخص (استخراج خودکار ۱:۱ از `algorithmIndicators.ts`)، `k_basis`، آستانه‌ها |
| رجیستری | `priority_factors_v1.json` (`PF-v1.0`) | ثابت‌های مقیاس اولویت که پیش‌تر در `interventionMapper.ts` جاسازی شده بودند (برچسب ASSUMPTION) |
| رجیستری | `stability_criteria_v1.json` (`SC-v1.0`) | معیارهای پذیرش پایداری (Q-12، کالیبره‌نشده) |
| سرویس | `kernel/service/kernel_service.py` | `GET /v1/qtr/role-map` · `POST /v1/qtr/assess` · `/priority` · `/no-harm` · `/profile/validate` · `/stability` |
| سرور | `server/kernelQtrTypes.ts`، `server/kernelClient.ts` | قرارداد نوع و متدهای `qtrAssess/qtrNoHarm/qtrRoleMap/qtrStability` |
| سرور | `server/qtrBridge.ts` | توابع خالص: ساخت درخواست، تفسیر، امتناع‌ها، بازنویسی جملهٔ نهایی، اختلاف سایه |
| سرور | `server/neighborhood/orchestrator.ts` | فراخوانی kernel پیش از موتور TS (مستقل از آن)، سه حالت، فیلتر عدم‌مداخله، فیلد `card.qtr` |
| UI | `src/components/KernelQtrPanel.tsx`، `DecisionSupportPage.tsx` | پنل هسته؛ کارت امتیاز «صادر نشد» برای null؛ برچسب منبع عدد |
| اسکریپت | `scripts/official/split_blocks_to_hoods.py` | تقسیم مساحتی/دازیمتریک بلوک‌های سرشماری روی مرز محلات (گام ۷) |
| اسکریپت | `scripts/stability_report.py` | گزارش پایداری روی ورودی JSON یا تاریخچهٔ اجراها (گام ۱۰) |
| اسکریپت | `scripts/check_data_access_ir.py` | سنجش دسترسی منابع از داخل ایران → `docs/DATA_ACCESS_IR.md` (گام ۰) |

## ۲. اصلاحات «صفر جعلی» و fallback پنهان در لایهٔ TS (گام ۴)

| فایل | پیش از این | اکنون |
|---|---|---|
| `statusBands.ts::diagnoseType` | ۲۲ ترکیب تعریف‌نشده بی‌صدا `A` یا `B` | `'UNCLASSIFIED'` + امتناع صریح در کارت |
| `types.ts` | `DiagnosticType = A..E` | `+ 'UNCLASSIFIED'`؛ `JusticeGap.gap: number \| null`؛ `verdict + 'insufficient'`؛ `CapitalScore.insufficient` |
| `equityMapper.ts` | کمتر از ۲ گروه → `gap: 0, verdict: 'equal'` | `gap: null, verdict: 'insufficient'`؛ آستانه‌های ۱۰/۱۵/۲۰ با برچسب فرض |
| `capitalScoring.ts` | سرمایهٔ بی‌شاخص → `0, CRITICAL` بی‌نشان | همان جای‌نگهدار + `insufficient: true` (NaN مسیر legacy را می‌شکست) |
| `chainScoring.ts` | مرحلهٔ بی‌داده → ۰ | `averageChainStageOrNull` (null)؛ نسخهٔ قدیم `@deprecated` |
| `learningEngine.ts` | داده ناقص: «حاصل‌ضرب ÷ تعداد» (میانگین هندسی نیست)؛ مؤلفهٔ ۰ = گمشده | ریشهٔ n‌ام واقعی؛ ۰ = بحرانی؛ مؤلفهٔ ناسنجیده هرگز «عادی» نمی‌دهد |
| `learningEngine.ts::problemSolvingImbalance` | شاخهٔ dD/dt دست‌نیافتنی | پارامتر اختیاری `previousImbalance` و خروجی `trend` |
| `interventionMapper.ts` | ثابت‌های ۷۵/۴۰۰۰/۰٫۴/… پراکنده | `PRIORITY_FACTORS` (برابری با رجیستری در آزمون قفل شده؛ رفتار عددی بدون تغییر) |
| `decisionCard.ts` | `equityDataStatus` با هر ردیف (حتی ناکافی) = measured | فقط اگر دست‌کم یک شکاف عددی باشد |
| `qualityMetrics.ts` | — | `@deprecated`؛ فقط مسیر legacy/shadow |
| `reportGenerator.ts`، `EquityMap.tsx` | `toFixed` روی null | «—» و «صادر نشد» |

## ۳. سه حالت `ARA_QTR_SOURCE`

| حالت | Q/T/R کارت | تیپ کارت | جملهٔ نهایی | kernel خاموش |
|---|---|---|---|---|
| `shadow` (پیش‌فرض) | لایهٔ TS (مثل قبل) | لایهٔ TS (اکنون با `UNCLASSIFIED`) | TS | `card.qtr.available=false`؛ کارت بدون تغییر |
| `kernel` | فقط kernel؛ null = امتناع | فقط kernel (با دروازهٔ تیپ و قاعدهٔ D بدون عدالت) | سطرهای Q/T/R/تیپ از kernel؛ بقیه دست‌نخورده | امتناع کامل `qtr`؛ **بدون** افتادن به TS؛ خطای ۵۰۰ نمی‌دهد |
| `legacy` | TS | TS | TS | kernel فراخوانی نمی‌شود |

متریک‌ها: `ara_qtr_runs_total{source,available}`، `ara_qtr_shadow_runs_total{city}`، `ara_qtr_shadow_type_mismatch{city,ts,kernel}` روی `GET /metrics`.

**مهاجرت (گام ۵ → ۶):** با `shadow` روی محلات تهرانِ دارای کارت `PROVISIONAL` اجرا کنید، متریک اختلاف و `card.qtr.shadowTypeMismatch` را بازبینی کنید، سپس `ARA_QTR_SOURCE=kernel`. اختلاف زیاد **انتظار می‌رود**؛ نشان می‌دهد ضرایب ابداعی TS چقدر نتیجه را می‌ساختند.

## ۴. قرارداد `POST /v1/qtr/assess`

```json
{ "measurements": [{"indicator_code": "P4", "value": 71.2, "status": "OBSERVED"}],
  "groups": {"P4": {"زنان": 55, "مردان": 80}}, "group_n": {"P4": {"زنان": 40, "مردان": 52}},
  "safeguard_inputs": {"si": {"before": 120, "retained": 111}, "gi": {"women": 30, "men": 60}, "iri": {"internal": 6, "total": 10}},
  "learning": {"G": {"S": 70, "I": 65, "F": 35, "A": 70, "M": 80}},
  "problem_series": [["1401", 10, 8], ["1402", 14, 9]] }
```
- `value` امتیاز استانداردشدهٔ ۰..۱۰۰ «بالاتر = بهتر» است (همان `merged.get(code).score` در orchestrator). خارج از بازه → `400 INVALID_INPUT`.
- وضعیت غیرعددی با عدد → عدد دور ریخته می‌شود (هرگز ۰).
- خروجی: `K,Q,T,R,ktr_type` (هر کدام `Result` جدا)، `capitals`، `capitals_for_K`، `bands`، `levels`، `chain{stages,gaps,bottleneck}`، `equity`، `safeguards{SI,GI,IRI}`، `learning`، `problem_balance`، `versions`.

## ۵. تصمیم‌های اعمال‌شده و پیش‌فرض‌های باز

| # | وضعیت | اثر در کد |
|---|---|---|
| Q-01 غیرتجاری | ✅ | R5 (Ookla, CC BY-NC-SA) می‌ماند؛ کاربرد تجاری = حذف R5 |
| Q-02 مبنای ۴۰ کد | ✅ | `calc_run.py` (۴۱۹ کد) عمداً سیم‌کشی نشد تا دو تعریف Q در یک اجرا ننشیند |
| Q-03 آستانهٔ ۴۰/۶۰ | ✅ | `role_map.levels` |
| Q-04 K مستقل از T/R، حداقل ۶ از ۸، فقط G/R غایب | ✅ | `k_basis` (`QRM-v1.4`) |
| Q-05 فقط نقش اول | ✅ | `indicator_roles` |
| Q-06 ترکیب تعریف‌نشده | پیش‌فرض `UNCLASSIFIED` | `KTR_TYPES` |
| Q-07 n گروه / آستانهٔ نابرابری | n ≥ ۳۰؛ حکم متنی صادر نمی‌شود | `role_map.equity` |
| Q-08 ضعیف/بحرانی یادگیری | ۶۰/۴۰ | `role_map.learning_gate` |
| Q-09 IRI | proxy «سهم مسائل حل‌شدهٔ درونی»؛ `PENDING_VALIDATION` تا تأیید | `QTREngine.iri` |
| Q-10 موتور P/B/N و NeighborScope | دست‌نخورده | — |
| Q-11 برخورد کد گویه/شاخص | دست‌نخورده در `questionnaire_15.json`؛ پیشوند `Q15.` در APIهای آینده | — |
| Q-12 معیار پایداری | ۸۰٪ / ۱ پله / ۲۰٪ | `stability_criteria_v1.json` |
| Q-13 بلوک خارج تهران | ندارد؛ H1/H3 امتناع | `split_blocks_to_hoods.py` آماده |
| Q-14 گویهٔ O2 | خارج از امتیاز O | — |

## ۶. نقشهٔ راه — وضعیت گام‌ها

| گام | وضعیت در این تحویل |
|---|---|
| ۰ سنجش دسترسی از ایران | ابزار آماده (`npm run data:access-ir`)؛ باید روی سرور داخل ایران اجرا شود |
| ۱ qtr_typology + role map + آزمون | ✅ ۷۱/۷۱ |
| ۲ areal + آزمون | ✅ ریاضی ۱۰/۱۰؛ بخش هندسی در CI (shapely) |
| ۳ مسیر سرویس + کلاینت | ✅ |
| ۴ اصلاح صفر جعلی TS | ✅ |
| ۵ سیم‌کشی با `ARA_QTR_SOURCE=shadow` | ✅ |
| ۶ تغییر پیش‌فرض به `kernel` | منتظر بازبینی گزارش سایه توسط شما |
| ۷ تقسیم بلوک | ✅ اسکریپت؛ نیازمند `block_info*.xls` + `blockshp` |
| ۸ یادگیری/D(t)/SI/GI در کارت | ✅ در kernel و پنل؛ نمایش `WAITING_FOR_DATA` تا دادهٔ مداخله |
| ۹ فیلتر عدم‌مداخله | ✅ روی ۸ اقدام اول هر کارت (`noHarm`) |
| ۱۰ گزارش پایداری | ✅ `npm run stability:report -- <input>` |
| ۱۱ پیمایش پایلوت / ۱۲ کالیبراسیون | میدانی — خارج از کد |

## ۷. اجرا و آزمون

```bash
npm run kernel:test:qtr                 # Python: qtr_typology، safeguards+stability، text_fa، areal
python kernel/service/test_kernel_service.py
npm run test:qtr                        # TS: پل Q/T/R (+ kernel واقعی)، برابری فارسی، موتورهای legacy
npm run lint && npm run test:all
ARA_QTR_SOURCE=kernel npm run sci:server
python scripts/stability_report.py server/data/neighborhood-runs --from-history --out artifacts/stability_report.json
python scripts/official/split_blocks_to_hoods.py block_contract.csv blocks.geojson "mahalat/محلات رسمی شهرداری تهران (۳۹۱ محله).geojson"
```

## ۸. محدودیت‌های شناخته‌شده

1. با دادهٔ باز به‌تنهایی K، Q، T و R صادر **نمی‌شوند** (S، G و H شاخص باز ندارند؛ T و R حداکثر ۲ از ۹ و ۶). این رفتار درست است.
2. K برای G و R پس از حذف نقش‌های تبدیل/بازتولید تک‌شاخصی است (G4، R1) — شکننده.
3. آستانه‌های L/U، وزن‌ها، ۴۰/۶۰، ضرایب اولویت و معیارهای پایداری همگی `calibrated:false` هستند.
4. `services/mahalat-engine` (NeighborScope) و موتور میراثی P/B/N دست نخوردند (R-1، R-2).
5. در `text.ts::CITY_SLUGS` کلید «خرم آباد» پس از نرمال‌سازی (آ→ا) هرگز مطابق نمی‌شود؛ برای حفظ شناسه‌های موجود، نسخهٔ Python همین رفتار را تکرار می‌کند. اصلاح آن شناسهٔ محلات خرم‌آباد را عوض می‌کند و نیاز به تصمیم دارد.

## ۹. بازبینی TypeScript پیش از merge (۱۶ دسامبر ۲۰۲۶)

**روش:** کامپایلر واقعی TypeScript 5.8.3 با همان گزینههای `tsconfig.json` روی کل پروژه (۳۵۷ فایل)، یک بار روی `main` اصلی و یک بار روی نسخهٔ ارتقایافته؛ فقط خطاهای **تازه** شمرده شدند. `@types/node` و `@types/react` نصب بود؛ بستههای دیگر (express، lucide-react، leaflet و …) در محیط بازبینی نبودند و خطای «Cannot find module» آنها در هر دو نسخه یکسان است.

| بررسی | نتیجه |
|---|---|
| خطای نوع تازه نسبت به `main` | **۰** (پس از یک اصلاح — پایین) |
| حالت `strict` + `noUnusedLocals` روی ۱۱ فایل جدید/اصلاحشده | ۰ خطای تازه (۳ هشدار import بلااستفاده از قبل در `main` بود) |
| اجرای `decisionEngines.test.ts` (۱۶ قدیمی + ۸ جدید) | ۲۴/۲۴ |
| اجرای `qtrBridge.test.ts` (بخش خالص) | ۱۰/۱۰؛ آزمون یکپارچه با kernel واقعی در محیط بازبینی قابل اجرا نبود (نبود `process`/Python) |
| اجرای `textParity.test.ts` | ۲۱/۲۱ |

**باگ واقعی که کامپایلر پیدا کرد و اصلاح شد:** `groupNs` در مخزن «برچسب گروه → n» است (`channels.ts`، `perceptualSurvey.ts`)، اما kernel آن را «شاخص → گروه → n» میخواهد. نسخهٔ قبلی پل آن را دستنخورده میفرستاد؛ در Python `group_n.get(code)` همیشه `None` میشد و **فیلتر n≥۳۰ عدالت بیصدا کنار میرفت**. اکنون `buildQtrRequest` آن را به شکل درست باز میکند و گروه بدون n صریحاً ۰ میگیرد (حذف در kernel). آزمون رگرسیون اضافه شد.

**نکتههای رفتاری که باید بدانید:**
1. کلید `qtrSource` به `versions` کارت اضافه شد؛ پس **اولین اجرا پس از ارتقا** (و هر بار تغییر حالت) بخش «روند» را یک بار با امتناع «نسخه متفاوت است» میبندد. این عمدی است: اعداد دو منبع مقایسهپذیر نیستند.
2. در حالت `kernel`، اگر kernel تیپ صادر نکند، `engineCard.diagnosticType` برابر `'UNCLASSIFIED'` میشود (نوع `DecisionCard` تهیبودن را نمیپذیرد)؛ منبع حقیقت برای UI همان `card.engine.diagnosticType === null` + امتناعهاست.
3. در حالت `shadow` هم فیلتر عدممداخلهٔ kernel روی ۸ اقدام اول اجرا و برچسب `noHarm` افزوده میشود، اما ترتیب سبد فقط در حالت `kernel` عوض میشود.
4. `decisionRunStore` و `/api/decision-support/ai/explain` همچنان کارت TS را میخوانند (حالت kernel فقط کارت V2 و `engineCard` را بازنویسی میکند).

## ۱۰. تحویل دوم — پایش ایمنی و یادگیری، هشدارها، گزارش سایه و API (۱۶ دسامبر ۲۰۲۶)

### ۱۰.۱ کانال دادهٔ «پایش ایمنی و یادگیری» (گام ۸)
SI، GI، IRI، S-I-F-A-M و D(t) هیچ منبع باز ندارند؛ تا پیش از این تحویل kernel آنها را حساب میکرد ولی هیچ ورودیای به آن نمیرسید.

| بخش | فایل |
|---|---|
| ذخیره (JSONL افزایشی، ابطال بهجای حذف) | `server/survey/qtrMonitoring.ts` (`QMON-v1`) |
| API | `GET /api/decision-support/qtr-monitoring/schema` · `POST …/:id/records` · `POST …/:id/void` · `GET …/:id/summary` |
| رابط کاربری | برگهٔ «پایش ایمنی و یادگیری» در مرکز گردآوری داده (`QtrMonitoringPanel.tsx`) |
| اتصال | orchestrator خلاصه را به `safeguard_inputs`، `learning` و `problem_series` درخواست kernel میدهد |

قواعد تجمیع (هیچ عددی ساخته نمیشود):
- **SI:** آخرین ثبت هر مداخله؛ SI کل = Σماندگار ÷ Σهدف (میانگین نسبتها گرفته نمیشود).
- **GI:** جمع همهٔ شمارشهای آخرین دوره؛ خوانشهای همزمان (امنیت ادراکی، ساعت، سن، دسترسی) بهصورت پرچم به kernel میروند.
- **IRI:** جمع آخرین دوره؛ تا تأیید Q-09 وضعیت `PROXY`.
- **S-I-F-A-M:** آخرین ارزیابی هر سرمایه؛ هر پنج مؤلفه الزامی (۰..۱۰۰).
- **D(t):** یک مقدار برای هر دوره (آخرین ثبت برنده)، مرتب بر اساس دوره.

### ۱۰.۲ هشدارهای قاعدهمحور kernel (`QTR-v0.7`، `QRM-v1.5`)
`QTREngine.alerts` فقط از نتایج خود kernel ساخته میشود: `SI_STOP` (SI < ۰٫۹، همان قاعدهٔ توقف طرح ارزیابی)، `LEARNING_GATE` (قفل = warn، اختلال = stop)، `PROBLEM_IMBALANCE` (D>0؛ با dD>0 = warn)، `GI_CO_READS`، `K_PARTIAL`، `TYPE_PARTIAL`. آستانهٔ `GI_LOW` در مشخصات نیست و `null` مانده است. هشدارهای stop/warn در حالت `kernel` به انتهای جملهٔ نهایی اضافه میشوند؛ info فقط در پنل است.

### ۱۰.۳ گزارش حالت سایه (گام ۵ → ۶)
- تاریخچهٔ اجرا اکنون `tsType` و `kernelAvailable` را هم ثبت میکند.
- `server/qtrShadowReport.ts` + `npm run qtr:shadow-report` (خروجی JSON و Markdown) + `GET /api/decision-support/qtr/shadow-report[?format=md&since=&min=]`.
- محتوا: ماتریس اختلاف TS×kernel، سهم هر تیپ، تفکیک شهر، فهرست اختلافها، و «آمادگی فنی» (≥ ۳۰ محلهٔ قابل مقایسه و دسترسی kernel ≥ ۹۵٪). **آمادگی فنی حالت را عوض نمیکند**؛ تصمیم گام ۶ با مالک روششناسی است.

### ۱۰.۴ API مستقیم هسته
`/api/decision-support/qtr/status | role-map | assess | no-harm | stability | shadow-report` — دروازهٔ نازک روی kernel؛ نبود kernel = `503 KERNEL_UNAVAILABLE`، هرگز عدد جایگزین.

### ۱۰.۵ پنل هسته در صفحهٔ تصمیم
اکنون دروازهٔ یادگیری هر سرمایه، D(t)، هشدارها و وضعیت فیلتر عدممداخلهٔ هر اقدام را هم نشان میدهد.

### ۱۰.۶ آزمونها
| مجموعه | نتیجه |
|---|---|
| `test_qtr_typology.py` | ۷۹/۷۹ (+۸ آزمون هشدار) |
| `test_safeguards_stability.py` · `test_text_fa.py` · `test_areal.py` (ریاضی) | ۳۰/۳۰ · ۲۴/۲۴ · ۱۰/۱۰ |
| `qtrBridge.test.ts` | ۱۳/۱۳ (+ ۱ آزمون یکپارچه با kernel واقعی که در CI اجرا میشود) |
| `qtrMonitoring.test.ts` · `qtrShadowReport.test.ts` | ۶/۶ · ۳/۳ |
| `decisionEngines.test.ts` · `textParity.test.ts` | ۲۴/۲۴ · ۲۱/۲۱ |
| بررسی نوع کل پروژه با tsc 5.8.3 در برابر `main` | ۰ خطای تازه |

### ۱۰.۷ هنوز باز
- شناسهٔ مداخلهها در کارت پایدار نیست (موتور TS شمارهگذاری ترتیبی دارد)؛ پس SI ثبتشده هنوز به‌عنوان `si_forecast` به فیلتر عدممداخلهٔ همان اقدام وصل نمیشود. پیشنهاد: شناسهٔ پایدار `capital:transition:family`.
- `decisionRunStore` و `/ai/explain` هنوز کارت TS را میخوانند.
- گامهای ۱۱ و ۱۲ (پیمایش پایلوت و کالیبراسیون) میدانیاند.

## ۱۱. تحویل سوم — شناسهٔ پایدار اقدام، اتصال SI و یکدستی پایگاه اجراها (۱۶ دسامبر ۲۰۲۶)

### ۱۱.۱ شناسهٔ پایدار اقدام
`interventionMapper.ts::stableInterventionId` → `IV-<سرمایه>-<از>-<به>` (مثلاً `IV-P-ACCESS-USE`) بهجای `INT-001…`. شناسه دیگر به ترتیب سبد وابسته نیست؛ همان اقدام در اجراهای بعدی همان شناسه را دارد. اقدامهای کتابخانه همان شناسهٔ `intervention_library_v1.json` را نگه میدارند.

### ۱۱.۲ اتصال SI به فیلتر عدممداخلهٔ همان اقدام
- `safeguards.no_harm_filter` (`SAFE-v1.1`) پارامتر تازهٔ `si_observed` دارد: SI سنجیدهٔ **همین مداخله** < ۰٫۹ ⇒ F2 = `REJECT` («قاعدهٔ توقف»)؛ بر `si_forecast` مقدم است؛ خارج از ۰..۱ ⇒ `REVIEW`.
- `qtrBridge.buildNoHarmInputs` (خالص) SI هر اقدام را از `summarizeMonitoring().si.interventions` با شناسهٔ پایدار پیدا میکند؛ نبود داده = `null` (نه PASS).
- برگهٔ پایش، شناسهٔ اقدامهای کارت فعلی را پیشنهاد میدهد (datalist).

### ۱۱.۳ یکدستی پایگاه اجراها و `/explain` با هسته
- نوع `DecisionCard.qualityVerdict` اکنون `NullableQualityTriad` است و `qtrSource: 'ts' | 'kernel'` دارد (بهجای cast پنهان قبلی). کامپایلر با `strictNullChecks` همهٔ مصرفکنندهها را پیدا کرد و اصلاح شدند: `decisionRunStore`، `NeighborhoodComparison`، چیپ روند صفحهٔ تصمیم، `kernelShadowMode`.
- `DecisionRunStore.applyKernelQuality(runId, …)`: در حالت `kernel` کارت ذخیرهشده با اعداد هسته، تیپ، جملهٔ نهایی، روند و اهداف طرح ارزیابی بازنویسی میشود؛ نسخهٔ TS در `legacyQuality` برای ممیزی میماند.
- `computeTrend(…, source)`: فقط اجراهای **همان منبع عدد** مقایسه میشوند؛ اگر یکی از دو طرف بیعدد باشد ⇒ `direction: 'not_comparable'` و Δ = `null` (پیشتر NaN میشد).
- اهداف طرح ارزیابی در حالت kernel از اعداد هسته ساخته میشوند؛ برای جزء بیعدد: «پس از صدور Q».
- `POST /api/decision-support/explain` اکنون `runId` هم میپذیرد (کارت از پایگاه اجراها) و خلاصهٔ قطعی (`server/cardSummary.ts`) «—» و منبع عدد را صریح مینویسد؛ پاسخ فیلد `qtrSource` دارد.

### ۱۱.۴ آزمونها
| مجموعه | نتیجه |
|---|---|
| Python: qtr_typology · safeguards+stability · text_fa · areal | ۷۹/۷۹ · ۳۴/۳۴ (+۴ آزمون SI سنجیده) · ۲۴/۲۴ · ۱۰/۱۰ |
| TS: qtrBridge (+۱ آزمون یکپارچه در CI) · decisionRunStore.qtr · qtrShadowReport · qtrMonitoring · decisionEngines · textParity | ۱۴ · ۲ · ۳ · ۶ · ۲۵ · ۲۱ |
| tsc 5.8.3 با tsconfig مخزن در برابر `main` | ۰ خطای تازه |
| tsc با `strictNullChecks` در برابر `main` | ۰ خطای تازه (۳۲ = ۳۲) |
