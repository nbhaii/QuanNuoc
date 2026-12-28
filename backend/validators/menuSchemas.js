import { z } from 'zod';

const name = z.string().trim().min(1).max(120);
const description = z.string().trim().max(500).nullable().optional();
const sortOrder = z.number().int().min(0).max(100000).optional();

export const categoryCreateSchema = z.object({
  name,
  description,
  sort_order: sortOrder,
}).strict();

export const categoryUpdateSchema = categoryCreateSchema.extend({ is_active: z.boolean().optional() }).partial()
  .refine((value) => Object.keys(value).length > 0, 'EMPTY_UPDATE');

const variantSchema = z.object({
  name: z.string().trim().min(1).max(40),
  price: z.number().int().positive().max(100000000),
  sort_order: sortOrder,
}).strict();

export const productCreateSchema = z.object({
  name,
  category_id: z.string().uuid().nullable().optional(),
  description,
  image_url: z.string().trim().max(2000).nullable().optional(),
  is_available: z.boolean().optional(),
  allow_sugar_level: z.boolean().optional(),
  allow_ice_level: z.boolean().optional(),
  sort_order: sortOrder,
  variants: z.array(variantSchema).min(1).max(10),
}).strict().refine((value) => {
  const names = value.variants.map((variant) => variant.name.toLocaleLowerCase('vi'));
  return new Set(names).size === names.length;
}, 'DUPLICATE_VARIANT');

export const productUpdateSchema = z.object({
  name,
  category_id: z.string().uuid().nullable().optional(),
  description,
  image_url: z.string().trim().max(2000).nullable().optional(),
  is_available: z.boolean().optional(),
  allow_sugar_level: z.boolean().optional(),
  allow_ice_level: z.boolean().optional(),
  is_active: z.boolean().optional(),
  sort_order: sortOrder,
}).partial().strict().refine((value) => Object.keys(value).length > 0, 'EMPTY_UPDATE');

export const variantCreateSchema = variantSchema;
export const variantUpdateSchema = variantSchema.partial().extend({
  is_active: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'EMPTY_UPDATE');
