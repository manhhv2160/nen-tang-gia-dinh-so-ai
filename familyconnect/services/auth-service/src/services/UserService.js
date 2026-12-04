// Service: nghiệp vụ và kiểm tra dữ liệu
const User = require('../models/User');

const UserService = {
    getAllUsers: async (filters) => {
        return await User.findAll(filters);
    },

    getStats: async () => await User.getStats(),

    getUserById: async (userId) => {
        return await User.findById(userId);
    },

    updateUserRole: async (userId, newRole) => {
        // Hàm này gọi update, cần định nghĩa trong User.js
        return await User.updateRole(userId, newRole);
    },

    deleteUser: async (userId) => {
        // Hàm này gọi delete, cần định nghĩa trong User.js
        return await User.delete(userId);
    },

    verifyUser: async (userId, newRole, isVerified) => {
        return await User.verify(userId, newRole, isVerified);
    }
};

module.exports = UserService;