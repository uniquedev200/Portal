import { useEffect, useRef, useState } from 'react';

export function formatIstFromEpoch(epochSec) {
  const istMs = (epochSec + 19800) * 1000; // UTC+05:30
  const d = new Date(istMs);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} IST`;
}

export function useSyncedIstClock(eventState, rttClockOffset = null) {
  const [istText, setIstText] = useState('--:--:-- IST');
  const offsetRef = useRef(0);

  useEffect(() => {
    if (typeof rttClockOffset === 'number') {
      offsetRef.current = rttClockOffset;
    } else if (eventState && typeof eventState.server_now === 'number' && offsetRef.current === 0) {
      offsetRef.current = eventState.server_now - Date.now() / 1000;
    }
  }, [rttClockOffset, eventState?.server_now]);

  useEffect(() => {
    const update = () => {
      const serverEpoch = Date.now() / 1000 + offsetRef.current;
      setIstText(formatIstFromEpoch(serverEpoch));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [rttClockOffset, eventState?.server_now]);

  return istText;
}

export function useSyncedTimer(eventState, rttClockOffset = null) {
  const [timerDisplay, setTimerDisplay] = useState(0);
  const offsetRef = useRef(0);

  useEffect(() => {
    if (typeof rttClockOffset === 'number') {
      offsetRef.current = rttClockOffset;
    } else if (eventState && typeof eventState.server_now === 'number' && offsetRef.current === 0) {
      offsetRef.current = eventState.server_now - Date.now() / 1000;
    }
  }, [rttClockOffset, eventState?.server_now]);

  useEffect(() => {
    if (!eventState) return;

    const computeRemaining = () => {
      if (eventState.round_status === 'running' && typeof eventState.timer_end_at === 'number') {
        const nowServer = Date.now() / 1000 + offsetRef.current;
        return Math.max(0, Math.floor(eventState.timer_end_at - nowServer));
      }
      return Math.max(0, Math.floor(eventState.timer_remaining || 0));
    };

    setTimerDisplay(computeRemaining());
    if (eventState.round_status !== 'running') return;

    const id = setInterval(() => {
      setTimerDisplay(computeRemaining());
    }, 100);
    return () => clearInterval(id);
  }, [
    rttClockOffset,
    eventState?.timer_end_at,
    eventState?.timer_remaining,
    eventState?.round_status,
    eventState?.current_round,
  ]);

  return timerDisplay;
}
