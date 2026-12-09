const crypto = require('crypto');
const User = require('../models/User');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) {
        return password === storedHash;
    }
    const [salt, originalHash] = storedHash.split(':');
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHash, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
}

const UserService = {
    getAllUsers: async (options) => {
        return await User.findAll(options);
    },

    getStats: async () => await User.getStats(),

    getUserById: async (userId) => {
        return await User.findById(userId);
    },

    getUserNamesByIds: async (userIds) => {
        return await User.findNamesByIds(userIds);
    },

    updateProfile: async (userId, { full_name, current_password, new_password }) => {
        const existingUser = await User.findByIdWithPassword(userId);
        if (!existingUser) throw new Error('Không tìm thấy tài khoản');

        let updatedUser = existingUser;
        if (full_name && full_name.trim()) {
            updatedUser = await User.updateProfile(userId, full_name.trim());
        }

        if (new_password) {
            if (!current_password) {
                throw new Error('Vui lòng nhập mật khẩu hiện tại để đổi mật khẩu mới');
            }
            if (!verifyPassword(current_password, existingUser.password_hash)) {
                throw new Error('Mật khẩu hiện tại không chính xác');
            }
            if (new_password.length < 6) {
                throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự');
            }
            await User.updatePassword(userId, hashPassword(new_password));
        }

        return {
            user_id: updatedUser.user_id,
            email: updatedUser.email,
            full_name: updatedUser.full_name,
            role: updatedUser.role,
            updated_at: updatedUser.updated_at
        };
    },

    updateUserRole: async (userId, newRole) => {
        return await User.updateRole(userId, newRole);
    },

    deleteUser: async (userId) => {
        return await User.delete(userId);
    },

    verifyUser: async (userId, newRole) => {
        return await User.verify(userId, newRole);
    },

    getStats: async () => {
        return await User.countStats();
    }
};

module.exports = UserService;