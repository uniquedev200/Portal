import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Download, Lock, Radio, ShieldAlert, Terminal, Volume2, Wifi } from 'lucide-react';
import {
  AvengersEmblem,
  BattleworldCrest,
  CivilWarEmblem,
  DoomMaskEmblem,
  PixelLifeboat,
  ShieldEmblem,
  UltronHeadEmblem,
} from '../components/Emblems';
import { formatTimer, playAlertTone } from '../utils/audio';
import { useSyncedIstClock, useSyncedTimer } from '../utils/useSyncedTimer';

export default function ParticipantPortal() {
  const [ident, setIdent] = useState(null);
  const [team, setTeam] = useState(null);
  const [eventState, setEventState] = useState(null);
  const [podium, setPodium] = useState([]);
  const [r2Meta, setR2Meta] = useState({ avengers_total: 0, doom_total: 0, tether_team_ids: [] });
  const [tasks, setTasks] = useState([]);
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [flagInput, setFlagInput] = useState('');
  const [flagMsg, setFlagMsg] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const [audioHint, setAudioHint] = useState(null);
  const [seatAlert, setSeatAlert] = useState('');
  const [surgeFlag, setSurgeFlag] = useState('');
  const [surgeMsg, setSurgeMsg] = useState('');
  const [clockOffset, setClockOffset] = useState(null);
  const timerDisplay = useSyncedTimer(eventState, clockOffset);
  const istClock = useSyncedIstClock(eventState, clockOffset);
  const [stuckSeconds, setStuckSeconds] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef(null);
  const audioRef = useRef(null);

  // Initial IP / PIN identification
  const identify = async (savedPin = null) => {
    const url = savedPin ? `/api/team/identify?pin=${encodeURIComponent(savedPin)}` : '/api/team/identify';
    const res = await fetch(url, { cache: 'no-store' });
    const data = await res.json();
    setIdent(data);
    setEventState(data.event_state);
    setPodium(data.podium || []);
    if (data.r2_meta) setR2Meta(data.r2_meta);
    if (data.identified && data.team) {
      setTeam(data.team);
    }
  };

  useEffect(() => {
    const savedPin = sessionStorage.getItem('doom_team_pin');
    identify(savedPin);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        identify(sessionStorage.getItem('doom_team_pin'));
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  // Load tasks when round or faction changes
  useEffect(() => {
    if (!eventState || eventState.current_round < 1) return;
    fetch(`/api/tasks?round_num=${eventState.current_round}`)
      .then((r) => r.json())
      .then((list) => {
        let filtered = list;
        if (eventState.current_round === 2 && team?.faction) {
          filtered = list.filter((t) => t.track === team.faction);
        }
        setTasks(filtered);
        const solvedNow = new Set(team?.solved_tasks || []);
        const nextUnsolved = filtered.find((t) => !solvedNow.has(t.id)) || filtered[0];
        if (nextUnsolved && (!selectedTaskId || !filtered.some((t) => t.id === selectedTaskId))) {
          setSelectedTaskId(nextUnsolved.id);
        }
      });
  }, [eventState?.current_round, team?.faction]);

  // Live stuck-timer for 6-7 min auto-hint reveal (390 seconds = 6.5 min)
  useEffect(() => {
    if (!team?.task_started_at || eventState?.round_status !== 'running') {
      setStuckSeconds(0);
      return;
    }
    const updateStuck = () => {
      const nowSrv = Date.now() / 1000 + (clockOffset || 0);
      setStuckSeconds(Math.max(0, Math.floor(nowSrv - Number(team.task_started_at))));
    };
    updateStuck();
    const id = setInterval(updateStuck, 1000);
    return () => clearInterval(id);
  }, [team?.task_started_at, eventState?.round_status, clockOffset]);

  // WebSocket connection for assigned system_number, detected LAN system, or PIN fallback
  const wsKey = team?.system_number || ident?.detected_system || (team ? `pin-${team.id}` : null);

  useEffect(() => {
    if (!wsKey) return;

    let closedByCleanup = false;
    let reconnectTimer = null;
    let heartbeatTimer = null;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/team/${wsKey}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'TIME_SYNC', t0: Date.now() / 1000 }));
        heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send('PING');
        }, 2500);
      };

      ws.onclose = () => {
        setWsConnected(false);
        clearInterval(heartbeatTimer);
        if (!closedByCleanup) {
          reconnectTimer = setTimeout(connect, 1500);
        }
      };

      ws.onmessage = (evt) => {
        if (evt.data === 'PONG') return;
        const msg = JSON.parse(evt.data);
        if (msg.type === 'TIME_SYNC_RES') {
          const t1 = Date.now() / 1000;
          const rtt = Math.max(0, t1 - msg.t0);
          setClockOffset(msg.server_now - (msg.t0 + rtt / 2));
          return;
        }
        if (msg.type === 'PING') {
          if (ws.readyState === WebSocket.OPEN) ws.send('PONG');
          return;
        }
        if (msg.type === 'TEAM_STATE') {
          if (msg.event_state) setEventState(msg.event_state);
          setTeam(msg.team || null);
          if (msg.podium) setPodium(msg.podium);
          if (msg.r2_meta) setR2Meta(msg.r2_meta);
        } else if (msg.type === 'AUDIO_HINT') {
          setAudioHint(msg);
          playAlertTone(msg.speaker === 'doom' ? 'doom' : 'hint');
          if (audioRef.current && msg.audio_url) {
            audioRef.current.src = msg.audio_url;
            audioRef.current.play().catch(() => {});
          }
        } else if (msg.type === 'SCORE_UPDATE' && msg.seat_contested) {
          setSeatAlert(msg.message);
          playAlertTone('hint');
          setTimeout(() => setSeatAlert(''), 7000);
        } else if (msg.type === 'CIVIL_WAR_SIREN') {
          playAlertTone('siren');
        } else if (msg.type === 'DRAFT_SEQUENCE') {
          playAlertTone(msg.faction === 'doom' ? 'doom' : 'hint');
        }
      };
    };

    connect();

    return () => {
      closedByCleanup = true;
      clearTimeout(reconnectTimer);
      clearInterval(heartbeatTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, [wsKey]);

  // Compute active theme and apply to <html data-theme="...">
  const activeTheme = useMemo(() => {
    if (!eventState) return 'shield';
    if (eventState.battleworld_override) return 'battleworld';
    if (team?.status === 'disqualified' || team?.status === 'eliminated' || team?.status === 'stranded') {
      return 'eliminated';
    }
    if (team?.status === 'mvp_rescued' || team?.status === 'r2_victory') {
      return team.faction === 'doom' ? 'doom' : 'stark';
    }
    if (team?.status === 'r3_boat_secured') {
      return 'calibration';
    }
    if (!eventState.booted || eventState.current_round === 0 || eventState.round_status === 'ended') return 'shield';
    if (eventState.current_round === 1) {
      if (team?.faction === 'doom' && eventState.draft_doom_revealed) return 'doom';
      if (team?.faction === 'avengers' && eventState.draft_avengers_revealed) return 'stark';
      return 'shield';
    }
    if (eventState.current_round === 2) {
      if (eventState.round_status === 'cutscene') {
        if (team?.faction === 'doom' && eventState.draft_doom_revealed) return 'doom';
        if (team?.faction === 'avengers' && eventState.draft_avengers_revealed) return 'stark';
        return 'shield';
      }
      return team?.faction === 'doom' ? 'doom' : 'stark';
    }
    if (eventState.current_round === 3) return 'civil-war';
    if (eventState.current_round === 4) return eventState.round_status === 'cutscene' ? 'stark' : 'calibration';
    return 'shield';
  }, [eventState, team]);

  useEffect(() => {
    document.documentElement.dataset.theme = activeTheme;
  }, [activeTheme]);

  const handlePinSubmit = async (e) => {
    e.preventDefault();
    setPinError('');
    try {
      const res = await fetch('/api/team/pin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput }),
      });
      if (!res.ok) {
        const err = await res.json();
        setPinError(err.detail || 'Invalid PIN');
        return;
      }
      const data = await res.json();
      sessionStorage.setItem('doom_team_pin', pinInput.trim());
      setTeam(data.team);
      setEventState(data.event_state);
      setIdent(data);
      setPinModalOpen(false);
    } catch {
      setPinError('Connection failed');
    }
  };

  const selectTask = (task) => {
    setSelectedTaskId(task.id);
    setFlagInput('');
    setFlagMsg(null);
    if (team) {
      fetch('/api/team/focus-task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ team_id: team.id, task_id: task.id }),
      }).catch(() => {});
    }
  };

  const submitFlag = async (e, overrideTaskId = null, overrideFlag = null, autoSolve = false) => {
    if (e) e.preventDefault();
    const tid = overrideTaskId || selectedTaskId;
    const allowAuto = Boolean(autoSolve && eventState?.testing_mode);
    const val = allowAuto ? '' : (overrideFlag !== null ? overrideFlag : flagInput).trim();
    if (!team || !tid || (!allowAuto && !val)) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/submit-flag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ team_id: team.id, task_id: tid, flag: val, auto_solve: allowAuto }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.detail || 'Submission rejected';
        if (overrideTaskId === '2S.1') setSurgeMsg(msg);
        else setFlagMsg({ ok: false, text: msg });
      } else if (data.correct) {
        if (overrideTaskId === '2S.1') setSurgeMsg(data.message);
        else {
          setFlagMsg({ ok: true, text: data.message });
          setFlagInput('');
        }
      } else {
        if (overrideTaskId === '2S.1') setSurgeMsg(data.message);
        else setFlagMsg({ ok: false, text: data.message });
      }
    } catch {
      setFlagMsg({ ok: false, text: 'Network error submitting flag.' });
    } finally {
      setSubmitting(false);
    }
  };

  const activeTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0];
  const solvedSet = new Set(team?.solved_tasks || []);

  // -------------------------------------------------------------------------
  // Render States
  // -------------------------------------------------------------------------
  if (!ident) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#090D16] text-[#F1F5F9] font-mono-code text-sm">
        INITIALIZING S.H.I.E.L.D. TELEMETRY LINK...
      </div>
    );
  }

  // Unassigned / Localhost fallback screen
  if (!team) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6">
        <ShieldEmblem className="w-20 h-20 text-[#38BDF8]" />
        <div className="space-y-2 max-w-md">
          <div className="font-mono-code text-xs uppercase tracking-widest text-[#38BDF8] flex items-center justify-center gap-2">
            <span>Lab LAN Auto-Detection • IP {ident.ip}</span>
            {ident.detected_system && (
              <span className={`px-2 py-0.5 rounded border text-[10px] ${wsConnected ? 'border-[#10B981] text-[#10B981] bg-[#121815]' : 'border-[#F59E0B] text-[#F59E0B] bg-[#1B0E11]'}`}>
                {wsConnected ? 'LIVE LINK ACTIVE' : 'CONNECTING...'}
              </span>
            )}
          </div>
          <h1 className="font-shield text-3xl font-bold uppercase text-white">
            {ident.detected_system ? `SYSTEM ${ident.detected_system} — UNASSIGNED` : 'TERMINAL NOT BOUND'}
          </h1>
          <p className="text-sm text-[#94A3B8]">
            Awaiting organizer seat assignment. Once the admin assigns your lab system number, this screen will bind automatically.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => identify()}
            className="px-4 py-2 rounded bg-[#0F1624] border border-[#1E293B] font-mono-code text-xs text-[#38BDF8] hover:border-[#38BDF8]"
          >
            Refresh Binding
          </button>
          <button
            onClick={() => setPinModalOpen(true)}
            className="px-4 py-2 rounded bg-[#38BDF8] text-[#090D16] font-mono-code text-xs font-semibold"
          >
            Team PIN Login
          </button>
        </div>

        {pinModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
            <form
              onSubmit={handlePinSubmit}
              className="w-full max-w-sm rounded bg-[#0F1624] border border-[#1E293B] p-6 space-y-4 text-left"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono-code text-xs uppercase text-[#38BDF8]">Localhost / Fallback Login</span>
                <button type="button" onClick={() => setPinModalOpen(false)} className="text-xs text-[#94A3B8]">
                  Close
                </button>
              </div>
              <input
                type="text"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Enter 4-digit Team PIN"
                className="w-full px-3 py-2 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-sm text-white focus:outline-none focus:border-[#38BDF8]"
                autoFocus
              />
              {pinError && <div className="text-xs text-[#EF4444]">{pinError}</div>}
              <button type="submit" className="w-full py-2 rounded bg-[#38BDF8] text-[#090D16] font-mono-code text-xs font-semibold">
                Bind Terminal
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  // 1. Battleworld Override Finale Lockout
  if (eventState?.battleworld_override) {
    return (
      <div className="min-h-screen flex flex-col justify-center px-6 py-10 max-w-5xl mx-auto space-y-10">
        <div className="text-center space-y-4">
          <BattleworldCrest className="w-24 h-24 mx-auto text-[#EAB308]" />
          <div className="inline-block px-3 py-1 rounded bg-[#0E1512] border border-[#10B981] font-mono-code text-xs uppercase tracking-widest text-[#10B981]">
            All Lab PCs & Mobile Trackers Locked
          </div>
          <h1 className="font-doom text-3xl sm:text-5xl font-extrabold text-[#EAB308] tracking-wide">
            BATTLEWORLD OVERRIDE — SIMULATION COMPLETE
          </h1>
          <p className="text-sm text-[#CBD5E1]">All timelines merged under Doctor Doom's sovereignty.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-end">
          {[podium[1], podium[0], podium[2]].map((slot, i) => {
            if (!slot) return null;
            const isFirst = slot.place === 1;
            const isSecond = slot.place === 2;
            const title = isFirst ? "GOD-EMPEROR'S CHAMPION" : isSecond ? 'PRIME BARON OF BATTLEWORLD' : 'LATVERIAN SOVEREIGN';
            const border = isFirst ? 'border-[#EAB308] md:pb-10' : isSecond ? 'border-[#10B981]' : 'border-[#CBD5E1]';
            const order = isFirst ? 'order-1 md:order-2' : isSecond ? 'order-2 md:order-1' : 'order-3';
            return (
              <div
                key={slot.place}
                className={`${order} p-6 rounded bg-[#0E1512] border-2 ${border} text-center space-y-3`}
              >
                <div className="font-mono-code text-xs uppercase tracking-widest text-[#EAB308]">
                  {slot.place === 1 ? '1st Place Champion' : slot.place === 2 ? '2nd Place' : '3rd Place'}
                </div>
                <h2 className="font-doom text-xl font-bold text-white">{title}</h2>
                <div className="pt-3 border-t border-[#26332C]">
                  <div className="font-semibold text-base text-white">{slot.team_name || 'Awaiting Verification'}</div>
                  <div className="font-mono-code text-xs text-[#94A3B8] mt-1">
                    {slot.verified_at ? `USB Verified • ${slot.verified_at}` : 'Pending'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 2. Disqualified / Eliminated / Stranded Lockout
  if (['disqualified', 'eliminated', 'stranded'].includes(team.status)) {
    const isDisq = team.status === 'disqualified';
    const isStranded = team.status === 'stranded';
    const isPruned = team.status === 'eliminated' && team.faction === 'doom';
    return (
      <div className="relative min-h-screen bg-[#050505] flex flex-col justify-between p-6 overflow-hidden">
        <div className="crt-scanlines pointer-events-none absolute inset-0" />
        <div className="opacity-20 pointer-events-none select-none flex justify-between font-mono-code text-xs border-b border-[#262626] pb-2">
          <span>SYS-{team.system_number} • {team.team_name}</span>
          <span>TERMINAL INPUT LOCKED</span>
        </div>
        <div className="relative z-10 my-auto text-center space-y-4">
          <div className="inline-block px-3 py-1 rounded bg-[#0D0D0D] border border-[#DC2626] font-mono-code text-xs uppercase tracking-widest text-[#DC2626]">
            {isDisq
              ? 'Admin Override • Access Revoked'
              : isStranded
              ? 'Round 3 Cutoff • Lifeboat Departed'
              : isPruned
              ? 'TVA Temporal Reset Charge Detonated'
              : 'Temporal Collapse • Faction Defeated'}
          </div>
          <h1 className={`font-glitch text-4xl sm:text-6xl tracking-wide ${isPruned ? 'glitch-aberration-amber text-[#F59E0B]' : 'glitch-aberration text-[#EF4444]'}`}>
            {isDisq
              ? 'DISQUALIFIED — ACCESS REVOKED'
              : isStranded
              ? 'TIMELINE STRANDED'
              : isPruned
              ? 'PRUNED FROM EXISTENCE — ELIMINATED'
              : 'TIMELINE ERASED — ELIMINATED'}
          </h1>
          <p className="max-w-lg mx-auto text-sm text-[#A3A3A3]">
            {isDisq
              ? 'Your team has been disqualified by event command. Terminal input is permanently disabled.'
              : isStranded
              ? 'All 5 Lifeboat seats have launched for Battleworld. Your cumulative score finished outside the Top 5.'
              : isPruned
              ? "Loki pruned Doom's branch at Yggdrasil. Only the Top-3 Doom MVPs were extracted."
              : "Doctor Doom seized Loki's power and collapsed the Avengers' timelines."}
          </p>
        </div>
        <div className="relative z-10 text-center font-mono-code text-xs text-[#737373]">
          Lab LAN Server Lockout Active • Cumulative Score: {team.total_score} PTS
        </div>
      </div>
    );
  }

  // 3. MVP Rescued & Round 2 Faction Victory Overlays (Post-R2 before R3 starts)
  if (team.status === 'r2_victory' && eventState?.current_round === 2) {
    const isDoom = team.faction === 'doom';
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6"
      >
        {isDoom ? <DoomMaskEmblem /> : <AvengersEmblem />}
        <div className="inline-block px-3 py-1 rounded bg-[var(--surface)] border border-[var(--accent)] font-mono-code text-xs uppercase tracking-widest text-[var(--accent)]">
          Round 2 Incursion Won • Qualified for Round 3
        </div>
        <h1 className={`${isDoom ? 'font-doom text-[#10B981]' : 'font-stark uppercase text-[#F59E0B]'} text-3xl sm:text-5xl font-extrabold`}>
          {isDoom ? 'DOOM VICTORIOUS — OPPONENTS ERASED' : 'AVENGERS VICTORIOUS — TIMELINE PRESERVED'}
        </h1>
        <p className="max-w-xl text-sm text-[#CBD5E1]">
          {isDoom
            ? `Doctor Doom seized Loki's power. ${team.team_name} advances to Round 3: Civil War.`
            : `Loki pruned Doom's branch at Yggdrasil. ${team.team_name} advances to Round 3: Civil War.`}
        </p>
        <div className="font-mono-code text-sm text-white">Cumulative Score: {team.total_score} PTS</div>
      </motion.div>
    );
  }

  if (team.status === 'mvp_rescued' && eventState?.current_round === 2) {
    const sparedByStark = team.faction === 'doom';
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6"
      >
        {sparedByStark ? <AvengersEmblem /> : <DoomMaskEmblem />}
        <div className="inline-block px-3 py-1 rounded bg-[#121815] border border-[#F59E0B] font-mono-code text-xs uppercase tracking-widest text-[#F59E0B]">
          Top-3 Faction MVP Override • Saved Before Erasure
        </div>
        <div className="max-w-2xl p-8 rounded bg-[var(--surface)] border-2 border-[var(--accent)] space-y-3">
          <h1 className={`${sparedByStark ? 'font-stark uppercase text-[#F59E0B]' : 'font-doom text-[#10B981]'} text-2xl sm:text-4xl font-bold`}>
            {sparedByStark
              ? 'EARTH-616 LIFEBOAT EXTRACTION — SPARED BY STARK'
              : 'ANOMALY SPARED BY DOOM — QUALIFIED FOR ROUND 3'}
          </h1>
          <p className="text-sm text-[#CBD5E1]">
            {sparedByStark
              ? `"Stark sensors picked up your telemetry spikes inside the collapsing branch. Pulling ${team.team_name} onto the Earth-616 lifeboat — don't make us regret it."`
              : `"You fought with unexpected precision. Doctor Doom has spared ${team.team_name} to prove yourselves on Battleworld."`}
          </p>
        </div>
      </motion.div>
    );
  }

  // 3B. Round 3 Victory Boat Secured Screen (Top 5 Finalists)
  if (team.status === 'r3_boat_secured' && eventState?.current_round === 3) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6"
      >
        <div className="inline-block px-3 py-1 rounded bg-[#101B20] border border-[#10B981] font-mono-code text-xs uppercase tracking-widest text-[#10B981]">
          Lifeboat Doors Sealed • Top 5 Finalist
        </div>
        <div className="p-6 rounded-lg bg-[#101B20] border-2 border-[#10B981] space-y-4 max-w-md w-full">
          <PixelLifeboat boarded={true} className="w-40 h-28 mx-auto" />
          <div className="px-4 py-2 rounded bg-[#0A1114] border border-[#EAB308] font-mono-code text-xl font-extrabold text-[#EAB308] tracking-wider">
            {team.team_name}
          </div>
          <div className="px-3 py-1 rounded bg-[#121815] border border-[#2DD4BF] font-mono-code text-sm font-bold text-[#2DD4BF]">
            ASSIGNED SAILBOAT #{team.sailboat_number || '?'}
          </div>
          <div className="font-mono-code text-xs text-[#2DD4BF]">
            SYS-{team.system_number || '--'} • {team.total_score} PTS
          </div>
        </div>
        <h1 className="font-shield text-3xl sm:text-5xl font-extrabold uppercase text-white">
          LIFEBOAT SECURED — QUALIFIED FOR ROUND 4
        </h1>
        <p className="max-w-lg text-sm text-[#94A3B8]">
          You unmasked the traitor and boarded the Battleworld lifeboat. Awaiting Round 4: Endgame Relic Hunt briefing.
        </p>
      </motion.div>
    );
  }

  // 4. Pre-Start Standby Lock ("PLEASE WAIT")
  if (!eventState?.booted) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6">
        <ShieldEmblem className="w-20 h-20 text-[#38BDF8] animate-pulse" />
        <div className="space-y-2 max-w-lg">
          <div className="inline-block px-3 py-1 rounded bg-[#0F1624] border border-[#1E293B] font-mono-code text-xs text-[#38BDF8]">
            SYSTEM {team.system_number || '--'} • {team.team_code} • {team.team_name}
          </div>
          <h1 className="font-shield text-3xl sm:text-5xl font-bold uppercase tracking-wider text-white">
            PLEASE WAIT — AWAITING SYSTEM INITIALIZATION
          </h1>
          <p className="text-sm text-[#94A3B8]">
            Operatives: <span className="text-white">{team.member_1}</span>
            {team.member_2 ? ` & ${team.member_2}` : ''}. Keep this terminal open. Director Fury will boot the grid shortly.
          </p>
        </div>
      </div>
    );
  }

  // 5. Welcome / Briefing State (booted = true, current_round = 0)
  if (eventState.current_round === 0) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6">
        <ShieldEmblem className="w-20 h-20 text-[#38BDF8]" />
        <div className="space-y-2 max-w-xl">
          <div className="font-mono-code text-xs uppercase tracking-widest text-[#38BDF8]">
            S.H.I.E.L.D. Cyber-Command • System {team.system_number} Online
          </div>
          <h1 className="font-shield text-4xl font-bold uppercase text-white">
            WELCOME, {team.team_name}
          </h1>
          <p className="text-sm text-[#CBD5E1]">
            Terminal authenticated for {team.member_1}
            {team.member_2 ? ` and ${team.member_2}` : ''}. Awaiting Round 1: Multiversal First Strike launch.
          </p>
        </div>
      </div>
    );
  }

  // 5A. Neutral End-of-Round Intermission Screen
  if (eventState.round_status === 'ended') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6">
        <ShieldEmblem className="w-20 h-20 text-[#38BDF8]" />
        <div className="space-y-3 max-w-lg">
          <div className="inline-block px-3 py-1 rounded bg-[#0F1624] border border-[#1E293B] font-mono-code text-xs uppercase tracking-widest text-[#38BDF8]">
            Round {eventState.current_round} Complete • SYS-{team.system_number || '--'}
          </div>
          <h1 className="font-shield text-3xl sm:text-5xl font-bold uppercase text-white">
            {team.team_name}
          </h1>
          <div className="grid grid-cols-3 gap-3 pt-2">
            <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B]">
              <div className="text-[11px] uppercase text-[#94A3B8]">Round {eventState.current_round} Score</div>
              <div className="font-mono-code text-2xl font-bold text-white mt-1">
                {eventState.current_round === 1
                  ? team.score_r1 ?? 0
                  : eventState.current_round === 2
                  ? team.score_r2 ?? 0
                  : eventState.current_round === 3
                  ? team.score_r3 ?? 0
                  : 0}{' '}
                PTS
              </div>
            </div>
            <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B]">
              <div className="text-[11px] uppercase text-[#94A3B8]">Lifeboat Total</div>
              <div className="font-mono-code text-2xl font-bold text-[#38BDF8] mt-1">{team.total_score} PTS</div>
            </div>
            <div className="p-4 rounded bg-[#0F1624] border border-[#1E293B]">
              <div className="text-[11px] uppercase text-[#94A3B8]">Tasks Solved</div>
              <div className="font-mono-code text-2xl font-bold text-[#10B981] mt-1">{team.solved_tasks?.length || 0}</div>
            </div>
          </div>
          <p className="text-sm text-[#94A3B8] pt-2">
            Submissions locked. Awaiting organizer to launch the next round.
          </p>
        </div>
      </div>
    );
  }

  // 5B. Faction Reveal Synced with Projector Cutscene (ONLY during Round 1 or Round 2 Draft)
  if (
    (eventState.current_round === 1 || (eventState.current_round === 2 && eventState.round_status === 'cutscene')) &&
    ((team.faction === 'doom' && eventState.draft_doom_revealed) ||
      (team.faction === 'avengers' && eventState.draft_avengers_revealed))
  ) {
    const isDoom = team.faction === 'doom';
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6"
      >
        {isDoom ? <DoomMaskEmblem /> : <AvengersEmblem />}
        <div className="inline-block px-3 py-1 rounded bg-[var(--surface)] border border-[var(--accent)] font-mono-code text-xs uppercase tracking-widest text-[var(--accent)]">
          Allegiance Draft Complete • Assigned to {isDoom ? 'Team Doom' : 'Team Avengers'}
        </div>
        <h1 className={`${isDoom ? 'font-doom' : 'font-stark uppercase'} text-3xl sm:text-5xl font-extrabold text-white`}>
          {isDoom ? 'YOU HAVE BEEN STOLEN BY DOOM' : 'YOU ARE PART OF THE AVENGERS'}
        </h1>
        <p className="max-w-xl text-sm text-[#CBD5E1]">
          {isDoom
            ? '"Your intellect belongs to Latveria now. Prepare to dismantle the Avengers\' defenses in Round 2."'
            : '"Suit up. F.R.I.D.A.Y. has unlocked the Stark Digital Forensics deck for Round 2."'}
        </p>
        <div className="max-w-xl w-full p-4 rounded bg-[var(--surface)] border border-[var(--border)] text-left font-mono-code text-xs space-y-1.5">
          <div className="uppercase font-bold text-[var(--accent)]">Mission Brief (For Teams Without Board Audio)</div>
          <p className="text-[#CBD5E1]">
            {isDoom
              ? 'You have been drafted into TEAM DOOM. Solve your 4 reconnaissance artifacts sequentially in Doom_Recon_Pack.zip. Your faction fights Avengers for total score — winning side advances in full, plus the Top 2-3 losing-side MVPs.'
              : 'You have been drafted into TEAM AVENGERS. Solve your 4 forensic artifacts sequentially in Avengers_DFIR_Pack.zip. Your faction fights Doom for total score — winning side advances in full, plus the Top 2-3 losing-side MVPs.'}
          </p>
        </div>
      </motion.div>
    );
  }

  // 5C. Synced Cutscene Lock (Round-specific theme until cutscene ends on projector)
  if (eventState.round_status === 'cutscene') {
    const isR3 = eventState.current_round === 3;
    const isR4 = eventState.current_round === 4;
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-6">
        {isR4 ? (
          <UltronHeadEmblem className="w-24 h-24 mx-auto animate-pulse" />
        ) : isR3 ? (
          <CivilWarEmblem className="w-20 h-20 mx-auto text-[#F97316] animate-pulse" />
        ) : (
          <ShieldEmblem className="w-20 h-20 text-[#38BDF8] animate-pulse" />
        )}
        <div className="space-y-2 max-w-xl">
          <div
            className={`inline-block px-3 py-1 rounded bg-[var(--surface)] border font-mono-code text-xs uppercase tracking-widest ${
              isR4
                ? 'border-[#EF4444] text-[#EF4444]'
                : isR3
                ? 'border-[#F97316] text-[#F97316]'
                : 'border-[#38BDF8] text-[#38BDF8]'
            }`}
          >
            {isR4
              ? `Round 4 Endgame • Ultron Mainframe Breach • SYS-${team.system_number || '--'}`
              : isR3
              ? `Round 3 Civil War • Faction Comms Severed • SYS-${team.system_number || '--'}`
              : `Round ${eventState.current_round} Briefing Active • SYS-${team.system_number || '--'}`}
          </div>
          <h1
            className={`text-3xl sm:text-5xl font-bold uppercase text-white ${
              isR4 ? 'font-stark text-[#EF4444]' : isR3 ? 'font-civil text-[#F97316]' : 'font-shield'
            }`}
          >
            {isR4
              ? 'STRINGS CUT — ULTRON AWAKENS'
              : isR3
              ? 'CIVIL WAR — EVERY TEAM FOR ITSELF'
              : 'EYES ON MAIN PROJECTOR'}
          </h1>
          <p className="text-sm text-[#94A3B8]">
            {isR4
              ? 'Ultron has hijacked the Stark mainframe. 3 encryption seals unlock automatically after his briefing.'
              : isR3
              ? 'Zemo has severed all faction alliances. Only 5 lifeboats remain.'
              : 'Incoming transmission playing on the main screen. Forensic artifacts unlock automatically when the briefing concludes.'}
          </p>
          <div className="mt-4 p-4 rounded bg-[var(--surface)] border border-[var(--border)] text-left font-mono-code text-xs space-y-1.5">
            <div className="uppercase font-bold text-[var(--accent)]">Mission Brief (If You Cannot Hear/See the Board)</div>
            <p className="text-[#CBD5E1]">
              {isR4
                ? 'ROUND 4 — ENDGAME: You are one of the Top 5 finalists. Download Round4.zip and crack 3 sequential seals (audio burst, firmware dump, Python key rule) to unlock the mobile Doom-Tracer QR. Locate your physical ESP32 relic and return it to the Central Server to claim 1st, 2nd, or 3rd place.'
                : isR3
                ? 'ROUND 3 — CIVIL WAR: Factions are dissolved — every team fights alone. Download Round3_Updated.zip and solve 3 sabotage forensics tasks sequentially. The FIRST 5 teams to finish all 3 tasks board the 5 Lifeboats and lock out the rest immediately!'
                : 'ROUND 1 — MULTIVERSAL FIRST STRIKE: Download Round1_Updated.zip and solve 4 forensic tasks sequentially. No eliminations this round — your score ranks you for the Avengers vs. Doom faction draft in Round 2.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // 7. Active Round Workspace (Rounds 1, 2, 3, 4)
  const avTotal = r2Meta.avengers_total || 0;
  const dmTotal = r2Meta.doom_total || 0;
  const totalSum = Math.max(1, avTotal + dmTotal);
  const avPct = Math.round((avTotal / totalSum) * 100);
  const dmPct = 100 - avPct;

  const archiveFilename =
    eventState.current_round === 1
      ? 'Round1_Updated.zip'
      : eventState.current_round === 2
      ? team.faction === 'doom'
        ? 'Doom_Recon_Pack.zip'
        : 'Avengers_DFIR_Pack.zip'
      : eventState.current_round === 3
      ? 'Round3_Updated.zip'
      : 'Round4.zip';

  return (
    <div className="min-h-screen flex flex-col max-w-6xl mx-auto px-4 sm:px-8 py-6 space-y-5 overflow-x-hidden">
      <audio ref={audioRef} className="hidden" />

      {/* Top Telemetry Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border)]">
        <div className="flex items-center gap-3 min-w-0">
          {eventState.current_round === 3 ? (
            <CivilWarEmblem />
          ) : team.faction === 'doom' ? (
            <DoomMaskEmblem className="w-9 h-9 text-[#10B981] shrink-0" />
          ) : team.faction === 'avengers' ? (
            <AvengersEmblem className="w-9 h-9 shrink-0" />
          ) : (
            <ShieldEmblem />
          )}
          <div className="min-w-0">
            <div className="font-bold text-lg uppercase tracking-wider text-white truncate" style={{ fontFamily: 'var(--font-head)' }}>
              {team.team_name}
            </div>
            <div className="font-mono-code text-xs text-[var(--accent)] flex flex-wrap items-center gap-2">
              <span>SYS-{team.system_number || '--'} • {team.team_code}</span>
              <span className={`inline-flex items-center gap-1 ${wsConnected ? 'text-[#10B981]' : 'text-[#F59E0B]'}`}>
                <Wifi className="w-3 h-3" /> {wsConnected ? 'LIVE' : 'SYNC'}
              </span>
              <span className="text-[#94A3B8]">{istClock}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={`/static/artifacts/${archiveFilename}`}
            download
            className="px-3.5 py-2 rounded bg-[var(--surface)] border border-[var(--accent)] font-mono-code text-xs text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[#050505] transition inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> {archiveFilename}
          </a>
          {eventState.current_round >= 1 && eventState.current_round <= 3 && (
            <div className="px-3.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--accent)] text-right">
              <div className="text-[10px] uppercase tracking-wider text-[var(--muted)]">R{eventState.current_round} Battle</div>
              <div className="font-mono-code text-base font-semibold text-white">
                {team.round_score ??
                  (eventState.current_round === 1
                    ? team.score_r1 ?? 0
                    : eventState.current_round === 2
                    ? team.score_r2 ?? 0
                    : team.score_r3 ?? 0)}{' '}
                PTS
              </div>
            </div>
          )}
          <div className="px-3.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-right">
            <div className="text-[10px] uppercase tracking-wider text-[var(--muted)]">Lifeboat Total</div>
            <div className="font-mono-code text-base font-semibold text-[var(--accent)]">{team.total_score} PTS</div>
          </div>
          <div className="px-3.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-right">
            <div className="text-[10px] uppercase tracking-wider text-[var(--muted)]">Round {eventState.current_round}</div>
            <div className="font-mono-code text-base font-semibold text-white">
              {eventState.round_status === 'paused' ? 'PAUSED' : formatTimer(timerDisplay)}
            </div>
          </div>
        </div>
      </header>

      {/* Targeted Audio Hint Banner */}
      <AnimatePresence>
        {audioHint && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="p-4 rounded bg-[var(--surface)] border border-[var(--accent)] flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <Volume2 className="w-5 h-5 text-[var(--accent)] shrink-0" />
              <div>
                <div className="font-mono-code text-xs font-bold uppercase text-[var(--accent)]">
                  Intercepted Transmission • {audioHint.speaker.toUpperCase()}
                </div>
                <p className="text-xs text-[#CBD5E1] mt-0.5">{audioHint.message}</p>
              </div>
            </div>
            <button onClick={() => setAudioHint(null)} className="font-mono-code text-xs text-[var(--muted)] hover:text-white">
              Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Round 3 Seat Contested Alert */}
      {seatAlert && (
        <div className="p-3 rounded bg-[#1B0E11] border border-[#EF4444] font-mono-code text-xs font-semibold text-[#EF4444]">
          {seatAlert}
        </div>
      )}

      {/* Round 2 Faction Bar & MVP Tether */}
      {eventState.current_round === 2 && (
        <div className="space-y-3">
          <div className="p-4 rounded bg-[var(--surface)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-xs font-mono-code">
              <span className="text-[#EF4444] font-semibold">AVENGERS • {avTotal} PTS</span>
              <span className="text-[var(--muted)] uppercase">Round 2 Battle Bar (Starts at 0)</span>
              <span className="text-[#10B981] font-semibold">{dmTotal} PTS • DOOM</span>
            </div>
            <div className="w-full h-3 rounded bg-[#050505] border border-[var(--border)] overflow-hidden flex">
              <div style={{ width: `${avPct}%` }} className="h-full bg-[#EF4444] transition-all duration-300" />
              <div style={{ width: `${dmPct}%` }} className="h-full bg-[#10B981] transition-all duration-300" />
            </div>
          </div>

          {team.status === 'mvp_tether' && (
            <div className="px-4 py-2.5 rounded bg-[#1B0E11] border border-[#F59E0B] flex items-center justify-between text-xs font-mono-code text-[#F59E0B]">
              <span>LIFEBOAT TETHER ACTIVE — TOP-3 LOSING FACTION MVP SAVE SLOT</span>
              <span>KEEP SOLVING</span>
            </div>
          )}
        </div>
      )}

      {/* Round 4 Calibration Sequential View */}
      {eventState.current_round === 4 ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-mono-code text-xs uppercase text-[#2DD4BF]">
                Top-5 Finalist Terminal • Sailboat #{team.sailboat_number || 1}
              </div>
              <h2 className="font-shield text-2xl font-bold text-white">In-Lab Relic Calibration</h2>
            </div>
            <span className="font-mono-code text-xs text-[#2DD4BF]">Level {team.r4_level} / 3 Completed</span>
          </div>

          {[
            { lvl: 1, id: '4.1', placeholder: 'SECTOR-XX' },
            { lvl: 2, id: '4.2', placeholder: 'DEVICE_NAME|UUID' },
            { lvl: 3, id: '4.3', placeholder: 'DOOM-XXXX' },
          ].map((item) => {
            const taskMeta = tasks.find((t) => t.id === item.id);
            const solved = solvedSet.has(item.id) || team.r4_level >= item.lvl;
            const unlocked = team.r4_level >= item.lvl - 1;
            return (
              <div
                key={item.id}
                className={`p-4 rounded bg-[var(--surface)] border ${
                  solved ? 'border-[#10B981]' : unlocked ? 'border-[#2DD4BF]' : 'border-[var(--border)] opacity-55'
                } space-y-3`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-xs font-semibold text-[#2DD4BF]">
                    {taskMeta ? `${taskMeta.title.toUpperCase()} (${taskMeta.filename})` : `LEVEL ${item.lvl}`}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#0A1114] border border-[var(--border)] font-mono-code text-xs text-[#10B981]">
                    {solved ? 'VERIFIED' : unlocked ? 'ACTIVE' : 'LOCKED'}
                  </span>
                </div>
                <p className="text-xs text-[#CBD5E1]">
                  {taskMeta?.description || 'Complete the previous seal to inspect this stage.'}
                </p>
                {unlocked && !solved && stuckSeconds >= 390 && taskMeta?.hint && (
                  <div className="p-3 rounded bg-[#0A1114] border border-[#F59E0B] text-xs text-[#F8FAFC]">
                    <span className="font-mono-code font-bold text-[#F59E0B]">ZEMO / SHIELD HINT: </span>
                    {taskMeta.hint}
                  </div>
                )}
                {unlocked && !solved && (
                  <form
                    onSubmit={(e) => submitFlag(e, item.id, selectedTaskId === item.id ? flagInput : undefined)}
                    className="flex flex-wrap gap-2"
                  >
                    <input
                      type="text"
                      placeholder={item.placeholder}
                      value={selectedTaskId === item.id ? flagInput : ''}
                      onFocus={() => setSelectedTaskId(item.id)}
                      onChange={(e) => {
                        setSelectedTaskId(item.id);
                        setFlagInput(e.target.value);
                      }}
                      className="flex-1 min-w-0 w-full sm:w-auto px-3 py-1.5 rounded bg-[#0A1114] border border-[#1E323B] font-mono-code text-xs text-white"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-1.5 rounded bg-[#2DD4BF] text-[#0A1114] font-mono-code text-xs font-semibold"
                    >
                      Verify Level {item.lvl}
                    </button>
                    {eventState?.testing_mode && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => submitFlag(null, item.id, '', true)}
                        className="px-3 py-1.5 rounded bg-[#0A1114] border border-[#F59E0B] text-[#F59E0B] font-mono-code text-xs font-semibold"
                      >
                        Test: Auto-Solve
                      </button>
                    )}
                  </form>
                )}
              </div>
            );
          })}

          {flagMsg && (
            <div className={`text-xs font-mono-code ${flagMsg.ok ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
              {flagMsg.text}
            </div>
          )}

          {/* Handoff QR Panel when Level 3 completes */}
          {team.tracer_unlocked && (
            <div className="p-5 rounded bg-[#121815] border border-[#10B981] flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex items-center gap-5">
                <img
                  src={`/api/qr/${team.id}`}
                  alt="Doom-Tracer QR"
                  className="w-28 h-28 bg-white p-1.5 rounded border border-[#10B981]"
                />
                <div className="space-y-1.5 text-xs">
                  <div className="font-mono-code font-semibold text-[#10B981]">
                    DOOM-TRACER UNLOCKED • SCAN QR ON PHONE
                  </div>
                  <div className="font-shield text-xl font-bold text-white">Open the Mobile Doom-Tracer</div>
                  <p className="text-[#CBD5E1]">
                    Scan this QR code (opens <strong className="text-white">{(eventState.tracker_base_url || 'https://doomtracker123.vercel.app').replace(/\/$/, '')}</strong>) and enter your Sailboat Number to start tracking your relic!
                  </p>
                  <div className="font-mono-code pt-1">
                    <span className="px-2.5 py-1 rounded bg-[#0A1114] border border-[#2DD4BF] text-[#2DD4BF] font-bold">
                      YOUR SAILBOAT NUMBER: #{team.sailboat_number || 1}
                    </span>
                  </div>
                </div>
              </div>
              <a
                href={(eventState.tracker_base_url || 'https://doomtracker123.vercel.app').replace(/\/$/, '')}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2.5 rounded bg-[#10B981] text-[#0B0F0D] font-mono-code text-xs font-semibold uppercase tracking-wider shrink-0"
              >
                Open Doom-Tracer
              </a>
            </div>
          )}
        </div>
      ) : (
        /* Standard Split Forensic Workspace for Rounds 1, 2, 3 */
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
          <div className="lg:col-span-5 lg:pr-6 lg:border-r lg:border-[var(--border)] space-y-2.5">
            <div className="flex items-center justify-between text-xs uppercase tracking-wider text-[var(--muted)]">
              <span>{archiveFilename}</span>
              <span className="font-mono-code text-[var(--accent)]">{tasks.length} Artifacts</span>
            </div>
            {tasks.map((t, idx) => {
              const isSel = activeTask?.id === t.id;
              const isSolved = solvedSet.has(t.id);
              const isUnlocked = idx === 0 || solvedSet.has(tasks[idx - 1].id);
              const solvedAt = team.solve_timestamps?.[t.id];
              return (
                <button
                  key={t.id}
                  disabled={!isUnlocked}
                  onClick={() => isUnlocked && selectTask(t)}
                  className={`w-full text-left p-3.5 rounded bg-[var(--surface)] border ${
                    !isUnlocked
                      ? 'border-[var(--border)] opacity-50 cursor-not-allowed'
                      : isSel
                      ? 'border-[var(--accent)]'
                      : 'border-[var(--border)]'
                  } flex items-center justify-between gap-3 transition`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono-code text-xs font-semibold text-white flex items-center gap-1.5 min-w-0">
                      {!isUnlocked && <Lock className="w-3 h-3 text-[var(--muted)] shrink-0" />}
                      <span className="truncate">{t.id} {t.filename}</span>
                    </div>
                    <div className="text-[11px] text-[var(--muted)] mt-0.5 truncate">{t.title}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono-code text-[11px] border shrink-0 ${
                      isSolved
                        ? 'bg-[#121815] border-[#10B981] text-[#10B981]'
                        : !isUnlocked
                        ? 'bg-[var(--bg)] border-[var(--border)] text-[#64748B]'
                        : 'bg-[var(--bg)] border-[var(--border)] text-[var(--muted)]'
                    }`}
                  >
                    {isSolved ? `SOLVED${solvedAt ? ` • ${solvedAt}` : ''}` : !isUnlocked ? 'LOCKED' : `+${t.points} PTS`}
                  </span>
                </button>
              );
            })}
          </div>

          {activeTask && (
            <div className="lg:col-span-7 flex flex-col justify-between gap-6 min-w-0">
              <div className="space-y-4 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-code text-xs text-[var(--accent)] truncate">
                    TASK {activeTask.id} • {activeTask.title.toUpperCase()}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] font-mono-code text-xs text-[var(--accent)] shrink-0">
                    +{activeTask.points} PTS
                  </span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-white break-words" style={{ fontFamily: 'var(--font-head)' }}>
                  {activeTask.filename}
                </h1>
                <p className="text-sm text-[#CBD5E1] leading-relaxed">{activeTask.description}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-[var(--muted)]">Recommended Tools:</span>
                  {activeTask.tools.map((tool) => (
                    <span
                      key={tool}
                      className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] font-mono-code text-xs text-[var(--accent-2)]"
                    >
                      {tool}
                    </span>
                  ))}
                </div>
                <div className="p-3 rounded bg-[var(--surface)] border border-[var(--border)] font-mono-code text-xs text-[var(--muted)] flex flex-wrap items-center justify-between gap-2">
                  <span>Expected Format: <span className="text-white">{activeTask.flag_format}</span></span>
                  {!solvedSet.has(activeTask.id) && stuckSeconds < 390 && (
                    <span className="text-[11px] text-[#94A3B8]">
                      Hint unlocks in {formatTimer(390 - stuckSeconds)}
                    </span>
                  )}
                </div>

                {!solvedSet.has(activeTask.id) && stuckSeconds >= 390 && activeTask.hint && (
                  <div className="p-3.5 rounded bg-[var(--surface)] border border-[#F59E0B] text-xs text-[#F8FAFC] space-y-1">
                    <div className="font-mono-code font-bold uppercase text-[#F59E0B]">
                      {eventState.current_round === 3
                        ? 'Zemo Static Intercept • Hint Unlocked'
                        : team.faction === 'doom' || eventState.current_round === 1
                        ? 'Doctor Doom Transmission • Hint Unlocked'
                        : 'F.R.I.D.A.Y. / Stark Hint Unlocked'}
                    </div>
                    <p className="text-[#CBD5E1] leading-relaxed">{activeTask.hint}</p>
                  </div>
                )}
              </div>

              <form onSubmit={submitFlag} className="pt-4 border-t border-[var(--border)] space-y-2.5">
                <label className="block text-xs font-medium uppercase tracking-wider text-[var(--muted)]">
                  Submit Flag
                </label>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={flagInput}
                    onChange={(e) => setFlagInput(e.target.value)}
                    placeholder={activeTask.flag_format}
                    disabled={solvedSet.has(activeTask.id) || eventState.round_status !== 'running' || timerDisplay <= 0}
                    className="flex-1 px-3.5 py-2 rounded bg-[var(--surface)] border border-[var(--border)] font-mono-code text-sm text-white focus:outline-none focus:border-[var(--accent)] disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      solvedSet.has(activeTask.id) ||
                      eventState.round_status !== 'running' ||
                      timerDisplay <= 0
                    }
                    className="px-5 py-2 rounded bg-[var(--accent)] text-[#050505] font-mono-code text-xs font-semibold uppercase tracking-wider disabled:opacity-50"
                  >
                    {solvedSet.has(activeTask.id) ? 'Solved' : 'Verify Flag'}
                  </button>
                  {eventState?.testing_mode && (
                    <button
                      type="button"
                      disabled={
                        submitting ||
                        solvedSet.has(activeTask.id) ||
                        eventState.round_status !== 'running' ||
                        timerDisplay <= 0
                      }
                      onClick={() => submitFlag(null, activeTask.id, '', true)}
                      className="px-3.5 py-2 rounded bg-[var(--surface)] border border-[#F59E0B] text-[#F59E0B] font-mono-code text-xs font-semibold uppercase tracking-wider disabled:opacity-50"
                    >
                      Test: Auto-Solve
                    </button>
                  )}
                </div>
                {flagMsg && (
                  <div className={`text-xs font-mono-code ${flagMsg.ok ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                    {flagMsg.text}
                  </div>
                )}
              </form>
            </div>
          )}
        </div>
      )}

      {/* Round 2 Incursion Surge Live Modal */}
      {eventState.surge_active && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded bg-[#0F1624] border border-[#F59E0B] p-6 space-y-4">
            <div className="font-mono-code text-xs uppercase text-[#F59E0B]">
              Incursion Surge Active • First Faction Wins +200 PTS
            </div>
            <h3 className="font-stark text-xl font-bold uppercase text-white">Decode Binary Burst</h3>
            <div className="p-3 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-[#38BDF8]">
              01000100 01001111 01001111 01001101
            </div>
            <form onSubmit={(e) => submitFlag(e, '2S.1', surgeFlag)} className="space-y-3">
              <input
                type="text"
                value={surgeFlag}
                onChange={(e) => setSurgeFlag(e.target.value)}
                placeholder="FLAG{...}"
                className="w-full px-3 py-2 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-xs text-white"
              />
              {surgeMsg && <div className="text-xs font-mono-code text-[#F59E0B]">{surgeMsg}</div>}
              <button
                type="submit"
                className="w-full py-2 rounded bg-[#F59E0B] text-[#090D16] font-mono-code text-xs font-semibold uppercase"
              >
                Transmit Surge Flag
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
