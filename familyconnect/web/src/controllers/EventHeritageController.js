import { AuthGuard } from '../components/AuthGuard.js';
import { GenealogyService } from '../services/GenealogyService.js';
import { EventService } from '../services/EventService.js';
import { HeritageService } from '../services/HeritageService.js';
import { AuthService } from '../services/AuthService.js';

const user = AuthGuard.require('FAMILY_MEMBER');
const $ = id => document.getElementById(id);
const eventPage = document.body.dataset.page === 'events';
const service = eventPage ? new EventService() : new HeritageService();
const authService = new AuthService();

const labels = {
    ATTENDING: 'Sẽ tham dự',
    DECLINED: 'Từ chối',
    MAYBE: 'Có thể',
    HISTORICAL_DOC: 'Tài liệu lịch sử',
    STORY: 'Câu chuyện',
    OUTSTANDING_MEMBER: 'Thành viên tiêu biểu',
    PHOTO: 'Ảnh'
};

let editing = null;
let activeParticipantsEvent = null;

function el(tag, text, cls) {
    const node = document.createElement(tag);
    node.textContent = text ?? '';
    if (cls) node.className = cls;
    return node;
}

function button(text, fn) {
    const b = el('button', text, 'btn');
    b.type = 'button';
    b.addEventListener('click', () => run(fn));
    return b;
}

async function run(fn) {
    try {
        $('notice').textContent = '';
        await fn();
    } catch (e) {
        $('notice').textContent = e.message;
    }
}

function localDate(value) {
    if (!value) return '';
    const d = new Date(value);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function reset() {
    editing = null;
    for (const input of document.querySelectorAll('#record-form input, #record-form textarea')) {
        input.value = '';
    }
    $('save-record').textContent = 'Lưu';
}

function edit(row) {
    editing = eventPage ? row.event_id : row.heritage_id;
    if (eventPage) {
        $('ev-title').value = row.title;
        $('ev-loc').value = row.location ?? '';
        $('ev-start').value = localDate(row.start_time);
        $('ev-end').value = localDate(row.end_time);
        $('ev-desc').value = row.description ?? '';
    } else {
        $('h-type').value = row.heritage_type;
        $('h-title').value = row.title;
        $('h-content').value = row.content ?? '';
    }
    $('record-form').open = true;
    $('save-record').textContent = 'Cập nhật';
}

async function refreshParticipants(eventId, title) {
    const records = await service.participants(eventId);

    const participants = $('participants');

    participants.replaceChildren(
        el('h2', 'Người tham gia: ' + title)
    );

    if (!records.length) {
        participants.append(
            el('p', 'Chưa có người phản hồi.')
        );
        return;
    }

    const ids = [
        ...new Set(records.map(r => String(r.user_id)))
    ];

    const names = new Map();

    try {
        for (let i = 0; i < ids.length; i += 50) {
            const users = await authService.get(
                '/user-lookup',
                {
                    query: {
                        ids: ids.slice(i, i + 50).join(',')
                    }
                }
            );

            for (const u of users) {
                names.set(String(u.user_id), u.full_name);
            }
        }
    } catch (error) {
        console.error('Không thể lấy tên người dùng:', error);
    }

    for (const r of records) {
        const name =
            names.get(String(r.user_id)) ||
            'ID ' + r.user_id;

        participants.append(
            el(
                'p',
                name + ' · ' +
                labels[r.status] + ' · ' +
                new Date(r.updated_at).toLocaleString('vi-VN')
            )
        );
    }
}

async function refresh() {
    const list = $('records');
    list.replaceChildren();
    const family = $('family-select').value;
    if (!family) return;

    const rows = await service.list(family);
    for (const row of rows) {
        const card = el('article', '', 'card');
        card.append(el('h2', row.title));

        if (eventPage) {
            card.append(
                el('p', new Date(row.start_time).toLocaleString('vi-VN') + ' · ' + (row.location ?? '')),
                el('p', row.description)
            );
            const counts = el(
                'p',
                Object.keys(row.rsvp_counts ?? {})
                    .map(k => labels[k] + ': ' + row.rsvp_counts[k])
                    .join(' · '),
                'muted'
            );
            card.append(counts);

            const actions = el('div', '', 'row');
            for (const status of ['ATTENDING', 'MAYBE', 'DECLINED']) {
                actions.append(
                    button(labels[status] + (row.my_rsvp === status ? ' ✓' : ''), async () => {
                        await service.rsvp(row.event_id, status);
                        await refresh();

                        if (activeParticipantsEvent === row.event_id) {
                            await refreshParticipants(row.event_id, row.title);
                        }
                    })
                );
            }
            actions.append(
                button('Người tham gia', async () => {
                    activeParticipantsEvent = row.event_id;
                    await refreshParticipants(row.event_id, row.title);
                })
            );
            card.append(actions);
        } else {
            card.append(el('p', labels[row.heritage_type], 'badge'), el('p', row.content));

            if (row.file_url) {
                if (/\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(row.file_url)) {
                    const img = document.createElement('img');
                    img.style.maxWidth = '100%';
                    img.style.maxHeight = '250px';
                    img.style.objectFit = 'contain';
                    img.style.borderRadius = '8px';
                    img.alt = row.title;

                    card.append(img);

                    service.download(row.file_url)
                        .then(blob => {
                            const url = URL.createObjectURL(blob);
                            img.onload = () => URL.revokeObjectURL(url);
                            img.onerror = () => URL.revokeObjectURL(url);
                            img.src = url;
                        })
                        .catch(err => {
                            img.replaceWith(el('p', 'Không thể hiển thị ảnh'));
                            console.error(err);
                        });
                }

                card.append(
                    button('Tải tài liệu', async () => {
                        const blob = await service.download(row.file_url);
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = row.file_url.split('/').pop().split('?')[0];
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                    })
                );
            }
        }

        const own = String(row.user_id) === String(user.user_id ?? user.userId ?? user.id);
        const system = user.role === 'SYSTEM_ADMIN';
        if (own || system) {
            card.append(button('Sửa', () => edit(row)));
        }
        if (own || system || user.role === 'FAMILY_ADMIN') {
            card.append(
                button('Xóa', async () => {
                    if (confirm('Xóa bản ghi này?')) {
                        await service.remove(eventPage ? row.event_id : row.heritage_id);
                        await refresh();
                    }
                })
            );
        }

        list.append(card);
    }

    if (!rows.length) {
        list.append(el('p', 'Chưa có dữ liệu.'));
    }
}

async function save() {
    const family_id = $('family-select').value;
    if (!family_id) throw Error('Hãy chọn dòng họ');

    let data;
    if (eventPage) {
        if (!$('ev-start').value) throw Error('Hãy chọn thời gian bắt đầu');
        if ($('ev-end').value && new Date($('ev-end').value) <= new Date($('ev-start').value)) {
            throw Error('Thời gian kết thúc phải sau thời gian bắt đầu.');
        }
        data = {
            family_id,
            title: $('ev-title').value,
            location: $('ev-loc').value,
            description: $('ev-desc').value,
            start_time: new Date($('ev-start').value).toISOString(),
            end_time: $('ev-end').value ? new Date($('ev-end').value).toISOString() : null
        };
    } else {
        data = {
            family_id,
            title: $('h-title').value,
            heritage_type: $('h-type').value,
            content: $('h-content').value
        };
        const file = $('h-file').files[0];
        if (file) {
            data.file_url = (await service.upload(file)).file_url;
        }
    }

    if (editing) {
        await service.update(editing, data);
    } else {
        await service.create(data);
    }
    reset();
    await refresh();
}

if (user) {
    run(async () => {
        const families = await new GenealogyService().listFamilies();
        for (const f of families) {
            const o = el('option', f.family_name);
            o.value = f.family_id;
            $('family-select').append(o);
        }
        $('family-select').addEventListener('change', () =>
            run(async () => {
                reset();
                await refresh();
            })
        );
        $('save-record').addEventListener('click', () => run(save));
        $('cancel-record').addEventListener('click', reset);
        await refresh();
    });
}
