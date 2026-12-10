'use client';

import { useState, useEffect, useCallback } from 'react';

interface FavoriteActress {
  id: string;
  name_ja: string;
  name_cn: string | null;
  avatar_url: string | null;
  added_at: number;
}

interface UseFavoritesReturn {
  favorites: FavoriteActress[];
  isFavorite: (id: string) => boolean;
  addFavorite: (actress: Omit<FavoriteActress, 'added_at'>) => void;
  removeFavorite: (id: string) => void;
  toggleFavorite: (actress: Omit<FavoriteActress, 'added_at'>) => void;
  favoriteCount: number;
}

const STORAGE_KEY = 'javstar_favorites';
// 遊戲（Telegram Mini App）嘅 token，同 origin localStorage 共用。
// 有就代表呢位訪客係 bot 用戶，心心會同步上伺服器、跨裝置跟身。
const GAME_TOKEN_KEY = 'javstar_game_token';

/**
 * 收藏女優 Hook
 * - 冇 game token（普通瀏覽器）：純 localStorage。
 * - 有 game token（Telegram 用戶）：以伺服器為真相來源，localStorage 做即時快取；
 *   第一次同步會將本地已有心心推上伺服器（本地 ∪ 伺服器，唔會漏）。
 */
export function useFavorites(): UseFavoritesReturn {
  const [favorites, setFavorites] = useState<FavoriteActress[]>([]);

  const persist = useCallback((list: FavoriteActress[]) => {
    setFavorites(list);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (err) {
      console.error('Failed to save favorites:', err);
    }
  }, []);

  const pushServer = useCallback((actressId: string, favorite: boolean) => {
    let token = '';
    try { token = localStorage.getItem(GAME_TOKEN_KEY) || ''; } catch { /* noop */ }
    if (!token) return;
    fetch('/api/favorites', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-game-token': token },
      body: JSON.stringify({ actress_id: actressId, favorite }),
    }).catch(() => { /* noop */ });
  }, []);

  // 開頁：先讀本地（即時），有 game token 就同伺服器同步。
  useEffect(() => {
    let local: FavoriteActress[] = [];
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) local = JSON.parse(saved);
    } catch (err) {
      console.error('Failed to load favorites:', err);
    }
    if (Array.isArray(local) && local.length) setFavorites(local);

    let token = '';
    try { token = localStorage.getItem(GAME_TOKEN_KEY) || ''; } catch { /* noop */ }
    if (!token) return;

    let cancelled = false;
    (async () => {
      try {
        const r = await fetch('/api/favorites', { headers: { 'x-game-token': token } });
        if (!r.ok) return;
        const { ids } = await r.json();
        const serverSet = new Set<string>(((ids as any[]) || []).map(String));
        const localIds = local.map((f) => String(f.id));
        const missing = localIds.filter((id) => !serverSet.has(id));
        // 本地獨有嘅心心推上伺服器，令兩邊一致。
        if (missing.length) {
          await fetch('/api/favorites', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-game-token': token },
            body: JSON.stringify({ merge: missing }),
          });
          missing.forEach((id) => serverSet.add(id));
        }
        if (cancelled || serverSet.size === 0 && local.length === 0) return;
        const byId = new Map(local.map((f) => [String(f.id), f]));
        const merged: FavoriteActress[] = [...serverSet].map(
          (id) => byId.get(id) ?? { id, name_ja: '', name_cn: null, avatar_url: null, added_at: Date.now() },
        );
        persist(merged);
      } catch { /* noop */ }
    })();
    return () => { cancelled = true; };
  }, [persist]);

  const isFavorite = useCallback((id: string) => {
    return favorites.some((f) => String(f.id) === String(id));
  }, [favorites]);

  const addFavorite = useCallback((actress: Omit<FavoriteActress, 'added_at'>) => {
    if (favorites.some((f) => String(f.id) === String(actress.id))) return;
    persist([{ ...actress, added_at: Date.now() }, ...favorites]);
    pushServer(String(actress.id), true);
  }, [favorites, persist, pushServer]);

  const removeFavorite = useCallback((id: string) => {
    persist(favorites.filter((f) => String(f.id) !== String(id)));
    pushServer(String(id), false);
  }, [favorites, persist, pushServer]);

  const toggleFavorite = useCallback((actress: Omit<FavoriteActress, 'added_at'>) => {
    if (favorites.some((f) => String(f.id) === String(actress.id))) {
      removeFavorite(actress.id);
    } else {
      addFavorite(actress);
    }
  }, [favorites, addFavorite, removeFavorite]);

  return {
    favorites,
    isFavorite,
    addFavorite,
    removeFavorite,
    toggleFavorite,
    favoriteCount: favorites.length,
  };
}

export default useFavorites;
