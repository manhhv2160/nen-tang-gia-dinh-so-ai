import { ApiClient, ApiError } from './ApiClient.js';
import { StorageHelper } from '../utils/StorageHelper.js';

export class EventService extends ApiClient {

    list(family_id) {
        return this.get('/events', {
            query: { family_id, limit: 100 }
        });
    }

    upcoming(family_id, days = 7) {
        const to = new Date();
        to.setDate(to.getDate() + days);

        return this.get('/events', {
            query: {
                family_id,
                upcoming: true,
                to: to.toISOString(),
                limit: 100
            }
        });
    }

    create(data) {
        return this.post('/events', data);
    }

    update(id, data) {
        return this.patch('/events/' + id, data);
    }

    remove(id) {
        return this.delete('/events/' + id);
    }

    rsvp(event_id, status) {
        return this.post('/rsvps', { event_id, status });
    }

    participants(event_id) {
        return this.get('/rsvps', {
            query: { event_id, limit: 100 }
        });
    }

    // Lấy danh sách ảnh của sự kiện
    listPhotos(eventId) {
        return this.get('/events/' + eventId + '/photos');
    }

    // Upload ảnh
    async uploadPhoto(eventId, file, caption = '') {
        const form = new FormData();

        form.append('file', file);
        form.append('caption', caption);

        const response = await fetch(
            this.baseUrl + '/events/' + eventId + '/photos',
            {
                method: 'POST',
                headers: {
                    Authorization: 'Bearer ' + StorageHelper.getToken()
                },
                body: form,
                signal: AbortSignal.timeout(this.timeoutMs)
            }
        );

        const result = await response.json().catch(() => null);

        if (!response.ok || !result?.success) {
            throw new ApiError(
                response.status,
                result?.message || 'Không thể upload ảnh'
            );
        }

        return result.data;
    }

    // Tải hình ảnh từ backend
    async downloadPhoto(fileUrl) {
        if (!/^\/api\/v1\/events\/\d+\/photos\/files\/[a-f0-9-]{36}\.(jpg|png|webp)$/i.test(fileUrl)) {
            throw new Error('Đường dẫn ảnh không hợp lệ');
        }

        const relativePath = fileUrl.replace(/^\/api\/v1/, '');

        const response = await fetch(
            this.baseUrl + relativePath,
            {
                headers: {
                    Authorization: 'Bearer ' + StorageHelper.getToken()
                },
                signal: AbortSignal.timeout(this.timeoutMs)
            }
        );

        if (!response.ok) {
            throw new ApiError(
                response.status,
                'Không thể tải hình ảnh'
            );
        }

        return response.blob();
    }

    // Xóa ảnh khỏi album
    removePhoto(eventId, photoId) {
        return this.delete(
            '/events/' + eventId + '/photos/' + photoId
        );
    }
}
