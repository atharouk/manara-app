-- منارة — الحصص المباشرة (تدريس عن بعد)
-- نفّذ هذا الملف من: Supabase Dashboard > SQL Editor > New query
-- آمن لإعادة التنفيذ (idempotent).

create extension if not exists pgcrypto;

-- الحصص المجدولة: المعلّم فقط ينشئها ويعدّلها، والطلاب يقرأون ما يخصّهم.
create table if not exists public.live_classes (
  id           uuid primary key default gen_random_uuid(),
  teacher      uuid not null references auth.users(id) on delete cascade,
  title        text not null,
  lesson_id    text,
  target       text not null default 'all',
  starts_at    timestamptz not null,
  duration_min integer not null default 45 check (duration_min between 5 and 240),
  room_name    text not null unique check (room_name ~ '^[A-Za-z0-9_-]{6,64}$'),
  status       text not null default 'scheduled'
               check (status in ('scheduled', 'live', 'ended', 'cancelled')),
  created_at   timestamptz not null default now()
);

-- حضور الطلاب: سجل واحد لكل طالب في كل حصة.
create table if not exists public.live_attendance (
  class_id   uuid not null references public.live_classes(id) on delete cascade,
  student_id text not null references public.students(id) on delete cascade,
  joined_at  timestamptz not null default now(),
  left_at    timestamptz,
  primary key (class_id, student_id)
);

alter table public.live_classes    enable row level security;
alter table public.live_attendance enable row level security;

drop policy if exists "teacher_all" on public.live_classes;
drop policy if exists "student_read" on public.live_classes;
drop policy if exists "teacher_all" on public.live_attendance;
drop policy if exists "student_self" on public.live_attendance;

create policy "teacher_all" on public.live_classes
  for all to authenticated
  using (public.is_teacher())
  with check (public.is_teacher() and teacher = auth.uid());

create policy "student_read" on public.live_classes
  for select to authenticated
  using (target = 'all' or target = public.my_student_id());

create policy "teacher_all" on public.live_attendance
  for all to authenticated using (public.is_teacher()) with check (public.is_teacher());

create policy "student_self" on public.live_attendance
  for all to authenticated
  using (student_id = public.my_student_id())
  with check (student_id = public.my_student_id());

revoke all on public.live_classes    from anon;
revoke all on public.live_attendance from anon;

grant select, insert, update, delete on public.live_classes    to authenticated;
grant select, insert, update, delete on public.live_attendance to authenticated;
