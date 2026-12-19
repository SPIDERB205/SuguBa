import { apiRequest } from './api';
import type {
  Claim, ClaimListResponse, ClaimResolution, ClaimStatus, ClaimPriority, ClaimCategory,
} from '../types/claims.types';

export type ClaimQuery = {
  page?: number; limit?: number; q?: string; status?: ClaimStatus;
  priority?: ClaimPriority; category?: ClaimCategory; customerId?: string; assignedToId?: string;
};

export const claimsApi = {
  list(params: ClaimQuery = {}) {
    const query = new URLSearchParams({
      page: String(params.page ?? 1),
      limit: String(params.limit ?? 20),
    });
    if (params.q?.trim()) query.set('q', params.q.trim());
    if (params.status) query.set('status', params.status);
    if (params.priority) query.set('priority', params.priority);
    if (params.category) query.set('category', params.category);
    if (params.customerId) query.set('customerId', params.customerId);
    if (params.assignedToId) query.set('assignedToId', params.assignedToId);
    return apiRequest<ClaimListResponse>(`/claims?${query.toString()}`);
  },

  get(id: string) {
    return apiRequest<Claim>(`/claims/${encodeURIComponent(id)}`);
  },

  create(payload: {
    customerId: string; orderId?: string; category: ClaimCategory; priority?: ClaimPriority;
    subject: string; description: string;
  }) {
    return apiRequest<Claim>('/claims', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
  },

  assign(id: string, assignedToId: string | null) {
    return apiRequest<Claim>(`/claims/${encodeURIComponent(id)}/assignment`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assignedToId }),
    });
  },

  updateStatus(id: string, payload: { status: ClaimStatus; resolution?: string; note?: string }) {
    return apiRequest<Claim>(`/claims/${encodeURIComponent(id)}/status`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
  },

  resolve(id: string, payload: ClaimResolution) {
    return this.updateStatus(id, payload);
  },

  addMessage(id: string, body: string, isInternal = false) {
    return apiRequest<Claim>(`/claims/${encodeURIComponent(id)}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body, isInternal }),
    });
  },
};
