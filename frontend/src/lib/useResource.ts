import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { orgHeaders, useAuth } from '../context/AuthContext';

export function useOrgApi() {
  const { orgId } = useAuth();
  const get = useCallback(<T = any>(path: string) => api<T>(path, { headers: orgHeaders(orgId) }), [orgId]);
  const post = useCallback(<T = any>(path: string, body?: unknown) =>
    api<T>(path, { method: 'POST', body, headers: orgHeaders(orgId) }), [orgId]);
  const put = useCallback(<T = any>(path: string, body?: unknown) =>
    api<T>(path, { method: 'PUT', body, headers: orgHeaders(orgId) }), [orgId]);
  const patch = useCallback(<T = any>(path: string, body?: unknown) =>
    api<T>(path, { method: 'PATCH', body, headers: orgHeaders(orgId) }), [orgId]);
  const del = useCallback(<T = any>(path: string) =>
    api<T>(path, { method: 'DELETE', headers: orgHeaders(orgId) }), [orgId]);
  const headers = orgHeaders(orgId);
  return { orgId, headers, get, post, put, patch, del };
}

export function useResource<T = any>(path: string | null) {
  const { get } = useOrgApi();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!path) { setLoading(false); return; }
    setLoading(true); setError('');
    try { setData(await get<T>(path)); }
    catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, [path, get]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, loading, reload };
}
