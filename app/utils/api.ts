const API_URL = process.env.NEXT_PUBLIC_API_URL;

/** Prevents multiple 401 redirects from racing each other. */
let isLoggingOut = false;

function handleUnauthorized() {
  if (typeof window === 'undefined' || isLoggingOut) return;
  isLoggingOut = true;
  localStorage.removeItem('access_token');
  localStorage.removeItem('user');
  window.location.href = '/login';
}

interface RequestOptions extends RequestInit {
  isPublic?: boolean;
}

/**
 * Central fetch wrapper.
 * - Skips the request entirely when no token is stored (unless options.isPublic is true).
 * - Auto-logs out the user on any 401 response (for authenticated requests).
 */
async function request<T = any>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;

  // Guard: never fire authenticated requests without a token
  if (!options.isPublic && !token) {
    throw new Error('Not authenticated');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };

  const response = await fetch(`${API_URL}/v1${path}`, {
    cache: 'no-store',
    ...options,
    headers,
  });

  if (response.status === 204) {
    return {} as T;
  }

  // Auto-logout on 401 (expired / invalid token) for authenticated requests
  if (response.status === 401 && !options.isPublic) {
    handleUnauthorized();
    throw new Error('Session expired');
  }

  if (!response.ok) {
    let errorMessage = `Request failed with status ${response.status}`;
    try {
      const errorData = await response.json();
      errorMessage = errorData.message || errorMessage;
    } catch (_) {
      // JSON parsing failed, use fallback message
    }
    throw new Error(errorMessage);
  }

  return response.json();
}

/** Call after a successful login to re-arm the 401 redirect guard. */
export function resetLogoutFlag() {
  isLoggingOut = false;
}

export const api = {
  users: {
    list: () => request<any[]>('/users'),
    create: (data: any) => request<any>('/users', { method: 'POST', body: JSON.stringify(data) }),
    get: (id: string) => request<any>(`/users/${id}`),
    update: (id: string, data: any) => request<any>(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => request<any>(`/users/${id}`, { method: 'DELETE' }),
  },
  locations: {
    list: () => request<any[]>('/locations'),
    create: (data: any) => request<any>('/locations', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/locations/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => request<any>(`/locations/${id}`, { method: 'DELETE' }),
    getItems: (locationId: string) => request<any[]>(`/locations/${locationId}/items`),
    addOrUpdateItem: (locationId: string, data: any) => request<any>(`/locations/${locationId}/items`, { method: 'POST', body: JSON.stringify(data) }),
    removeItem: (locationId: string, itemId: string) => request<any>(`/locations/${locationId}/items/${itemId}`, { method: 'DELETE' }),
    getDepartments: (locationId: string) => request<any[]>(`/locations/${locationId}/departments`),
    addOrUpdateDepartment: (locationId: string, data: any) => request<any>(`/locations/${locationId}/departments`, { method: 'POST', body: JSON.stringify(data) }),
    removeDepartment: (locationId: string, departmentId: string) => request<any>(`/locations/${locationId}/departments/${departmentId}`, { method: 'DELETE' }),
    duplicate: (id: string, data: { name: string }) =>
      request<any>(`/locations/${id}/duplicate`, { method: 'POST', body: JSON.stringify(data) }),
  },
  vendors: {
    list: (locationId?: string) => {
      const q = new URLSearchParams();
      if (locationId) q.set('location_id', locationId);
      const query = q.toString() ? `?${q.toString()}` : '';
      return request<any[]>(`/vendors${query}`);
    },
    listUnassigned: (locationId: string, departmentId?: string) => {
      const q = new URLSearchParams();
      if (locationId) q.set('location_id', locationId);
      if (departmentId) q.set('department_id', departmentId);
      const query = q.toString() ? `?${q.toString()}` : '';
      return request<any[]>(`/vendors/unassigned${query}`);
    },
    create: (data: any) => request<any>('/vendors', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any, locationId?: string) => {
      const query = locationId && locationId !== 'all' ? `?location_id=${locationId}` : '';
      return request<any>(`/vendors/${id}${query}`, { method: 'PATCH', body: JSON.stringify(data) });
    },
    delete: (id: string, locationId?: string) => {
      const query = locationId && locationId !== 'all' ? `?location_id=${locationId}` : '';
      return request<any>(`/vendors/${id}${query}`, { method: 'DELETE' });
    },
    departments: () => request<any[]>('/vendors/departments'),
    getLocationAssignments: (id: string) => request<any[]>(`/vendors/${id}/locations`),
    assignToLocation: (id: string, locationId: string, data?: { email?: string; otherEmails?: string }) =>
      request<any>(`/vendors/${id}/locations/${locationId}`, {
        method: 'POST',
        ...(data ? { body: JSON.stringify(data) } : {}),
      }),
    updateLocationEmails: (id: string, locationId: string, data: { email?: string | null; otherEmails?: string | null }) =>
      request<any>(`/vendors/${id}/locations/${locationId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    removeFromLocation: (id: string, locationId: string) =>
      request<any>(`/vendors/${id}/locations/${locationId}`, { method: 'DELETE' }),
    copyToLocation: (id: string, data: { sourceLocationId: string; targetLocationId: string }) =>
      request<{ vendorId: string; sourceLocationId: string; targetLocationId: string; replaced: boolean; copiedItemsCount: number }>(
        `/vendors/${id}/copy`,
        { method: 'POST', body: JSON.stringify(data) },
      ),
  },
  departments: {
    list: () => request<any[]>('/vendors/departments'),
    create: (data: any) => request<any>('/vendors/departments', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/vendors/departments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => request<any>(`/vendors/departments/${id}`, { method: 'DELETE' }),
  },
  productTypes: {
    list: (includeInactive?: boolean) => {
      const query = includeInactive ? '?includeInactive=true' : '';
      return request<any[]>(`/product-types${query}`);
    },
    get: (id: string) => request<any>(`/product-types/${id}`),
    create: (data: any) => request<any>('/product-types', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/product-types/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => request<any>(`/product-types/${id}`, { method: 'DELETE' }),
  },
  items: {
    list: (params?: { vendorId?: string; productTypeId?: string; locationId?: string; search?: string; page?: number; limit?: number; sortBy?: string; sortOrder?: string; includeInactive?: boolean; status?: string }) => {
      const q = new URLSearchParams();
      if (params?.vendorId) q.set('vendor_id', params.vendorId);
      if (params?.productTypeId) q.set('product_type_id', params.productTypeId);
      if (params?.locationId && params.locationId !== 'all') q.set('location_id', params.locationId);
      if (params?.search) q.set('search', params.search);
      if (params?.page != null) q.set('page', String(params.page));
      if (params?.limit != null) q.set('limit', String(params.limit));
      if (params?.sortBy) q.set('sortBy', params.sortBy);
      if (params?.sortOrder) q.set('sortOrder', params.sortOrder);
      if (params?.includeInactive) q.set('includeInactive', 'true');
      if (params?.status) q.set('status', params.status);
      const query = q.toString() ? `?${q.toString()}` : '';
      return request<{ data: any[]; total: number; page: number; limit: number; totalPages: number }>(`/items${query}`);
    },
    listUnassigned: (locationId: string, vendorId?: string, productTypeId?: string) => {
      const q = new URLSearchParams();
      if (locationId) q.set('location_id', locationId);
      if (vendorId) q.set('vendor_id', vendorId);
      if (productTypeId) q.set('product_type_id', productTypeId);
      const query = q.toString() ? `?${q.toString()}` : '';
      return request<any[]>(`/items/unassigned${query}`);
    },
    create: (data: any) => request<any>('/items', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any, locationId?: string) => {
      const query = locationId && locationId !== 'all' ? `?location_id=${locationId}` : '';
      return request<any>(`/items/${id}${query}`, { method: 'PATCH', body: JSON.stringify(data) });
    },
    delete: (id: string, locationId?: string) => {
      const query = locationId && locationId !== 'all' ? `?location_id=${locationId}` : '';
      return request<any>(`/items/${id}${query}`, { method: 'DELETE' });
    },
    assignToLocation: (id: string, locationId: string, parLevel?: number, isActive?: boolean) =>
      request<any>(`/items/${id}/locations/${locationId}`, { method: 'POST', body: JSON.stringify({ parLevel, isActive }) }),
    removeFromLocation: (id: string, locationId: string) =>
      request<any>(`/items/${id}/locations/${locationId}`, { method: 'DELETE' }),
    addBackupVendor: (id: string, vendorId: string) =>
      request<any>(`/items/${id}/backup-vendors`, { method: 'POST', body: JSON.stringify({ vendorId }) }),
    removeBackupVendor: (id: string, vendorId: string) =>
      request<any>(`/items/${id}/backup-vendors/${vendorId}`, { method: 'DELETE' }),
    bulkValidate: (data: { items: any[]; locationId?: string }) =>
      request<any>('/items/bulk-validate', { method: 'POST', body: JSON.stringify(data) }),
    bulkUpload: (data: { items: any[]; locationId?: string }) =>
      request<any>('/items/bulk-upload', { method: 'POST', body: JSON.stringify(data) }),
  },
  schedules: {
    list: () => request<any[]>('/schedules'),
    create: (data: any) => request<any>('/schedules', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/schedules/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => request<any>(`/schedules/${id}`, { method: 'DELETE' }),
    trigger: (id: string) => request<any>(`/schedules/${id}/trigger`, { method: 'POST' }),
    deactivateLocation: (locationId: string) => request<any>(`/schedules/location/${locationId}/deactivate`, { method: 'PUT' }),
    activateLocation: (locationId: string) => request<any>(`/schedules/location/${locationId}/activate`, { method: 'PUT' }),
    deactivateVendor: (vendorId: string, locationId?: string) => request<any>(`/schedules/vendor/${vendorId}/deactivate`, { method: 'PUT', body: JSON.stringify({ locationId }) }),
    activateVendor: (vendorId: string, locationId?: string) => request<any>(`/schedules/vendor/${vendorId}/activate`, { method: 'PUT', body: JSON.stringify({ locationId }) }),
  },
  translations: {
    list: () => request<any[]>('/translations'),
    create: (data: any) => request<any>('/translations', { method: 'POST', body: JSON.stringify(data) }),
    translateText: (text: string) => request<{ success: boolean; original: string; translated: string }>(`/translations/translate?text=${encodeURIComponent(text)}`),
  },
  stockRecords: {
    list: (params?: { page?: number; limit?: number }) => {
      const q = new URLSearchParams();
      if (params?.page != null) q.set('page', String(params.page));
      if (params?.limit != null) q.set('limit', String(params.limit));
      const query = q.toString() ? `?${q.toString()}` : '';
      return request<any>(`/stock-records${query}`);
    },
    get: (id: string) => request<any>(`/stock-records/${id}`, { isPublic: true }),
    create: (data: any) => request<any>('/stock-records', { method: 'POST', body: JSON.stringify(data) }),
    complete: (id: string, data: any) => request<any>(`/stock-records/${id}/complete`, { method: 'PATCH', body: JSON.stringify(data), isPublic: true }),
  },
  purchaseOrders: {
    list: (params?: { status?: string; page?: number; limit?: number } | string) => {
      const q = new URLSearchParams();
      if (typeof params === 'string') {
        if (params) q.set('status', params);
      } else if (params) {
        if (params.status) q.set('status', params.status);
        if (params.page != null) q.set('page', String(params.page));
        if (params.limit != null) q.set('limit', String(params.limit));
      }
      const query = q.toString() ? `?${q.toString()}` : '';
      return request<any>(`/purchase-orders${query}`);
    },
    get: (id: string) => request<any>(`/purchase-orders/${id}`),
    create: (data: any) => request<any>('/purchase-orders', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => request<any>(`/purchase-orders/${id}`, { method: 'POST', body: JSON.stringify(data) }),
    send: (id: string, data: { emails: string[]; subject?: string; body?: string; notes?: string }) =>
      request<any>(`/purchase-orders/${id}/send`, { method: 'POST', body: JSON.stringify(data) }),
    getPdfUrl: (id: string) => {
      const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;
      const tokenParam = token ? `?token=${encodeURIComponent(token)}` : '';
      return `${API_URL}/v1/purchase-orders/${id}/pdf${tokenParam}`;
    },
  },
};
