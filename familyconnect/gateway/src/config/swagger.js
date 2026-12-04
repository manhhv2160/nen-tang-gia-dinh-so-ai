const swaggerDocument = {
    openapi: '3.0.0',
    info: {
        title: 'FamilyConnect API Gateway',
        version: '1.0.0',
        description: 'Tài liệu API tổng hợp qua Gateway (Auth, Users, Internal)'
    },
    servers: [{ url: 'http://localhost:8080', description: 'API Gateway' }],
    paths: {
        '/health': {
            get: {
                summary: 'Kiểm tra trạng thái Gateway',
                responses: { '200': { description: 'Gateway hoạt động bình thường' } }
            }
        },
        '/api/v1/auth/login': {
            post: {
                summary: 'Đăng nhập lấy JWT Token',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: {
                                    email: { type: 'string', example: 'test@gmail.com' },
                                    password: { type: 'string', example: '123' }
                                }
                            }
                        }
                    }
                },
                responses: { '200': { description: 'Đăng nhập thành công' } }
            }
        },
        '/api/v1/users/{id}': {
            get: {
                summary: 'Lấy thông tin người dùng theo ID (Yêu cầu Bearer Token)',
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
                responses: { '200': { description: 'Thành công' }, '403': { description: 'Không đủ quyền' } }
            }
        }
    }
};

module.exports = swaggerDocument;