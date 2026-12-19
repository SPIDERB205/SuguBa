const API_BASE =
  (import.meta as ImportMeta & { env?: Record<string, string> }).env
    ?.VITE_API_BASE_URL ?? 'http://localhost:3000/api/v1';

export { API_BASE };

function getToken() {
  const token = localStorage.getItem('suguba-admin-token');
  if (!token) throw new Error('Session expirée. Reconnectez-vous.');
  return token;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const isPublicAuthRequest = ['/auth/login', '/auth/password/forgot', '/auth/password/reset', '/auth/mfa/setup', '/auth/mfa/enable', '/auth/mfa/verify'].includes(path);
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(!isPublicAuthRequest ? { Authorization: `Bearer ${getToken()}` } : {}),
      ...options.headers,
    },
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    if (isPublicAuthRequest && Array.isArray(data?.errors) && data.errors.every((item: unknown) => typeof item === 'string')) {
      throw new Error(data.errors.map((item: string) => item.replace(/^(identifier|password|body): /, '')).join(' '));
    }
    const baseMessage = Array.isArray(data?.message)
      ? data.message.join(', ')
      : data?.message ?? data?.error ?? 'La requête a échoué.';
    const validationDetails = Array.isArray(data?.errors)
      ? data.errors.filter((item: unknown): item is string => typeof item === 'string')
      : [];
    const message = validationDetails.length
      ? `${baseMessage} ${validationDetails.join(' · ')}`
      : baseMessage;
    if (!isPublicAuthRequest && response.status === 401) {
      localStorage.removeItem('suguba-admin-token');
      window.dispatchEvent(new CustomEvent('suguba:unauthorized', { detail: message }));
    }
    throw new Error(message);
  }
  return data as T;
}

export function jsonOptions(method: string, body?: unknown): RequestInit {
  return {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

export async function uploadImages(files: File[]): Promise<Array<{ url: string }>> {
  if (!files.length) return [];
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  const response = await fetch(`${API_BASE}/uploads/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${getToken()}` },
    body: formData,
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data?.message ?? 'Téléversement impossible.');
  }
  return data;
}


export async function uploadShopDocument(shopId: string, file: File, type: string) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('type', type);
  const response = await fetch(API_BASE + '/shops/' + shopId + '/documents', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + getToken() },
    body: formData,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.message ?? 'Envoi du document impossible.');
  return data;
}

export async function downloadShopDocument(shopId: string, documentId: string, filename: string) {
  const response = await fetch(API_BASE + '/shops/' + shopId + '/documents/' + documentId + '/file', {
    headers: { Authorization: 'Bearer ' + getToken() },
  });
  if (!response.ok) throw new Error('Téléchargement du document impossible.');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export async function downloadDriverDocument(driverId: string, documentId: string, filename: string) {
  const response = await fetch(API_BASE + '/drivers/' + driverId + '/documents/' + documentId + '/file', {
    headers: { Authorization: 'Bearer ' + getToken() },
  });
  if (!response.ok) throw new Error('Téléchargement du document impossible.');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
