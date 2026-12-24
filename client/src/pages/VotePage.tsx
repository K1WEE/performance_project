import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  Diamond,
  Droplets,
  Heart,
  Radio,
  Square as SquareIcon,
  Triangle,
  Trophy,
  Users,
  Utensils,
  Waves,
} from 'lucide-react';
import type { VoteOption } from '@shared/types';
import { useShowSocket } from '../lib/socket';
import { normalizeAdBreakConfig } from '@shared/adBreak';
import { AdTapPad } from '../components/AdTapPad';
import { normalizeWhackMoleConfig } from '@shared/whackMole';
import { MolePhonePad } from '../components/MolePhonePad';

const CHOICE_SHAPES = [Triangle, Diamond, Circle, SquareIcon];
const CHOICE_LETTERS = ['A', 'B', 'C', 'D'];

function getOrCreateVoterId(): string {
  const key = 'mekong_voter_id_v1';
  try {
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;
    const generated = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(key, generated);
    return generated;
  } catch {
    return `v_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export const VotePage: React.FC = () => {
  const { socket, connected, state } = useShowSocket('voter');
  const voterId = useMemo(() => getOrCreateVoterId(), []);
  const [votedByRound, setVotedByRound] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string>('');

  const vote = state?.vote ?? null;
  const votedOptionId = vote ? votedByRound[vote.roundId] : undefined;

  const submitVote = (optionId: string) => {
    if (!vote || vote.status !== 'active' || votedOptionId) return;
    socket.emit(
      'voter:cast',
      { voterId, optionId },
      (res: { accepted: boolean; reason?: string }) => {
        if (res.accepted) {
          setVotedByRound((prev) => ({ ...prev, [vote.roundId]: optionId }));
          setFeedback('บันทึกโหวตเรียบร้อย!');
          if (navigator.vibrate) {
            navigator.vibrate(20);
          }
        } else if (res.reason === 'already_voted') {
          setVotedByRound((prev) => ({ ...prev, [vote.roundId]: optionId }));
          setFeedback('คุณโหวตรอบนี้ไปแล้ว');
        } else {
          setFeedback('หมดเวลาโหวตแล้ว');
        }
      }
    );
  };

  if (!state) {
    return (
      <div className="min-h-screen bg-[#f1f5f9] text-slate-900 flex flex-col items-center justify-center p-6 text-center">
        <Waves
          className="w-12 h-12 text-sky-600 animate-pulse motion-reduce:animate-none mb-4"
          aria-hidden="true"
        />
        <h1 className="font-display text-xl font-bold">กำลังเชื่อมต่อกับเวที...</h1>
        <p className="text-sm text-slate-600 mt-1">Survive The Mekong — 3 Days Challenge</p>
      </div>
    );
  }

  // Ad break: the whole phone turns into a black tap pad (the room is dark)
  if (state.currentCue.mode === 'adbreak') {
    return (
      <AdTapPad
        socket={socket}
        config={normalizeAdBreakConfig(state.currentCue.adBreakConfig)}
        runtime={state.adBreak?.cueId === state.currentCue.id ? state.adBreak : null}
      />
    );
  }

  // Whack-a-mole: play along on the phone, separate from the stage
  if (state.currentCue.mode === 'whackmole') {
    return (
      <MolePhonePad
        config={normalizeWhackMoleConfig(state.currentCue.whackMoleConfig)}
        runtime={state.whackMole?.cueId === state.currentCue.id ? state.whackMole : null}
        connected={connected}
      />
    );
  }

  const { stats, currentCue } = state;
  const voteCueOptions = vote
    ? state.script.cues.find((c) => c.id === vote.cueId)?.voteConfig?.options ??
      currentCue.voteConfig?.options ??
      []
    : [];
  const getOptionImage = (opt: VoteOption): string | undefined => {
    const cueOpt = voteCueOptions.find((o) => o.id === opt.id);
    return opt.imageSrc || opt.imageUrl || cueOpt?.imageSrc || cueOpt?.imageUrl;
  };
  const getOptionFrame = (opt: VoteOption): string | undefined =>
    opt.frameSrc || voteCueOptions.find((o) => o.id === opt.id)?.frameSrc;
  const timerPct =
    vote && vote.durationSec > 0
      ? Math.max(0, Math.min(100, (vote.remainingSec / vote.durationSec) * 100))
      : 0;

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-[#e0f2fe] via-[#f1f5f9] to-[#f8fafc] text-slate-900 flex flex-col">
      {/* Safe-area Header */}
      <header className="safe-pt px-4 pb-3 border-b border-slate-200 bg-white/90 backdrop-blur-md flex items-center justify-between">
        <div>
          <div className="font-display text-[11px] uppercase tracking-[0.2em] text-sky-700 font-bold">
            SURVIVE THE MEKONG
          </div>
          <div className="font-display text-sm font-bold text-slate-900 mt-0.5">
            {currentCue.day > 0 ? `DAY ${currentCue.day} • ${currentCue.timeLabel}` : 'PRE-SHOW LOBBY'}
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-mono font-bold bg-slate-100 border border-slate-300 px-3 py-1.5 rounded-full text-slate-800">
          <span className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-red-500'}`} />
          <span>{connected ? 'LIVE' : 'SYNC...'}</span>
        </div>
      </header>

      {/* Live Survivor Telemetry Strip */}
      <div className="grid grid-cols-3 gap-2 px-4 py-2.5 bg-white/70 border-b border-slate-200 text-xs">
        <div className="bg-white border border-slate-200 rounded-xl py-2 px-1.5 flex flex-col items-center shadow-sm">
          <Heart className="w-4 h-4 text-rose-600 mb-0.5" aria-hidden="true" />
          <span className="font-mono font-bold tabular-nums text-slate-900">{stats.hp}%</span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl py-2 px-1.5 flex flex-col items-center shadow-sm">
          <Droplets className="w-4 h-4 text-sky-600 mb-0.5" aria-hidden="true" />
          <span className="font-mono font-bold tabular-nums text-slate-900">{stats.water}%</span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl py-2 px-1.5 flex flex-col items-center shadow-sm">
          <Utensils className="w-4 h-4 text-amber-600 mb-0.5" aria-hidden="true" />
          <span className="font-mono font-bold tabular-nums text-slate-900">{stats.hunger}%</span>
        </div>
      </div>

      {/* Main Mobile Workspace */}
      <main className="flex-1 flex flex-col justify-center px-5 py-6 safe-pb max-w-lg w-full mx-auto">
        {vote && vote.status === 'active' ? (
          <div className="space-y-5">
            <div className="bg-white border border-sky-200 rounded-2xl p-3.5 space-y-2.5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-[0.18em] text-sky-700">
                  <Radio
                    className="w-3.5 h-3.5 text-sky-600 animate-pulse motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                  เลือกคำตอบของคุณ
                </span>
                <span
                  className={`flex items-center gap-1.5 font-mono font-extrabold text-xl tabular-nums ${
                    vote.remainingSec <= 5 ? 'text-red-600' : 'text-amber-600'
                  }`}
                >
                  <Clock className="w-5 h-5" aria-hidden="true" />
                  {vote.remainingSec}s
                </span>
              </div>
              <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-700 ease-linear ${
                    vote.remainingSec <= 5 ? 'bg-red-500' : 'bg-sky-500'
                  }`}
                  style={{ width: `${timerPct}%` }}
                />
              </div>
            </div>

            <h2 className="font-display text-2xl font-bold text-center leading-snug text-slate-900">
              {vote.question}
            </h2>

            {votedOptionId ? (
              (() => {
                const votedOption = vote.options.find((o) => o.id === votedOptionId);
                const votedOptionImg = votedOption ? getOptionImage(votedOption) : undefined;
                return (
                  <div
                    role="status"
                    aria-live="polite"
                    className="bg-emerald-50 border-2 border-emerald-400 rounded-3xl p-8 text-center space-y-3 shadow-md"
                  >
                    <CheckCircle2 className="w-16 h-16 text-emerald-600 mx-auto" aria-hidden="true" />
                    <div className="font-display text-2xl font-bold text-emerald-900">
                      {feedback || 'บันทึกโหวตเรียบร้อย!'}
                    </div>
                    {votedOption && (
                      <div className="inline-flex items-center gap-2.5 bg-white border border-emerald-300 rounded-2xl px-3.5 py-2 shadow-xs">
                        {votedOptionImg && (
                          <img
                            src={votedOptionImg}
                            alt={votedOption.label}
                            className="w-10 h-10 rounded-lg object-contain bg-slate-50 border border-slate-200 shrink-0"
                          />
                        )}
                        <span className="font-display text-sm font-bold text-slate-900">
                          {votedOption.label}
                        </span>
                      </div>
                    )}
                    <p className="text-sm text-emerald-800 leading-relaxed">
                      ดูผลโหวตแบบเรียลไทม์บนจอกำแพงหน้าเวทีได้เลย
                    </p>
                  </div>
                );
              })()
            ) : vote.options.some((o) => getOptionImage(o) || getOptionFrame(o)) ? (
              // Picture cards (set in the Cue Editor): 2 per row like a game choice screen
              <div className={`grid gap-3.5 ${vote.options.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {vote.options.map((opt) => {
                  const optionImage = getOptionImage(opt);
                  const optionFrame = getOptionFrame(opt);
                  const framed = Boolean(optionFrame);
                  return (
                    <button
                      key={opt.id}
                      onClick={() => submitVote(opt.id)}
                      style={
                        framed
                          ? {
                              backgroundImage: `url("${optionFrame}")`,
                              backgroundSize: '100% 100%',
                              backgroundRepeat: 'no-repeat',
                            }
                          : { backgroundColor: opt.color, boxShadow: `0 10px 24px ${opt.color}40` }
                      }
                      className={`w-full min-h-[180px] rounded-2xl text-white flex flex-col items-center justify-center gap-2 text-center transition-[filter,transform] active:brightness-110 active:scale-[0.98] ${
                        framed ? 'px-4 py-5' : 'p-3 border-2 border-white/60'
                      }`}
                    >
                      {optionImage && (
                        <img
                          src={optionImage}
                          alt={opt.label}
                          className="w-full h-24 object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.45)]"
                        />
                      )}
                      <div className="font-display text-lg font-bold leading-tight [text-shadow:0_1px_3px_rgba(0,0,0,0.7)]">
                        {opt.label}
                      </div>
                      {opt.sublabel && (
                        <div className="text-xs text-white/90 leading-snug font-medium [text-shadow:0_1px_3px_rgba(0,0,0,0.7)]">
                          {opt.sublabel}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5">
                {vote.options.map((opt, idx) => {
                  const ShapeIcon = CHOICE_SHAPES[idx % CHOICE_SHAPES.length];
                  const letter = CHOICE_LETTERS[idx % CHOICE_LETTERS.length];

                  return (
                    <button
                      key={opt.id}
                      onClick={() => submitVote(opt.id)}
                      style={{
                        backgroundColor: opt.color,
                        boxShadow: `0 10px 24px ${opt.color}40`,
                      }}
                      className="w-full min-h-[84px] text-left rounded-2xl text-white border-2 border-white/60 transition-[filter,box-shadow] active:brightness-95 active:ring-2 active:ring-slate-900/30 p-4 flex items-center gap-3.5"
                    >
                      <div className="w-12 h-12 rounded-xl bg-black/25 border border-white/35 flex flex-col items-center justify-center shrink-0">
                        <ShapeIcon className="w-5 h-5 fill-current" aria-hidden="true" />
                        <span className="font-mono text-[10px] font-extrabold leading-none mt-0.5">
                          {letter}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1 bg-black/20 rounded-xl px-3.5 py-2">
                        <div className="font-display text-xl font-bold text-white leading-tight">
                          {opt.label}
                        </div>
                        {opt.sublabel && (
                          <div className="text-xs text-white/95 mt-1 font-medium leading-snug">
                            {opt.sublabel}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : vote && vote.status === 'locked' ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 text-center shadow-md">
            <div className="font-display text-xs uppercase tracking-[0.2em] text-amber-700 font-bold">
              สรุปผลโหวตบนเวที
            </div>
            <h2 className="font-display text-xl font-bold text-slate-900">{vote.question}</h2>
            <div className="space-y-3 text-left">
              {vote.options.map((opt) => {
                const pct = vote.percentages[opt.id] ?? 0;
                const isWin = vote.winnerOptionId === opt.id;
                const optionImageUrl = getOptionImage(opt);
                return (
                  <div
                    key={opt.id}
                    className={`rounded-xl p-3.5 border ${
                      isWin
                        ? 'bg-amber-50 border-amber-400'
                        : 'bg-slate-50 border-slate-200 opacity-70'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {optionImageUrl && (
                        <div className="w-11 h-11 rounded-lg overflow-hidden bg-white border border-slate-200 p-0.5 flex items-center justify-center shrink-0">
                          <img
                            src={optionImageUrl}
                            alt={opt.label}
                            className="w-full h-full object-contain"
                          />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between font-bold text-sm mb-2 gap-2">
                          <span className="flex items-center gap-1.5 text-slate-900 min-w-0">
                            {isWin && (
                              <Trophy className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                            )}
                            <span className="truncate">{opt.label}</span>
                          </span>
                          <span className="font-mono font-bold tabular-nums text-sky-700 shrink-0">
                            {pct}%
                          </span>
                        </div>
                        <div className="h-2.5 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pct}%`, backgroundColor: opt.color }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {vote.resultMessage && (
              <p className="text-sm text-amber-900 font-semibold pt-1 leading-relaxed">
                {vote.resultMessage}
              </p>
            )}
          </div>
        ) : (
          <div className="hud-panel rounded-3xl p-8 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-sky-100 border border-sky-200 flex items-center justify-center mx-auto">
              <Waves
                className="w-8 h-8 text-sky-600 animate-pulse motion-reduce:animate-none"
                aria-hidden="true"
              />
            </div>
            <div className="font-display text-xs uppercase tracking-[0.22em] text-sky-700 font-bold">
              เชื่อมต่อกับเวทีสำเร็จ
            </div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              รอตัวเลือกถัดไปบนหน้าจอ
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              รับชมการแสดงบนเวทีได้เลยครับ เมื่อถึงช่วงตัดสินใจ
              ปุ่มโหวตจะเด้งขึ้นมาบนหน้าจอมือถือของคุณโดยอัตโนมัติ
            </p>
            <div className="pt-2 inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-slate-700 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-full tabular-nums">
              <Users className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
              ผู้ชมออนไลน์ขณะนี้ {state.clients.voters} คน
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
