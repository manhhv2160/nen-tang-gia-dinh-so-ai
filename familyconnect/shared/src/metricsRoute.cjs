const DURATION_BUCKETS = [0.01, 0.05, 0.1, 0.5, 1, 5];

function escapeLabel(value) {
    return String(value)
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n');
}

function labels(values) {
    return `{${Object.entries(values)
        .map(([key, value]) => `${key}="${escapeLabel(value)}"`)
        .join(',')}}`;
}

function registerMetricsRoute(app, serviceName) {
    const requestCounts = new Map();
    const durations = new Map();

    app.use((req, res, next) => {
        if (req.path === '/metrics') return next();

        const startedAt = process.hrtime.bigint();
        res.on('finish', () => {
            const route = `/${req.path.split('/').filter(Boolean).slice(0, 2).join('/')}`;
            const metricLabels = {
                service: serviceName,
                method: req.method,
                route: route === '/' ? '/' : route,
                status_code: String(res.statusCode),
            };
            const key = JSON.stringify(metricLabels);
            const elapsedSeconds = Number(process.hrtime.bigint() - startedAt) / 1e9;

            requestCounts.set(key, { labels: metricLabels, count: (requestCounts.get(key)?.count ?? 0) + 1 });

            let histogram = durations.get(key);
            if (!histogram) {
                histogram = { labels: metricLabels, count: 0, sum: 0, buckets: DURATION_BUCKETS.map(() => 0) };
                durations.set(key, histogram);
            }
            histogram.count += 1;
            histogram.sum += elapsedSeconds;
            DURATION_BUCKETS.forEach((bound, index) => {
                if (elapsedSeconds <= bound) histogram.buckets[index] += 1;
            });
        });
        next();
    });

    app.get('/metrics', (req, res) => {
        const lines = [
            '# HELP service_http_requests_total Total HTTP requests handled by this service.',
            '# TYPE service_http_requests_total counter',
        ];
        for (const metric of requestCounts.values()) {
            lines.push(`service_http_requests_total${labels(metric.labels)} ${metric.count}`);
        }

        lines.push(
            '# HELP service_http_request_duration_seconds HTTP request duration in seconds.',
            '# TYPE service_http_request_duration_seconds histogram',
        );
        for (const metric of durations.values()) {
            DURATION_BUCKETS.forEach((bound, index) => {
                lines.push(`service_http_request_duration_seconds_bucket${labels({ ...metric.labels, le: bound })} ${metric.buckets[index]}`);
            });
            lines.push(`service_http_request_duration_seconds_bucket${labels({ ...metric.labels, le: '+Inf' })} ${metric.count}`);
            lines.push(`service_http_request_duration_seconds_sum${labels(metric.labels)} ${metric.sum}`);
            lines.push(`service_http_request_duration_seconds_count${labels(metric.labels)} ${metric.count}`);
        }

        lines.push(
            '# HELP service_process_resident_memory_bytes Resident memory size in bytes.',
            '# TYPE service_process_resident_memory_bytes gauge',
            `service_process_resident_memory_bytes${labels({ service: serviceName })} ${process.memoryUsage().rss}`,
            '# HELP service_process_uptime_seconds Process uptime in seconds.',
            '# TYPE service_process_uptime_seconds gauge',
            `service_process_uptime_seconds${labels({ service: serviceName })} ${process.uptime()}`,
        );

        res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
        res.end(`${lines.join('\n')}\n`);
    });
}

module.exports = registerMetricsRoute;
