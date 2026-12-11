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
let activeAlbumEvent = null;
let albumVersion = 0;
let albumUrls = [];

function el(tag, text, cls) {
    const node = document.createElement(tag);
    node.textContent = text ?? '';
    if (cls) node.className = cls;
    return node;
}

function button(text, fn, cls = 'btn') {
    const b = el('button', text, cls);
    b.type = 'button';
    b.addEventListener('click', () => run(fn));
    return b;
}

async function run(fn) {
    try {
        if ($('notice')) $('notice').textContent = '';
        await fn();
    } catch (e) {
        if ($('notice')) $('notice').textContent = e.message;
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
    if ($('save-record')) $('save-record').textContent = 'Lưu';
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
    if ($('record-form')) $('record-form').open = true;
    if ($('save-record')) $('save-record').textContent = 'Cập nhật';
}

function hideParticipants() {
    activeParticipantsEvent = null;
    const participants = $('participants');
    if (participants) {
        participants.hidden = true;
        participants.replaceChildren();
    }
}

async function refreshParticipants(eventId, title) {
    const participants = $('participants');
    if (!participants) return;

    const records = await service.participants(eventId);

    participants.hidden = false;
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

function clearAlbumImages() {
    albumVersion++;

    for (const url of albumUrls) {
        URL.revokeObjectURL(url);
    }

    albumUrls = [];
    const container = $('album-photos');
    if (container) container.replaceChildren();
}

function closeAlbum() {
    activeAlbumEvent = null;
    clearAlbumImages();

    const album = $('event-album');
    if (album) album.hidden = true;
    if ($('album-files')) $('album-files').value = '';
    if ($('album-caption')) $('album-caption').value = '';
    if ($('album-notice')) $('album-notice').textContent = '';
}

async function openAlbum(row) {
    closeAlbum();

    const album = $('event-album');
    if (!album) return;

    activeAlbumEvent = row.event_id;
    album.hidden = false;

    if ($('album-title')) {
        $('album-title').textContent = 'Album ảnh: ' + row.title;
    }

    album.scrollIntoView({
        behavior: 'smooth'
    });

    await refreshAlbum();
}

async function refreshAlbum() {
    if (activeAlbumEvent === null) return;

    const container = $('album-photos');
    if (!container) return;

    clearAlbumImages();

    const eventId = activeAlbumEvent;
    const version = albumVersion;

    container.append(el('p', 'Đang tải album...'));

    const photos = await service.listPhotos(eventId);

    if (version !== albumVersion) return;

    container.replaceChildren();

    if (!photos.length) {
        container.append(
            el('p', 'Album chưa có hình ảnh.')
        );
        return;
    }

    for (const photo of photos) {
        if (version !== albumVersion) return;

        const card = el('article', '', 'card');

        try {
            const blob = await service.downloadPhoto(
                photo.file_url
            );

            if (version !== albumVersion) return;

            const url = URL.createObjectURL(blob);
            albumUrls.push(url);

            const img = document.createElement('img');

            img.src = url;
            img.alt = photo.caption || 'Ảnh sự kiện';
            img.style.width = '100%';
            img.style.height = '180px';
            img.style.objectFit = 'cover';
            img.style.borderRadius = '8px';

            const link = document.createElement('a');

            link.href = url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.append(img);

            card.append(link);
        } catch (error) {
            if (version !== albumVersion) return;

            card.append(
                el('p', 'Không thể tải hình ảnh.')
            );
        }

        card.append(
            el('p', photo.caption || 'Không có chú thích'),
            el(
                'p',
                new Date(photo.created_at).toLocaleString('vi-VN'),
                'muted'
            )
        );

        const own = String(photo.user_id) ===
            String(user.user_id ?? user.userId ?? user.id);

        const admin =
            user.role === 'SYSTEM_ADMIN' ||
            user.role === 'FAMILY_ADMIN';

        if (own || admin) {
            const deleteButton = button(
                'Xóa ảnh',
                async () => {
                    if (!confirm('Bạn muốn xóa ảnh này?')) {
                        return;
                    }

                    await service.removePhoto(
                        eventId,
                        photo.photo_id
                    );

                    if (activeAlbumEvent === eventId) {
                        await refreshAlbum();
                    }
                }
            );

            deleteButton.classList.add('danger');
            card.append(deleteButton);
        }

        container.append(card);
    }
}

async function uploadAlbum() {
    if (activeAlbumEvent === null) return;

    const filesInput = $('album-files');
    const captionInput = $('album-caption');
    const notice = $('album-notice');
    const uploadButton = $('upload-album');
    if (!filesInput || !notice || !uploadButton) return;

    const files = Array.from(filesInput.files);
    const caption = captionInput ? captionInput.value.trim() : '';
    const eventId = activeAlbumEvent;

    if (!files.length) {
        notice.textContent = 'Hãy chọn ít nhất một ảnh.';
        return;
    }

    for (const file of files) {
        if (file.size > 10 * 1024 * 1024) {
            notice.textContent = 'Ảnh vượt quá 10 MB: ' + file.name;
            return;
        }
    }

    uploadButton.disabled = true;
    let uploaded = 0;

    try {
        for (const file of files) {
            if (activeAlbumEvent !== eventId) break;

            notice.textContent =
                `Đang tải ảnh ${uploaded + 1}/${files.length}...`;

            await service.uploadPhoto(
                eventId,
                file,
                caption
            );

            uploaded++;
        }

        if (activeAlbumEvent === eventId) {
            filesInput.value = '';
            if (captionInput) captionInput.value = '';

            notice.textContent =
                `Đã tải lên ${uploaded}/${files.length} ảnh.`;

            await refreshAlbum();
        }
    } catch (error) {
        if (activeAlbumEvent === eventId) {
            notice.textContent =
                `Đã tải ${uploaded}/${files.length} ảnh. Lỗi: ` +
                error.message;

            await refreshAlbum();
        }
    } finally {
        uploadButton.disabled = false;
    }
}

async function refresh() {
    const list = $('records');
    const familySelect = $('family-select');
    if (!list || !familySelect) return;

    list.replaceChildren();
    const family = familySelect.value;
    if (!family) return;

    const rows = await service.list(family);
    for (const row of rows) {
        const card = el('article', '', 'card record-card');
        card.append(el('h2', row.title));
        const actions = el('div', '', 'record-actions');
        const responseActions = el('div', '', 'record-action-group');
        const utilityActions = el('div', '', 'record-action-group');

        if (eventPage) {
            card.append(
                el('p', new Date(row.start_time).toLocaleString('vi-VN') + ' · ' + (row.location ?? ''), 'muted'),
                el('p', row.description, 'record-content')
            );
            const counts = el(
                'p',
                Object.keys(row.rsvp_counts ?? {})
                    .map(k => labels[k] + ': ' + row.rsvp_counts[k])
                    .join(' · '),
                'muted'
            );
            card.append(counts);

            for (const status of ['ATTENDING', 'MAYBE', 'DECLINED']) {
                const selected = row.my_rsvp === status;
                responseActions.append(
                    button(labels[status] + (row.my_rsvp === status ? ' ✓' : ''), async () => {
                        await service.rsvp(row.event_id, status);
                        await refresh();

                        if (activeParticipantsEvent === row.event_id) {
                            await refreshParticipants(row.event_id, row.title);
                        }
                    }, selected ? 'btn' : 'btn secondary')
                );
            }

            utilityActions.append(
                button('Người tham gia', async () => {
                    activeParticipantsEvent = row.event_id;
                    await refreshParticipants(row.event_id, row.title);
                }, 'btn secondary')
            );

            utilityActions.append(
                button('Album ảnh', async () => {
                    await openAlbum(row);
                }, 'btn secondary')
            );
        } else {
            card.append(
                el('p', labels[row.heritage_type], 'badge'),
                el('p', row.content, 'record-content')
            );

            if (row.file_url) {
                if (/\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(row.file_url)) {
                    const img = document.createElement('img');
                    const media = el('div', '', 'record-media');
                    img.alt = row.title;
                    media.append(img);
                    card.append(media);

                    service.download(row.file_url)
                        .then(blob => {
                            const url = URL.createObjectURL(blob);
                            img.onload = () => URL.revokeObjectURL(url);
                            img.onerror = () => URL.revokeObjectURL(url);
                            img.src = url;
                        })
                        .catch(err => {
                            media.replaceChildren(el('p', 'Không thể hiển thị ảnh', 'record-media-placeholder'));
                            console.error(err);
                        });
                }

                utilityActions.append(
                    button('Tải tài liệu', async () => {
                        const blob = await service.download(row.file_url);
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = row.file_url.split('/').pop().split('?')[0];
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }, 'btn')
                );
            }
        }

        const own = String(row.user_id) === String(user.user_id ?? user.userId ?? user.id);
        const system = user.role === 'SYSTEM_ADMIN';
        if (own || system) {
            utilityActions.append(button('Sửa', () => edit(row), 'btn secondary'));
        }
        if (own || system || user.role === 'FAMILY_ADMIN') {
            utilityActions.append(button('Xóa', async () => {
                if (confirm('Xóa bản ghi này?')) {
                    const recordId = eventPage ? row.event_id : row.heritage_id;
                    await service.remove(recordId);

                    if (eventPage && activeAlbumEvent === row.event_id) {
                        closeAlbum();
                    }
                    if (eventPage && activeParticipantsEvent === row.event_id) {
                        hideParticipants();
                    }

                    await refresh();
                }
            }, 'btn danger'));
        }

        if (responseActions.children.length) actions.append(responseActions);
        if (utilityActions.children.length) actions.append(utilityActions);
        if (actions.children.length) card.append(actions);
        list.append(card);
    }

    if (!rows.length) {
        list.append(el('p', 'Chưa có dữ liệu.'));
    }
}

async function save() {
    const family_id = $('family-select')?.value;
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
        const file = $('h-file')?.files[0];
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
        const familySelect = $('family-select');
        if (!familySelect) return;

        const families = await new GenealogyService().listFamilies();
        for (const f of families) {
            const o = el('option', f.family_name);
            o.value = f.family_id;
            familySelect.append(o);
        }
        familySelect.addEventListener('change', () =>
            run(async () => {
                reset();
                closeAlbum();
                hideParticipants();
                await refresh();
            })
        );
        $('save-record')?.addEventListener('click', () => run(save));
        $('cancel-record')?.addEventListener('click', reset);
        $('upload-album')?.addEventListener('click', uploadAlbum);
        $('close-album')?.addEventListener('click', closeAlbum);
        await refresh();
    });
}
