-- FILE 4/5: storage.sql - Kho ảnh món (ai cũng xem được, chỉ backend được upload)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
