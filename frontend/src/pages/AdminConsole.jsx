import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Cpu,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  Volume2,
  Wifi,
  Zap,
} from 'lucide-react';
import { formatStuck, formatTimer } from '../utils/audio';
import { useSyncedIstClock, useSyncedTimer } from '../utils/useSyncedTimer';

export default function AdminConsole() {
  const [authed, setAuthed] = useState(false);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const [eventState, setEventState] = useState(null);
  const [teams, setTeams] = useState([]);
  const [podium, setPodium] = useState([]);
  const [onlineSystems, setOnlineSystems] = useState({});
  const [sysRange, setSysRange] = useState({ min: 1, max: 60 });
  const [clockOffset, setClockOffset] = useState(null);
  const timerDisplay = useSyncedTimer(eventState, clockOffset);
  const istClock = useSyncedIstClock(eventState, clockOffset);
  const [toast, setToast] = useState('');
  const [busyLabel, setBusyLabel] = useState('');

  // Assign Systems Modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [excludedSys, setExcludedSys] = useState(new Set());

  // Per-round configurable duration (minutes)
  const [roundMinutes, setRoundMinutes] = useState({ 1: '35', 2: '45', 3: '40', 4: '45' });

  // Swap Faction
  const [swapA, setSwapA] = useState('');
  const [swapB, setSwapB] = useState('');

  // Compensation
  const [compTeamId, setCompTeamId] = useState('');
  const [compDelta, setCompDelta] = useState('50');
  const [compReason, setCompReason] = useState('Hardware / PC freeze compensation');

  // Disqualify Warning Dialog
  const [disqTarget, setDisqTarget] = useState(null);

  // Podium Manual / ESP32 Verify
  const [podBoat, setPodBoat] = useState('1');
  const [podTeamId, setPodTeamId] = useState('');
  const [podKey, setPodKey] = useState('');
  const [podUsb, setPodUsb] = useState('ESP32-BOAT-01');
  const [trackerUrl, setTrackerUrl] = useState('https://doomtracker123.vercel.app');

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const fetchAdminState = async () => {
    const res = await fetch('/api/admin/state');
    if (res.status === 401) {
      setAuthed(false);
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setAuthed(true);
      setEventState(data.event_state);
      setTeams(data.teams || []);
      setPodium(data.podium || []);
      if (data.online_systems) setOnlineSystems(data.online_systems);
      if (data.system_range) setSysRange(data.system_range);
      if (data.event_state?.excluded_systems) {
        setExcludedSys(new Set(data.event_state.excluded_systems));
      }
      if (data.event_state?.tracker_base_url) {
        setTrackerUrl(data.event_state.tracker_base_url);
      }
    }
  };

  useEffect(() => {
    fetchAdminState();
  }, []);

  useEffect(() => {
    if (!authed) return;
    let closedByCleanup = false;
    let reconnectTimer = null;
    let ws = null;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws/admin`);
      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'TIME_SYNC', t0: Date.now() / 1000 }));
      };
      ws.onmessage = (evt) => {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'TIME_SYNC_RES') {
          const t1 = Date.now() / 1000;
          const rtt = Math.max(0, t1 - msg.t0);
          setClockOffset(msg.server_now - (msg.t0 + rtt / 2));
          return;
        }
        if (msg.type === 'FULL_STATE') {
          setEventState(msg.event_state);
          setTeams(msg.teams || []);
          setPodium(msg.podium || []);
          if (msg.online_systems) setOnlineSystems(msg.online_systems);
        } else if (msg.type === 'ONLINE_SYSTEMS') {
          setOnlineSystems(msg.online_systems || {});
        }
      };
      ws.onclose = () => {
        if (!closedByCleanup) reconnectTimer = setTimeout(connect, 1500);
      };
    };

    connect();
    return () => {
      closedByCleanup = true;
      clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [authed]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setBusyLabel('Authenticating...');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        setLoginError('Invalid admin credentials');
        return;
      }
      await fetchAdminState();
    } finally {
      setBusyLabel('');
    }
  };

  const apiPost = async (url, body = null, successMsg = 'Done') => {
    setBusyLabel('Syncing...');
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify(data.detail || 'Action failed');
        return false;
      }
      if (data.online_systems) setOnlineSystems(data.online_systems);
      notify(successMsg);
      return true;
    } catch {
      notify('Network error');
      return false;
    } finally {
      setBusyLabel('');
    }
  };

  const pingSystems = async () => {
    setBusyLabel('Pinging devices...');
    try {
      const res = await fetch('/api/admin/ping-systems', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setOnlineSystems(data.online_systems || {});
        const count = Object.keys(data.online_systems || {}).length;
        notify(`Ping complete: ${count} device(s) online`);
      }
    } finally {
      setBusyLabel('');
    }
  };

  const excludeOfflineSystems = () => {
    const next = new Set();
    for (let i = sysRange.min; i <= sysRange.max; i++) {
      const num = String(i).padStart(2, '0');
      if (!onlineSystems[num]) next.add(num);
    }
    setExcludedSys(next);
    notify(`Excluded ${next.size} offline system(s)`);
  };

  const toggleExcluded = (numStr) => {
    setExcludedSys((prev) => {
      const next = new Set(prev);
      if (next.has(numStr)) next.delete(numStr);
      else next.add(numStr);
      return next;
    });
  };

  const confirmAssignSystems = async () => {
    const ok = await apiPost(
      '/api/admin/assign-systems',
      { excluded_systems: Array.from(excludedSys) },
      'Random system numbers assigned!'
    );
    if (ok) setAssignModalOpen(false);
  };

  if (!authed) {
    return (
      <div className="min-h-screen bg-[#090D16] flex items-center justify-center p-4">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm rounded bg-[#0F1624] border border-[#1E293B] p-6 space-y-4"
        >
          <div className="font-mono-code text-xs uppercase tracking-widest text-[#38BDF8]">
            /fishnchips • Restricted Command Center
          </div>
          <h1 className="font-shield text-2xl font-bold text-white">ADMIN AUTHENTICATION</h1>
          <div className="space-y-3">
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              className="w-full px-3 py-2 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="w-full px-3 py-2 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
              autoFocus
            />
          </div>
          {loginError && <div className="text-xs text-[#EF4444]">{loginError}</div>}
          <button
            type="submit"
            disabled={!!busyLabel}
            className="w-full py-2.5 rounded bg-[#38BDF8] text-[#090D16] font-mono-code text-xs font-semibold uppercase inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {busyLabel ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {busyLabel || 'Unlock Command Console'}
          </button>
        </form>
      </div>
    );
  }

  const sysSet = new Set();
  for (let i = sysRange.min; i <= sysRange.max; i++) {
    sysSet.add(String(i).padStart(2, '0'));
  }
  Object.keys(onlineSystems).forEach((k) => {
    if (/^\d+$/.test(k)) sysSet.add(k);
  });
  const sysNumbers = Array.from(sysSet).sort((a, b) => Number(a) - Number(b));

  return (
    <div className="min-h-screen bg-[#090D16] text-[#F1F5F9] p-4 sm:p-6 max-w-[1440px] mx-auto space-y-6 overflow-x-hidden">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1E293B]">
        <div>
          <div className="font-mono-code text-xs uppercase tracking-widest text-[#38BDF8]">
            Avengers Doomsday • Admin Command Center (/fishnchips)
          </div>
          <h1 className="font-shield text-3xl font-bold text-white">BATTLEWORLD DIRECTOR CONSOLE</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {busyLabel && (
            <span className="px-3 py-1.5 rounded bg-[#0F1624] border border-[#38BDF8] font-mono-code text-xs text-[#38BDF8] inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {busyLabel}
            </span>
          )}
          {toast && (
            <span className="px-3 py-1.5 rounded bg-[#121815] border border-[#10B981] font-mono-code text-xs text-[#10B981]">
              {toast}
            </span>
          )}
          <button
            onClick={pingSystems}
            className="px-3 py-1.5 rounded bg-[#0F1624] border border-[#1E293B] hover:border-[#10B981] font-mono-code text-xs text-[#10B981] inline-flex items-center gap-1.5"
          >
            <Wifi className="w-3.5 h-3.5" /> {Object.keys(onlineSystems).length} Online
          </button>
          <div className="px-3.5 py-1.5 rounded bg-[#0F1624] border border-[#1E293B] font-mono-code text-xs">
            <strong className="text-[#38BDF8] mr-2">{istClock}</strong>
            Round <strong className="text-[#38BDF8]">{eventState?.current_round ?? 0}</strong> •{' '}
            <strong className="text-white">{eventState?.round_status?.toUpperCase()}</strong> •{' '}
            <strong className="text-[#10B981]">{formatTimer(timerDisplay)}</strong>
          </div>
          <button
            onClick={() => apiPost('/api/admin/boot', null, 'System Booted! Welcome screens active.')}
            className="px-4 py-2 rounded bg-[#10B981] text-[#0B0F0D] font-mono-code text-xs font-bold uppercase"
          >
            {eventState?.booted ? 'System Booted' : 'Boot & Start'}
          </button>
          <button
            onClick={() => {
              setAssignModalOpen(true);
              pingSystems();
            }}
            className="px-4 py-2 rounded bg-[#38BDF8] text-[#090D16] font-mono-code text-xs font-bold uppercase inline-flex items-center gap-1.5"
          >
            <Cpu className="w-3.5 h-3.5" /> Reassign Systems
          </button>
          <button
            onClick={() => apiPost('/api/admin/return-to-board', null, 'Projector returned to live leaderboard!')}
            className={`px-3.5 py-2 rounded font-mono-code text-xs font-bold uppercase ${
              eventState?.round_status === 'cutscene'
                ? 'bg-[#F59E0B] text-[#050505] animate-pulse'
                : 'bg-[#0F1624] border border-[#1E293B] text-[#CBD5E1] hover:border-[#38BDF8]'
            }`}
          >
            {eventState?.round_status === 'cutscene' ? 'End Cutscene & Unlock Tasks' : 'Return to Live Board'}
          </button>
          <button
            onClick={() => {
              if (window.confirm('Reset all scores, rounds, and podiums? Current teams remain registered.')) {
                apiPost('/api/admin/reset-event', null, 'Event state reset.');
              }
            }}
            className="px-3 py-2 rounded bg-[#1B0E11] border border-[#33181E] font-mono-code text-xs text-[#EF4444]"
          >
            Reset Event
          </button>
          {eventState?.testing_mode ? (
            <button
              onClick={() => {
                if (
                  window.confirm(
                    'EXIT TESTING MODE & START REAL EVENT: This wipes all test scores/data and restores all 28 registered teams in standby. Proceed?'
                  )
                ) {
                  apiPost('/api/admin/testing-mode/exit', null, 'Test data wiped! 28 real teams restored.');
                }
              }}
              className="px-3.5 py-2 rounded bg-[#10B981] text-[#050505] font-mono-code text-xs font-bold uppercase"
            >
              Start Real Event (28 Teams)
            </button>
          ) : (
            <button
              onClick={() => {
                if (
                  window.confirm(
                    'ENTER TESTING MODE: Switches to 2 test teams (PINs 1111 & 2222) so you can rehearse. You can wipe test data and restore all 28 real teams anytime.'
                  )
                ) {
                  apiPost('/api/admin/testing-mode/enter', null, 'Testing Mode active (2 test teams).');
                }
              }}
              className="px-3.5 py-2 rounded bg-[#F59E0B] text-[#050505] font-mono-code text-xs font-bold uppercase"
            >
              Testing Mode (2 Teams)
            </button>
          )}
        </div>
      </header>

      {eventState?.testing_mode && (
        <div className="p-4 rounded bg-[#1B150E] border-2 border-[#F59E0B] flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono-code text-xs text-[#F59E0B]">
            <strong>TESTING MODE ACTIVE:</strong> Running with 2 temporary test teams (ALPHA TEST • PIN 1111, OMEGA TEST • PIN 2222). Click <strong>Start Real Event</strong> when ready to wipe test data and restore all 28 teams.
          </div>
          <button
            onClick={() => {
              if (
                window.confirm(
                  'EXIT TESTING MODE & START REAL EVENT: This wipes all test scores/data and restores all 28 registered teams in standby. Proceed?'
                )
              ) {
                apiPost('/api/admin/testing-mode/exit', null, 'Test data wiped! 28 real teams restored.');
              }
            }}
            className="px-4 py-1.5 rounded bg-[#10B981] text-[#050505] font-mono-code text-xs font-bold uppercase shrink-0"
          >
            Wipe Test Data &amp; Start Real Event
          </button>
        </div>
      )}

      {/* Control Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. Fixed Roster & System Assignment */}
        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3 min-w-0">
          <div className="flex items-center justify-between">
            <h2 className="font-shield text-lg font-bold uppercase text-white">1. Fixed Roster ({teams.length})</h2>
            <span className="px-2 py-0.5 rounded bg-[#121815] border border-[#10B981] font-mono-code text-[10px] text-[#10B981] uppercase">
              Locked
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 font-mono-code text-xs text-center">
            <div className="p-2.5 rounded bg-[#090D16] border border-[#1E293B]">
              <div className="text-[10px] text-[#94A3B8]">TEAMS</div>
              <div className="text-lg font-bold text-white mt-0.5">{teams.length}</div>
            </div>
            <div className="p-2.5 rounded bg-[#090D16] border border-[#1E293B]">
              <div className="text-[10px] text-[#94A3B8]">ASSIGNED</div>
              <div className="text-lg font-bold text-[#38BDF8] mt-0.5">
                {teams.filter((t) => !!t.system_number).length}
              </div>
            </div>
            <div className="p-2.5 rounded bg-[#090D16] border border-[#1E293B]">
              <div className="text-[10px] text-[#94A3B8]">ONLINE</div>
              <div className="text-lg font-bold text-[#10B981] mt-0.5">
                {Object.keys(onlineSystems).length}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-[#94A3B8]">
            Registered event teams are fixed in the database. Use the buttons below to reassign or clear system numbers without wiping data.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setAssignModalOpen(true);
                pingSystems();
              }}
              className="py-2 rounded bg-[#38BDF8] text-[#090D16] font-mono-code text-xs font-bold uppercase inline-flex items-center justify-center gap-1.5"
            >
              <Cpu className="w-3.5 h-3.5" /> Reassign
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Clear all current system number bindings? Teams, scores, and PINs remain untouched.')) {
                  apiPost('/api/admin/clear-systems', null, 'System assignments cleared.');
                }
              }}
              className="py-2 rounded bg-[#090D16] border border-[#F59E0B] font-mono-code text-xs text-[#F59E0B] font-semibold uppercase"
            >
              Clear Seats
            </button>
          </div>
        </div>

        {/* 2. Round Lifecycle & Faction Draft */}
        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3 min-w-0">
          <h2 className="font-shield text-lg font-bold uppercase text-white">2. Round Lifecycle & Draft</h2>
          <div className="space-y-2">
            {[1, 2, 3, 4].map((r) => (
              <div key={r} className="flex items-center justify-between gap-2 text-xs font-mono-code">
                <span className={eventState?.current_round === r ? 'text-[#38BDF8] font-bold' : 'text-[#94A3B8]'}>
                  Round {r}
                </span>
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center bg-[#090D16] border border-[#1E293B] rounded px-1.5 py-0.5">
                    <input
                      type="number"
                      min="1"
                      max="180"
                      value={roundMinutes[r]}
                      onChange={(e) => setRoundMinutes((prev) => ({ ...prev, [r]: e.target.value }))}
                      title={`Round ${r} duration in minutes`}
                      className="w-11 bg-transparent text-right text-white focus:outline-none"
                    />
                    <span className="text-[10px] text-[#94A3B8] ml-1">m</span>
                  </div>
                  <button
                    onClick={() => {
                      const mins = Math.max(1, Number(roundMinutes[r]) || 35);
                      apiPost(
                        '/api/admin/round-control',
                        { round_num: r, action: 'start', duration_seconds: Math.round(mins * 60) },
                        `Round ${r} started (${mins} min)`
                      );
                    }}
                    className="px-2 py-1 rounded bg-[#10B981] text-[#050505] font-semibold inline-flex items-center gap-1"
                  >
                    <Play className="w-3 h-3" /> Start
                  </button>
                  <button
                    onClick={() =>
                      apiPost(
                        '/api/admin/round-control',
                        { round_num: r, action: eventState?.round_status === 'paused' ? 'resume' : 'pause' },
                        'Timer toggled'
                      )
                    }
                    className="px-2 py-1 rounded bg-[#1E293B] text-white inline-flex items-center gap-1"
                  >
                    <Pause className="w-3 h-3" /> {eventState?.round_status === 'paused' ? 'Resume' : 'Pause'}
                  </button>
                  <button
                    onClick={() => apiPost('/api/admin/round-control', { round_num: r, action: 'end' }, `Round ${r} ended`)}
                    className="px-2 py-1 rounded bg-[#DC2626] text-white inline-flex items-center gap-1"
                  >
                    <Square className="w-3 h-3" /> End
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[#1E293B] grid grid-cols-1 gap-2">
            <button
              onClick={() => apiPost('/api/admin/auto-assign-factions', null, 'Snake-draft factions assigned!')}
              className="py-1.5 rounded bg-[#090D16] border border-[#38BDF8] font-mono-code text-xs text-[#38BDF8]"
            >
              Auto-Assign Factions (Snake Draft)
            </button>
            <div className="text-[11px] text-[#94A3B8] font-mono-code">
              Cutscenes play automatically with round Start / End.
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <select
                value={swapA}
                onChange={(e) => setSwapA(e.target.value)}
                className="flex-1 min-w-0 w-0 px-2 py-1 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-[11px] truncate"
              >
                <option value="">Swap Team A</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.team_name} ({t.faction})
                  </option>
                ))}
              </select>
              <select
                value={swapB}
                onChange={(e) => setSwapB(e.target.value)}
                className="flex-1 min-w-0 w-0 px-2 py-1 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-[11px] truncate"
              >
                <option value="">Swap Team B</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.team_name} ({t.faction})
                  </option>
                ))}
              </select>
              <button
                onClick={() => {
                  if (swapA && swapB && swapA !== swapB) {
                    apiPost('/api/admin/swap-faction', { team_id_a: Number(swapA), team_id_b: Number(swapB) }, 'Factions swapped');
                  }
                }}
                className="px-2.5 py-1 rounded bg-[#1E293B] font-mono-code text-[11px]"
              >
                Swap
              </button>
            </div>
          </div>
        </div>

        {/* 3. Compensation & Live Events */}
        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3 min-w-0">
          <h2 className="font-shield text-lg font-bold uppercase text-white">3. Compensation & Events</h2>
          <div className="space-y-2">
            <div className="flex gap-2 min-w-0">
              <select
                value={compTeamId}
                onChange={(e) => setCompTeamId(e.target.value)}
                className="flex-1 min-w-0 w-0 px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs truncate"
              >
                <option value="">Select Team for Compensation</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.team_name} ({eventState?.current_round >= 1 && eventState?.current_round <= 3 ? `R${eventState.current_round}: ${t.round_score ?? 0} • ` : ''}LB: {t.total_score} PTS)
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={compDelta}
                onChange={(e) => setCompDelta(e.target.value)}
                className="w-20 px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={compReason}
                onChange={(e) => setCompReason(e.target.value)}
                placeholder="Audit reason"
                className="flex-1 px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
              />
              <button
                onClick={() => {
                  if (compTeamId) {
                    apiPost(
                      '/api/admin/compensation',
                      { team_id: Number(compTeamId), delta: Number(compDelta), reason: compReason },
                      'Compensation applied!'
                    );
                  }
                }}
                className="px-3 py-1.5 rounded bg-[#F59E0B] text-[#050505] font-mono-code text-xs font-semibold"
              >
                Apply
              </button>
            </div>
            <div className="font-mono-code text-[10px] text-[#94A3B8]">
              {eventState?.current_round >= 1 && eventState?.current_round <= 3
                ? `Applies to Round ${eventState.current_round} battle score and Lifeboat total.`
                : 'Applies to Lifeboat total.'}
            </div>
          </div>

          <div className="pt-2 border-t border-[#1E293B] space-y-2">
            <button
              onClick={() => apiPost('/api/admin/incursion-surge', null, 'Incursion Surge launched!')}
              className="w-full py-1.5 rounded bg-[#1B0E11] border border-[#F59E0B] font-mono-code text-xs text-[#F59E0B] inline-flex items-center justify-center gap-1.5"
            >
              <Zap className="w-3.5 h-3.5" /> Trigger R2 Incursion Surge (+200)
            </button>
            <button
              onClick={() => apiPost('/api/admin/battleworld-override', null, 'BATTLEWORLD OVERRIDE LOCKED!')}
              className="w-full py-2 rounded bg-[#EAB308] text-[#050505] font-mono-code text-xs font-bold uppercase"
            >
              BATTLEWORLD OVERRIDE
            </button>
          </div>
        </div>
      </div>

      {/* Live Per-Team Telemetry Table */}
      <div className="rounded bg-[#0F1624] border border-[#1E293B] overflow-x-auto">
        <div className="px-4 py-3 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-shield text-lg font-bold uppercase text-white">Live Per-Team Telemetry</h2>
            <span className="font-mono-code text-[11px] text-[#10B981]">
              Connected LAN: {Object.keys(onlineSystems).length === 0
                ? 'None'
                : Object.values(onlineSystems)
                    .map((s) => `SYS-${s.system_number} (${s.ip || '?'})`)
                    .join(', ')}
            </span>
          </div>
          <button onClick={fetchAdminState} className="font-mono-code text-xs text-[#38BDF8] inline-flex items-center gap-1">
            <RefreshCw className="w-3 h-3" /> Sync
          </button>
        </div>
        <table className="w-full text-left font-mono-code text-xs">
          <thead className="bg-[#090D16] text-[#94A3B8] border-b border-[#1E293B]">
            <tr>
              <th className="p-3">Sys / IP / PIN</th>
              <th className="p-3">Team & Members</th>
              <th className="p-3">Faction & Status</th>
              <th className="p-3">Solves</th>
              <th className="p-3">Time Stuck</th>
              <th className="p-3">Round / Lifeboat</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1E293B]">
            {teams.map((t) => {
              const stalled = t.stuck_seconds >= 420 && t.status === 'active';
              return (
                <tr key={t.id} className={stalled ? 'bg-[#1B0E11]/40' : ''}>
                  <td className="p-3">
                    <div className="font-bold text-[#38BDF8] flex items-center gap-1.5">
                      <span>SYS-{t.system_number || '--'}</span>
                      {(onlineSystems[t.system_number] || onlineSystems[`pin-${t.id}`]) && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#121815] border border-[#10B981] text-[10px] text-[#10B981]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" /> ONLINE
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#94A3B8]">{t.last_ip || 'No IP'} • PIN {t.pin}</div>
                  </td>
                  <td className="p-3">
                    <div className="font-bold text-white flex items-center gap-1.5 flex-wrap">
                      <span>{t.team_name} ({t.team_code})</span>
                      {t.sailboat_number && (
                        <span className="px-1.5 py-0.5 rounded bg-[#101B20] border border-[#2DD4BF] text-[10px] text-[#2DD4BF]">
                          BOAT #{t.sailboat_number}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#94A3B8]">{t.member_1}{t.member_2 ? `, ${t.member_2}` : ''}</div>
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] uppercase mr-1.5 ${
                        t.faction === 'doom'
                          ? 'bg-[#121815] text-[#10B981] border border-[#10B981]'
                          : t.faction === 'avengers'
                          ? 'bg-[#1B0E11] text-[#EF4444] border border-[#EF4444]'
                          : 'bg-[#090D16] text-[#94A3B8]'
                      }`}
                    >
                      {t.faction}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] uppercase ${
                        ['eliminated', 'stranded', 'disqualified'].includes(t.status)
                          ? 'bg-[#DC2626] text-white'
                          : t.status.includes('mvp')
                          ? 'bg-[#F59E0B] text-[#050505] font-bold'
                          : 'bg-[#090D16] text-[#10B981]'
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {t.solved_tasks.length === 0 ? (
                        <span className="text-[#94A3B8]">0 solves</span>
                      ) : (
                        t.solved_tasks.map((sid) => {
                          const ts = t.solve_timestamps?.[sid];
                          return (
                            <span
                              key={sid}
                              title={ts ? `Solved at ${ts}` : undefined}
                              className="px-1.5 py-0.5 rounded bg-[#121815] text-[#10B981] inline-flex items-center gap-0.5"
                            >
                              <CheckCircle2 className="w-2.5 h-2.5" /> {sid}{ts ? ` (${ts})` : ''}
                            </span>
                          );
                        })
                      )}
                    </div>
                  </td>
                  <td className="p-3">
                    <span className={stalled ? 'text-[#EF4444] font-bold' : 'text-[#94A3B8]'}>
                      {formatStuck(t.stuck_seconds)} {stalled ? '• STALLED' : ''}
                    </span>
                  </td>
                  <td className="p-3">
                    {eventState?.current_round >= 1 && eventState?.current_round <= 3 && (
                      <div className="font-bold text-white">R{eventState.current_round}: {t.round_score ?? 0} PTS</div>
                    )}
                    <div className="text-[11px] font-bold text-[#38BDF8]">LB: {t.total_score} PTS</div>
                    <div className="text-[10px] text-[#64748B]">
                      R1:{t.score_r1 ?? 0} R2:{t.score_r2 ?? 0} R3:{t.score_r3 ?? 0}
                    </div>
                  </td>
                  <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      onClick={() =>
                        apiPost(
                          '/api/admin/audio-hint',
                          {
                            team_id: t.id,
                            speaker: eventState?.current_round === 3 ? 'zemo' : t.faction === 'doom' ? 'doom' : 'stark',
                          },
                          `Voice hint sent to ${t.team_name}`
                        )
                      }
                      className="px-2 py-1 rounded bg-[#090D16] border border-[#1E293B] text-[#38BDF8] hover:border-[#38BDF8]"
                      title="Send Voice Hint"
                    >
                      <Volume2 className="w-3.5 h-3.5 inline" />
                    </button>
                    <button
                      onClick={() => apiPost(`/api/admin/tracker-override/${t.id}`, null, `Unlocked Tracker for ${t.team_name}`)}
                      className="px-2 py-1 rounded bg-[#090D16] border border-[#1E293B] text-[#10B981]"
                      title="Unlock Round 4B Tracker"
                    >
                      QR
                    </button>
                    <button
                      onClick={() => setDisqTarget(t)}
                      className="px-2 py-1 rounded bg-[#1B0E11] border border-[#DC2626] text-[#EF4444]"
                      title="Disqualify Team"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 inline" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Central Server Podium Verification & Tracker URL */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3 min-w-0">
          <h2 className="font-shield text-lg font-bold uppercase text-white inline-flex items-center gap-2">
            <Award className="w-5 h-5 text-[#EAB308]" /> ESP32 Relic Check-In — Podium (1st–3rd)
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {podium.map((p) => (
              <div key={p.place} className="p-3 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs">
                <div className="text-[#EAB308] font-bold">Place #{p.place}</div>
                <div className="text-white mt-1 truncate">{p.team_name || 'Empty'}</div>
                <div className="text-[10px] text-[#2DD4BF]">
                  {p.sailboat_number ? `BOAT #${p.sailboat_number}` : p.usb_serial || 'No Boat #'}
                </div>
                <div className="text-[10px] text-[#94A3B8]">{p.verified_at || 'Awaiting ESP32'}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={podBoat}
              onChange={(e) => {
                setPodBoat(e.target.value);
                setPodUsb(`ESP32-BOAT-0${e.target.value}`);
              }}
              className="px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-[#2DD4BF]"
            >
              {[1, 2, 3, 4, 5].map((b) => (
                <option key={b} value={String(b)}>
                  Lifeboat #{b}
                </option>
              ))}
            </select>
            <select
              value={podTeamId}
              onChange={(e) => setPodTeamId(e.target.value)}
              className="flex-1 min-w-0 px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs truncate"
            >
              <option value="">Auto-match by Boat #</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.team_name} ({t.team_code}){t.sailboat_number ? ` • Boat #${t.sailboat_number}` : ''}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={podKey}
              onChange={(e) => setPodKey(e.target.value)}
              placeholder="DOOM-XXXX (opt)"
              className="w-32 px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
            />
            <input
              type="text"
              value={podUsb}
              onChange={(e) => setPodUsb(e.target.value)}
              placeholder="USB Serial"
              className="w-32 px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
            />
            <button
              onClick={() => {
                const body = {
                  lifeboat_number: Number(podBoat),
                  usb_serial: podUsb || `ESP32-BOAT-0${podBoat}`,
                };
                if (podTeamId) body.team_id = Number(podTeamId);
                if (podKey.trim()) body.level3_key = podKey.trim();
                apiPost('/api/podium/verify', body, 'ESP32 Check-In recorded!');
              }}
              className="px-3 py-1.5 rounded bg-[#EAB308] text-[#050505] font-mono-code text-xs font-bold"
            >
              Log ESP32
            </button>
          </div>
        </div>

        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3 min-w-0">
          <h2 className="font-shield text-lg font-bold uppercase text-white">Standalone Tracker URL (QR Target)</h2>
          <p className="text-xs text-[#94A3B8]">
            Round 4 QR codes link straight to this URL (no lock codes or BLE required — participants just enter their Sailboat Number).
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={trackerUrl}
              onChange={(e) => setTrackerUrl(e.target.value)}
              className="flex-1 px-3 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
            />
            <button
              onClick={() => apiPost('/api/admin/tracker-config', { tracker_base_url: trackerUrl }, 'Tracker URL updated!')}
              className="px-4 py-1.5 rounded bg-[#38BDF8] text-[#090D16] font-mono-code text-xs font-semibold"
            >
              Save URL
            </button>
          </div>
        </div>
      </div>

      {/* System Number Assignment Modal */}
      {assignModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="max-w-3xl w-full rounded bg-[#0F1624] border border-[#1E293B] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-shield text-xl font-bold text-white">
                  Assign Lab System Numbers ({String(sysRange.min).padStart(2, '0')}–{String(sysRange.max).padStart(2, '0')})
                </h3>
                <div className="font-mono-code text-[11px] text-[#94A3B8] mt-0.5">
                  <span className="text-[#10B981] font-bold">{Object.keys(onlineSystems).length} device(s) online</span> •{' '}
                  <span className="text-[#38BDF8]">{sysNumbers.length - excludedSys.size} available</span> •{' '}
                  <span className="text-[#EF4444]">{excludedSys.size} excluded</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={pingSystems}
                  disabled={!!busyLabel}
                  className="px-3 py-1.5 rounded bg-[#121815] border border-[#10B981] font-mono-code text-xs text-[#10B981] inline-flex items-center gap-1.5"
                >
                  {busyLabel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />} Ping Devices
                </button>
                <button
                  type="button"
                  onClick={excludeOfflineSystems}
                  className="px-3 py-1.5 rounded bg-[#090D16] border border-[#F59E0B] font-mono-code text-xs text-[#F59E0B]"
                >
                  Exclude Offline
                </button>
                <button
                  type="button"
                  onClick={() => setExcludedSys(new Set())}
                  className="px-3 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-[#94A3B8] hover:text-white"
                >
                  Clear All
                </button>
                <button onClick={() => setAssignModalOpen(false)} className="px-2 py-1 text-xs text-[#94A3B8] hover:text-white">
                  Close
                </button>
              </div>
            </div>
            <div className="text-xs text-[#94A3B8] space-y-1">
              <p>
                <span className="text-[#10B981] font-semibold">Green pulsing tiles</span> are live connected devices (prioritized first during assignment). Click any tile to toggle <span className="text-[#EF4444]">Excluded / Broken</span>.
              </p>
              <div className="font-mono-code text-[11px] text-[#10B981]">
                Connected Now: {Object.keys(onlineSystems).length === 0
                  ? 'None detected'
                  : Object.values(onlineSystems)
                      .map((s) => `${s.system_number} (${s.ip || '?'})`)
                      .join(' • ')}
              </div>
            </div>
            <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5 max-h-[50vh] overflow-y-auto pr-1">
              {sysNumbers.map((num) => {
                const isExcluded = excludedSys.has(num);
                const onlineInfo = onlineSystems[num];
                return (
                  <button
                    key={num}
                    onClick={() => toggleExcluded(num)}
                    title={onlineInfo ? `Online IP: ${onlineInfo.ip}` : 'Offline'}
                    className={`py-2 px-1 rounded font-mono-code text-xs font-semibold border flex flex-col items-center justify-center gap-0.5 ${
                      onlineInfo && isExcluded
                        ? 'bg-[#1B150E] border-[#F59E0B] text-[#F59E0B]'
                        : isExcluded
                        ? 'bg-[#1B0E11] border-[#EF4444] text-[#EF4444] line-through opacity-75'
                        : onlineInfo
                        ? 'bg-[#121815] border-[#10B981] text-[#10B981]'
                        : 'bg-[#090D16] border-[#1E293B] text-[#64748B] hover:border-[#38BDF8] hover:text-[#38BDF8]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      {onlineInfo && <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />}
                      {num}
                    </span>
                    <span className="text-[9px] font-normal">
                      {onlineInfo && isExcluded ? 'ON•EXCL' : isExcluded ? 'EXCL' : onlineInfo ? 'ONLINE' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <button
                onClick={() => {
                  if (window.confirm('Clear all current system assignments without removing teams?')) {
                    apiPost('/api/admin/clear-systems', null, 'System assignments cleared.');
                  }
                }}
                disabled={!!busyLabel}
                className="px-4 py-2 rounded bg-[#090D16] border border-[#F59E0B] font-mono-code text-xs text-[#F59E0B] uppercase disabled:opacity-50"
              >
                Clear Assignments
              </button>
              <button
                onClick={() => setAssignModalOpen(false)}
                className="px-4 py-2 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-[#94A3B8]"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  const offlineExcl = sysNumbers.filter((n) => !onlineSystems[n]);
                  setExcludedSys(new Set(offlineExcl));
                  const ok = await apiPost(
                    '/api/admin/assign-systems',
                    { excluded_systems: offlineExcl },
                    'Assigned strictly to online devices!'
                  );
                  if (ok) setAssignModalOpen(false);
                }}
                disabled={!!busyLabel || Object.keys(onlineSystems).length < teams.length}
                className="px-4 py-2 rounded bg-[#10B981] text-[#0B0F0D] font-mono-code text-xs font-bold uppercase inline-flex items-center gap-2 disabled:opacity-50"
              >
                Assign to Online Only ({Object.keys(onlineSystems).length})
              </button>
              <button
                onClick={confirmAssignSystems}
                disabled={!!busyLabel}
                className="px-5 py-2 rounded bg-[#38BDF8] text-[#090D16] font-mono-code text-xs font-bold uppercase inline-flex items-center gap-2 disabled:opacity-60"
              >
                {busyLabel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                Randomly Assign to {teams.length} Teams
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Disqualify Confirmation Warning Dialog */}
      {disqTarget && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded bg-[#0F1624] border-2 border-[#DC2626] p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#EF4444] font-mono-code text-xs font-bold uppercase">
              <AlertTriangle className="w-5 h-5" /> Disqualification Warning
            </div>
            <p className="text-sm text-white">
              Are you sure you want to disqualify <strong>{disqTarget.team_name}</strong>? This immediately locks their terminal and removes them from qualification.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setDisqTarget(null)}
                className="px-4 py-2 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-[#94A3B8]"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  await apiPost(`/api/admin/disqualify/${disqTarget.id}`, null, `${disqTarget.team_name} disqualified.`);
                  setDisqTarget(null);
                }}
                className="px-4 py-2 rounded bg-[#DC2626] text-white font-mono-code text-xs font-bold uppercase"
              >
                Confirm Disqualify
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
