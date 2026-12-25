import { AuthGuard } from '../components/AuthGuard.js';
import { GenealogyService } from '../services/GenealogyService.js';

const $ = (id) => document.getElementById(id);

export class FamilyManagementController {
  constructor(service = new GenealogyService()) {
    this.service = service;
    this.families = [];
    this.familyId = '';
    this.isSystemAdmin = false;
    this.editingBranchId = '';
  }

  async init() {
    const user = AuthGuard.require('FAMILY_ADMIN');
    if (!user) return;
    this.isSystemAdmin = user.isSystemAdmin();
    $('add-family').hidden = !this.isSystemAdmin;
    $('delete-family').hidden = !this.isSystemAdmin;
    $('add-family').addEventListener('click', () => this.#openFamilyCreator());
    $('delete-family').addEventListener('click', () => this.#deleteFamily());
    $('add-branch').addEventListener('click', () => this.#openBranchEditor());
    $('family').addEventListener('change', () => {
      this.familyId = $('family').value;
      this.#renderFamily();
      this.#showMessage('', false);
      this.#loadBranches();
    });
    $('family-form').addEventListener('submit', (event) => this.#saveFamily(event));
    $('family-create-form').addEventListener('submit', (event) => this.#createFamily(event));
    $('branch-form').addEventListener('submit', (event) => this.#saveBranch(event));
    document.querySelectorAll('[data-close-dialog]').forEach((button) => {
      button.addEventListener('click', () => button.closest('dialog').close());
    });
    await this.#loadFamilies();
  }

  async #loadFamilies(selectedId = this.familyId) {
    try {
      const families = await this.service.listFamilies();
      if (!Array.isArray(families)) throw new TypeError('Phản hồi danh sách dòng họ không hợp lệ');
      this.families = families;
      const select = $('family');
      select.replaceChildren();
      families.forEach((family) => {
        const option = document.createElement('option');
        option.value = family.family_id;
        option.textContent = family.family_name;
        select.appendChild(option);
      });
      if (!families.length) {
        this.familyId = '';
        this.#renderFamily();
        $('branches-body').replaceChildren(this.#emptyRow('Chưa có nhánh họ.'));
        this.#showMessage(this.isSystemAdmin
          ? 'Chưa có dòng họ. Hãy tạo dòng họ mới để bắt đầu.'
          : 'Tài khoản chưa được liên kết với dòng họ nào.', false);
        return true;
      }

      const selected = families.find((family) => String(family.family_id) === String(selectedId)) ?? families[0];
      this.familyId = String(selected.family_id);
      select.value = this.familyId;
      this.#renderFamily();
      this.#showMessage('', false);
      return this.#loadBranches();
    } catch (error) {
      this.#showMessage(error.message, true);
      return false;
    }
  }

  #renderFamily() {
    const family = this.families.find((item) => String(item.family_id) === this.familyId);
    const form = $('family-form');
    form.elements.family_name.value = family?.family_name ?? '';
    form.elements.origin_place.value = family?.origin_place ?? '';
    form.elements.description.value = family?.description ?? '';
    $('family').disabled = !this.families.length;
    $('save-family').disabled = !family;
    $('delete-family').disabled = !family;
    $('add-branch').disabled = !family;
    form.querySelectorAll('input, textarea').forEach((field) => {
      field.disabled = !family;
    });
    $('branches-body').replaceChildren();
    document.dispatchEvent(new CustomEvent('family-selection-changed', { detail: this.familyId }));
  }

  async #loadBranches() {
    if (!this.familyId) return true;
    try {
      const branches = await this.service.listBranches(this.familyId);
      if (!Array.isArray(branches)) throw new TypeError('Phản hồi danh sách nhánh không hợp lệ');
      const body = $('branches-body');
      body.replaceChildren();
      if (!branches.length) {
        body.appendChild(this.#emptyRow('Dòng họ chưa có nhánh.'));
        return true;
      }
      branches.forEach((branch) => body.appendChild(this.#branchRow(branch)));
      return true;
    } catch (error) {
      this.#showMessage(error.message, true);
      return false;
    }
  }

  #branchRow(branch) {
    const row = document.createElement('tr');
    const name = document.createElement('td');
    const description = document.createElement('td');
    const actions = document.createElement('td');
    name.textContent = branch.branch_name;
    description.textContent = branch.description ?? '—';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'btn secondary small';
    edit.textContent = 'Sửa';
    edit.addEventListener('click', () => this.#openBranchEditor(branch));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn danger small';
    remove.textContent = 'Xóa';
    remove.addEventListener('click', () => this.#deleteBranch(branch));
    const buttons = document.createElement('div');
    buttons.className = 'row';
    buttons.append(edit, remove);
    actions.appendChild(buttons);
    row.append(name, description, actions);
    return row;
  }

  #emptyRow(message) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 3;
    cell.className = 'empty-cell';
    cell.textContent = message;
    row.appendChild(cell);
    return row;
  }

  async #saveFamily(event) {
    event.preventDefault();
    if (!this.familyId) return;
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const family = await this.service.updateFamily(this.familyId, {
        family_name: form.elements.family_name.value.trim(),
        origin_place: form.elements.origin_place.value.trim() || null,
        description: form.elements.description.value.trim() || null,
      });
      if (!family?.family_id) throw new TypeError('Phản hồi lưu dòng họ không hợp lệ');
      this.families = this.families.map((item) =>
        String(item.family_id) === String(family.family_id) ? family : item);
      $('family').selectedOptions[0].textContent = family.family_name;
      this.#renderFamily();
      this.#showMessage('Đã cập nhật thông tin dòng họ.', false);
    } catch (error) {
      this.#showMessage(error.message, true);
    } finally {
      submit.disabled = false;
    }
  }

  #openFamilyCreator() {
    $('family-create-form').reset();
    this.#clearFormError('family-create-error');
    $('family-create-dialog').showModal();
  }

  async #createFamily(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    this.#clearFormError('family-create-error');
    try {
      const family = await this.service.createFamily({
        family_name: form.elements.family_name.value.trim(),
        origin_place: form.elements.origin_place.value.trim() || null,
        description: form.elements.description.value.trim() || null,
      });
      if (!family?.family_id) throw new TypeError('Phản hồi tạo dòng họ không hợp lệ');
      $('family-create-dialog').close();
      const refreshed = await this.#loadFamilies(family.family_id);
      this.#showMessage(
        refreshed ? 'Đã tạo dòng họ.' : 'Đã tạo dòng họ nhưng không thể tải lại danh sách.',
        !refreshed,
      );
    } catch (error) {
      this.#showFormError('family-create-error', error);
    } finally {
      submit.disabled = false;
    }
  }

  async #deleteFamily() {
    const family = this.families.find((item) => String(item.family_id) === this.familyId);
    if (!family || !this.isSystemAdmin) return;
    if (!globalThis.confirm(`Xóa dòng họ "${family.family_name}"? Thao tác này không thể hoàn tác.`)) return;
    try {
      await this.service.removeFamily(this.familyId);
      const refreshed = await this.#loadFamilies('');
      this.#showMessage(
        refreshed ? 'Đã xóa dòng họ.' : 'Đã xóa dòng họ nhưng không thể tải lại danh sách.',
        !refreshed,
      );
    } catch (error) {
      this.#showMessage(error.message, true);
    }
  }

  #openBranchEditor(branch = null) {
    if (!this.familyId) return;
    const form = $('branch-form');
    form.reset();
    this.editingBranchId = branch ? String(branch.branch_id) : '';
    $('branch-dialog-title').textContent = branch ? 'Chỉnh sửa nhánh' : 'Thêm nhánh';
    if (branch) {
      form.elements.branch_name.value = branch.branch_name;
      form.elements.description.value = branch.description ?? '';
    }
    this.#clearFormError('branch-form-error');
    $('branch-dialog').showModal();
  }

  async #saveBranch(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    this.#clearFormError('branch-form-error');
    try {
      const changes = {
        branch_name: form.elements.branch_name.value.trim(),
        description: form.elements.description.value.trim() || null,
      };
      const branch = this.editingBranchId
        ? await this.service.updateBranch(this.editingBranchId, changes)
        : await this.service.createBranch({ ...changes, family_id: this.familyId });
      if (!branch?.branch_id) throw new TypeError('Phản hồi lưu nhánh không hợp lệ');
      $('branch-dialog').close();
      const refreshed = await this.#loadBranches();
      this.#showMessage(
        refreshed ? 'Đã lưu thông tin nhánh.' : 'Đã lưu nhánh nhưng không thể tải lại danh sách.',
        !refreshed,
      );
    } catch (error) {
      this.#showFormError('branch-form-error', error);
    } finally {
      submit.disabled = false;
    }
  }

  async #deleteBranch(branch) {
    if (!globalThis.confirm(`Xóa nhánh "${branch.branch_name}"? Thành viên trong nhánh sẽ không còn được gán nhánh.`)) return;
    try {
      await this.service.removeBranch(branch.branch_id);
      const refreshed = await this.#loadBranches();
      this.#showMessage(
        refreshed ? 'Đã xóa nhánh.' : 'Đã xóa nhánh nhưng không thể tải lại danh sách.',
        !refreshed,
      );
    } catch (error) {
      this.#showMessage(error.message, true);
    }
  }

  #showMessage(message, isError) {
    const notice = $('management-message');
    notice.textContent = message;
    notice.classList.toggle('error', isError);
  }

  #showFormError(id, error) {
    const notice = $(id);
    notice.textContent = error.message;
    notice.classList.add('error');
  }

  #clearFormError(id) {
    const notice = $(id);
    notice.textContent = '';
    notice.classList.remove('error');
  }
}

if (typeof document !== 'undefined') {
  new FamilyManagementController().init();
}
