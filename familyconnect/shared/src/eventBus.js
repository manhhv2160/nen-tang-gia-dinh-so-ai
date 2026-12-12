// Bus sự kiện nội bộ qua RabbitMQ (FMLCN-85).
// Nguyên tắc:
//   - publish không chặn request và không ném lỗi; trả false để nơi gọi tự dự phòng.
//   - consumer ack khi xử lý xong, nack (không requeue) để message hỏng sang DLQ thay vì lặp vô hạn.
//   - topology: exchange topic durable, queue durable, dead-letter exchange/queue durable.
import amqp from 'amqplib';
import { randomUUID } from 'node:crypto';

const RECONNECT_COOLDOWN_MS = 5000;

/** url -> Promise<Connection>; mỗi URL chỉ giữ một kết nối. */
const connections = new Map();
/** url -> ConfirmChannel dùng để publish. */
const publisherChannels = new Map();
/** channel -> Set<exchange> đã assert, tránh gọi lại mỗi lần publish. */
const assertedExchanges = new WeakMap();
/** Sau lỗi gần nhất, tạm bỏ qua publish để không dồn lỗi vào log/CPU. */
let pausedUntil = 0;

function getConnection(url) {
    let pending = connections.get(url);
    if (!pending) {
        pending = amqp.connect(url).then((connection) => {
            connection.on('error', (err) => console.error('[event-bus] lỗi kết nối RabbitMQ:', err.message));
            connection.on('close', () => {
                connections.delete(url);
                publisherChannels.delete(url);
            });
            return connection;
        }).catch((err) => {
            connections.delete(url);
            throw err;
        });
        connections.set(url, pending);
    }
    return pending;
}

async function getPublisherChannel(url) {
    const ready = publisherChannels.get(url);
    if (ready) return ready;
    const connection = await getConnection(url);
    const channel = await connection.createConfirmChannel();
    channel.on('error', (err) => console.error('[event-bus] lỗi channel publish:', err.message));
    channel.on('close', () => publisherChannels.delete(url));
    publisherChannels.set(url, channel);
    return channel;
}

/**
 * Gửi một sự kiện vào exchange. Tự thêm event_id/occurred_at nếu payload chưa có.
 * @param {string} url amqp URL, ví dụ process.env.RABBITMQ_URL
 * @param {string} exchange tên exchange (topic, durable)
 * @param {string} routingKey khóa định tuyến, ví dụ 'audit.log'
 * @param {object} payload dữ liệu sự kiện (JSON)
 * @returns {Promise<boolean>} true khi broker đã xác nhận (publisher confirm)
 */
export async function publish(url, exchange, routingKey, payload) {
    if (!url) return false;
    if (Date.now() < pausedUntil) return false;

    const message = {
        event_id: randomUUID(),
        occurred_at: new Date().toISOString(),
        ...payload,
    };

    try {
        const channel = await getPublisherChannel(url);
        const asserted = assertedExchanges.get(channel);
        if (!asserted || !asserted.has(exchange)) {
            await channel.assertExchange(exchange, 'topic', { durable: true });
            if (asserted) asserted.add(exchange);
            else assertedExchanges.set(channel, new Set([exchange]));
        }
        channel.publish(exchange, routingKey, Buffer.from(JSON.stringify(message)), {
            contentType: 'application/json',
            contentEncoding: 'utf-8',
            persistent: true,
            messageId: message.event_id,
            timestamp: Date.now(),
        });
        const confirmed = await channel.waitForConfirms();
        if (!confirmed) throw new Error('broker từ chối message');
        return true;
    } catch (err) {
        pausedUntil = Date.now() + RECONNECT_COOLDOWN_MS;
        console.error(`[event-bus] không gửi được ${routingKey}:`, err.message);
        return false;
    }
}

/**
 * Khai báo topology rồi tiêu thụ message từ queue.
 * Handler ném lỗi thì message bị nack và chuyển sang DLQ.
 */
export async function startConsumer({
    url,
    exchange,
    routingKey,
    queue,
    deadLetterExchange,
    deadLetterQueue,
    handler,
    prefetch = 20,
}) {
    const connection = await getConnection(url);
    const channel = await connection.createChannel();
    channel.on('error', (err) => console.error('[event-bus] lỗi channel consume:', err.message));

    await channel.assertExchange(exchange, 'topic', { durable: true });
    await channel.assertExchange(deadLetterExchange, 'topic', { durable: true });
    await channel.assertQueue(deadLetterQueue, { durable: true });
    await channel.bindQueue(deadLetterQueue, deadLetterExchange, '#');
    await channel.assertQueue(queue, { durable: true, deadLetterExchange });
    await channel.bindQueue(queue, exchange, routingKey);
    await channel.prefetch(prefetch);

    await channel.consume(queue, async (message) => {
        if (!message) return;
        try {
            const event = JSON.parse(message.content.toString('utf8'));
            await handler(event, message);
            channel.ack(message);
        } catch (err) {
            console.error('[event-bus] xử lý sự kiện thất bại, chuyển DLQ:', err.message);
            channel.nack(message, false, false);
        }
    });

    return channel;
}

/** Đóng toàn bộ kết nối (dùng khi tắt service hoặc trong test). */
export async function closeEventBus() {
    const open = [...connections.values()];
    connections.clear();
    publisherChannels.clear();
    await Promise.allSettled(open.map(async (pending) => {
        const connection = await pending.catch(() => null);
        if (connection) await connection.close().catch(() => {});
    }));
}
