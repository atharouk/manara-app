-- منارة — التقرير الأسبوعي بالبريد
-- نفّذ هذا الملف من SQL Editor في Supabase بعد نشر دالة weekly-report.
-- الأسرار المطلوبة (Supabase → Edge Functions → Secrets):
--   RESEND_API_KEY, REPORT_FROM_EMAIL, REPORT_TEST_EMAIL (اختياري), REPORT_APP_URL (اختياري)
--   REPORT_CRON_SECRET (سر عشوائي لا يُكتب في هذا الملف ولا يُرفع إلى Git)
--
-- مهم: لا تستبدل <REPORT_CRON_SECRET> في هذا الملف أبداً. اضبط السر من سطر الأوامر
-- ثم احتفظ بالقيمة في Supabase Secrets فقط. مثال:
--   psql "$DATABASE_URL" -v cron_secret="$(openssl rand -hex 32)" \
--     -c "insert into public.weekly_report_config(name, secret) values ('cron', :'cron_secret') \
--         on conflict (name) do update set secret = excluded.secret;" \
--     -c "select extensions.cron.unschedule(jobid) from extensions.cron.job where jobname='manara-weekly-report';" \
--     -c "select extensions.cron.schedule('manara-weekly-report','0 15 * * 5', \$\$ ... \$\$);"
-- ثم ضع القيم التي أنشأتها في Supabase Secrets، ولا تشاركها مع أحد.

-- 1) الإضافات اللازمة للتجدولة واستدعاء الدالة
create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

-- 2) سجل لمنع إرسال التقرير نفسه أكثر من مرة في الأسبوع
create table if not exists public.weekly_report_logs (
  week_key  date not null,
  recipient text not null,
  sent_at   timestamptz not null default now(),
  primary key (week_key, recipient)
);
alter table public.weekly_report_logs enable row level security;
revoke all on public.weekly_report_logs from anon, authenticated;
-- لا توجد سياسات للمستخدمين العاديين: الدالة وحدها (service_role) تكتب وتقرأ السجل.

-- 3) سرّ الاستدعاء: ضع هنا نفس القيمة الموجودة في Supabase Secrets باسم REPORT_CRON_SECRET
create table if not exists public.weekly_report_config (
  name   text primary key,
  secret text not null
);
alter table public.weekly_report_config enable row level security;
revoke all on public.weekly_report_config from anon, authenticated;
-- أبقِ القيمة النموذجية كما هي في Git؛ اضبط السر الحقيقي من سطر الأوامر كما في أعلى الملف.
insert into public.weekly_report_config(name, secret)
values ('cron', '<REPORT_CRON_SECRET>')
on conflict (name) do nothing;

-- 4) جدولة كل جمعة 15:00 UTC = 18:00 بتوقيت الرياض
select extensions.cron.unschedule(jobid) from extensions.cron.job where jobname = 'manara-weekly-report';
select extensions.cron.schedule(
  'manara-weekly-report',
  '0 15 * * 5',
  $$
  select net.http_post(
    url := 'https://syvsimvfftznetlzdnkz.supabase.co/functions/v1/weekly-report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'sb_publishable_a-UApE3lnyX7-XwTAumb9Q_bqooocrL',
      'x-manara-cron', coalesce((select secret from public.weekly_report_config where name = 'cron'), '')
    ),
    body := '{}'::jsonb
  ) as request_id;
  $$
);

-- للتحقق من الجدولة:
-- select jobid, schedule, command from extensions.cron.job where jobname = 'manara-weekly-report';
-- لإرسال نسخة تجريبية فورية (إلى REPORT_TEST_EMAIL أو بريد المعلّم):
-- curl -X POST 'https://syvsimvfftznetlzdnkz.supabase.co/functions/v1/weekly-report' \
--   -H "apikey: sb_publishable_a-UApE3lnyX7-XwTAumb9Q_bqooocrL" \
--   -H "x-manara-cron: <REPORT_CRON_SECRET>" \   # استبدلها محلياً بالسر الحقيقي، لا تكتبها في هذا الملف
--   -H 'Content-Type: application/json' -d '{"test":true}'
