import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Cpu,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wifi,
  Zap,
} from 'lucide-react';
import { formatStuck, formatTimer } from '../utils/audio';
import { useSyncedTimer } from '../utils/useSyncedTimer';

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
  const [toast, setToast] = useState('');
  const [busyLabel, setBusyLabel] = useState('');

  // Team Form
  const [teamName, setTeamName] = useState('');
  const [member1, setMember1] = useState('');
  const [member2, setMember2] = useState('');

  // Assign Systems Modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [excludedSys, setExcludedSys] = useState(new Set());

  // Swap Faction
  const [swapA, setSwapA] = useState('');
  const [swapB, setSwapB] = useState('');

  // Compensation
  const [compTeamId, setCompTeamId] = useState('');
  const [compDelta, setCompDelta] = useState('50');
  const [compReason, setCompReason] = useState('Hardware / PC freeze compensation');

  // Disqualify Warning Dialog
  const [disqTarget, setDisqTarget] = useState(null);

  // Podium Manual Verify
  const [podTeamId, setPodTeamId] = useState('');
  const [podKey, setPodKey] = useState('DOOM-4994');
  const [podUsb, setPodUsb] = useState('ESP32-RELIC-01');
  const [trackerUrl, setTrackerUrl] = useState('https://doom-tracer.local');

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

  const handleAddTeam = async (e) => {
    e.preventDefault();
    if (!teamName.trim() || !member1.trim()) return;
    const ok = await apiPost(
      '/api/admin/teams',
      { team_name: teamName, member_1: member1, member_2: member2 },
      `Added team ${teamName}`
    );
    if (ok) {
      setTeamName('');
      setMember1('');
      setMember2('');
    }
  };

  const handleCsvUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/admin/teams/bulk-csv', { method: 'POST', body: fd });
    const data = await res.json();
    if (res.ok) notify(`Imported ${data.added} teams from CSV`);
    else notify(data.detail || 'CSV import failed');
    e.target.value = '';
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
    <div className="min-h-screen bg-[#090D16] text-[#F1F5F9] p-4 sm:p-6 max-w-[1440px] mx-auto space-y-6">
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
            <Cpu className="w-3.5 h-3.5" /> Assign Systems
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
              if (window.confirm('Reset all scores, rounds, and podiums? Teams remain registered.')) {
                apiPost('/api/admin/reset-event', null, 'Event state reset.');
              }
            }}
            className="px-3 py-2 rounded bg-[#1B0E11] border border-[#33181E] font-mono-code text-xs text-[#EF4444]"
          >
            Reset Event
          </button>
          <button
            onClick={() => {
              if (window.confirm('WIPE DATABASE: This permanently deletes ALL teams, submissions, logs, and resets the event. Proceed?')) {
                apiPost('/api/admin/wipe-db', null, 'Database wiped clean!');
              }
            }}
            className="px-3 py-2 rounded bg-[#DC2626] text-white font-mono-code text-xs font-bold uppercase"
          >
            Wipe DB
          </button>
        </div>
      </header>

      {/* Control Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. Team Roster Management */}
        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-shield text-lg font-bold uppercase text-white">1. Team Roster ({teams.length})</h2>
            <label className="cursor-pointer px-2.5 py-1 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-[11px] text-[#38BDF8] inline-flex items-center gap-1">
              <Upload className="w-3 h-3" /> Bulk CSV
              <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
            </label>
          </div>
          <form onSubmit={handleAddTeam} className="space-y-2">
            <input
              type="text"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Team Name (e.g. VANGUARD)"
              className="w-full px-3 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={member1}
                onChange={(e) => setMember1(e.target.value)}
                placeholder="Member 1"
                className="px-3 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
              />
              <input
                type="text"
                value={member2}
                onChange={(e) => setMember2(e.target.value)}
                placeholder="Member 2 (optional)"
                className="px-3 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full py-1.5 rounded bg-[#38BDF8] text-[#090D16] font-mono-code text-xs font-semibold inline-flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add Team
            </button>
          </form>
        </div>

        {/* 2. Round Lifecycle & Faction Draft */}
        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3">
          <h2 className="font-shield text-lg font-bold uppercase text-white">2. Round Lifecycle & Draft</h2>
          <div className="space-y-2">
            {[1, 2, 3, 4].map((r) => (
              <div key={r} className="flex items-center justify-between gap-2 text-xs font-mono-code">
                <span className={eventState?.current_round === r ? 'text-[#38BDF8] font-bold' : 'text-[#94A3B8]'}>
                  Round {r}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => apiPost('/api/admin/round-control', { round_num: r, action: 'start' }, `Round ${r} started`)}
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
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => apiPost('/api/admin/draft-animation/doom', null, 'Doom Selection Animation triggered!')}
                className="py-1.5 rounded bg-[#121815] border border-[#10B981] font-mono-code text-[11px] text-[#10B981]"
              >
                Play Doom Draft
              </button>
              <button
                onClick={() => apiPost('/api/admin/draft-animation/avengers', null, 'Avengers Selection Animation triggered!')}
                className="py-1.5 rounded bg-[#1B0E11] border border-[#EF4444] font-mono-code text-[11px] text-[#EF4444]"
              >
                Play Avengers Draft
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={swapA}
                onChange={(e) => setSwapA(e.target.value)}
                className="flex-1 px-2 py-1 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-[11px]"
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
                className="flex-1 px-2 py-1 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-[11px]"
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

        {/* 3. Compensation, Narrative & Finale Triggers */}
        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3">
          <h2 className="font-shield text-lg font-bold uppercase text-white">3. Compensation & Cutscenes</h2>
          <div className="space-y-2">
            <div className="flex gap-2">
              <select
                value={compTeamId}
                onChange={(e) => setCompTeamId(e.target.value)}
                className="flex-1 px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs"
              >
                <option value="">Select Team for Compensation</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.team_name} ({t.total_score} PTS)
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
          </div>

          <div className="pt-2 border-t border-[#1E293B] space-y-2">
            <button
              onClick={() => apiPost('/api/admin/incursion-surge', null, 'Incursion Surge launched!')}
              className="w-full py-1.5 rounded bg-[#1B0E11] border border-[#F59E0B] font-mono-code text-xs text-[#F59E0B] inline-flex items-center justify-center gap-1.5"
            >
              <Zap className="w-3.5 h-3.5" /> Trigger R2 Incursion Surge (+200)
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => apiPost('/api/admin/elimination-cutscene', { outcome: 'doom_wins' }, 'Doom R2 Victory + MVP Save triggered!')}
                className="py-1.5 rounded bg-[#121815] border border-[#10B981] font-mono-code text-[11px] text-[#10B981]"
              >
                R2 Cutscene: Doom Wins
              </button>
              <button
                onClick={() => apiPost('/api/admin/elimination-cutscene', { outcome: 'avengers_wins' }, 'Avengers R2 Victory + MVP Save triggered!')}
                className="py-1.5 rounded bg-[#1B0E11] border border-[#EF4444] font-mono-code text-[11px] text-[#EF4444]"
              >
                R2 Cutscene: Loki Prunes
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => apiPost('/api/admin/civil-war', null, 'Civil War Siren triggered!')}
                className="py-1.5 rounded bg-[#181B21] border border-[#F97316] font-mono-code text-[11px] text-[#F97316]"
              >
                Civil War Siren
              </button>
              <button
                onClick={() => apiPost('/api/admin/battleworld-override', null, 'BATTLEWORLD OVERRIDE LOCKED!')}
                className="py-1.5 rounded bg-[#EAB308] text-[#050505] font-mono-code text-[11px] font-bold"
              >
                BATTLEWORLD OVERRIDE
              </button>
            </div>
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
              <th className="p-3">Score</th>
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
                  <td className="p-3 font-bold text-white">{t.total_score} PTS</td>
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
                    <button
                      onClick={async () => {
                        await fetch(`/api/admin/teams/${t.id}`, { method: 'DELETE' });
                        notify(`Removed ${t.team_name}`);
                      }}
                      className="px-2 py-1 rounded bg-[#090D16] border border-[#1E293B] text-[#94A3B8] hover:text-[#EF4444]"
                      title="Delete Team"
                    >
                      <Trash2 className="w-3.5 h-3.5 inline" />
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
        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3">
          <h2 className="font-shield text-lg font-bold uppercase text-white inline-flex items-center gap-2">
            <Award className="w-5 h-5 text-[#EAB308]" /> Central Server Podium Verification (1st–3rd)
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {podium.map((p) => (
              <div key={p.place} className="p-3 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs">
                <div className="text-[#EAB308] font-bold">Place #{p.place}</div>
                <div className="text-white mt-1">{p.team_name || 'Empty'}</div>
                <div className="text-[10px] text-[#94A3B8]">{p.verified_at || 'Awaiting USB'}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={podTeamId}
              onChange={(e) => setPodTeamId(e.target.value)}
              className="flex-1 px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs"
            >
              <option value="">Select Finalist Team</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.team_name} ({t.team_code})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={podKey}
              onChange={(e) => setPodKey(e.target.value)}
              placeholder="DOOM-4994"
              className="w-28 px-2 py-1.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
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
                if (podTeamId) {
                  apiPost(
                    '/api/podium/verify',
                    { team_id: Number(podTeamId), level3_key: podKey, usb_serial: podUsb },
                    'Podium place verified!'
                  );
                }
              }}
              className="px-3 py-1.5 rounded bg-[#EAB308] text-[#050505] font-mono-code text-xs font-bold"
            >
              Verify USB
            </button>
          </div>
        </div>

        <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B] space-y-3">
          <h2 className="font-shield text-lg font-bold uppercase text-white">Standalone HTTPS Tracker URL (QR Target)</h2>
          <p className="text-xs text-[#94A3B8]">
            Mobile browsers require HTTPS for Web Bluetooth. Set the HTTPS origin where `tracker/` is hosted so Round 4 QR codes point there.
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
