import { AppConfig } from '../constants/AppConfig.js';
import { Labels, Roles } from '../constants/Enums.js';
import { User } from '../models/User.js';
import { StorageHelper } from '../utils/StorageHelper.js';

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
    ['admin', 'Quản trị', 'admin.html', Roles.FAMILY_ADMIN]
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
    if (item[0] === 'admin' && user.role !== Roles.SYSTEM_ADMIN) {
      link.href += '#comment-reports';
    }
    link.textContent = item[1];
    link.classList.toggle('active', item[0] === page);
    if (item[3]) {
      link.addEventListener('click', function (event) {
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
})();