import { AuthGuard } from '../components/AuthGuard.js';
import { AuthService } from '../services/AuthService.js';
import { Labels } from '../constants/Enums.js';

const usersBody = document.getElementById('users-body');
const usersNotice = document.getElementById('users-notice');
const pendingList = document.getElementById('pending-users-list');
const authService = new AuthService();

const ASSIGNABLE_ROLES = ['GUEST', 'FAMILY_MEMBER', 'FAMILY_ADMIN'];

function setNotice(msg, isError = false) {
  if (!usersNotice) return;
  usersNotice.textContent = msg;
  usersNotice.classList.toggle('error', isError);
}

async function loadUsers() {
  if (!AuthGuard.require('SYSTEM_ADMIN')) return;

  try {
    setNotice('Đang tải danh sách tài khoản từ hệ thống...');
    const users = await authService.listUsers();
    usersBody.replaceChildren();
    if (pendingList) pendingList.replaceChildren();

    const guests = users.filter((u) => u.role === 'GUEST');
    if (pendingList) {
      if (!guests.length) {
        const li = document.createElement('li');
        li.className = 'muted';
        li.textContent = 'Không có tài khoản khách nào đang chờ duyệt.';
        pendingList.append(li);
      } else {
        for (const guest of guests) {
          const li = document.createElement('li');
          const info = document.createElement('span');
          info.textContent = `${guest.full_name} (${guest.email})`;

          const actions = document.createElement('span');
          actions.className = 'row';

          const approveBtn = document.createElement('button');
          approveBtn.type = 'button';
          approveBtn.className = 'btn small';
          approveBtn.textContent = 'Duyệt';
          approveBtn.addEventListener('click', async () => {
            try {
              await authService.verifyUser(guest.user_id);
              setNotice(`Đã duyệt tài khoản ${guest.full_name} thành Thành viên dòng họ.`);
              await loadUsers();
            } catch (err) {
              setNotice(err.message || 'Duyệt thất bại', true);
            }
          });

          const rejectBtn = document.createElement('button');
          rejectBtn.type = 'button';
          rejectBtn.className = 'btn danger small';
          rejectBtn.textContent = 'Xóa';
          rejectBtn.addEventListener('click', async () => {
            if (!confirm(`Xóa tài khoản ${guest.full_name}?`)) return;
            try {
              await authService.deleteUser(guest.user_id);
              setNotice(`Đã xóa tài khoản ${guest.full_name}.`);
              await loadUsers();
            } catch (err) {
              setNotice(err.message || 'Xóa thất bại', true);
            }
          });

          actions.append(approveBtn, rejectBtn);
          li.append(info, actions);
          pendingList.append(li);
        }
      }
    }

    for (const u of users) {
      const tr = document.createElement('tr');
      const tdId = document.createElement('td');
      tdId.textContent = u.user_id;

      const tdName = document.createElement('td');
      tdName.textContent = u.full_name;

      const tdEmail = document.createElement('td');
      tdEmail.textContent = u.email;

      const tdRole = document.createElement('td');
      const tdAction = document.createElement('td');

      if (u.role === 'SYSTEM_ADMIN') {
        tdRole.textContent = Labels?.Roles?.SYSTEM_ADMIN || 'Quản trị hệ thống';
      } else {
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Vai trò');
        for (const r of ASSIGNABLE_ROLES) {
          const opt = document.createElement('option');
          opt.value = r;
          opt.textContent = Labels?.Roles?.[r] || r;
          if (u.role === r) opt.selected = true;
          select.append(opt);
        }
        tdRole.append(select);

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn small';
        saveBtn.textContent = 'Lưu';
        saveBtn.addEventListener('click', async () => {
          try {
            await authService.updateUserRole(u.user_id, select.value);
            setNotice(`Đã cập nhật vai trò của ${u.full_name} thành ${Labels?.Roles?.[select.value] || select.value}.`);
            await loadUsers();
          } catch (err) {
            setNotice(err.message || 'Cập nhật vai trò thất bại', true);
          }
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn danger small';
        delBtn.style.marginLeft = '6px';
        delBtn.textContent = 'Xóa';
        delBtn.addEventListener('click', async () => {
          if (!confirm(`Bạn có chắc muốn xóa người dùng ${u.full_name}?`)) return;
          try {
            await authService.deleteUser(u.user_id);
            setNotice(`Đã xóa người dùng ${u.full_name}.`);
            await loadUsers();
          } catch (err) {
            setNotice(err.message || 'Xóa thất bại', true);
          }
        });

        tdAction.append(saveBtn, delBtn);
      }

      tr.append(tdId, tdName, tdEmail, tdRole, tdAction);
      usersBody.append(tr);
    }

    setNotice(`Đã tải ${users.length} tài khoản từ cơ sở dữ liệu.`);
  } catch (error) {
    setNotice(error.message || 'Không tải được danh sách người dùng.', true);
  }
}

loadUsers();