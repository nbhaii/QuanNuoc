-- FILE 5/5: seed.sql - Chỉ tạo cấu hình mặc định, KHÔNG có dữ liệu giả.
insert into public.settings (key, value) values
  ('restaurant_info', '{"name":"","address":"","phone":"","logo_url":""}'),
  ('bank_info',       '{"bank_name":"","account_number":"","account_holder":""}'),
  ('telegram_config', '{"enabled":true}')
on conflict (key) do nothing;
