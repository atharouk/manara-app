-- منارة — تسجيل ذاتي للطلاب برمز دعوة
-- نفّذ هذا الملف من Supabase SQL Editor بعد schema.sql.
-- آمن لإعادة التنفيذ (idempotent).
-- لا يفتح التسجيل العام: الرمز وحده يسمح بإنشاء حساب، والدور دائماً student.

create table if not exists public.student_invites (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z0-9-]{6,40}$'),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  max_uses   integer not null default 1 check (max_uses between 1 and 100),
  uses       integer not null default 0 check (uses >= 0),
  active     boolean not null default true
);

alter table public.student_invites enable row level security;

drop policy if exists "teacher_all" on public.student_invites;
create policy "teacher_all" on public.student_invites
  for all to authenticated
  using (public.is_teacher())
  with check (public.is_teacher() and created_by = auth.uid());

revoke all on public.student_invites from anon;
grant select, insert, update, delete on public.student_invites to authenticated;

-- ---------- حجز/إطلاق الرمز ذرياً ----------
-- تُستخدم داخل الدالة SECURITY DEFINER فقط، ولا تُمنح للمتصفح مباشرة.
create or replace function public.claim_student_invite(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.student_invites
     set uses = uses + 1
   where code = upper(trim(coalesce(p_code, '')))
     and active
     and (expires_at is null or expires_at > now())
     and uses < max_uses;
  if found then return true; end if;
  return false;
end;
$$;

create or replace function public.release_student_invite(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.student_invites
     set uses = greatest(uses - 1, 0)
   where code = upper(trim(coalesce(p_code, '')));
end;
$$;

revoke all on function public.claim_student_invite(text) from public, anon, authenticated;
revoke all on function public.release_student_invite(text) from public, anon, authenticated;

-- ---------- إنشاء حساب الطالب من شاشة الدخول ----------
-- متاحة للعميل غير المسجّل لأنها طريقة التسجيل الوحيدة، لكنها مشروطة برمز صالح.
create or replace function public.self_register_student(
  p_name text, p_email text, p_password text, p_code text
) returns text
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_name       text := btrim(coalesce(p_name, ''));
  v_email      text := lower(btrim(coalesce(p_email, '')));
  v_password   text := coalesce(p_password, '');
  v_code       text := upper(btrim(coalesce(p_code, '')));
  v_uid        uuid;
  v_student_id text;
  v_claimed    boolean := false;
begin
  if length(v_name) < 2 or length(v_name) > 80 then
    raise exception 'الاسم يجب أن يكون بين 2 و80 حرفاً';
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'البريد الإلكتروني غير صالح';
  end if;
  if length(v_password) < 8 or length(v_password) > 128 then
    raise exception 'كلمة المرور يجب أن تكون 8 أحرف على الأقل';
  end if;
  if v_code !~ '^[A-Z0-9-]{6,40}$' then
    raise exception 'رمز الدعوة غير صالح';
  end if;

  v_claimed := public.claim_student_invite(v_code);
  if not v_claimed then
    raise exception 'رمز الدعوة غير صالح أو منتهٍ أو استُخدم عدد المرات المسموح';
  end if;

  if exists (select 1 from auth.users where email = v_email) then
    raise exception 'هذا البريد مستخدم بالفعل. سجّل الدخول أو استخدم بريداً آخر';
  end if;

  v_uid := gen_random_uuid();
  v_student_id := 'st-' || substr(replace(v_uid::text, '-', ''), 1, 16);

  -- نفس نمط الدالة create_student_account: الحقول النصية الفارغة ضرورية لـ GoTrue
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_user_meta_data, raw_app_meta_data,
    confirmation_token, recovery_token, email_change_token_new,
    email_change_token_current, reauthentication_token, phone_change_token,
    email_change, phone_change
  ) values (
    '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
    v_email, crypt(v_password, gen_salt('bf')), now(), now(), now(),
    jsonb_build_object('role', 'student', 'student_id', v_student_id, 'full_name', v_name),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
    '', '', '', '', '', '', '', ''
  );

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider,
    last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), v_uid, v_uid::text,
    jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  insert into public.students (id, name, level)
  values (v_student_id, v_name, 'مبتدئ');

  insert into public.user_roles (user_id, role, student_id, email)
  values (v_uid, 'student', v_student_id, v_email);

  return v_student_id;
exception when others then
  if v_claimed then
    perform public.release_student_invite(v_code);
  end if;
  raise;
end;
$$;

-- التسجيل قبل الدخول يحتاج anon، لكن الدالة لا تمنح سوى دور student ولا تعمل بلا رمز.
revoke all on function public.self_register_student(text, text, text, text) from public;
grant execute on function public.self_register_student(text, text, text, text) to anon, authenticated;
