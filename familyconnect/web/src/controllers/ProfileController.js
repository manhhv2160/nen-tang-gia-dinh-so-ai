import { AuthService } from '../services/AuthService.js';
import { StorageHelper } from '../utils/StorageHelper.js';
import { Labels } from '../constants/Enums.js';
import { AppConfig } from '../constants/AppConfig.js';

const authService = new AuthService();
const notice = document.getElementById('profile-notice');
const form = document.getElementById('profile-form');

function showNotice(msg, isError = false) {
  notice.textContent = msg;
  notice.classList.toggle('error', isError);
}

document.addEventListener('session-role-changed', () => {
  const role = StorageHelper.getRole();
  document.getElementById('p-role').value = Labels.Roles[role] || role || '';
});

async function initProfile() {
  const stored = StorageHelper.getUser();
  if (!stored || !stored.user_id) {
    window.location.replace(AppConfig.LOGIN_PAGE);
    return;
  }

  try {
    const user = await authService.getUserById(stored.user_id);
    document.getElementById('p-email').value = user.email || '';
    document.getElementById('p-role').value = Labels?.Roles?.[user.role] || user.role || '';
    document.getElementById('p-fullname').value = user.full_name || '';
    document.getElementById('p-created').value = user.created_at
      ? new Date(user.created_at).toLocaleString('vi-VN')
      : '';
  } catch (err) {
    showNotice(err.message || 'Không tải được thông tin cá nhân.', true);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const full_name = document.getElementById('p-fullname').value.trim();
    const current_password = document.getElementById('p-cur-pass').value;
    const new_password = document.getElementById('p-new-pass').value;

    try {
      const updated = await authService.updateProfile(stored.user_id, {
        full_name,
        current_password: current_password || undefined,
        new_password: new_password || undefined
      });
      StorageHelper.replaceSession({
        token: StorageHelper.getToken(),
        user: { ...StorageHelper.getUser(), full_name: updated.full_name }
      });
      document.getElementById('p-cur-pass').value = '';
      document.getElementById('p-new-pass').value = '';
      showNotice('Đã lưu cập nhật hồ sơ cá nhân thành công!');
    } catch (err) {
      showNotice(err.message || 'Cập nhật hồ sơ thất bại.', true);
    }
  });
}

initProfile();