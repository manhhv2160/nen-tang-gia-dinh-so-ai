// Xác thực, đăng ký, đăng nhập, JWT & Quản lý tài khoản
import { ApiClient } from './ApiClient.js';
import { StorageHelper } from '../utils/StorageHelper.js';

export class AuthService extends ApiClient {
  async login(email, password) {
    const data = await this.post('/auth/login', { email, password }, { auth: false });
    StorageHelper.setSession({ token: data.token, user: data.user });
    return data.user;
  }

  register({ full_name, email, password }) {
    return this.post(
      '/auth/register',
      { username: full_name, full_name, email, password },
      { auth: false }
    );
  }

  me() {
    return this.get('/auth/me');
  }

  listUsers() {
    return this.get('/users');
  }

  getUserById(userId) {
    return this.get(`/users/${userId}`);
  }

  updateProfile(userId, payload) {
    return this.request('PUT', `/users/${userId}`, { body: payload });
  }

  updateUserRole(userId, role) {
    return this.request('PUT', `/users/${userId}/role`, { body: { role } });
  }

  verifyUser(userId) {
    return this.request('PUT', `/users/${userId}/verify`, { body: {} });
  }

  deleteUser(userId) {
    return this.delete(`/users/${userId}`);
  }

  getUserStats() {
    return this.get('/users/stats');
  }

  logout() {
    StorageHelper.clear();
  }
}