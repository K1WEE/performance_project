import React from 'react';
import { ArrowUpRight, Monitor, Projector, Sliders, Smartphone, Waves } from 'lucide-react';

const CARDS = [
  {
    href: '/operator',
    title: 'Operator Control Desk',
    badge: 'Monitor 1 • หลังเวที',
    desc: 'คุมคิวโชว์ 3 วัน, แก้สคริปต์และอัปโหลดสื่อ, คุมโหวต Kahoot, กล้อง Tracking 4 โหมด และปรับมุม 4 จุด',
    icon: <Sliders className="w-6 h-6 text-sky-600" aria-hidden="true" />,
    accent: 'border-sky-200 hover:border-sky-500',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
  },
  {
    href: '/wall',
    title: 'Wall Projector Output',
    badge: 'Monitor 2 • กำแพง',
    desc: 'จอกำแพง Fullscreen: ภาพ/วิดีโอพื้นหลัง + Tactical HUD (HP/Water/Hunger/Health/Arsenic) + กราฟโหวต %',
    icon: <Monitor className="w-6 h-6 text-amber-600" aria-hidden="true" />,
    accent: 'border-amber-200 hover:border-amber-500',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-200',
  },
  {
    href: '/floor',
    title: 'Floor Projector Output',
    badge: 'Monitor 3 • พื้นเวที',
    desc: 'จอพื้น Fullscreen: แม่น้ำโขง Real-Time 60fps ปลาว่าย คลื่นน้ำโต้ตอบ มินิเกมจับปลา และสีสารหนู Day 1→3',
    icon: <Projector className="w-6 h-6 text-emerald-600" aria-hidden="true" />,
    accent: 'border-emerald-200 hover:border-emerald-500',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  },
  {
    href: '/vote',
    title: 'Audience Voting Client',
    badge: 'Smartphones • ผู้ชม',
    desc: 'หน้าโหวตมือถือสไตล์ Kahoot สำหรับทดสอบหรือให้ผู้ชมสแกน QR Code เข้าร่วมตัดสินใจสดบนเวที',
    icon: <Smartphone className="w-6 h-6 text-violet-600" aria-hidden="true" />,
    accent: 'border-violet-200 hover:border-violet-500',
    badgeClass: 'bg-violet-100 text-violet-900 border-violet-200',
  },
];

export const HomeLauncher: React.FC = () => {
  return (
    <div className="min-h-screen bg-gradient-to-b from-[#e0f2fe] via-[#f1f5f9] to-[#f8fafc] text-slate-900 flex flex-col items-center justify-center p-6 md:p-10 relative overflow-hidden">
      <div className="relative z-10 max-w-4xl w-full space-y-8">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white border border-sky-200 text-sky-800 text-xs font-display font-bold tracking-[0.2em] uppercase shadow-sm">
            <Waves className="w-4 h-4 text-sky-600" aria-hidden="true" />
            DUAL-PROJECTOR INTERACTIVE STAGE CONTROLLER
          </div>
          <h1 className="font-display text-4xl md:text-6xl font-bold tracking-tight text-slate-900">
            SURVIVE THE MEKONG
          </h1>
          <p className="text-slate-700 max-w-2xl mx-auto text-sm md:text-base leading-relaxed">
            จัดวางหน้าต่างแบบ Extended Display 3 จอ: เปิด Operator Desk บนจอหลัก, ลาก Wall ไปจอโปรเจคเตอร์กำแพง
            และลาก Floor ไปจอโปรเจคเตอร์พื้น จากนั้นดับเบิลคลิกเพื่อขยาย Fullscreen
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {CARDS.map((card) => (
            <a
              key={card.href}
              href={card.href}
              target={card.href === '/operator' ? '_self' : '_blank'}
              rel="noreferrer"
              className={`group bg-white border-2 ${card.accent} rounded-2xl p-6 transition-all hover:shadow-lg shadow-sm flex flex-col justify-between`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    {card.icon}
                  </div>
                  <span
                    className={`text-[11px] font-mono font-bold px-2.5 py-1 rounded-full border ${card.badgeClass}`}
                  >
                    {card.badge}
                  </span>
                </div>
                <h2 className="font-display text-xl font-bold mt-4 text-slate-900 group-hover:text-sky-700 transition-colors flex items-center justify-between">
                  <span>{card.title}</span>
                  <ArrowUpRight
                    className="w-5 h-5 text-slate-400 group-hover:text-sky-600 transition-colors"
                    aria-hidden="true"
                  />
                </h2>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">{card.desc}</p>
              </div>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
};
