import { useCallback } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAppStore } from '../../stores/useAppStore';

export function usePartnerActivityViewing() {
  const paired = useAppStore((s) => s.isPaired);
  const token = useAppStore((s) => s.authAccessToken);
  const baseUrl = useAppStore((s) => s.serverBaseUrl);
  const setViewing = useAppStore((s) => s.setPartnerActivityViewing);

  useFocusEffect(useCallback(() => {
    if (!paired || !token) return;
    let session = '';
    let timer: ReturnType<typeof setInterval> | undefined;
    let posting = false;
    const request = (method: 'POST' | 'DELETE', id: string) =>
      fetch(`${baseUrl}/v1/partner-view`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: id }),
      }).catch(() => null);
    const renew = async () => {
      if (!session || posting) return;
      const id = session;
      posting = true;
      await request('POST', id);
      posting = false;
      if (session !== id) await request('DELETE', id);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
      if (session) {
        const id = session;
        session = '';
        void request('DELETE', id);
        setViewing(false);
      }
    };
    const start = () => {
      if (session) return;
      session = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setViewing(true);
      void renew();
      timer = setInterval(() => { void renew(); }, 8000);
    };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') start();
      else stop();
    });
    return () => { sub.remove(); stop(); };
  }, [paired, token, baseUrl, setViewing]));
}
