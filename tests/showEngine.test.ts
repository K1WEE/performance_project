import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { ShowEngine, clampStat } from '../server/showEngine';
import { DEFAULT_SHOW_SCRIPT } from '../shared/defaultShow';

describe('ShowEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('clamps stats cleanly between 0 and 100', () => {
    expect(clampStat(150)).toBe(100);
    expect(clampStat(-25)).toBe(0);
    expect(clampStat(42.6)).toBe(43);
    expect(clampStat(Number.NaN)).toBe(0);
  });

  it('navigates cues and applies statDeltaOnEnter', () => {
    const engine = new ShowEngine({ script: DEFAULT_SHOW_SCRIPT });
    const startWater = engine.getState().stats.water;

    // Cue 2 is Day 1 Vote which applies { water: -15, hunger: -15 }
    engine.goToCueById('cue-day1-vote');
    const state = engine.getState();

    expect(state.currentCue.id).toBe('cue-day1-vote');
    expect(state.stats.water).toBe(startWater - 15);
    expect(state.vote?.status).toBe('idle');
    engine.destroy();
  });

  it('enforces Kahoot 1-device-1-vote rule and computes accurate percentages', () => {
    const engine = new ShowEngine({ script: DEFAULT_SHOW_SCRIPT });
    engine.goToCueById('cue-day1-vote');
    engine.startVote();

    // 3 votes: 2 for water, 1 for spear
    expect(engine.castVote('phone-1', 'opt-water').accepted).toBe(true);
    // Duplicate vote from phone-1 must be rejected!
    expect(engine.castVote('phone-1', 'opt-spear')).toEqual({
      accepted: false,
      reason: 'already_voted',
    });
    expect(engine.castVote('phone-2', 'opt-water').accepted).toBe(true);
    expect(engine.castVote('phone-3', 'opt-spear').accepted).toBe(true);

    const state = engine.getState();
    expect(state.vote?.totalVotes).toBe(3);
    expect(state.vote?.percentages['opt-water']).toBe(67);
    expect(state.vote?.percentages['opt-spear']).toBe(33);

    // Lock vote and verify winning stat delta (+25 water)
    const waterBeforeLock = state.stats.water;
    const locked = engine.lockVote();
    expect(locked?.status).toBe('locked');
    expect(locked?.winnerOptionId).toBe('opt-water');
    expect(engine.getState().stats.water).toBe(clampStat(waterBeforeLock + 25));

    // Votes after lock must be rejected
    expect(engine.castVote('phone-4', 'opt-spear').accepted).toBe(false);
    engine.destroy();
  });

  it('auto-locks vote when countdown reaches 0 and supports Operator override', () => {
    const engine = new ShowEngine({ script: DEFAULT_SHOW_SCRIPT });
    engine.goToCueById('cue-day1-vote');
    engine.startVote();

    engine.castVote('p1', 'opt-water');
    // Operator overrides winner to opt-spear despite opt-water leading
    const locked = engine.lockVote('opt-spear');
    expect(locked?.winnerOptionId).toBe('opt-spear');

    // Test countdown expiry auto-lock
    engine.startVote();
    vi.advanceTimersByTime(21_000);
    expect(engine.getState().vote?.status).toBe('locked');
    engine.destroy();
  });

  it('updates fish counts and rewards stats when fish is caught', () => {
    const engine = new ShowEngine({ script: DEFAULT_SHOW_SCRIPT });
    engine.goToCueById('cue-day1-fishing');
    engine.setStats({ hunger: 40, arsenic: 10 });

    engine.handleFishCaught();
    const state = engine.getState();
    expect(state.fishCaughtCount).toBe(1);
    expect(state.fishCaughtTotal).toBe(1);
    expect(state.stats.hunger).toBe(58); // +18 hunger from Day 1 fishing cue
    expect(state.stats.arsenic).toBe(18); // +8 arsenic exposure
    engine.destroy();
  });

  it('preserves and syncs vote option imageUrl through script updates and active votes', () => {
    const script = structuredClone(DEFAULT_SHOW_SCRIPT);
    const voteCue = script.cues.find((c) => c.id === 'cue-day1-vote')!;
    voteCue.voteConfig!.options[0].imageUrl = '/media/water-bottle.png';

    const engine = new ShowEngine({ script });
    engine.goToCueById('cue-day1-vote');
    expect(engine.getState().vote?.options[0].imageUrl).toBe('/media/water-bottle.png');

    engine.startVote();
    expect(engine.castVote('phone-1', 'opt-water').accepted).toBe(true);
    expect(engine.getState().vote?.options[0].imageUrl).toBe('/media/water-bottle.png');

    // Update second option image while vote is active; tallies must remain intact
    const updatedScript = structuredClone(script);
    const updatedVoteCue = updatedScript.cues.find((c) => c.id === 'cue-day1-vote')!;
    updatedVoteCue.voteConfig!.options[1].imageUrl = '/media/spear.png';
    engine.setScript(updatedScript);

    const syncedState = engine.getState();
    expect(syncedState.vote?.totalVotes).toBe(1);
    expect(syncedState.vote?.counts['opt-water']).toBe(1);
    expect(syncedState.vote?.options[1].imageUrl).toBe('/media/spear.png');
    engine.destroy();
  });

  it('keeps the currently active cue selected when cues are reordered', () => {
    const engine = new ShowEngine({ script: DEFAULT_SHOW_SCRIPT });
    engine.goToCueById('cue-day2-vote');
    const originalId = engine.getState().currentCue.id;

    const reordered = structuredClone(DEFAULT_SHOW_SCRIPT);
    const activeIdx = reordered.cues.findIndex((c) => c.id === originalId);
    const [moved] = reordered.cues.splice(activeIdx, 1);
    reordered.cues.splice(1, 0, moved);

    engine.setScript(reordered);
    const nextState = engine.getState();
    expect(nextState.currentCueIndex).toBe(1);
    expect(nextState.currentCue.id).toBe(originalId);
    engine.destroy();
  });

  it('keeps the live cue on stage when cues are reordered', () => {
    const engine = new ShowEngine({ script: DEFAULT_SHOW_SCRIPT });
    engine.goToCueById('cue-day1-vote');
    const { script } = engine.getState();
    const reordered = [...script.cues].reverse();

    engine.setScript({ ...script, cues: reordered });
    const state = engine.getState();

    expect(state.currentCue.id).toBe('cue-day1-vote');
    expect(state.currentCueIndex).toBe(reordered.findIndex((c) => c.id === 'cue-day1-vote'));
    engine.destroy();
  });

  it('toggles follow objects live and resets them when the cue changes', () => {
    const followCue = {
      ...DEFAULT_SHOW_SCRIPT.cues[1],
      id: 'cue-follow-test',
      mode: 'follow' as const,
      followConfig: {
        display: 'wall' as const,
        followStyle: 'attach' as const,
        objects: [
          { id: 'obj-a', label: 'A', src: '', homeX: 0.3, homeY: 0.3, widthPercent: 10, offsetY: -0.02, visibleOnEnter: true },
          { id: 'obj-b', label: 'B', src: '', homeX: 0.7, homeY: 0.3, widthPercent: 10, offsetY: -0.02, visibleOnEnter: false },
        ],
      },
    };
    const engine = new ShowEngine({
      script: { ...DEFAULT_SHOW_SCRIPT, cues: [...DEFAULT_SHOW_SCRIPT.cues, followCue] },
    });
    engine.goToCueById('cue-follow-test');

    engine.setFollowVisible(false, 'obj-a');
    expect(engine.getState().followVisibility).toEqual({ 'obj-a': false });

    engine.setFollowVisible(true);
    expect(engine.getState().followVisibility).toEqual({ 'obj-a': true, 'obj-b': true });

    engine.prevCue();
    engine.nextCue();
    expect(engine.getState().followVisibility).toEqual({});
    engine.destroy();
  });

  it('lets the Operator add votes by hand on top of audience votes', () => {
    const engine = new ShowEngine({ script: DEFAULT_SHOW_SCRIPT });
    engine.goToCueById('cue-day1-vote');

    // Votes added while idle carry into the round when START is pressed
    expect(engine.addManualVote('opt-spear').accepted).toBe(true);
    expect(engine.getState().vote?.counts['opt-spear']).toBe(1);
    engine.startVote();
    expect(engine.getState().vote?.counts['opt-spear']).toBe(1);

    engine.castVote('phone-1', 'opt-water');
    engine.addManualVote('opt-spear');
    let vote = engine.getState().vote;
    expect(vote?.totalVotes).toBe(3);
    expect(vote?.counts).toEqual({ 'opt-water': 1, 'opt-spear': 2 });
    expect(vote?.percentages['opt-spear']).toBe(67);

    // Removing never touches audience votes
    expect(engine.addManualVote('opt-water', -1)).toEqual({ accepted: false, reason: 'nothing_to_remove' });
    expect(engine.addManualVote('nope').accepted).toBe(false);

    expect(engine.lockVote()?.winnerOptionId).toBe('opt-spear');
    expect(engine.addManualVote('opt-water').accepted).toBe(false);

    // A fresh round starts from zero
    engine.startVote();
    vote = engine.getState().vote;
    expect(vote?.totalVotes).toBe(0);
    engine.destroy();
  });

  it('tracks transition config and emits synchronized transition events on cue switch', () => {
    const engine = new ShowEngine({ script: DEFAULT_SHOW_SCRIPT });
    expect(engine.getState().transition).toEqual({ type: 'fade', durationMs: 300 });

    engine.setTransitionConfig({ type: 'fade_to_black', durationMs: 450 });
    expect(engine.getState().transition).toEqual({ type: 'fade_to_black', durationMs: 450 });

    engine.nextCue();
    expect(engine.getState().lastTransition?.type).toBe('fade_to_black');
    expect(engine.getState().lastTransition?.durationMs).toBe(450);

    // Override transition for a single cue switch without changing default
    engine.nextCue({ type: 'cut', durationMs: 0 });
    expect(engine.getState().lastTransition?.type).toBe('cut');
    expect(engine.getState().lastTransition?.durationMs).toBe(0);
    expect(engine.getState().transition.type).toBe('fade_to_black');
    engine.destroy();
  });
});
