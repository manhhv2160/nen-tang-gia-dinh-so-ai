const swaggerDocument = {
    openapi: '3.0.0',
    info: {
        title: 'FamilyConnect API Gateway',
        version: '1.0.0',
        description: 'Tài liệu API tổng hợp hệ thống FamilyConnect qua API Gateway'
    },
    servers: [{ url: 'http://localhost:8080', description: 'API Gateway (Local / Docker)' }],
    components: {
        securitySchemes: {
            bearerAuth: {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT'
            }
        }
    },
    paths: {
        '/health': {
            get: {
                tags: ['System'],
                summary: 'Kiểm tra trạng thái Gateway',
                responses: { '200': { description: 'Gateway hoạt động bình thường' } }
            }
        },
        '/metrics': {
            get: {
                tags: ['System'],
                summary: 'Endpoint cung cấp metrics cho Prometheus',
                responses: { '200': { description: 'Dữ liệu metrics' } }
            }
        },
        '/api/v1/auth/register': {
            post: {
                tags: ['Auth'],
                summary: 'Đăng ký tài khoản mới',
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: {
                                    email: { type: 'string', example: 'user@gmail.com' },
                                    password: { type: 'string', example: '123456' },
                                    full_name: { type: 'string', example: 'Nguyễn Văn A' }
                                }
                            }
                        }
                    }
                },
                responses: { '201': { description: 'Đăng ký thành công' } }
            }
        },
        '/api/v1/auth/login': {
            post: {
                tags: ['Auth'],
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
        '/api/v1/users': {
            get: {
                tags: ['Users'],
                summary: 'Lấy danh sách người dùng (Admin)',
                security: [{ bearerAuth: [] }],
                responses: { '200': { description: 'Thành công' }, '403': { description: 'Không có quyền Admin' } }
            }
        },
        '/api/v1/users/{id}': {
            get: {
                tags: ['Users'],
                summary: 'Lấy thông tin chi tiết người dùng theo ID',
                security: [{ bearerAuth: [] }],
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
                responses: { '200': { description: 'Thành công' }, '403': { description: 'Không đủ quyền' } }
            }
        },
        '/api/v1/genealogy/trees': {
            get: {
                tags: ['Genealogy'],
                summary: 'Lấy danh sách cây gia phả',
                security: [{ bearerAuth: [] }],
                responses: { '200': { description: 'Thành công' } }
            }
        },
        '/api/v1/community/posts': {
            get: {
                tags: ['Community'],
                summary: 'Lấy danh sách bài viết cộng đồng',
                security: [{ bearerAuth: [] }],
                responses: { '200': { description: 'Thành công' } }
            }
        },
        '/api/v1/events': {
            get: {
                tags: ['Events'],
                summary: 'Lấy danh sách sự kiện dòng họ',
                security: [{ bearerAuth: [] }],
                responses: { '200': { description: 'Thành công' } }
            }
        }
    }
};

module.exports = swaggerDocument;