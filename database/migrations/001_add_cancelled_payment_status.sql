-- Migration 001: thêm trạng thái thanh toán cancelled.
-- Chạy file này RIÊNG trước migration 002 và đợi lệnh hoàn tất/commit.
ALTER TYPE public.payment_status ADD VALUE IF NOT EXISTS 'cancelled';
