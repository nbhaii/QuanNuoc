import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('staff management API is authenticated and OWNER-only', async () => {
  const routes = await readFile(new URL('../routes/adminStaffRoutes.js', import.meta.url), 'utf8');
  assert.match(routes, /router\.use\(authenticate, requireRole\('OWNER'\)\)/);
  assert.match(routes, /router\.get\('\/', c\.listStaff\)/);
  assert.match(routes, /router\.post\('\/', c\.createStaff\)/);
  assert.match(routes, /router\.patch\('\/:id', c\.updateStaff\)/);
});

test('staff creation uses Supabase Auth Admin and creates STAFF profile only', async () => {
  const source = await readFile(new URL('../controllers/adminStaffController.js', import.meta.url), 'utf8');
  assert.match(source, /auth\.admin\.createUser/);
  assert.match(source, /email_confirm: true/);
  assert.match(source, /role: 'STAFF'/);
  assert.match(source, /auth\.admin\.deleteUser/);
  assert.doesNotMatch(source, /role:\s*parsed\.data\.role/);
});

test('staff updates prevent self-lockout and protect the last active owner', async () => {
  const source = await readFile(new URL('../controllers/adminStaffController.js', import.meta.url), 'utf8');
  assert.match(source, /SELF_ACCESS_CHANGE/);
  assert.match(source, /LAST_ACTIVE_OWNER/);
  assert.match(source, /\.eq\('role', 'OWNER'\)\.eq\('is_active', true\)/);
  assert.doesNotMatch(source, /\.delete\(/);
});

test('staff list returns profile data and maps email without exposing auth secrets', async () => {
  const source = await readFile(new URL('../controllers/adminStaffController.js', import.meta.url), 'utf8');
  assert.match(source, /auth\.admin\.listUsers/);
  assert.match(source, /emails\.get\(profile\.id\)/);
  assert.doesNotMatch(source, /password_hash|SUPABASE_SECRET_KEY/);
});

test('backend mounts the owner-only staff router', async () => {
  const source = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(source, /adminStaffRoutes/);
  assert.match(source, /app\.use\('\/api\/admin\/staff', adminStaffRoutes\)/);
});

test('staff page includes add, edit and lock controls with confirmation', async () => {
  const source = await readFile(new URL('../../frontend/admin/js/staff.js', import.meta.url), 'utf8');
  assert.match(source, /\/api\/admin\/staff/);
  assert.match(source, /data-toggle-staff/);
  assert.match(source, /confirm\(/);
  const page = await readFile(new URL('../../frontend/admin/staff.html', import.meta.url), 'utf8');
  assert.match(page, /name="password" type="password"/);
});

test('password reset is owner-only, validates password and uses Auth Admin', async () => {
  const routes = await readFile(new URL('../routes/adminStaffRoutes.js', import.meta.url), 'utf8');
  const controller = await readFile(new URL('../controllers/adminStaffController.js', import.meta.url), 'utf8');
  const page = await readFile(new URL('../../frontend/admin/staff.html', import.meta.url), 'utf8');
  const ui = await readFile(new URL('../../frontend/admin/js/staff.js', import.meta.url), 'utf8');
  assert.match(routes, /reset-password/);
  assert.match(controller, /auth\.admin\.updateUserById/);
  assert.match(controller, /SELF_PASSWORD_RESET/);
  assert.match(controller, /password: z\.string\(\)\.min\(8\)/);
  assert.match(page, /reset-password-dialog/);
  assert.match(ui, /data-reset-staff-password/);
});
