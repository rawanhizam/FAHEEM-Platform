import { useEffect, useState } from 'react';
import {
  applyPWAUpdate,
  checkForPWAUpdate,
  deferPWAUpdate,
  getPWAUpdateSnapshot,
  type PWAUpdateSnapshot,
  subscribePWAUpdate,
} from '../services/pwaUpdateManager';

export function usePWAUpdate() {
  const [snapshot, setSnapshot] = useState<PWAUpdateSnapshot>(() =>
    getPWAUpdateSnapshot()
  );

  useEffect(() => {
    return subscribePWAUpdate(setSnapshot);
  }, []);

  return {
    ...snapshot,
    applyUpdate: applyPWAUpdate,
    deferUpdate: deferPWAUpdate,
    checkForUpdate: checkForPWAUpdate,
  };
}
