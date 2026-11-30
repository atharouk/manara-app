-- منارة — تحسينات أمان إضافية (اختيارية لكن موصى بها)
-- نفّذ هذا الملف من Supabase SQL Editor بعد schema.sql / boards.sql / live_classes.sql.
-- الملف آمن لإعادة التنفيذ، لكنه يتوقف برسالة واضحة إذا كانت هناك بيانات قديمة تحتاج تنظيفاً.
-- راجع النسخة الاحتياطية قبل التنفيذ في الإنتاج.

-- ---------------------------------------------------------------------------
-- 1) حضور الحصص: لا يُسمح بحضور حصة لا تخص الطالب أو لم تبدأ بعد،
--    ولا يمكن تغيير هوية الحضور بعد إضافتها.
-- ---------------------------------------------------------------------------
drop policy if exists "student_self" on public.live_attendance;
drop policy if exists "student_read" on public.live_attendance;
drop policy if exists "student_insert" on public.live_attendance;
drop policy if exists "student_update" on public.live_attendance;
drop policy if exists "student_delete" on public.live_attendance;

create policy "student_read" on public.live_attendance
  for select to authenticated
  using (student_id = public.my_student_id());

create policy "student_insert" on public.live_attendance
  for insert to authenticated
  with check (
    student_id = public.my_student_id()
    and exists (
      select 1 from public.live_classes c
      where c.id = class_id
        and (c.target = 'all' or c.target = public.my_student_id())
        and c.status = 'live'
    )
  );

create policy "student_update" on public.live_attendance
  for update to authenticated
  using (student_id = public.my_student_id())
  with check (student_id = public.my_student_id());

create policy "student_delete" on public.live_attendance
  for delete to authenticated
  using (student_id = public.my_student_id());

create or replace function public.guard_attendance_identity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.student_id <> old.student_id or new.class_id <> old.class_id then
    raise exception 'لا يمكن تغيير هوية الحضور';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_attendance_identity() from public, anon;
drop trigger if exists attendance_identity_guard on public.live_attendance;
create trigger attendance_identity_guard before update on public.live_attendance
for each row execute function public.guard_attendance_identity();

-- ---------------------------------------------------------------------------
-- 2) ربط التلاوة بمسار التخزين الخاص بالطالب ومنع تكرار المسار.
--    إذا existed بيانات قديمة مخالفة، نظّفها أولاً ثم أعد تشغيل هذا القسم.
-- ---------------------------------------------------------------------------
do $$
declare bad text;
begin
  select storage_path into bad
  from public.recitations
  where split_part(storage_path, '/', 1) <> student_id
  limit 1;
  if bad is not null then
    raise exception 'مسار تلاوة لا يطابق student_id: %. نظّفه قبل المتابعة.', bad;
  end if;

  select storage_path into bad
  from public.recitations
  group by storage_path
  having count(*) > 1
  limit 1;
  if bad is not null then
    raise exception 'مسار تلاوة مكرر: %. احذف السجلات المكررة قبل المتابعة.', bad;
  end if;
end $$;

alter table public.recitations drop constraint if exists recitations_path_student_check;
alter table public.recitations add constraint recitations_path_student_check
  check (split_part(storage_path, '/', 1) = student_id) not valid;
alter table public.recitations validate constraint recitations_path_student_check;

create unique index if not exists recitations_storage_path_uidx
  on public.recitations (storage_path);

drop policy if exists "student_insert" on public.recitations;
create policy "student_insert" on public.recitations
  for insert to authenticated
  with check (
    student_id = public.my_student_id()
    and status = 'pending'
    and split_part(storage_path, '/', 1) = student_id
  );

create or replace function public.can_delete_recitation(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select split_part(p_path, '/', 1) = public.my_student_id()
     and not exists (
       select 1 from public.recitations r
       where r.storage_path = p_path and r.status not in ('pending', 'review')
     );
$$;

revoke all on function public.can_delete_recitation(text) from public, anon;
grant execute on function public.can_delete_recitation(text) to authenticated;

-- ---------------------------------------------------------------------------
-- ملاحظات مهمة لم تُطبّق تلقائياً لأنها تتغيّر سلوك التطبيق:
--   * إسناد المهام والإنجازات لا يزال قابلاً للكتابة من المتصفح. تشديده يتطلب
--     نقل كتابة completions إلى RPC/Trigger فقط، وتعديل app.js في المقابل.
--   * دوال إنشاء/حذف/إعادة تعيين كلمات مرور الطلاب متاحة للمعلّم في المتصفح.
--     نقلها إلى خادم موثوق يتطلب Edge Function جديدة أو صلاحية service_role.
--   * اختبار التلاوة يُقيّمه المتصفح؛ تشديده يتطلب جدول أسئلة/إجابات في DB
--     أو Edge Function تتحقق من الإجابات قبل منح الإنجاز.
-- ---------------------------------------------------------------------------
