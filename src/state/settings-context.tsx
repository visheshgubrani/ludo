import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  DEFAULT_USER_SETTINGS,
  type UserSettings,
  loadUserSettings,
  saveUserSettings,
} from '@/storage/settings-storage';

export type UserSettingsPatch = Partial<Omit<UserSettings, 'version'>>;

export interface SettingsContextValue {
  readonly settings: UserSettings;
  readonly hydrated: boolean;
  readonly updateSettings: (patch: UserSettingsPatch) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { readonly children: React.ReactNode }) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [hydrated, setHydrated] = useState(false);
  const settingsRef = useRef<UserSettings>(DEFAULT_USER_SETTINGS);
  const userUpdatedRef = useRef(false);

  useEffect(() => {
    let active = true;
    loadUserSettings()
      .then((loaded) => {
        if (active && !userUpdatedRef.current) {
          settingsRef.current = loaded;
          setSettings(loaded);
        }
      })
      .finally(() => {
        if (active) {
          setHydrated(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const updateSettings = useCallback((patch: UserSettingsPatch) => {
    const next: UserSettings = {
      ...settingsRef.current,
      ...patch,
      version: 1,
    };
    userUpdatedRef.current = true;
    settingsRef.current = next;
    setSettings(next);
    void saveUserSettings(next).catch(() => {});
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({ settings, hydrated, updateSettings }),
    [settings, hydrated, updateSettings]
  );

  return <SettingsContext value={value}>{children}</SettingsContext>;
}

export function useSettings(): SettingsContextValue {
  const context = React.use(SettingsContext);
  if (context === null) {
    throw new Error('useSettings must be used inside a SettingsProvider.');
  }
  return context;
}
