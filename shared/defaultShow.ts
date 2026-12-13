import type { CalibrationConfig, ShowScript } from './types';
import { IDENTITY_CORNERS } from './homography';

export const DEFAULT_SHOW_SCRIPT: ShowScript = {
  title: 'SURVIVE THE MEKONG',
  subtitle: '3 DAYS CHALLENGE — Interactive Stage Survival',
  initialStats: {
    hp: 100,
    water: 85,
    hunger: 80,
    health: 95,
    arsenic: 10,
  },
  cues: [
    {
      id: 'cue-lobby',
      title: 'Pre-Show Lobby (QR Join)',
      day: 0,
      timeLabel: 'READY',
      mode: 'lobby',
      wallMedia: {
        type: 'builtin',
        src: '',
        builtinPreset: 'lobby',
      },
      overlayText: {
        headline: 'SURVIVE THE MEKONG',
        subtitle: 'สแกน QR Code เพื่อเข้าร่วมควบคุมชะตาชีวิต 3 วันริมแม่น้ำโขง จ.เชียงราย',
        alertLevel: 'none',
      },
      floorSettings: {
        riverContamination: 5,
        fishCount: 8,
        fishingActive: false,
        fishRewardDelta: { hunger: 15, hp: 5 },
      },
      audio: {
        sfxOnEnter: 'transition',
      },
    },
    {
      id: 'cue-intro',
      title: 'Intro: แม่น้ำโขงและปัญหาสารหนู',
      day: 1,
      timeLabel: '17:30',
      mode: 'story',
      wallMedia: {
        type: 'builtin',
        src: '',
        builtinPreset: 'day1',
      },
      overlayText: {
        headline: 'DAY 1 : เริ่มต้นเอาตัวรอด',
        subtitle: 'ริมแม่น้ำโขง จ.เชียงราย — สำรวจพื้นที่และตัดสินใจเพื่อความอยู่รอดในคืนแรก',
        alertLevel: 'none',
      },
      floorSettings: {
        riverContamination: 10,
        fishCount: 10,
        fishingActive: false,
        fishRewardDelta: { hunger: 15, hp: 5 },
      },
      audio: {
        sfxOnEnter: 'transition',
      },
    },
    {
      id: 'cue-day1-vote',
      title: 'Day 1 Vote: เลือกสิ่งของที่จำเป็น',
      day: 1,
      timeLabel: '19:45',
      mode: 'vote',
      wallMedia: {
        type: 'builtin',
        src: '',
        builtinPreset: 'day1',
      },
      overlayText: {
        headline: 'เลือกสิ่งที่จำเป็นเพื่อความอยู่รอด',
        subtitle: 'ผู้ชมโหวตผ่านมือถือได้เลย!',
        alertLevel: 'none',
      },
      floorSettings: {
        riverContamination: 15,
        fishCount: 10,
        fishingActive: false,
        fishRewardDelta: { hunger: 15, hp: 5 },
      },
      audio: {
        sfxOnEnter: 'vote_start',
      },
      statDeltaOnEnter: {
        water: -15,
        hunger: -15,
      },
      voteConfig: {
        question: 'คุณคิดว่า... ควรเลือกอะไรเป็นสิ่งแรก?',
        durationSec: 20,
        options: [
          {
            id: 'opt-water',
            label: 'น้ำเปล่า',
            sublabel: 'ลดความกระหายทันที (+25 Water)',
            color: '#0ea5e9',
            statDelta: { water: 25, health: 5 },
            resultMessage: 'คุณเลือกเก็บน้ำเปล่า ช่วยประทังความกระหายในคืนแรกได้!',
          },
          {
            id: 'opt-spear',
            label: 'ฉมวกจับปลา',
            sublabel: 'ใช้จับปลาในแม่น้ำโขง ลดความหิว',
            color: '#f97316',
            statDelta: { hunger: 10, water: -5 },
            resultMessage: 'คุณเลือกฉมวกปลา! เตรียมพร้อมลงจับปลาในแม่น้ำโขง',
          },
        ],
      },
    },
    {
      id: 'cue-day1-fishing',
      title: 'Day 1 Mini-Game: จับปลาในแม่น้ำโขง',
      day: 1,
      timeLabel: '20:15',
      mode: 'fishing',
      wallMedia: {
        type: 'builtin',
        src: '',
        builtinPreset: 'day1',
      },
      overlayText: {
        headline: 'จับปลาเพื่อลดความหิว!',
        subtitle: 'ขยับตัวหรือใช้อุปกรณ์เล็งปลาที่กำลังว่ายอยู่ในแม่น้ำบนพื้นเวที',
        alertLevel: 'none',
      },
      floorSettings: {
        riverContamination: 20,
        fishCount: 12,
        fishingActive: true,
        fishRewardDelta: { hunger: 18, hp: 5, arsenic: 8 },
      },
      audio: {
        sfxOnEnter: 'splash',
      },
    },
    {
      id: 'cue-day2-warning',
      title: 'Day 2: สัญญาณอันตราย — สารหนูเริ่มปนเปื้อน',
      day: 2,
      timeLabel: '18:20',
      mode: 'story',
      wallMedia: {
        type: 'builtin',
        src: '',
        builtinPreset: 'day2',
      },
      overlayText: {
        headline: 'คุณภาพน้ำแย่ลง — เสี่ยงสารหนู!',
        subtitle: 'สารหนูปนเปื้อนในน้ำอาจทำให้เกิดโรคผิวหนังและมะเร็งระยะยาว',
        alertLevel: 'warning',
      },
      floorSettings: {
        riverContamination: 58,
        fishCount: 8,
        fishingActive: false,
        fishRewardDelta: { hunger: 12, health: -10, arsenic: 15 },
      },
      audio: {
        sfxOnEnter: 'warning',
      },
      statDeltaOnEnter: {
        water: -20,
        hunger: -15,
        health: -22,
        arsenic: 35,
      },
    },
    {
      id: 'cue-day2-vote',
      title: 'Day 2 Vote: แลกฉมวกเป็นข้อมูล หรือรับความเสี่ยง',
      day: 2,
      timeLabel: '18:45',
      mode: 'vote',
      wallMedia: {
        type: 'builtin',
        src: '',
        builtinPreset: 'day2',
      },
      overlayText: {
        headline: 'ทางแยกวันที่ 2',
        subtitle: 'เลือกเส้นทางเพื่อเอาตัวรอดท่ามกลางแม่น้ำที่เริ่มเป็นพิษ',
        alertLevel: 'warning',
      },
      floorSettings: {
        riverContamination: 65,
        fishCount: 7,
        fishingActive: false,
        fishRewardDelta: { hunger: 10, health: -10, arsenic: 15 },
      },
      audio: {
        sfxOnEnter: 'vote_start',
      },
      voteConfig: {
        question: 'เมื่อรู้ว่าน้ำมีสารหนูปนเปื้อน คุณจะเลือกทางไหน?',
        durationSec: 20,
        options: [
          {
            id: 'opt-trade-info',
            label: 'แลกฉมวกเป็นข้อมูลสำคัญ',
            sublabel: 'รู้วิธีหลีกเลี่ยงพิษเบื้องต้น (+10 Health, -10 Hunger)',
            color: '#10b981',
            statDelta: { health: 10, hunger: -10, arsenic: -10 },
            resultMessage: 'คุณได้ข้อมูลสำคัญเรื่องสารหนู แต่ความหิวยังคงไล่ตามมา...',
          },
          {
            id: 'opt-keep-risk',
            label: 'รับความเสี่ยงต่อไป',
            sublabel: 'เก็บอุปกรณ์ไว้หาอาหารจากแม่น้ำต่อ (+15 Hunger, -20 Health)',
            color: '#ef4444',
            statDelta: { hunger: 15, health: -20, hp: -10, arsenic: 20 },
            resultMessage: 'คุณยังมีอาหารประทังชีวิต แต่สารหนูสะสมในร่างกายเพิ่มขึ้นอย่างรวดเร็ว!',
          },
        ],
      },
    },
    {
      id: 'cue-day3-critical',
      title: 'Day 3: ทางรอดที่เหลืออยู่ (วิกฤต)',
      day: 3,
      timeLabel: '12:00',
      mode: 'vote',
      wallMedia: {
        type: 'builtin',
        src: '',
        builtinPreset: 'day3',
      },
      overlayText: {
        headline: 'DAY 3 : หิวจัด • อ่อนแรง • เสี่ยงเสียชีวิต',
        subtitle: 'แม้จะรอดหรือไม่รอด... สุดท้ายอาจต้องตายหากไม่ตระหนักถึงอันตราย',
        alertLevel: 'danger',
      },
      floorSettings: {
        riverContamination: 92,
        fishCount: 4,
        fishingActive: false,
        fishRewardDelta: { hunger: 5, health: -25, arsenic: 25 },
      },
      audio: {
        sfxOnEnter: 'heartbeat',
      },
      statDeltaOnEnter: {
        hp: -35,
        water: -30,
        hunger: -30,
        health: -35,
        arsenic: 30,
      },
      voteConfig: {
        question: 'วันสุดท้ายแล้ว — คุณจะตัดสินใจอย่างไรเพื่อเอาชีวิตรอด?',
        durationSec: 18,
        options: [
          {
            id: 'opt-drink-river',
            label: 'ฝืนดื่มน้ำจากแม่น้ำโขง',
            sublabel: 'ดับกระหายชั่วคราว แต่รับสารหนูเต็มๆ',
            color: '#dc2626',
            statDelta: { water: 20, health: -40, hp: -35, arsenic: 25 },
            resultMessage: 'พิษสารหนูเข้าสู่กระแสเลือดอย่างรุนแรง ร่างกายทรุดลงทันที...',
          },
          {
            id: 'opt-endure',
            label: 'อดทนรอความช่วยเหลือ',
            sublabel: 'หลีกเลี่ยงน้ำปนเปื้อน แต่ร่างกายหมดแรง',
            color: '#6366f1',
            statDelta: { water: -25, hunger: -20, hp: -25 },
            resultMessage: 'คุณพยายามหลีกเลี่ยงพิษ แต่สารหนูที่สะสมมาตลอด 3 วันยังคงอยู่...',
          },
        ],
      },
    },
    {
      id: 'cue-ending',
      title: 'Finale: บทสรุป — ดูแลแม่น้ำ คือดูแลชีวิตเรา',
      day: 3,
      timeLabel: 'THE END',
      mode: 'ending',
      wallMedia: {
        type: 'builtin',
        src: '',
        builtinPreset: 'ending',
      },
      overlayText: {
        headline: 'ไม่ว่าคุณจะชนะหรือไม่... สารหนูก็ยังอยู่ในแม่น้ำ และอาจพรากชีวิตคุณได้ทุกเมื่อ',
        subtitle: 'ร่วมกันตระหนักรู้ เพื่อปกป้องชีวิต และแม่น้ำโขงของเรา — ดูแลแม่น้ำ คือดูแลชีวิตเรา',
        alertLevel: 'none',
      },
      floorSettings: {
        riverContamination: 100,
        fishCount: 3,
        fishingActive: false,
        fishRewardDelta: {},
      },
      audio: {
        sfxOnEnter: 'ending',
      },
      statDeltaOnEnter: {
        hp: -100,
        health: -100,
        arsenic: 100,
      },
    },
  ],
};

export const DEFAULT_CALIBRATION: CalibrationConfig = {
  wallWarp: {
    corners: [...IDENTITY_CORNERS] as [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
    ],
    showGrid: false,
  },
  floorWarp: {
    corners: [...IDENTITY_CORNERS] as [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
    ],
    showGrid: false,
  },
  floorRiverLayout: {
    leftPercent: 8,
    widthPercent: 48,
    flowSpeed: 1.0,
    fishHitRadius: 0.085,
  },
  cameraCalibration: {
    mode: 'mediapipe',
    poseTarget: 'hands',
    targetHex: '#ff2e63',
    tolerance: 55,
    sensitivity: 32,
    minBlobArea: 28,
    mirrorX: true,
    corners: [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.9 },
    ],
  },
};
