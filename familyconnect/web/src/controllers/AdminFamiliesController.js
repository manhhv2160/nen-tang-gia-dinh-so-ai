import { AuthGuard } from '../components/AuthGuard.js';
import { GenealogyService } from '../services/GenealogyService.js';

const body = document.getElementById('families-body');
const notice = document.getElementById('families-notice');

function row(...values) {
  const tr = document.createElement('tr');
  for (const value of values) {
    const td = document.createElement('td');
    if (value instanceof Node) td.append(value);
    else td.textContent = value ?? '';
    tr.append(td);
  }
  return tr;
}

async function loadFamilies() {
  if (!AuthGuard.require('SYSTEM_ADMIN')) return;

  try {
    const families = await new GenealogyService().listFamilies();
    if (!Array.isArray(families)) throw new TypeError('Phản hồi danh sách dòng họ không hợp lệ');
    body.replaceChildren();
    notice.textContent = '';
    if (!families.length) {
      body.append(row('', 'Chưa có dòng họ nào', '', '', ''));
      return;
    }

    for (const family of families) {
      const link = document.createElement('a');
      link.href = `tree.html?${new URLSearchParams({ family_id: family.family_id })}`;
      link.textContent = 'Xem cây';
      body.append(row(family.family_id, family.family_name, family.origin_place, family.description, link));
    }
  } catch (error) {
    body.replaceChildren();
    notice.textContent = error.message || 'Không tải được danh sách dòng họ.';
    notice.classList.add('error');
  }
}

loadFamilies();
