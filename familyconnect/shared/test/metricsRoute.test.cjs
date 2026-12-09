const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const registerMetricsRoute = require('../src/metricsRoute.cjs');

test('exports low-cardinality request metrics and does not count scrapes', () => {
    let middleware;
    let handler;
    const app = {
        use: (fn) => { middleware = fn; },
        get: (path, fn) => {
            assert.equal(path, '/metrics');
            handler = fn;
        },
    };
    registerMetricsRoute(app, 'event-service');

    const response = new EventEmitter();
    response.statusCode = 200;
    middleware({ method: 'GET', path: '/api/events/123' }, response, () => {});
    response.emit('finish');

    const scrape = new EventEmitter();
    scrape.statusCode = 200;
    middleware({ method: 'GET', path: '/metrics' }, scrape, () => {});
    scrape.emit('finish');

    let output = '';
    let contentType = '';
    handler({}, {
        set: (name, value) => {
            if (name === 'Content-Type') contentType = value;
        },
        end: (body) => { output = body; },
    });

    assert.match(contentType, /^text\/plain; version=0\.0\.4/);
    assert.match(output, /service_http_requests_total\{service="event-service",method="GET",route="\/api\/events",status_code="200"\} 1/);
    assert.match(output, /service_http_request_duration_seconds_bucket\{[^}]*le="\+Inf"\} 1/);
    assert.match(output, /service_process_resident_memory_bytes\{service="event-service"\}/);
    assert.equal(output.match(/service_http_requests_total\{/g)?.length, 1);
});
