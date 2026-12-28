import { z } from 'zod';

export const orderSchema = z.object({
  order_type: z.literal('dine_in'),
  qr_token: z.string().regex(/^[a-f0-9]{32}$/i),
  client_request_id: z.string().min(8).max(100),
  session_id: z.string().uuid().optional(),
  payment_method: z.enum(['cash', 'bank_transfer']).default('cash'),
  note: z.string().max(500).optional().default(''),
  items: z.array(z.object({
    variant_id: z.string().uuid(),
    quantity: z.number().int().min(1).max(99),
    note: z.string().max(200).optional().default(''),
    sugar_level: z.enum(['0', '25', '50', '75', '100']).optional().default('100'),
    ice_level: z.enum(['0', '25', '50', '75', '100']).optional().default('100'),
    toppings: z.array(z.object({
      topping_id: z.string().uuid(),
      qty: z.number().int().min(1).max(5),
    }).strict()).max(10).optional().default([]),
  }).strict()).min(1).max(50),
});
