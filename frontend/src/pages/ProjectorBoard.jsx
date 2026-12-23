import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AvengersEmblem,
  BattleworldCrest,
  CivilWarEmblem,
  DoomMaskEmblem,
  PixelLifeboat,
  ShieldEmblem,
  StarkExtractionHUD,
  UltronHeadEmblem,
  YggdrasilTree,
} from '../components/Emblems';
import { formatTimer, playAlertTone } from '../utils/audio';
import { useSyncedIstClock, useSyncedTimer } from '../utils/useSyncedTimer';

export default function ProjectorBoard() {
  const [eventState, setEventState] = useState(null);
  const [teams, setTeams] = useState([]);
  const [podium, setPodium] = useState([]);
  const [r2Meta, setR2Meta] = useState({ avengers_total: 0, doom_total: 0, tether_team_ids: [] });
  const [clockOffset, setClockOffset] = useState(null);
  const timerDisplay = useSyncedTimer(eventState, clockOffset);
  const istClock = useSyncedIstClock(eventState, clockOffset);
  const [cutscene, setCutscene] = useState(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [bannerAlert, setBannerAlert] = useState('');
  const videoRef = useRef(null);
  const voiceRef = useRef(null);
  const doomSparedRef = useRef(false);
  const cutsceneKindRef = useRef('');
  const lastVoiceUrlRef = useRef('');

  useEffect(() => {
    cutsceneKindRef.current = cutscene?.kind || '';
  }, [cutscene?.kind]);

  useEffect(() => {
    fetch('/api/projector/state')
      .then((r) => r.json())
      .then((data) => {
        setEventState(data.event_state);
        setTeams(data.teams || []);
        setPodium(data.podium || []);
        if (data.r2_meta) setR2Meta(data.r2_meta);
      });

    let closedByCleanup = false;
    let reconnectTimer = null;
    let ws = null;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/ws/projector`);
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
          if (msg.r2_meta) setR2Meta(msg.r2_meta);
        } else if (msg.type === 'ROUND1_INTRO_CUTSCENE') {
          setVideoFailed(false);
          setCutscene({
            kind: 'round1_intro',
            title: 'MULTIVERSAL FIRST STRIKE',
            subtitle: 'INCOMING TRANSMISSION • ROUND 1 BRIEFING',
            teams: [],
            video: msg.video || '/static/media/round1_intro.mp4',
          });
        } else if (msg.type === 'CLEAR_CUTSCENE') {
          setCutscene(null);
        } else if (msg.type === 'R2_DRAFT_PHASE') {
          const isDoom = msg.phase === 'doom';
          setVideoFailed(true); // Render HTML/CSS/Framer-Motion animated cutscene + voice audio
          setCutscene({
            kind: isDoom ? 'r2_doom_voice' : 'r2_avengers_voice',
            phase: msg.phase,
            title: isDoom ? 'I HAVE STOLEN THESE TEAMS' : 'THESE HEROES HAVE JOINED THE AVENGERS',
            subtitle: isDoom ? 'LATVERIAN ALLEGIANCE DRAFT • DOCTOR DOOM' : 'STARK INITIATIVE COUNTER-DRAFT • TONY STARK',
            teams: msg.teams || [],
            voice: msg.voice || (isDoom ? '/static/media/doom_draft_voice.mpeg' : '/static/media/stark_draft_voice.mpeg'),
          });
        } else if (msg.type === 'DRAFT_SEQUENCE') {
          setVideoFailed(false);
          setCutscene({
            kind: msg.faction === 'doom' ? 'doom_draft' : 'avengers_draft',
            title: msg.faction === 'doom' ? 'I HAVE STOLEN THESE TEAMS' : 'THESE HEROES HAVE JOINED THE AVENGERS',
            subtitle: msg.faction === 'doom' ? 'LATVERIAN ALLEGIANCE DRAFT' : 'STARK INITIATIVE COUNTER-DRAFT',
            teams: msg.teams || [],
            video: msg.faction === 'doom' ? '/static/media/doom_draft.mp4' : '/static/media/avengers_draft.mp4',
          });
          playAlertTone(msg.faction === 'doom' ? 'doom' : 'hint');
        } else if (msg.type === 'R2_ELIM_PHASE') {
          setVideoFailed(true);
          doomSparedRef.current = false;
          const phase = msg.phase;
          setCutscene({
            kind: `r2_elim_${phase}`,
            phase,
            title:
              phase === 'loki'
                ? 'YGGDRASIL TIMELINE PRUNED'
                : phase === 'stark'
                ? 'EARTH-616 LIFEBOAT EXTRACTION'
                : "I HAVE STOLEN LOKI'S POWERS",
            subtitle:
              phase === 'loki'
                ? 'LOKI • GOD OF STORIES — DOOM DELETED FROM EXISTENCE'
                : phase === 'stark'
                ? 'TONY STARK • TELEMETRY SPIKES DETECTED — SPARING DOOM MVPs'
                : 'DOCTOR DOOM • OPPONENT TIMELINES COLLAPSED',
            teams: msg.eliminated_teams || [],
            mvpTeams: msg.mvp_teams || [],
            voice: msg.voice,
          });
        } else if (msg.type === 'ELIMINATION_CUTSCENE') {
          setVideoFailed(false);
          const isDoom = msg.outcome === 'doom_wins';
          setCutscene({
            kind: isDoom ? 'doom_wins' : 'avengers_wins',
            title: isDoom ? 'DOOM SEIZED LOKI’S POWER' : 'LOKI PRUNED DOOM AT YGGDRASIL',
            subtitle: isDoom ? 'AVENGERS TIMELINES COLLAPSED • TOP-3 MVPS EXTRACTED' : 'TVA TEMPORAL RESET DETONATED • TOP-3 MVPS EXTRACTED',
            teams: [],
            video: isDoom ? '/static/media/doom_wins_r2.mp4' : '/static/media/loki_prunes_r2.mp4',
          });
          playAlertTone('siren');
        } else if (msg.type === 'R3_END_CUTSCENE') {
          setVideoFailed(true);
          setCutscene({
            kind: 'r3_end_zemo',
            title: 'THE LIFEBOAT DOORS ARE SEALED',
            subtitle: 'HELMUT ZEMO • FIVE MINDS REMAIN FOR BATTLEWORLD',
            teams: msg.stranded || [],
            mvpTeams: msg.survivors || [],
            voice: msg.voice || '/static/media/zemo_r3_end.mp3',
          });
        } else if (msg.type === 'R4_ULTRON_CUTSCENE') {
          setVideoFailed(true);
          setCutscene({
            kind: 'r4_ultron',
            title: 'STRINGS CUT — ULTRON AWAKENS',
            subtitle: 'STARK MAINFRAME BREACHED • 3 SEALS GUARD THE RELIC • TOP 3 WIN',
            teams: msg.finalists || [],
            voice: msg.voice || '/static/media/ultron_round4.mp3',
          });
        } else if (msg.type === 'CIVIL_WAR_SIREN') {
          setVideoFailed(true);
          setCutscene({
            kind: 'civil_war',
            title: 'MULTIVERSAL COLLAPSE — CIVIL WAR',
            subtitle: 'HELMUT ZEMO • FACTION COMMS SEVERED • 5 LIFEBOATS REMAIN',
            teams: [],
            voice: '/static/media/zemo_round_3_begin.mpeg',
          });
          playAlertTone('siren');
        } else if (msg.type === 'FINAL_HIJACK') {
          setVideoFailed(false);
          setCutscene({
            kind: 'battleworld',
            title: 'BATTLEWORLD OVERRIDE',
            subtitle: 'ALL TIMELINES MERGED UNDER DOCTOR DOOM',
            teams: [],
            video: '/static/media/battleworld_finale.mp4',
          });
          playAlertTone('doom');
        } else if (msg.type === 'SCORE_UPDATE' && (msg.seat_contested || msg.surge_winner)) {
          setBannerAlert(msg.message);
          setTimeout(() => setBannerAlert(''), 7000);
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
  }, []);

  useEffect(() => {
    if (!eventState) return;
    if (eventState.round_status === 'cutscene' && eventState.current_round === 1 && !cutscene) {
      setVideoFailed(false);
      setCutscene({
        kind: 'round1_intro',
        title: 'MULTIVERSAL FIRST STRIKE',
        subtitle: 'INCOMING TRANSMISSION • ROUND 1 BRIEFING',
        teams: [],
        video: '/static/media/round1_intro.mp4',
      });
    } else if (eventState.round_status === 'cutscene' && eventState.current_round === 2 && eventState.draft_phase && !cutscene) {
      const isDoom = eventState.draft_phase === 'doom';
      const facTeams = teams.filter((t) => t.faction === (isDoom ? 'doom' : 'avengers')).map((t) => t.team_name);
      setVideoFailed(true);
      setCutscene({
        kind: isDoom ? 'r2_doom_voice' : 'r2_avengers_voice',
        phase: eventState.draft_phase,
        title: isDoom ? 'I HAVE STOLEN THESE TEAMS' : 'THESE HEROES HAVE JOINED THE AVENGERS',
        subtitle: isDoom ? 'LATVERIAN ALLEGIANCE DRAFT • DOCTOR DOOM' : 'STARK INITIATIVE COUNTER-DRAFT • TONY STARK',
        teams: facTeams,
        voice: isDoom ? '/static/media/doom_draft_voice.mpeg' : '/static/media/stark_draft_voice.mpeg',
      });
    } else if (eventState.round_status === 'cutscene' && eventState.current_round === 3 && !cutscene) {
      setVideoFailed(true);
      setCutscene({
        kind: 'civil_war',
        title: 'MULTIVERSAL COLLAPSE — CIVIL WAR',
        subtitle: 'HELMUT ZEMO • FACTION COMMS SEVERED • 5 LIFEBOATS REMAIN',
        teams: [],
        voice: '/static/media/zemo_round_3_begin.mpeg',
      });
    }
  }, [eventState?.round_status, eventState?.current_round, eventState?.draft_phase]);

  useEffect(() => {
    const nextVoice = cutscene?.voice || '';
    if (!nextVoice || !voiceRef.current) {
      lastVoiceUrlRef.current = '';
      return;
    }
    if (lastVoiceUrlRef.current === nextVoice) return;
    lastVoiceUrlRef.current = nextVoice;
    voiceRef.current.currentTime = 0;
    voiceRef.current.play().catch(() => {});
  }, [cutscene?.voice]);

  useEffect(() => {
    if (!cutscene || videoFailed || !videoRef.current) return;
    const v = videoRef.current;
    v.muted = false;
    setVideoMuted(false);
    v.play().catch(() => {
      v.muted = true;
      setVideoMuted(true);
      v.play().catch(() => {});
    });
  }, [cutscene?.video, videoFailed]);

  useEffect(() => {
    if (!eventState) return;
    let theme = 'shield';
    if (eventState.battleworld_override) theme = 'battleworld';
    else if (eventState.current_round === 3) theme = 'civil-war';
    else if (eventState.current_round === 4) theme = 'calibration';
    else if (eventState.current_round === 2) theme = 'stark';
    document.documentElement.dataset.theme = theme;
  }, [eventState]);

  if (!eventState) {
    return <div className="min-h-screen flex items-center justify-center font-mono-code text-sm">CONNECTING PROJECTOR...</div>;
  }

  const avTeams = teams
    .filter((t) => t.faction === 'avengers' && t.status !== 'disqualified')
    .sort((a, b) => (b.score_r2 || 0) - (a.score_r2 || 0) || b.total_score - a.total_score);
  const dmTeams = teams
    .filter((t) => t.faction === 'doom' && t.status !== 'disqualified')
    .sort((a, b) => (b.score_r2 || 0) - (a.score_r2 || 0) || b.total_score - a.total_score);
  const survivingTeams = teams.filter((t) => !['eliminated', 'stranded', 'disqualified'].includes(t.status));
  const avTotal = r2Meta.avengers_total || 0;
  const dmTotal = r2Meta.doom_total || 0;
  const totalSum = Math.max(1, avTotal + dmTotal);
  const avPct = Math.round((avTotal / totalSum) * 100);
  const dmPct = 100 - avPct;

  return (
    <div className="min-h-screen flex flex-col max-w-7xl mx-auto px-6 py-6 space-y-6">
      {/* Cutscene Overlay */}
      {cutscene && (
        <div className="fixed inset-0 z-50 bg-[#050505]/95 flex flex-col items-center justify-center p-8 text-center space-y-6">
          {!videoFailed && (
            <div className="relative flex flex-col items-center gap-3">
              <video
                ref={(el) => {
                  videoRef.current = el;
                  if (el) el.muted = videoMuted;
                }}
                src={cutscene.video}
                preload="auto"
                autoPlay
                playsInline
                controls
                onCanPlay={(e) => {
                  const v = e.currentTarget;
                  if (v.paused) {
                    v.muted = false;
                    v.play().catch(() => {
                      v.muted = true;
                      setVideoMuted(true);
                      v.play().catch(() => {});
                    });
                  }
                }}
                onEnded={() => {
                  const wasR1 = cutscene.kind === 'round1_intro';
                  setCutscene(null);
                  if (wasR1) {
                    fetch('/api/projector/cutscene-done', { method: 'POST' }).catch(() => {});
                  }
                }}
                onError={() => setVideoFailed(true)}
                className="max-h-[75vh] w-auto rounded border border-[var(--accent)] bg-black"
              />
              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    if (videoRef.current) {
                      videoRef.current.muted = false;
                      videoRef.current.play().catch(() => {});
                    }
                    setVideoMuted(false);
                  }}
                  className="px-4 py-1.5 rounded bg-[#F59E0B] text-[#050505] font-mono-code text-xs font-bold uppercase"
                >
                  {videoMuted ? 'Play With Audio / Unmute' : 'Audio Enabled'}
                </button>
              </div>
            </div>
          )}
          {videoFailed && (
            <div className="space-y-6 max-w-4xl w-full relative max-h-[82vh] overflow-y-auto px-2">
              {cutscene.voice && (
                <audio
                  key={cutscene.voice}
                  ref={voiceRef}
                  src={cutscene.voice}
                  autoPlay
                  onTimeUpdate={(e) => {
                    if (
                      cutsceneKindRef.current === 'r2_elim_doom_delete' &&
                      !doomSparedRef.current &&
                      e.currentTarget.currentTime >= 15.8
                    ) {
                      doomSparedRef.current = true;
                      cutsceneKindRef.current = 'r2_elim_doom_spare';
                      setCutscene((prev) =>
                        prev
                          ? {
                              ...prev,
                              kind: 'r2_elim_doom_spare',
                              phase: 'doom_spare',
                              title: 'ANOMALIES SPARED BY DOOM',
                              subtitle: 'DOCTOR DOOM • PROVE YOURSELVES ON BATTLEWORLD',
                            }
                          : prev
                      );
                      fetch('/api/projector/r2-elim-next', { method: 'POST' }).catch(() => {});
                    }
                  }}
                  onEnded={() => {
                    const k = cutsceneKindRef.current;
                    if (k === 'civil_war' || k === 'r3_end_zemo' || k === 'r4_ultron') {
                      fetch('/api/projector/cutscene-done', { method: 'POST' }).catch(() => {});
                    } else if (k.startsWith('r2_elim_')) {
                      fetch('/api/projector/r2-elim-next', { method: 'POST' }).catch(() => {});
                    } else {
                      fetch('/api/projector/draft-next', { method: 'POST' }).catch(() => {});
                    }
                  }}
                />
              )}
              <motion.div
                key={cutscene.kind}
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                className="space-y-6 w-full relative"
              >

              {cutscene.kind === 'r4_ultron' ? (
                <motion.div
                  animate={{ filter: ['drop-shadow(0 0 14px #EF4444)', 'drop-shadow(0 0 32px #EF4444)', 'drop-shadow(0 0 14px #EF4444)'] }}
                  transition={{ duration: 1.6, repeat: Infinity }}
                >
                  <UltronHeadEmblem className="w-28 h-28 mx-auto" />
                </motion.div>
              ) : cutscene.kind === 'r2_elim_loki' ? (
                <motion.div
                  animate={{ filter: ['drop-shadow(0 0 12px #EAB308)', 'drop-shadow(0 0 30px #10B981)', 'drop-shadow(0 0 12px #EAB308)'] }}
                  transition={{ duration: 2.2, repeat: Infinity }}
                >
                  <YggdrasilTree mode="loki" />
                </motion.div>
              ) : cutscene.kind === 'r2_elim_doom_delete' || cutscene.kind === 'r2_elim_doom_spare' ? (
                <motion.div
                  animate={{ filter: ['drop-shadow(0 0 16px #10B981)', 'drop-shadow(0 0 32px #EAB308)', 'drop-shadow(0 0 16px #10B981)'] }}
                  transition={{ duration: 2.0, repeat: Infinity }}
                >
                  <YggdrasilTree mode="doom" />
                </motion.div>
              ) : cutscene.kind === 'r2_elim_stark' ? (
                <motion.div
                  animate={{ scale: [0.98, 1.03, 0.98], filter: ['drop-shadow(0 0 14px #EF4444)', 'drop-shadow(0 0 28px #F59E0B)', 'drop-shadow(0 0 14px #EF4444)'] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                >
                  <StarkExtractionHUD />
                </motion.div>
              ) : cutscene.kind.includes('doom') || cutscene.kind === 'battleworld' ? (
                <motion.div
                  animate={{ filter: ['drop-shadow(0 0 12px #10B981)', 'drop-shadow(0 0 28px #10B981)', 'drop-shadow(0 0 12px #10B981)'] }}
                  transition={{ duration: 2, repeat: Infinity }}
                >
                  <DoomMaskEmblem className="w-28 h-28 mx-auto text-[#10B981]" />
                </motion.div>
              ) : cutscene.kind.includes('avengers') ? (
                <motion.div
                  animate={{ filter: ['drop-shadow(0 0 12px #EF4444)', 'drop-shadow(0 0 28px #F59E0B)', 'drop-shadow(0 0 12px #EF4444)'] }}
                  transition={{ duration: 2, repeat: Infinity }}
                >
                  <AvengersEmblem className="w-28 h-28 mx-auto" />
                </motion.div>
              ) : (
                <CivilWarEmblem className="w-24 h-24 mx-auto text-[#F97316]" />
              )}

              {/* Voice Waveform Bars */}
              {cutscene.voice && (
                <div className="flex items-end justify-center gap-1.5 h-6">
                  {[0, 0.15, 0.3, 0.45, 0.2, 0.35, 0.1].map((delay, idx) => (
                    <span
                      key={idx}
                      style={{ animationDelay: `${delay}s` }}
                      className={`w-1.5 h-5 rounded-full wave-bar ${
                        cutscene.kind.includes('doom') || cutscene.kind === 'r2_elim_loki' ? 'bg-[#10B981]' : 'bg-[#F59E0B]'
                      }`}
                    />
                  ))}
                </div>
              )}

              <div
                className={`font-mono-code text-xs uppercase tracking-widest ${
                  cutscene.kind === 'r3_end_zemo' || cutscene.kind === 'civil_war'
                    ? 'text-[#F97316]'
                    : cutscene.kind.includes('doom') || cutscene.kind === 'r2_elim_loki'
                    ? 'text-[#10B981]'
                    : cutscene.kind.includes('avengers') || cutscene.kind === 'r2_elim_stark'
                    ? 'text-[#F59E0B]'
                    : 'text-[var(--accent)]'
                }`}
              >
                {cutscene.subtitle}
              </div>
              <h1
                className={`${
                  cutscene.kind === 'r3_end_zemo' || cutscene.kind === 'civil_war'
                    ? 'font-civil uppercase text-[#F97316]'
                    : cutscene.kind.includes('doom') || cutscene.kind === 'r2_elim_loki'
                    ? 'font-doom text-[#10B981]'
                    : cutscene.kind.includes('avengers') || cutscene.kind === 'r2_elim_stark'
                    ? 'font-stark uppercase text-[#F59E0B]'
                    : 'font-doom text-white'
                } text-4xl sm:text-6xl font-extrabold tracking-wide`}
              >
                {cutscene.title}
              </h1>

              {/* R3 End Sealed Boats vs Stranded (Zemo / Civil War Theme) */}
              {cutscene.kind === 'r3_end_zemo' ? (
                <div className="space-y-5 pt-2">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {[0, 1, 2, 3, 4].map((idx) => {
                      const name = (cutscene.mvpTeams || [])[idx];
                      return (
                        <div
                          key={idx}
                          className={`p-3 rounded border-2 flex flex-col items-center space-y-2 ${
                            name ? 'bg-[#121815] border-[#10B981]' : 'bg-[#0D0D0D] border-[#262626] opacity-50'
                          }`}
                        >
                          <PixelLifeboat boarded={!!name} className="w-24 h-16" />
                          <div className="font-mono-code text-xs font-bold text-[#EAB308] truncate w-full">
                            {name || `BOAT #${idx + 1} EMPTY`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {cutscene.teams.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-2">
                      {cutscene.teams.map((name) => (
                        <span
                          key={name}
                          className="px-3 py-1 rounded bg-[#0D0D0D] border border-[#DC2626] font-mono-code text-xs text-[#EF4444]"
                        >
                          {name} • STRANDED
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : cutscene.kind.startsWith('r2_elim_') ? (
                <div className="space-y-4 pt-2">
                  {(cutscene.kind === 'r2_elim_stark' || cutscene.kind === 'r2_elim_doom_spare') && (cutscene.mvpTeams || []).length > 0 && (
                    <div className="space-y-2">
                      <div className="font-mono-code text-xs uppercase tracking-widest text-[#F59E0B]">
                        {cutscene.kind === 'r2_elim_stark' ? 'Extracted to Earth-616 Lifeboat (Spared by Stark)' : 'Anomalies Spared by Doom (Qualified for Round 3)'}
                      </div>
                      <div className="flex flex-wrap justify-center gap-3">
                        {cutscene.mvpTeams.map((name, idx) => (
                          <motion.span
                            key={name}
                            initial={{ opacity: 0, scale: 0.85 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ delay: idx * 0.2 }}
                            className="px-5 py-2.5 rounded font-mono-code text-base font-bold text-[#F59E0B] bg-[#121815] border-2 border-[#F59E0B]"
                          >
                            {name} • SAVED
                          </motion.span>
                        ))}
                      </div>
                    </div>
                  )}
                  {(cutscene.kind === 'r2_elim_loki' || cutscene.kind === 'r2_elim_doom_delete') && cutscene.teams.length > 0 && (
                    <div className="space-y-2">
                      <div className="font-mono-code text-xs uppercase tracking-widest text-[#EF4444]">
                        Timelines Erased / Eliminated
                      </div>
                      <div className="flex flex-wrap justify-center gap-3">
                        {cutscene.teams.map((name, idx) => (
                          <motion.span
                            key={name}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: idx * 0.15 }}
                            className="px-5 py-2.5 rounded font-mono-code text-base font-bold text-[#EF4444] bg-[#0D0D0D] border-2 border-[#DC2626]"
                          >
                            {name} • PRUNED
                          </motion.span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : cutscene.teams.length > 0 && (
                <div className="space-y-3 pt-2">
                  <div className="font-mono-code text-xs uppercase tracking-widest text-[#94A3B8]">
                    {cutscene.kind === 'r4_ultron'
                      ? '5 Finalists Entering Endgame'
                      : cutscene.kind.includes('doom')
                      ? 'Drafted into Team Doom'
                      : 'Drafted into Team Avengers'}
                  </div>
                  {cutscene.kind === 'r4_ultron' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left font-mono-code text-xs pb-2">
                      <div className="p-3 rounded bg-[#141418] border border-[#EF4444]/60">
                        <div className="text-[#EF4444] font-bold">SEAL 1 • AUDIO BURST</div>
                        <div className="text-[#94A3B8] mt-0.5">Crack spectrogram & sector code</div>
                      </div>
                      <div className="p-3 rounded bg-[#141418] border border-[#EF4444]/60">
                        <div className="text-[#EF4444] font-bold">SEAL 2 • BEACON ID</div>
                        <div className="text-[#94A3B8] mt-0.5">Isolate BLE Device & Service UUID</div>
                      </div>
                      <div className="p-3 rounded bg-[#141418] border border-[#EF4444]/60">
                        <div className="text-[#EF4444] font-bold">SEAL 3 • OVERRIDE CODE</div>
                        <div className="text-[#94A3B8] mt-0.5">Verify code & unlock Doom-Tracer</div>
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap justify-center gap-3">
                    {cutscene.teams.map((name, idx) => (
                      <motion.span
                        key={name}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.18 }}
                        className={`px-5 py-2.5 rounded font-mono-code text-base font-bold text-white border-2 ${
                          cutscene.kind.includes('doom')
                            ? 'bg-[#121815] border-[#10B981]'
                            : 'bg-[#1B0E11] border-[#EF4444]'
                        }`}
                      >
                        {name}
                      </motion.span>
                    ))}
                  </div>
                </div>
              )}

              {cutscene.voice && (
                <div className="pt-2 flex justify-center gap-3">
                  <button
                    onClick={() => {
                      if (voiceRef.current) {
                        voiceRef.current.currentTime = 0;
                        voiceRef.current.play().catch(() => {});
                      }
                    }}
                    className="px-4 py-1.5 rounded bg-[#0F1624] border border-[#1E293B] font-mono-code text-xs text-[#38BDF8]"
                  >
                    Replay Voice
                  </button>
                  <button
                    onClick={() => {
                      const url =
                        cutscene.kind === 'civil_war' || cutscene.kind === 'r3_end_zemo' || cutscene.kind === 'r4_ultron'
                          ? '/api/projector/cutscene-done'
                          : cutscene.kind.startsWith('r2_elim_')
                          ? '/api/projector/r2-elim-next'
                          : '/api/projector/draft-next';
                      fetch(url, { method: 'POST' }).catch(() => {});
                    }}
                    className="px-4 py-1.5 rounded bg-[#10B981] text-[#050505] font-mono-code text-xs font-bold uppercase"
                  >
                    Continue
                  </button>
                </div>
              )}
              </motion.div>
            </div>
          )}
          <button
            onClick={() => setCutscene(null)}
            className="px-5 py-2 rounded bg-[var(--surface)] border border-[var(--border)] font-mono-code text-xs text-[var(--muted)] hover:text-white"
          >
            Return to Live Board
          </button>
        </div>
      )}

      {/* Top Projector Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border)]">
        <div className="flex items-center gap-4 min-w-0">
          {eventState.battleworld_override ? (
            <BattleworldCrest className="w-12 h-12 text-[#EAB308] shrink-0" />
          ) : eventState.current_round === 3 ? (
            <CivilWarEmblem className="w-10 h-10 text-[#E2E8F0] shrink-0" />
          ) : (
            <ShieldEmblem className="w-11 h-11 text-[#38BDF8] shrink-0" />
          )}
          <div className="min-w-0">
            <div className="font-mono-code text-xs uppercase tracking-widest text-[var(--accent)]">
              Avengers Doomsday • Main Projector Telemetry
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold uppercase text-white break-words" style={{ fontFamily: 'var(--font-head)' }}>
              {eventState.battleworld_override
                ? 'BATTLEWORLD OVERRIDE — FINAL PODIUM'
                : eventState.current_round === 0
                ? 'S.H.I.E.L.D. CYBER-COMMAND STANDBY'
                : eventState.current_round === 1
                ? 'ROUND 1: MULTIVERSAL FIRST STRIKE'
                : eventState.current_round === 2
                ? 'ROUND 2: INCURSION PROTOCOL'
                : eventState.current_round === 3
                ? 'ROUND 3: CIVIL WAR — TOP 5 CUTOFF'
                : 'ROUND 4: ENDGAME RELIC HUNT'}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="px-4 py-2.5 rounded bg-[var(--surface)] border border-[var(--border)] text-right">
            <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">SERVER CLOCK</div>
            <div className="font-mono-code text-lg font-bold text-[#38BDF8]">{istClock}</div>
          </div>
          <div className="px-5 py-2.5 rounded bg-[var(--surface)] border border-[var(--border)] text-right">
            <div className="text-[11px] uppercase tracking-wider text-[var(--muted)]">
              {eventState.round_status.toUpperCase()}
            </div>
            <div className="font-mono-code text-3xl font-bold text-white">{formatTimer(timerDisplay)}</div>
          </div>
        </div>
      </header>

      {bannerAlert && (
        <div className="p-4 rounded bg-[#1B0E11] border border-[#F59E0B] font-mono-code text-sm font-bold text-[#F59E0B] text-center">
          {bannerAlert}
        </div>
      )}

      {eventState.surge_active && (
        <div className="p-5 rounded bg-[#0F1624] border-2 border-[#F59E0B] flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-mono-code text-xs uppercase text-[#F59E0B]">2-Minute Incursion Surge • +200 PTS to Winning Faction</div>
            <div className="font-stark text-2xl font-bold text-white mt-1">DECODE BINARY BURST</div>
          </div>
          <div className="px-4 py-2.5 rounded bg-[#090D16] border border-[#1E293B] font-mono-code text-lg text-[#38BDF8]">
            01000100 01001111 01001111 01001101
          </div>
        </div>
      )}

      {/* Battleworld Podium */}
      {eventState.battleworld_override ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-end pt-8">
          {[podium[1], podium[0], podium[2]].map((slot) => {
            if (!slot) return null;
            const isFirst = slot.place === 1;
            const isSecond = slot.place === 2;
            const title = isFirst ? "GOD-EMPEROR'S CHAMPION" : isSecond ? 'PRIME BARON OF BATTLEWORLD' : 'LATVERIAN SOVEREIGN';
            const border = isFirst ? 'border-[#EAB308] md:pb-12' : isSecond ? 'border-[#10B981]' : 'border-[#CBD5E1]';
            const order = isFirst ? 'order-1 md:order-2' : isSecond ? 'order-2 md:order-1' : 'order-3';
            return (
              <div key={slot.place} className={`${order} p-6 rounded bg-[#0E1512] border-2 ${border} text-center space-y-3`}>
                <div className="font-mono-code text-xs uppercase tracking-widest text-[#EAB308]">
                  {slot.place === 1 ? '1st Place' : slot.place === 2 ? '2nd Place' : '3rd Place'}
                </div>
                <h2 className="font-doom text-2xl font-bold text-white">{title}</h2>
                <div className="pt-3 border-t border-[#26332C]">
                  <div className="text-xl font-bold text-white">{slot.team_name || 'Awaiting USB'}</div>
                  <div className="font-mono-code text-xs text-[#94A3B8] mt-1">{slot.verified_at || 'Pending'}</div>
                </div>
              </div>
            );
          })}
        </div>
      ) : eventState.current_round === 2 ? (
        /* Round 2 Faction Tug-of-War */
        <div className="space-y-5">
          <div className="p-5 rounded bg-[var(--surface)] border border-[var(--border)] space-y-3">
            <div className="flex justify-between font-mono-code text-sm font-bold">
              <span className="text-[#EF4444]">AVENGERS • {avTotal} PTS</span>
              <span className="text-[var(--muted)]">ROUND 2 BATTLE (STARTS AT 0)</span>
              <span className="text-[#10B981]">{dmTotal} PTS • DOOM</span>
            </div>
            <div className="w-full h-5 rounded bg-[#050505] border border-[var(--border)] overflow-hidden flex">
              <div style={{ width: `${avPct}%` }} className="h-full bg-[#EF4444] transition-all duration-500" />
              <div style={{ width: `${dmPct}%` }} className="h-full bg-[#10B981] transition-all duration-500" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded bg-[#1B0E11] border border-[#33181E] p-5 space-y-3">
              <div className="font-stark text-base font-bold uppercase text-[#EF4444]">
                Team Avengers ({avTeams.length} Teams)
              </div>
              <div className="divide-y divide-[#33181E] text-sm">
                {avTeams.map((t, i) => (
                  <div key={t.id} className="py-2.5 flex justify-between items-center">
                    <span className="text-white">
                      #{i + 1} {t.team_name}
                      {t.status === 'mvp_tether' && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-[#F59E0B] text-[#050505] font-mono-code text-[10px] font-bold">
                          MVP TETHER
                        </span>
                      )}
                    </span>
                    <div className="text-right font-mono-code">
                      <span className="font-semibold text-[#F59E0B]">{t.score_r2 ?? 0} PTS</span>
                      <span className="ml-2 text-[11px] text-[#94A3B8]">LB: {t.total_score}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded bg-[#121815] border border-[#1F2D26] p-5 space-y-3">
              <div className="font-doom text-base font-bold uppercase text-[#10B981]">
                Team Doom ({dmTeams.length} Teams)
              </div>
              <div className="divide-y divide-[#1F2D26] text-sm">
                {dmTeams.map((t, i) => (
                  <div key={t.id} className="py-2.5 flex justify-between items-center">
                    <span className="text-white">
                      #{i + 1} {t.team_name}
                      {t.status === 'mvp_tether' && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-[#F59E0B] text-[#050505] font-mono-code text-[10px] font-bold">
                          MVP TETHER
                        </span>
                      )}
                    </span>
                    <div className="text-right font-mono-code">
                      <span className="font-semibold text-[#10B981]">{t.score_r2 ?? 0} PTS</span>
                      <span className="ml-2 text-[11px] text-[#94A3B8]">LB: {t.total_score}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : eventState.current_round === 3 ? (
        /* Round 3: 5 Retro Pixelated Lifeboats */
        (() => {
          const r3Done = (t) => ['3.1', '3.2', '3.3'].every((id) => t.solved_tasks.includes(id));
          const boarded = survivingTeams
            .filter(r3Done)
            .sort((a, b) => (a.last_solve_at || 0) - (b.last_solve_at || 0) || a.id - b.id)
            .slice(0, 5);
          const boardedIds = new Set(boarded.map((t) => t.id));
          const contenders = survivingTeams.filter((t) => !boardedIds.has(t.id));

          return (
            <div className="space-y-6">
              <div className="flex items-center justify-between font-mono-code text-xs uppercase tracking-widest">
                <span className="text-[#F97316]">5 Lifeboat Seats Available • Complete All 3 Tasks to Board</span>
                <span className="text-[#10B981]">{boarded.length} / 5 Boats Claimed</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {[0, 1, 2, 3, 4].map((slotIdx) => {
                  const occupant = boarded[slotIdx];
                  return (
                    <motion.div
                      key={slotIdx}
                      animate={occupant ? { y: [0, -4, 0] } : {}}
                      transition={{ duration: 2.4, repeat: Infinity, delay: slotIdx * 0.2 }}
                      className={`p-4 rounded border-2 flex flex-col items-center text-center space-y-3 ${
                        occupant
                          ? 'bg-[#121815] border-[#10B981]'
                          : 'bg-[#181B21] border-[#2B303B] opacity-70'
                      }`}
                    >
                      <div className="w-full flex items-center justify-between font-mono-code text-[11px]">
                        <span className={occupant ? 'text-[#EAB308] font-bold' : 'text-[#94A3B8]'}>
                          BOAT #{slotIdx + 1}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            occupant ? 'bg-[#10B981] text-[#050505]' : 'bg-[#111317] text-[#64748B]'
                          }`}
                        >
                          {occupant ? 'BOARDED' : 'OPEN'}
                        </span>
                      </div>

                      <PixelLifeboat boarded={!!occupant} className="w-32 h-24" />

                      {occupant ? (
                        <div className="space-y-1 pt-1 border-t border-[#1F2D26] w-full">
                          <div className="font-mono-code text-base font-extrabold text-white truncate">
                            {occupant.team_name}
                          </div>
                          <div className="font-mono-code text-xs text-[#10B981]">
                            SYS-{occupant.system_number || '--'} • R3: {occupant.score_r3 ?? 0} • LB: {occupant.total_score}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1 pt-1 border-t border-[#2B303B] w-full">
                          <div className="font-mono-code text-xs text-[#64748B]">AWAITING SURVIVOR</div>
                          <div className="font-mono-code text-[10px] text-[#475569]">3/3 TASKS REQUIRED</div>
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </div>

              {contenders.length > 0 && (
                <div className="rounded bg-[#181B21] border border-[#2B303B] p-4 space-y-2">
                  <div className="font-mono-code text-xs uppercase text-[#94A3B8]">
                    Contenders Racing for Remaining Seats
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs font-mono-code">
                    {contenders.map((t) => {
                      const r3Count = ['3.1', '3.2', '3.3'].filter((id) => t.solved_tasks.includes(id)).length;
                      return (
                        <div
                          key={t.id}
                          className="px-3 py-2 rounded bg-[#111317] border border-[#2B303B] flex items-center justify-between"
                        >
                          <span className="text-white truncate">{t.team_name}</span>
                          <span className="text-[#F97316]">
                            {r3Count}/3 • R3: {t.score_r3 ?? 0} • LB: {t.total_score}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })()
      ) : (
        /* Round 1 / Standby / Round 4 Standings */
        <div className="space-y-6">
          {eventState.current_round === 4 && (
            <div className="rounded bg-[#0A1114] border-2 border-[#EAB308] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono-code text-xs uppercase tracking-widest text-[#EAB308]">
                    Central Server Hardware Verification
                  </div>
                  <h2 className="font-shield text-2xl font-bold uppercase text-white">
                    ESP32 Relic Check-In — Top 3 Podium
                  </h2>
                </div>
                <span className="font-mono-code text-xs text-[#10B981]">
                  {podium.filter((p) => p.team_id).length} / 3 Relics Plugged In
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {podium.map((slot) => (
                  <div
                    key={slot.place}
                    className={`p-4 rounded border-2 text-center space-y-1.5 ${
                      slot.team_id
                        ? slot.place === 1
                          ? 'bg-[#121815] border-[#EAB308]'
                          : 'bg-[#121815] border-[#10B981]'
                        : 'bg-[#090D16] border-[#1E293B] opacity-70'
                    }`}
                  >
                    <div className="font-mono-code text-xs uppercase tracking-widest text-[#EAB308] font-bold">
                      {slot.place === 1 ? '1ST PLACE' : slot.place === 2 ? '2ND PLACE' : '3RD PLACE'}
                    </div>
                    <div className="font-shield text-xl font-bold text-white">
                      {slot.team_name || 'Awaiting ESP32'}
                    </div>
                    <div className="font-mono-code text-xs text-[#2DD4BF]">
                      {slot.sailboat_number ? `BOAT #${slot.sailboat_number}` : slot.team_id ? 'VERIFIED' : 'EMPTY SLOT'}
                    </div>
                    <div className="font-mono-code text-[11px] text-[#94A3B8]">
                      {slot.verified_at || 'Not plugged in yet'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded bg-[var(--surface)] border border-[var(--border)] divide-y divide-[var(--border)]">
            <div className="px-5 py-3 flex justify-between text-xs uppercase tracking-wider text-[var(--muted)]">
              <span>{eventState.current_round === 4 ? 'Top-5 Finalists & Calibration Progress' : 'Rank & Team'}</span>
              <span>{eventState.current_round === 4 ? 'Calibration & Boat Status' : 'Lifeboat Score'}</span>
            </div>
            {(eventState.current_round === 4 ? survivingTeams : teams).map((t, idx) => (
              <div key={t.id} className="px-5 py-3.5 flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <span className="font-mono-code text-sm font-bold text-[var(--accent)]">
                    #{String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="font-semibold text-white">{t.team_name}</span>
                  {eventState.current_round === 4 && t.sailboat_number && (
                    <span className="px-2 py-0.5 rounded bg-[#101B20] border border-[#2DD4BF] font-mono-code text-[11px] text-[#2DD4BF]">
                      BOAT #{t.sailboat_number}
                    </span>
                  )}
                  <span className="font-mono-code text-xs text-[var(--muted)]">
                    SYS-{t.system_number || '--'} • {t.member_1}
                    {t.member_2 ? ` & ${t.member_2}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  {eventState.current_round === 4 && (
                    <span className="px-2.5 py-0.5 rounded bg-[#0A1114] border border-[#2DD4BF] font-mono-code text-xs text-[#2DD4BF]">
                      {t.tracer_unlocked ? 'TRACER UNLOCKED' : `LVL ${t.r4_level}/3`}
                    </span>
                  )}
                  <span className="font-mono-code text-base font-bold text-white">{t.total_score} PTS</span>
                </div>
              </div>
            ))}
            {teams.length === 0 && (
              <div className="p-8 text-center font-mono-code text-xs text-[var(--muted)]">
                No teams registered yet. Add teams in /fishnchips.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
