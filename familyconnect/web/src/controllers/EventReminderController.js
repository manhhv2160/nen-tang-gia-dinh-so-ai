import { AuthGuard } from '../components/AuthGuard.js';
import { GenealogyService } from '../services/GenealogyService.js';
import { EventService } from '../services/EventService.js';

const user = AuthGuard.require();
const eventService = new EventService();
const genealogyService = new GenealogyService();
const list = document.getElementById('upcoming-events');

let cachedEvents = [];
let isLoading = false;

function remainingTime(startTime) {
    const diff = new Date(startTime).getTime() - Date.now();
    if (diff <= 0) return 'Đã bắt đầu';

    const totalMinutes = Math.floor(diff / 60000);
    if (totalMinutes < 60) {
        return `Còn ${Math.max(1, totalMinutes)} phút`;
    }

    const totalHours = Math.floor(totalMinutes / 60);
    const remainMinutes = totalMinutes % 60;
    if (totalHours < 24) {
        return remainMinutes > 0
            ? `Còn ${totalHours} giờ ${remainMinutes} phút`
            : `Còn ${totalHours} giờ`;
    }

    const days = Math.floor(totalHours / 24);
    const remainHours = totalHours % 24;
    return remainHours > 0
        ? `Còn ${days} ngày ${remainHours} giờ`
        : `Còn ${days} ngày`;
}

function renderReminders() {
    if (!list) return;

    const now = Date.now();
    const deadline = now + 7 * 86400000;

    const activeEvents = cachedEvents.filter(event => {
        const start = new Date(event.start_time).getTime();
        return start > now && start <= deadline;
    });

    list.replaceChildren();

    if (!activeEvents.length) {
        const li = document.createElement('li');
        li.textContent = 'Không có sự kiện sắp diễn ra.';
        list.append(li);
        return;
    }

    for (const event of activeEvents) {
        const li = document.createElement('li');

        const title = document.createElement('strong');
        title.textContent = `${event.title} (${event.family_name})`;

        const date = document.createElement('p');
        date.className = 'muted';
        date.textContent = new Date(event.start_time).toLocaleString('vi-VN', {
            dateStyle: 'short',
            timeStyle: 'short'
        });

        const location = document.createElement('p');
        location.textContent = 'Địa điểm: ' + (event.location || 'Chưa xác định');

        const reminder = document.createElement('p');
        reminder.textContent = remainingTime(event.start_time);

        const diff = new Date(event.start_time).getTime() - now;
        if (diff < 86400000) {
            reminder.style.color = '#d97706';
            reminder.style.fontWeight = 'bold';
            reminder.textContent = '🔔 Sắp diễn ra - ' + reminder.textContent;
        }

        li.append(title, date, location, reminder);
        list.append(li);
    }
}

async function loadReminders() {
    if (isLoading) return;
    isLoading = true;

    try {
        const families = await genealogyService.listFamilies();

        const results = await Promise.allSettled(
            families.map(async family => {
                const items = await eventService.upcoming(family.family_id, 7);
                return items.map(ev => ({ ...ev, family_name: family.family_name }));
            })
        );

        const fulfilled = results.filter(r => r.status === 'fulfilled');
        const rejected = results.filter(r => r.status === 'rejected');

        if (rejected.length > 0) {
            console.warn(`Không thể tải sự kiện của ${rejected.length}/${families.length} dòng họ.`);
        }

        if (families.length > 0 && fulfilled.length === 0) {
            throw new Error('Tất cả yêu cầu tải sự kiện đều thất bại.');
        }

        cachedEvents = fulfilled
            .flatMap(r => r.value)
            .filter(event => event.my_rsvp !== 'DECLINED')
            .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));

        renderReminders();
    } catch (error) {
        if (!cachedEvents.length) {
            list.textContent = 'Không thể tải nhắc nhở sự kiện.';
        }
        console.error(error);
    } finally {
        isLoading = false;
    }
}

if (user && list && user.hasRole('FAMILY_MEMBER')) {
    loadReminders();
    setInterval(renderReminders, 60000);
    setInterval(loadReminders, 300000);
} else if (user && list) {
    list.textContent = 'Nhắc nhở sự kiện chỉ dành cho thành viên dòng họ.';
}
