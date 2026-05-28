import React from 'react';

const DEVELOPER_MODE_STORAGE_KEY = 'todobook:developer-mode';
const DEVELOPER_MODE_UNLOCK_CLICKS = 9;
const DEVELOPER_MODE_CHANGE_EVENT = 'todobook:developer-mode-change';

function readDeveloperMode(): boolean {
  try {
    return window.localStorage.getItem(DEVELOPER_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDeveloperMode(enabled: boolean): void {
  try {
    if (enabled) {
      window.localStorage.setItem(DEVELOPER_MODE_STORAGE_KEY, '1');
      return;
    }

    window.localStorage.removeItem(DEVELOPER_MODE_STORAGE_KEY);
  } catch {
    // Developer mode is only a local UI convenience.
  }
}

export function useDeveloperMode(): [boolean, React.Dispatch<React.SetStateAction<boolean>>] {
  const [enabled, setEnabledState] = React.useState(readDeveloperMode);

  const setEnabled: React.Dispatch<React.SetStateAction<boolean>> = React.useCallback((next) => {
    setEnabledState((current) => {
      const resolved = typeof next === 'function' ? next(current) : next;
      writeDeveloperMode(resolved);
      window.dispatchEvent(new Event(DEVELOPER_MODE_CHANGE_EVENT));
      return resolved;
    });
  }, []);

  React.useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key === DEVELOPER_MODE_STORAGE_KEY) {
        setEnabledState(readDeveloperMode());
      }
    }

    function handleLocalChange() {
      setEnabledState(readDeveloperMode());
    }

    window.addEventListener('storage', handleStorage);
    window.addEventListener(DEVELOPER_MODE_CHANGE_EVENT, handleLocalChange);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(DEVELOPER_MODE_CHANGE_EVENT, handleLocalChange);
    };
  }, []);

  return [enabled, setEnabled];
}

export function useDeveloperModeUnlock() {
  const [developerMode, setDeveloperMode] = useDeveloperMode();
  const clickStateRef = React.useRef<{ targetId: string | null; count: number }>({ targetId: null, count: 0 });

  const registerUnlockClick = React.useCallback(
    (targetId: string) => {
      const clickState = clickStateRef.current;
      if (clickState.targetId === targetId) {
        clickState.count += 1;
      } else {
        clickState.targetId = targetId;
        clickState.count = 1;
      }

      if (!developerMode && clickState.count >= DEVELOPER_MODE_UNLOCK_CLICKS) {
        setDeveloperMode(true);
        return true;
      }

      return developerMode;
    },
    [developerMode, setDeveloperMode]
  );

  return { developerMode, registerUnlockClick };
}

export function DeveloperOnly({ children }: { children: React.ReactNode }) {
  const [developerMode] = useDeveloperMode();
  return developerMode ? <>{children}</> : null;
}
