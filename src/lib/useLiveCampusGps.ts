import { useCallback, useEffect, useState } from 'react';
import {
  type LiveGpsWatchSnapshot,
  normalizeCampusRadiusMeters,
  startLiveCampusGpsWatch,
} from './geofence';

interface UseLiveCampusGpsParams {
  enabled: boolean;
  schoolLat: unknown;
  schoolLng: unknown;
  allowedRadiusMeters: unknown;
}

/**
 * Automatically starts continuous live GPS tracking (watchPosition with
 * high-accuracy primary + standard-accuracy fallback) while a screen is active,
 * and stops tracking (clearWatch) immediately when the screen unmounts or disables.
 */
export function useLiveCampusGps({
  enabled,
  schoolLat,
  schoolLng,
  allowedRadiusMeters,
}: UseLiveCampusGpsParams): {
  snapshot: LiveGpsWatchSnapshot;
  retryWatch: () => void;
} {
  const normalizedRadius = normalizeCampusRadiusMeters(allowedRadiusMeters);
  const [restartNonce, setRestartNonce] = useState(0);
  const [snapshot, setSnapshot] = useState<LiveGpsWatchSnapshot>(() => ({
    state: 'checking',
    mode: 'high',
    allowedRadiusMeters: normalizedRadius,
  }));

  useEffect(() => {
    if (!enabled) return;

    setSnapshot({
      state: 'checking',
      mode: 'high',
      allowedRadiusMeters: normalizedRadius,
    });

    const stopWatch = startLiveCampusGpsWatch({
      schoolLat,
      schoolLng,
      allowedRadiusMeters: normalizedRadius,
      onUpdate: (next) => {
        setSnapshot(next);
      },
    });

    return () => {
      stopWatch();
    };
  }, [enabled, schoolLat, schoolLng, normalizedRadius, restartNonce]);

  const retryWatch = useCallback(() => {
    setRestartNonce((n) => n + 1);
  }, []);

  return { snapshot, retryWatch };
}
