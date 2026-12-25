import { ApiClient } from './ApiClient.js';
export class BranchRequestService extends ApiClient {
  catalog() { return this.get('/branch-requests/catalog'); }
  mine() { return this.get('/branch-requests/mine'); }
  submit(branch_id, note) { return this.post('/branch-requests', { branch_id, note }); }
  list(family_id) { return this.get('/branch-requests', { query: { family_id } }); }
  candidates(id) { return this.get(`/branch-requests/${id}/candidates`); }
  review(id, body) { return this.post(`/branch-requests/${id}/review`, body); }
  syncRole(id) { return this.post(`/branch-requests/${id}/sync-role`, {}); }
}
