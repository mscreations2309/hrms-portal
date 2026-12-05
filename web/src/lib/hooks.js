import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** Load data from a GET endpoint; re-runs when `url` changes. Pass null to skip. */
export function useApi(url, { initial = null } = {}) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(!!url);
  const seq = useRef(0);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!url) return;
    const id = ++seq.current;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const d = await api.get(url);
      if (id === seq.current) setData(d);
    } catch (e) {
      if (id === seq.current) setError(e);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, setData, error, loading, reload: () => load({ quiet: true }) };
}

export function useDocumentTitle(title, company) {
  useEffect(() => {
    document.title = [title, company || 'HRMS'].filter(Boolean).join(' · ');
  }, [title, company]);
}
