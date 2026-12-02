import { EnumHelper } from '../constants/Enums.js';
import { GenealogyService } from '../services/GenealogyService.js';
import { MemberProfile } from '../models/MemberProfile.js';
import { DateFormatter } from '../utils/DateFormatter.js';
import { GraphTreeParser } from '../utils/GraphTreeParser.js';
import { EnumBinder } from '../components/EnumBinder.js';
import { AuthGuard } from '../components/AuthGuard.js';

const RELATION_LABELS = Object.freeze({
  SELF: 'cùng một người',
  SPOUSE: 'vợ/chồng',
  PARENT: 'cha/mẹ',
  CHILD: 'con',
  SIBLING: 'anh/chị/em',
  GRANDPARENT: 'ông/bà',
  GRANDCHILD: 'cháu',
  UNCLE_AUNT: 'cô/chú/bác/cậu/dì',
  NIECE_NEPHEW: 'cháu gọi bằng cô/chú/bác/cậu/dì',
  COUSIN: 'anh/chị/em họ',
  OTHER: 'có quan hệ họ hàng',
  NONE: 'không tìm thấy quan hệ',
});

const PATH_STEP_LABELS = Object.freeze({
  PARENT: 'là con của',
  CHILD: 'là cha/mẹ của',
  SPOUSE: 'là vợ/chồng của',
});

export class GenealogyController {
  constructor(service = new GenealogyService()) {
    this.service = service;
    this.familyId = '';
    this.members = [];
    this.branches = [];
    this.edges = [];
    this.tree = null;
    this.selectedMemberId = '';
    this.canManage = false;
    this.editingMemberId = '';
    this.editingRelationshipId = '';
    this.editingMarriageId = '';
    this.treeScale = 1;
    this.memberLoadId = 0;
    this.treeLoadId = 0;
  }

  async initMembers() {
    const familySelect = document.getElementById('family');
    const message = document.getElementById('members-message');
    const requestedFamilyId = new URLSearchParams(globalThis.location.search).get('family_id');
    try {
      const families = await this.#loadFamilies(familySelect, requestedFamilyId);
      if (!families.length) {
        message.textContent = 'Tài khoản chưa có dòng họ để xem.';
        return;
      }

      const branchSelect = document.getElementById('branch');
      const render = () => this.#renderMembers();
      ['s', 'f-gen', 'f-loc', 'f-verified', 'branch'].forEach((id) => {
        document.getElementById(id).addEventListener('input', render);
        document.getElementById(id).addEventListener('change', render);
      });
      familySelect.addEventListener('change', async () => {
        this.familyId = familySelect.value;
        branchSelect.value = '';
        this.#updateFamilyInUrl();
        await this.#loadMemberData(branchSelect, message);
      });

      await this.#loadMemberData(branchSelect, message);
    } catch (error) {
      message.textContent = error.message;
      message.classList.add('error');
    }
  }

  async initTree() {
    const user = AuthGuard.require();
    if (!user) return;
    this.canManage = user.isFamilyAdmin();
    document.getElementById('tree-management').hidden = !this.canManage;
    if (this.canManage) this.#initManager();

    const familySelect = document.getElementById('family');
    const message = document.getElementById('tree-message');
    const query = new URLSearchParams(globalThis.location.search);
    const requestedFamilyId = query.get('family_id');
    this.selectedMemberId = query.get('member_id') ?? '';
    try {
      const families = await this.#loadFamilies(familySelect, requestedFamilyId);
      if (!families.length) {
        message.textContent = 'Tài khoản chưa có dòng họ để xem.';
        return;
      }

      const branchSelect = document.getElementById('branch');
      familySelect.addEventListener('change', async () => {
        this.familyId = familySelect.value;
        this.selectedMemberId = '';
        branchSelect.value = '';
        this.#updateFamilyInUrl();
        await this.#loadTree(branchSelect, message);
      });
      branchSelect.addEventListener('change', () => this.#loadTree(branchSelect, message));
      document.getElementById('relationship-query-form')
        .addEventListener('submit', (event) => this.#queryRelationship(event));
      document.getElementById('q').addEventListener('input', () => this.#searchTree());
      document.getElementById('zoom-in').addEventListener('click', () => this.#zoom(0.1));
      document.getElementById('zoom-out').addEventListener('click', () => this.#zoom(-0.1));
      document.getElementById('zoom-reset').addEventListener('click', () => {
        this.treeScale = 1;
        this.#applyTreeScale();
      });
      document.getElementById('tree-content').addEventListener('click', (event) => {
        const button = event.target.closest('[data-member-id]');
        if (button) this.#selectMember(button.dataset.memberId);
      });
      await this.#loadTree(branchSelect, message);
    } catch (error) {
      message.textContent = error.message;
      message.classList.add('error');
    }
  }

  #initManager() {
    document.getElementById('add-member').addEventListener('click', () => this.#openMemberEditor());
    document.getElementById('add-relationship').addEventListener('click', () => this.#openRelationshipEditor());
    document.getElementById('add-marriage').addEventListener('click', () => this.#openMarriageEditor());
    document.querySelectorAll('[data-close-dialog]').forEach((button) => {
      button.addEventListener('click', () => button.closest('dialog').close());
    });
    document.getElementById('member-form').addEventListener('submit', (event) => this.#saveMember(event));
    document.getElementById('relationship-form').addEventListener('submit', (event) => this.#saveRelationship(event));
    document.getElementById('marriage-form').addEventListener('submit', (event) => this.#saveMarriage(event));
  }

  #showManagerMessage(text, isError = false) {
    const message = document.getElementById('tree-management-message');
    message.textContent = text;
    message.classList.toggle('error', isError);
  }

  #showFormError(id, error) {
    const message = document.getElementById(id);
    message.textContent = error.message;
    message.classList.add('error');
  }

  #clearFormError(id) {
    const message = document.getElementById(id);
    message.textContent = '';
    message.classList.remove('error');
  }

  #populateMemberSelect(select, placeholder) {
    select.replaceChildren(this.#option('', placeholder));
    for (const member of this.members) {
      select.appendChild(this.#option(member.member_id, member.full_name));
    }
  }

  #populateRelationshipQueryMembers() {
    const fromSelect = document.getElementById('relation-from');
    const toSelect = document.getElementById('relation-to');
    const previousFrom = fromSelect.value;
    const previousTo = toSelect.value;
    this.#populateMemberSelect(fromSelect, 'Chọn thành viên');
    this.#populateMemberSelect(toSelect, 'Chọn thành viên');
    const memberIds = this.members.map((member) => member.member_id);
    fromSelect.value = memberIds.includes(previousFrom) ? previousFrom : (memberIds[0] ?? '');
    toSelect.value = memberIds.includes(previousTo)
      ? previousTo
      : (memberIds.find((memberId) => memberId !== fromSelect.value) ?? memberIds[0] ?? '');
    document.getElementById('relationship-query-form').querySelector('[type="submit"]').disabled =
      this.members.length === 0;
  }

  async #queryRelationship(event) {
    event.preventDefault();
    const fromId = document.getElementById('relation-from').value;
    const toId = document.getElementById('relation-to').value;
    const message = document.getElementById('relationship-query-message');
    const pathList = document.getElementById('relationship-query-path');
    const submit = event.currentTarget.querySelector('[type="submit"]');
    if (!fromId || !toId) return;
    submit.disabled = true;
    message.classList.remove('error');
    message.textContent = 'Đang tra cứu mối quan hệ...';
    pathList.replaceChildren();
    try {
      const result = await this.service.queryRelationship(fromId, toId);
      if (!result || !Array.isArray(result.path)) {
        throw new TypeError('Phản hồi truy vấn quan hệ không hợp lệ');
      }
      const fromName = this.#memberName(fromId);
      const toName = this.#memberName(toId);
      message.textContent = `${fromName} và ${toName}: ${RELATION_LABELS[result.relation] ?? result.relation}.`;
      if (result.relation !== 'NONE' && result.relation !== 'SELF') {
        const start = document.createElement('li');
        start.textContent = fromName;
        pathList.appendChild(start);
        let currentName = fromName;
        for (const step of result.path) {
          const item = document.createElement('li');
          const nextName = this.#memberName(step.member_id);
          item.textContent = `${currentName} ${PATH_STEP_LABELS[step.step] ?? step.step} ${nextName}`;
          pathList.appendChild(item);
          currentName = nextName;
        }
      }
    } catch (error) {
      message.textContent = error.message;
      message.classList.add('error');
    } finally {
      submit.disabled = this.members.length === 0;
    }
  }

  #openMemberEditor(memberId = '') {
    const form = document.getElementById('member-form');
    form.reset();
    this.editingMemberId = memberId ? String(memberId) : '';
    const branchSelect = form.elements.branch_id;
    branchSelect.replaceChildren(this.#option('', 'Không phân nhánh'));
    for (const branch of this.branches) {
      branchSelect.appendChild(this.#option(branch.branch_id, branch.branch_name));
    }
    this.#clearFormError('member-form-message');

    const title = document.getElementById('member-editor-title');
    const profile = this.editingMemberId
      ? this.members.find((member) => member.member_id === this.editingMemberId)
      : null;
    title.textContent = profile ? 'Chỉnh sửa thành viên' : 'Thêm thành viên';
    if (profile) {
      form.elements.full_name.value = profile.full_name;
      form.elements.gender.value = profile.gender;
      form.elements.date_of_birth.value = profile.date_of_birth?.slice(0, 10) ?? '';
      form.elements.date_of_death.value = profile.date_of_death?.slice(0, 10) ?? '';
      form.elements.generation.value = profile.generation ?? '';
      form.elements.branch_id.value = profile.branch_id ?? '';
      form.elements.occupation.value = profile.occupation ?? '';
      form.elements.education.value = profile.education ?? '';
      form.elements.address.value = profile.address ?? '';
      form.elements.bio.value = profile.bio ?? '';
    } else {
      form.elements.gender.value = 'OTHER';
    }
    document.getElementById('member-editor').showModal();
  }

  async #saveMember(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = (name) => form.elements[name].value.trim();
    const generation = value('generation');
    const changes = {
      full_name: value('full_name'),
      gender: value('gender'),
      date_of_birth: value('date_of_birth') || null,
      date_of_death: value('date_of_death') || null,
      generation: generation ? Number(generation) : null,
      branch_id: value('branch_id') || null,
      occupation: value('occupation') || null,
      education: value('education') || null,
      address: value('address') || null,
      bio: value('bio') || null,
    };
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    this.#clearFormError('member-form-message');
    try {
      const saved = this.editingMemberId
        ? await this.service.updateMember(this.editingMemberId, changes)
        : await this.service.createMember({ ...changes, family_id: this.familyId });
      if (!saved?.member_id) throw new TypeError('Phản hồi lưu thành viên không hợp lệ');
      this.selectedMemberId = String(saved.member_id);
      document.getElementById('member-editor').close();
      const refreshed = await this.#reloadTree();
      this.#showManagerMessage(
        refreshed ? 'Đã lưu thông tin thành viên.' : 'Đã lưu thành viên nhưng không thể tải lại cây gia phả.',
        !refreshed,
      );
    } catch (error) {
      this.#showFormError('member-form-message', error);
    } finally {
      submit.disabled = false;
    }
  }

  async #deleteMember(memberId, name) {
    if (!globalThis.confirm(`Xóa thành viên "${name}" khỏi gia phả?`)) return;
    try {
      await this.service.removeMember(memberId);
      this.selectedMemberId = '';
      const refreshed = await this.#reloadTree();
      this.#showManagerMessage(
        refreshed ? 'Đã xóa thành viên.' : 'Đã xóa thành viên nhưng không thể tải lại cây gia phả.',
        !refreshed,
      );
    } catch (error) {
      this.#showManagerMessage(error.message, true);
    }
  }

  #openRelationshipEditor(edge = null) {
    const form = document.getElementById('relationship-form');
    form.reset();
    this.editingRelationshipId = edge ? String(edge.relationship_id) : '';
    const parentSelect = form.elements.parent_member_id;
    const childSelect = form.elements.child_member_id;
    parentSelect.disabled = false;
    childSelect.disabled = false;
    this.#populateMemberSelect(parentSelect, 'Chọn cha/mẹ');
    this.#populateMemberSelect(childSelect, 'Chọn con');
    this.#clearFormError('relationship-form-message');
    document.getElementById('relationship-editor-title').textContent =
      this.editingRelationshipId ? 'Chỉnh sửa quan hệ cha-con' : 'Thêm quan hệ cha-con';
    if (edge) {
      parentSelect.value = String(edge.parent_member_id);
      childSelect.value = String(edge.child_member_id);
      parentSelect.disabled = true;
      childSelect.disabled = true;
      form.elements.relationship_type.value = edge.relationship_type;
    } else if (this.selectedMemberId) {
      parentSelect.value = this.selectedMemberId;
    }
    document.getElementById('relationship-editor').showModal();
  }

  async #saveRelationship(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const parentId = form.elements.parent_member_id.value;
    const childId = form.elements.child_member_id.value;
    if (!this.editingRelationshipId && parentId === childId) {
      this.#showFormError('relationship-form-message', new Error('Cha/mẹ và con phải là hai thành viên khác nhau.'));
      return;
    }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    this.#clearFormError('relationship-form-message');
    try {
      if (this.editingRelationshipId) {
        await this.service.updateRelationship(this.editingRelationshipId, {
          relationship_type: form.elements.relationship_type.value,
        });
      } else {
        await this.service.createRelationship({
          parent_member_id: parentId,
          child_member_id: childId,
          relationship_type: form.elements.relationship_type.value,
        });
      }
      document.getElementById('relationship-editor').close();
      const refreshed = await this.#reloadTree();
      this.#showManagerMessage(
        refreshed ? 'Đã lưu quan hệ cha-con.' : 'Đã lưu quan hệ nhưng không thể tải lại cây gia phả.',
        !refreshed,
      );
    } catch (error) {
      this.#showFormError('relationship-form-message', error);
    } finally {
      submit.disabled = false;
    }
  }

  async #deleteRelationship(edge) {
    const parent = this.#memberName(edge.parent_member_id);
    const child = this.#memberName(edge.child_member_id);
    if (!globalThis.confirm(`Xóa quan hệ cha-con ${parent} → ${child}?`)) return;
    try {
      await this.service.removeRelationship(edge.relationship_id);
      const refreshed = await this.#reloadTree();
      this.#showManagerMessage(
        refreshed ? 'Đã xóa quan hệ cha-con.' : 'Đã xóa quan hệ nhưng không thể tải lại cây gia phả.',
        !refreshed,
      );
    } catch (error) {
      this.#showManagerMessage(error.message, true);
    }
  }

  #openMarriageEditor(edge = null) {
    const form = document.getElementById('marriage-form');
    form.reset();
    this.editingMarriageId = edge ? String(edge.marriage_id) : '';
    const firstSelect = form.elements.spouse_1_member_id;
    const secondSelect = form.elements.spouse_2_member_id;
    firstSelect.disabled = false;
    secondSelect.disabled = false;
    this.#populateMemberSelect(firstSelect, 'Chọn thành viên');
    this.#populateMemberSelect(secondSelect, 'Chọn thành viên');
    this.#clearFormError('marriage-form-message');
    document.getElementById('marriage-editor-title').textContent =
      this.editingMarriageId ? 'Chỉnh sửa hôn nhân' : 'Thêm hôn nhân';
    if (edge) {
      firstSelect.value = String(edge.spouse_1_member_id);
      secondSelect.value = String(edge.spouse_2_member_id);
      firstSelect.disabled = true;
      secondSelect.disabled = true;
      form.elements.marriage_date.value = edge.marriage_date?.slice(0, 10) ?? '';
      form.elements.status.value = edge.status;
    } else if (this.selectedMemberId) {
      firstSelect.value = this.selectedMemberId;
    }
    document.getElementById('marriage-editor').showModal();
  }

  async #saveMarriage(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const firstId = form.elements.spouse_1_member_id.value;
    const secondId = form.elements.spouse_2_member_id.value;
    if (!this.editingMarriageId && firstId === secondId) {
      this.#showFormError('marriage-form-message', new Error('Hai vợ/chồng phải là hai thành viên khác nhau.'));
      return;
    }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    this.#clearFormError('marriage-form-message');
    try {
      if (this.editingMarriageId) {
        await this.service.updateMarriage(this.editingMarriageId, {
          marriage_date: form.elements.marriage_date.value || null,
          status: form.elements.status.value,
        });
      } else {
        await this.service.createMarriage({
          spouse_1_member_id: firstId,
          spouse_2_member_id: secondId,
          marriage_date: form.elements.marriage_date.value || null,
          status: form.elements.status.value,
        });
      }
      document.getElementById('marriage-editor').close();
      const refreshed = await this.#reloadTree();
      this.#showManagerMessage(
        refreshed ? 'Đã lưu thông tin hôn nhân.' : 'Đã lưu hôn nhân nhưng không thể tải lại cây gia phả.',
        !refreshed,
      );
    } catch (error) {
      this.#showFormError('marriage-form-message', error);
    } finally {
      submit.disabled = false;
    }
  }

  async #deleteMarriage(edge) {
    const first = this.#memberName(edge.spouse_1_member_id);
    const second = this.#memberName(edge.spouse_2_member_id);
    if (!globalThis.confirm(`Xóa quan hệ hôn nhân giữa ${first} và ${second}?`)) return;
    try {
      await this.service.removeMarriage(edge.marriage_id);
      const refreshed = await this.#reloadTree();
      this.#showManagerMessage(
        refreshed ? 'Đã xóa quan hệ hôn nhân.' : 'Đã xóa hôn nhân nhưng không thể tải lại cây gia phả.',
        !refreshed,
      );
    } catch (error) {
      this.#showManagerMessage(error.message, true);
    }
  }

  async #reloadTree() {
    const branchSelect = document.getElementById('branch');
    branchSelect.value = '';
    return this.#loadTree(branchSelect, document.getElementById('tree-message'));
  }

  #memberName(memberId) {
    return this.members.find((member) => member.member_id === String(memberId))?.full_name ?? `#${memberId}`;
  }

  async #loadFamilies(select, requestedId) {
    const families = await this.service.listFamilies();
    if (!Array.isArray(families)) throw new TypeError('Phản hồi danh sách dòng họ không hợp lệ');
    select.replaceChildren();
    for (const family of families) {
      const option = document.createElement('option');
      option.value = family.family_id;
      option.textContent = family.family_name;
      select.appendChild(option);
    }
    if (!families.length) {
      select.disabled = true;
      return families;
    }
    this.familyId = families.some((family) => String(family.family_id) === requestedId)
      ? requestedId
      : String(families[0].family_id);
    select.value = this.familyId;
    return families;
  }

  async #loadMemberData(branchSelect, message) {
    const requestId = ++this.memberLoadId;
    message.classList.remove('error');
    message.textContent = 'Đang tải danh bạ...';
    branchSelect.disabled = true;
    this.members = [];
    this.branches = [];
    document.getElementById('members-list').replaceChildren();
    branchSelect.replaceChildren(this.#option('', 'Tất cả nhánh'));
    try {
      const [members, branches] = await Promise.all([
        this.service.listAllMembers(this.familyId),
        this.service.listBranches(this.familyId),
      ]);
      if (requestId !== this.memberLoadId) return;
      if (!Array.isArray(branches)) throw new TypeError('Phản hồi danh sách nhánh không hợp lệ');
      this.members = members.map((member) => new MemberProfile(member));
      this.branches = branches;
      this.#populateBranches(branchSelect);
      this.#populateMemberFilters();
      this.#renderMembers();
    } catch (error) {
      if (requestId === this.memberLoadId) {
        message.textContent = error.message;
        message.classList.add('error');
      }
    } finally {
      if (requestId === this.memberLoadId) branchSelect.disabled = false;
    }
  }

  #populateBranches(select) {
    const selected = select.value;
    select.replaceChildren(this.#option('', 'Tất cả nhánh'));
    for (const branch of this.branches) {
      select.appendChild(this.#option(branch.branch_id, branch.branch_name));
    }
    if (this.branches.some((branch) => String(branch.branch_id) === selected)) select.value = selected;
  }

  #populateMemberFilters() {
    const generations = [...new Set(this.members.map((member) => member.generation).filter(Boolean))]
      .sort((a, b) => a - b);
    const locations = [...new Set(this.members.map((member) => member.address).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'vi'));
    const generationSelect = document.getElementById('f-gen');
    const locationSelect = document.getElementById('f-loc');
    const generationValue = generationSelect.value;
    const locationValue = locationSelect.value;
    generationSelect.replaceChildren(this.#option('', 'Tất cả thế hệ'));
    locationSelect.replaceChildren(this.#option('', 'Tất cả nơi ở'));
    generations.forEach((value) => generationSelect.appendChild(this.#option(value, `Thế hệ ${value}`)));
    locations.forEach((value) => locationSelect.appendChild(this.#option(value, value)));
    generationSelect.value = generations.includes(Number(generationValue)) ? generationValue : '';
    locationSelect.value = locations.includes(locationValue) ? locationValue : '';
  }

  #renderMembers() {
    const body = document.getElementById('members-list');
    const search = document.getElementById('s').value.trim().toLocaleLowerCase('vi');
    const generation = document.getElementById('f-gen').value;
    const location = document.getElementById('f-loc').value;
    const verified = document.getElementById('f-verified').value;
    const branchId = document.getElementById('branch').value;
    const branchNames = new Map(this.branches.map((branch) => [String(branch.branch_id), branch.branch_name]));
    const filtered = this.members.filter((member) => {
      const searchable = [member.full_name, member.occupation, member.address]
        .some((value) => value?.toLocaleLowerCase('vi').includes(search));
      return searchable
        && (!generation || String(member.generation) === generation)
        && (!location || member.address === location)
        && (verified === '' || String(member.is_verified) === verified)
        && (!branchId || member.branch_id === branchId);
    });

    body.replaceChildren();
    for (const member of filtered) {
      const row = document.createElement('tr');
      row.append(
        this.#cell(member.full_name),
        this.#cell(EnumHelper.label('Gender', member.gender)),
        this.#cell(DateFormatter.formatDate(member.date_of_birth)),
        this.#cell(member.generation ?? '—'),
        this.#cell(member.occupation ?? '—'),
        this.#cell(member.address ?? '—'),
      );
      const statusCell = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = member.is_verified ? 'badge ok' : 'badge warn';
      badge.textContent = member.is_verified ? 'Đã xác minh' : 'Chờ duyệt';
      statusCell.appendChild(badge);
      row.appendChild(statusCell);
      const linkCell = document.createElement('td');
      const link = document.createElement('a');
      const params = new URLSearchParams({ family_id: this.familyId, member_id: member.member_id });
      link.href = `tree.html?${params}`;
      link.textContent = 'Xem trên cây';
      linkCell.appendChild(link);
      row.appendChild(linkCell);
      body.appendChild(row);
    }

    const message = document.getElementById('members-message');
    message.classList.remove('error');
    message.textContent = `${filtered.length} / ${this.members.length} thành viên`
      + (branchId && branchNames.has(branchId) ? ` · ${branchNames.get(branchId)}` : '');
    if (!filtered.length) {
      const row = document.createElement('tr');
      const cell = this.#cell(this.members.length ? 'Không tìm thấy thành viên phù hợp.' : 'Dòng họ chưa có thành viên.');
      cell.colSpan = 8;
      cell.className = 'empty-cell';
      row.appendChild(cell);
      body.appendChild(row);
    }
  }

  async #loadTree(branchSelect, message) {
    const requestId = ++this.treeLoadId;
    message.classList.remove('error');
    message.textContent = 'Đang tải cây gia phả...';
    branchSelect.disabled = true;
    document.getElementById('tree-content').replaceChildren();
    document.getElementById('member-detail').replaceChildren();
    document.getElementById('relationship-query-message').textContent = '';
    document.getElementById('relationship-query-message').classList.remove('error');
    document.getElementById('relationship-query-path').replaceChildren();
    try {
      const [branches, graph, profiles, fullGraph] = await Promise.all([
        this.service.listBranches(this.familyId),
        this.service.getTree(this.familyId, branchSelect.value),
        this.service.listAllMembers(this.familyId),
        this.canManage && branchSelect.value
          ? this.service.getTree(this.familyId)
          : Promise.resolve(null),
      ]);
      if (requestId !== this.treeLoadId) return false;
      if (!Array.isArray(branches)) throw new TypeError('Phản hồi danh sách nhánh không hợp lệ');
      if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
        throw new TypeError('Phản hồi cây gia phả không hợp lệ');
      }
      if (!Array.isArray(profiles)) throw new TypeError('Phản hồi danh sách thành viên không hợp lệ');
      if (fullGraph && (!Array.isArray(fullGraph.nodes) || !Array.isArray(fullGraph.edges))) {
        throw new TypeError('Phản hồi cây gia phả không hợp lệ');
      }
      this.branches = branches;
      this.edges = fullGraph?.edges ?? graph.edges;
      this.members = profiles.map((profile) => new MemberProfile(profile));
      this.#populateRelationshipQueryMembers();
      this.#populateBranches(branchSelect);
      const profileById = new Map(profiles.map((profile) => [String(profile.member_id), profile]));
      graph.nodes = graph.nodes.map((node) => ({ ...profileById.get(String(node.member_id)), ...node }));
      this.tree = GraphTreeParser.parse(graph);
      this.#renderTree();
      const selectedId = this.tree.nodes.has(this.selectedMemberId)
        ? this.selectedMemberId
        : this.tree.roots[0]?.member_id;
      if (selectedId) this.#selectMember(selectedId);
      else this.#renderEmptyTree();
      this.#searchTree();
      return true;
    } catch (error) {
      if (requestId === this.treeLoadId) {
        document.getElementById('tree-content').replaceChildren();
        document.getElementById('member-detail').replaceChildren();
        message.textContent = error.message;
        message.classList.add('error');
      }
      return false;
    } finally {
      if (requestId === this.treeLoadId) branchSelect.disabled = false;
    }
  }

  #renderTree() {
    const content = document.getElementById('tree-content');
    content.replaceChildren();
    if (!this.tree?.roots.length) {
      this.#renderEmptyTree();
      return;
    }

    const list = document.createElement('ul');
    const visited = new Set();
    for (const root of this.tree.roots) {
      const item = this.#renderNode(root, visited);
      if (item) list.appendChild(item);
    }
    content.appendChild(list);
    this.#applyTreeScale();
  }

  #renderNode(node, visited) {
    if (visited.has(node.member_id)) return null;
    visited.add(node.member_id);
    const item = document.createElement('li');
    const profile = node.profile;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `node ${profile.gender === 'MALE' ? 'male' : profile.gender === 'FEMALE' ? 'female' : ''}`;
    button.dataset.memberId = profile.member_id;
    button.append(document.createTextNode(profile.full_name));
    const detail = document.createElement('small');
    detail.textContent = `${DateFormatter.formatLifeDates(profile.date_of_birth, profile.date_of_death)} · ${DateFormatter.formatGeneration(profile.generation)}`;
    button.appendChild(detail);
    if (node.relationship_type === 'ADOPTED') {
      const adopted = document.createElement('small');
      adopted.className = 'tree-relation';
      adopted.textContent = EnumHelper.label('RelationshipTypes', 'ADOPTED');
      button.appendChild(adopted);
    }
    item.appendChild(button);

    if (node.spouses.length) {
      const spouseGroup = document.createElement('div');
      spouseGroup.className = 'tree-spouses';
      for (const { node: spouseNode } of node.spouses) {
        const spouse = document.createElement('button');
        spouse.type = 'button';
        spouse.className = 'tree-spouse';
        spouse.dataset.memberId = spouseNode.member_id;
        spouse.textContent = `Vợ/chồng: ${spouseNode.profile.full_name}`;
        spouseGroup.appendChild(spouse);
      }
      item.appendChild(spouseGroup);
    }

    const children = [];
    for (const child of node.children) {
      const childItem = this.#renderNode(child, visited);
      if (childItem) children.push(childItem);
    }
    if (children.length) {
      const childList = document.createElement('ul');
      childList.append(...children);
      item.appendChild(childList);
    }
    return item;
  }

  #renderEmptyTree() {
    const content = document.getElementById('tree-content');
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'Chưa có dữ liệu cây cho dòng họ hoặc nhánh này.';
    content.replaceChildren(empty);
    document.getElementById('tree-message').textContent = '';
    document.getElementById('member-detail').replaceChildren();
  }

  #selectMember(memberId) {
    const node = this.tree?.nodes.get(String(memberId));
    if (!node) return;
    this.selectedMemberId = node.member_id;
    document.querySelectorAll('#tree-content [data-member-id]').forEach((button) => {
      button.classList.toggle('selected', button.dataset.memberId === this.selectedMemberId);
    });
    const profile = node.profile;
    const card = document.createElement('section');
    card.className = 'card';
    const heading = document.createElement('h2');
    heading.textContent = profile.full_name;
    card.appendChild(heading);
    const details = [
      ['Giới tính', EnumHelper.label('Gender', profile.gender)],
      ['Ngày sinh', DateFormatter.formatDate(profile.date_of_birth)],
      ['Ngày mất', DateFormatter.formatDate(profile.date_of_death)],
      ['Tuổi', DateFormatter.formatAge(profile.date_of_birth, profile.date_of_death)],
      ['Thế hệ', DateFormatter.formatGeneration(profile.generation)],
      ['Nhánh họ', this.branches.find((branch) => String(branch.branch_id) === profile.branch_id)?.branch_name ?? '—'],
      ['Nghề nghiệp', profile.occupation ?? '—'],
      ['Học vấn', profile.education ?? '—'],
      ['Nơi ở', profile.address ?? '—'],
      ['Xác minh', profile.is_verified ? 'Đã xác minh' : 'Chờ duyệt'],
    ];
    const list = document.createElement('ul');
    list.className = 'list';
    for (const [label, value] of details) {
      const item = document.createElement('li');
      item.append(`${label}: `, document.createTextNode(String(value)));
      list.appendChild(item);
    }
    card.appendChild(list);
    if (profile.bio) {
      const bio = document.createElement('p');
      bio.className = 'muted';
      bio.textContent = profile.bio;
      card.appendChild(bio);
    }
    if (this.canManage) this.#appendManagementControls(card, profile);
    document.getElementById('member-detail').replaceChildren(card);
  }

  #appendManagementControls(card, profile) {
    const section = document.createElement('section');
    section.className = 'genealogy-controls';
    const heading = document.createElement('h3');
    heading.textContent = 'Quản lý thành viên và quan hệ';
    section.appendChild(heading);
    const memberActions = document.createElement('div');
    memberActions.className = 'row';
    memberActions.append(
      this.#managementButton('Sửa thành viên', () => this.#openMemberEditor(profile.member_id)),
      this.#managementButton('Xóa thành viên', () => this.#deleteMember(profile.member_id, profile.full_name)),
    );
    section.appendChild(memberActions);

    const parentChildEdges = this.edges.filter((edge) => edge.type === 'PARENT_CHILD'
      && (String(edge.parent_member_id) === profile.member_id || String(edge.child_member_id) === profile.member_id));
    const marriageEdges = this.edges.filter((edge) => edge.type === 'MARRIAGE'
      && (String(edge.spouse_1_member_id) === profile.member_id || String(edge.spouse_2_member_id) === profile.member_id));
    this.#appendEdgeList(section, 'Quan hệ cha-con', parentChildEdges, (edge) =>
      `${this.#memberName(edge.parent_member_id)} → ${this.#memberName(edge.child_member_id)} · ${EnumHelper.label('RelationshipTypes', edge.relationship_type)}`,
    (edge) => this.#openRelationshipEditor(edge), (edge) => this.#deleteRelationship(edge));
    this.#appendEdgeList(section, 'Hôn nhân', marriageEdges, (edge) =>
      `${this.#memberName(edge.spouse_1_member_id)} – ${this.#memberName(edge.spouse_2_member_id)} · ${EnumHelper.label('MarriageStatus', edge.status)}`,
    (edge) => this.#openMarriageEditor(edge), (edge) => this.#deleteMarriage(edge));
    card.appendChild(section);
  }

  #appendEdgeList(section, title, edges, labelFor, onEdit, onDelete) {
    const heading = document.createElement('h4');
    heading.textContent = title;
    section.appendChild(heading);
    if (!edges.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'Chưa có quan hệ.';
      section.appendChild(empty);
      return;
    }

    const list = document.createElement('ul');
    list.className = 'list';
    for (const edge of edges) {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = labelFor(edge);
      const actions = document.createElement('div');
      actions.className = 'row';
      actions.append(
        this.#managementButton('Sửa', () => onEdit(edge)),
        this.#managementButton('Xóa', () => onDelete(edge)),
      );
      item.append(label, actions);
      list.appendChild(item);
    }
    section.appendChild(list);
  }

  #managementButton(label, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn secondary small';
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  #searchTree() {
    if (!this.tree) return;
    const query = document.getElementById('q').value.trim().toLocaleLowerCase('vi');
    const matches = [...this.tree.nodes.values()].filter((node) =>
      node.profile.full_name.toLocaleLowerCase('vi').includes(query));
    document.querySelectorAll('#tree-content [data-member-id]').forEach((button) => {
      button.classList.toggle('search-match', Boolean(query)
        && matches.some((node) => node.member_id === button.dataset.memberId));
    });
    const message = document.getElementById('tree-message');
    if (query && !matches.length) {
      message.textContent = 'Không tìm thấy thành viên phù hợp.';
    } else {
      message.classList.remove('error');
      message.textContent = `${this.tree.nodes.size} thành viên trong cây`
        + (query ? ` · ${matches.length} kết quả` : '');
      if (query && matches.length && !matches.some((node) => node.member_id === this.selectedMemberId)) {
        this.#selectMember(matches[0].member_id);
      }
    }
  }

  #zoom(change) {
    this.treeScale = Math.min(1.6, Math.max(0.6, Math.round((this.treeScale + change) * 10) / 10));
    this.#applyTreeScale();
  }

  #applyTreeScale() {
    const content = document.getElementById('tree-content');
    content.style.setProperty('--tree-scale', this.treeScale);
  }

  #updateFamilyInUrl() {
    const url = new URL(globalThis.location.href);
    url.searchParams.set('family_id', this.familyId);
    url.searchParams.delete('member_id');
    globalThis.history.replaceState(null, '', url);
  }

  #cell(value) {
    const cell = document.createElement('td');
    cell.textContent = String(value ?? '—');
    return cell;
  }

  #option(value, label) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }
}

if (typeof document !== 'undefined') {
  const controller = new GenealogyController();
  if (document.body?.dataset.page === 'members') controller.initMembers();
  if (document.body?.dataset.page === 'tree') controller.initTree();
  EnumBinder.bindAll();
}
