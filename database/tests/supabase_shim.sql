-- CHỈ để test trên PostgreSQL thường. KHÔNG chạy trên Supabase.
do $$ begin
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
create schema realtime;
create table realtime.sent (payload jsonb, event text, topic text);
create function realtime.send(p jsonb, e text, t text, private boolean) returns void
  language sql security definer as $$ insert into realtime.sent values (p, e, t) $$;
create publication supabase_realtime;
-- giả lập project Supabase đời cũ (tự cấp quyền) để chắc chắn lệnh REVOKE có tác dụng
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
