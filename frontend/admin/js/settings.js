const $settings = (selector) => document.querySelector(selector);
async function loadSettings() {
  try {
    const data = await api('GET', '/api/settings/public');
    const r = data.restaurant_info || {}, b = data.bank_info || {};
    $settings('#restaurant-name').value = r.name || '';
    $settings('#restaurant-address').value = r.address || '';
    $settings('#restaurant-phone').value = r.phone || '';
    $settings('#restaurant-logo').value = r.logo_url || '';
    $settings('#bank-name').value = b.bank_name || '';
    $settings('#bank-number').value = b.account_number || '';
    $settings('#bank-holder').value = b.account_holder || b.account_name || '';
    $settings('#bank-qr').value = b.qr_image_url || '';
  } catch (error) { $settings('#settings-message').textContent = error.message; }
}
$settings('#settings-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $settings('#settings-form button[type="submit"]');
  button.disabled = true;
  $settings('#settings-message').textContent = '';
  try {
    await api('PUT', '/api/admin/settings', {
      restaurant_info: {
        name: $settings('#restaurant-name').value.trim(),
        address: $settings('#restaurant-address').value.trim(),
        phone: $settings('#restaurant-phone').value.trim(),
        logo_url: $settings('#restaurant-logo').value.trim()
      },
      bank_info: {
        bank_name: $settings('#bank-name').value.trim(),
        account_number: $settings('#bank-number').value.trim(),
        account_holder: $settings('#bank-holder').value.trim(),
        qr_image_url: $settings('#bank-qr').value.trim()
      }
    });
    $settings('#settings-message').textContent = 'Đã lưu cấu hình.';
  } catch (error) {
    $settings('#settings-message').textContent = error.message;
  } finally { button.disabled = false; }
});
loadSettings();
