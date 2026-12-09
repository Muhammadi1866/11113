-- Yuborilgan ma'lumotlar (submissions) o'zgarganda "notify" Edge Function'ni chaqiradi.
-- Oldin: Database → Extensions → pg_net yoqilgan bo'lsin.
-- Keyin quyidagi 2 qiymatni o'zingiznikiga almashtirib, shu faylni ishga tushiring.

create extension if not exists pg_net;

create table if not exists public.app_settings (key text primary key, value text not null);
alter table public.app_settings enable row level security;   -- siyosat yo'q = faqat service_role o'qiydi

insert into public.app_settings(key, value) values
  ('notify_url', 'https://<PROJECT-REF>.supabase.co/functions/v1/notify'),
  ('webhook_secret', '<WEBHOOK_SECRET bilan bir xil uzun tasodifiy satr>')
on conflict (key) do update set value = excluded.value;

create or replace function public.notify_submission() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_url text := (select value from public.app_settings where key = 'notify_url');
  v_secret text := (select value from public.app_settings where key = 'webhook_secret');
begin
  if v_url is null or v_url like '%<PROJECT-REF>%' then return new; end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
    body := jsonb_build_object(
      'type', tg_op,
      'record', to_jsonb(new),
      'old_record', case when tg_op = 'UPDATE' then to_jsonb(old) else null end)
  );
  return new;
end $$;

drop trigger if exists trg_notify_submission on public.submissions;
create trigger trg_notify_submission after insert or update of status on public.submissions
  for each row execute function public.notify_submission();
