import { AppConfig } from '../constants/AppConfig.js';
import { Labels, Roles } from '../constants/Enums.js';
import { User } from '../models/User.js';
import { StorageHelper } from '../utils/StorageHelper.js';
import { AuthService } from '../services/AuthService.js';

// Menu dùng chung: điền vào <aside id="sidebar"> và đánh dấu trang hiện tại theo <body data-page="...">.
(function () {
  var items = [
    ['dashboard', 'Tổng quan', 'dashboard.html'],
    ['family-management', 'Quản lý dòng họ', 'family-management.html', Roles.FAMILY_ADMIN],
    ['tree', 'Cây gia phả', 'tree.html', Roles.FAMILY_MEMBER],
    ['members', 'Danh bạ', 'members.html', Roles.FAMILY_MEMBER],
    ['feed', 'Bảng tin', 'feed.html', Roles.FAMILY_MEMBER],
    ['events', 'Sự kiện', 'events.html', Roles.FAMILY_MEMBER],
    ['heritage', 'Di sản số', 'heritage.html', Roles.FAMILY_MEMBER],
    ['profile', 'Hồ sơ cá nhân', 'profile.html'],
    ['admin', 'Quản trị', 'admin.html', Roles.SYSTEM_ADMIN]
  ];
  var storedUser = StorageHelper.getUser();
  var userData = storedUser && typeof storedUser === 'object' ? storedUser : {};
  if (!userData.role) userData.role = StorageHelper.getRole();
  var user = User.from(userData);
  var accessNotice;
  var noticeTimer;

  function showAccessNotice(requiredRole) {
    var requiredLabel = Labels.Roles[requiredRole] ?? requiredRole;
    accessNotice.textContent = `Khu vực này yêu cầu quyền ${requiredLabel} trở lên. Vai trò hiện tại: ${user.roleLabel}.`;
    accessNotice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () {
      accessNotice.hidden = true;
    }, 5000);
  }

  var box = document.getElementById('sidebar');
  if (!box) return;
  var page = document.body.getAttribute('data-page');
  box.innerHTML = '<div class="brand">FamilyConnect</div><nav></nav>';
  var nav = box.querySelector('nav');
  items.forEach(function (item) {
    var link = document.createElement('a');
    link.href = item[2];
    link.textContent = item[1];
    link.classList.toggle('active', item[0] === page);
    if (item[3]) {
      link.addEventListener('click', function (event) {
        user = User.from(StorageHelper.getUser() ?? { role: StorageHelper.getRole() });
        if (!user.hasRole(item[3])) {
          event.preventDefault();
          showAccessNotice(item[3]);
        }
      });
    }
    nav.appendChild(link);
  });

  accessNotice = document.createElement('div');
  accessNotice.className = 'access-notice';
  accessNotice.setAttribute('role', 'alert');
  accessNotice.setAttribute('aria-live', 'assertive');
  accessNotice.hidden = true;
  document.body.appendChild(accessNotice);

  var logout = document.createElement('a');
  logout.href = AppConfig.LOGIN_PAGE;
  logout.textContent = 'Đăng xuất';
  logout.addEventListener('click', function () {
    StorageHelper.clear();
  });
  box.appendChild(logout);

  // Pending guests can receive approval while this page is open.
  const auth = new AuthService();
  const checkRole = () => {
    if (!document.hidden && StorageHelper.isLoggedIn() && StorageHelper.getRole() === Roles.GUEST) {
      auth.refreshRole().catch(() => { /* retry on focus or next interval */ });
    }
  };
  document.addEventListener('session-role-changed', () => {
    user = User.from(StorageHelper.getUser());
    if (page === 'dashboard') globalThis.location.reload();
  });
  globalThis.addEventListener('focus', checkRole);
  document.addEventListener('visibilitychange', checkRole);
  globalThis.setInterval(checkRole, 15000);
  checkRole();
})();