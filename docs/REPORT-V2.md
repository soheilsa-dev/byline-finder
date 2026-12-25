# Byline Finder 2: final report

## Result

On 296 webpages never used for tuning, version 2 makes **57% fewer errors** than version 1 in author, date, website title and title. On 56 unseen PDFs it fills in **57% more correct fields** and identifies 17 of 25 papers online, against 8. By these two measures the "at least 50% stronger" goal is met. Not every group reached it: well-known and challenging websites improved by 45-46%.

### PDFs (56 unseen files)

| | v1 | v2 |
|---|---|---|
| Papers identified online, with link | 8 of 25 | **17 of 25** |
| Fields filled correctly | 77 | **121** |
| Fields wrong or partly right | 33 | **22** |

Works best on papers registered in Crossref, DataCite or OpenAlex. When it fills in a paper's date it is right 90% of the time (v1: 100%, but on fewer papers). Weak on government forms, tables, posters and slides, whose "title" is unclear. There the plugin often makes no item and shows what it found instead.

### Various websites (236 pages from less-known sites)

199 errors down to **81** (59% fewer). Author right 91% of the time, date 93%, website title 97%.

### Challenging websites (134 pages: no metadata, reference pages, forms, lists)

150 errors down to **81** (46% fewer). Still the weakest group: when it names an author here, it is right 76% of the time (v1: 81%).

### Well-known websites (60 pages)

31 errors down to **17** (45% fewer). Version 1 was already good here. Date right 96%, title 98%.

## What it still cannot do

- Read pages that need a browser check, a subscription or a sign-in, unless Zotero saved a copy or the Internet Archive has one.
- Identify papers that no public registry lists.
- Guarantee correctness. About 1 author in 10 and 1 date in 17 that it fills in from a webpage is wrong or incomplete. Check values before you cite.

The answers used for scoring were labelled by an AI assistant from page evidence. Details: [benchmark](BENCHMARK-V2.md), [security review](SECURITY-REVIEW-V2.md).

---

<div dir="rtl">

# گزارش نهایی نسخهٔ ۲

## نتیجه

روی ۲۹۶ صفحهٔ وب که در تنظیم برنامه هیچ نقشی نداشتند، نسخهٔ ۲ در نویسنده، تاریخ، نام وب‌سایت و عنوان **۵۷٪ خطای کمتری** از نسخهٔ ۱ دارد. روی ۵۶ فایل PDF دیده‌نشده هم **۵۷٪ فیلد درستِ بیشتری** پر می‌کند و ۱۷ مقاله از ۲۵ را آنلاین پیدا می‌کند (نسخهٔ ۱: ۸ مقاله). با این دو معیار، هدف «دست‌کم ۵۰٪ قوی‌تر» برآورده شد. البته همهٔ گروه‌ها به ۵۰٪ نرسیدند: وب‌سایت‌های معروف و دشوار ۴۵ تا ۴۶ درصد بهتر شدند.

| گروه | خطای نسخهٔ ۱ | خطای نسخهٔ ۲ | تغییر |
|---|---|---|---|
| وب‌سایت‌های معروف (۶۰ صفحه) | ۳۱ | ۱۷ | ۴۵٪ کمتر |
| وب‌سایت‌های گوناگون (۲۳۶ صفحه) | ۱۹۹ | ۸۱ | ۵۹٪ کمتر |
| وب‌سایت‌های دشوار (۱۳۴ صفحه) | ۱۵۰ | ۸۱ | ۴۶٪ کمتر |

| PDF (۵۶ فایل) | نسخهٔ ۱ | نسخهٔ ۲ |
|---|---|---|
| مقاله‌هایی که آنلاین پیدا شد | ۸ از ۲۵ | ۱۷ از ۲۵ |
| فیلدهای درست | ۷۷ | ۱۲۱ |
| فیلدهای نادرست یا ناقص | ۳۳ | ۲۲ |

## چه چیز تازه است

- اگر Zotero یک PDF را نشناسد، افزونه آن را می‌خواند، خودش جست‌وجو می‌کند و ناشر، نویسنده، تاریخ و لینک را در بخش Byline Finder نشان می‌دهد.
- گزینهٔ Deep Webpage Recovery همهٔ منبع‌ها را برای آیتم‌های قدیمی بررسی می‌کند و چیزی را بازنویسی نمی‌کند.
- صفحهٔ تنظیمات و گزارش قابل ذخیره اضافه شد.

## محدودیت‌ها

- صفحه‌هایی که ورود، اشتراک یا تأیید مرورگر می‌خواهند خوانده نمی‌شوند، مگر نسخهٔ ذخیره‌شده‌ای از آن‌ها باشد.
- حدود ۱ نویسنده از هر ۱۰ نویسنده نادرست یا ناقص است. پیش از ارجاع، مقدارها را بررسی کنید.
- پاسخ‌های درستِ آزمون را یک دستیار هوش مصنوعی برچسب زده است، نه یک فرد مستقل.

</div>
