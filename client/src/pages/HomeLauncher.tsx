import React from 'react';
import { ArrowUpRight, Monitor, Projector, Sliders, Smartphone, WandSparkles, Waves } from 'lucide-react';

const CARDS = [
  {
    href: '/operator',
    title: 'Operator Control Desk (OBS Studio UI)',
    badge: 'Monitor 1 • หลังเวที',
    desc: 'คุมคิวโชว์แบบ Preview / Program, เอฟเฟกต์ Transition, คุมโหวต Kahoot, กล้อง Tracking 4 โหมด และปรับมุม 4 จุด',
    icon: <Sliders className="w-6 h-6 text-[#5f8bff]" aria-hidden="true" />,
    accent: 'border-[#3c6df0]/45 hover:border-[#4e7cf5]',
    badgeClass: 'bg-[#2f5cd4]/25 text-[#8cb0ff] border-[#3c6df0]/50',
  },
  {
    href: '/wall',
    title: 'Wall Projector Output',
    badge: 'Monitor 2 • กำแพง',
    desc: 'จอกำแพง Fullscreen: ภาพ/วิดีโอพื้นหลัง + Tactical HUD (HP/Water/Hunger/Arsenic) + กราฟโหวต %',
    icon: <Monitor className="w-6 h-6 text-amber-400" aria-hidden="true" />,
    accent: 'border-[#333848] hover:border-amber-500/70',
    badgeClass: 'bg-amber-950/70 text-amber-300 border-amber-700/60',
  },
  {
    href: '/floor',
    title: 'Floor Projector Output',
    badge: 'Monitor 3 • พื้นเวที',
    desc: 'จอพื้น Fullscreen: แม่น้ำโขง Real-Time 60fps ปลาว่าย คลื่นน้ำโต้ตอบ มินิเกมจับปลา และสีสารหนู Day 1→3',
    icon: <Projector className="w-6 h-6 text-emerald-400" aria-hidden="true" />,
    accent: 'border-[#333848] hover:border-emerald-500/70',
    badgeClass: 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60',
  },
  {
    href: '/vote',
    title: 'Audience Voting Client',
    badge: 'Smartphones • ผู้ชม',
    desc: 'หน้าโหวตมือถือสไตล์ Kahoot สำหรับทดสอบหรือให้ผู้ชมสแกน QR Code เข้าร่วมตัดสินใจสดบนเวที',
    icon: <Smartphone className="w-6 h-6 text-violet-400" aria-hidden="true" />,
    accent: 'border-[#333848] hover:border-violet-500/70',
    badgeClass: 'bg-violet-950/70 text-violet-300 border-violet-700/60',
  },
  {
    href: '/scene-builder',
    title: 'Scene Builder + Ghost Arcade Link',
    badge: 'Authoring • Wall overlays',
    desc: 'สร้าง container สำหรับแต่ละ Cue แล้วลากกองไฟ ข้อความ รูปหรือวิดีโอไปวางบนฉาก พร้อมตั้ง OSC trigger ไป Ghost Arcade ได้ตามต้องการ',
    icon: <WandSparkles className="w-6 h-6 text-orange-300" aria-hidden="true" />,
    accent: 'border-[#333848] hover:border-orange-400/70',
    badgeClass: 'bg-orange-950/70 text-orange-200 border-orange-700/60',
  },
];

export const HomeLauncher: React.FC = () => {
  return (
    <div className="obs-theme min-h-screen bg-[#15171d] text-[#e6e9f0] flex flex-col items-center justify-center p-6 md:p-10 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 20%, rgba(60,109,240,0.22), transparent 45%), radial-gradient(circle at 80% 80%, rgba(16,185,129,0.14), transparent 45%)',
        }}
      />
      <div className="relative z-10 max-w-4xl w-full space-y-8">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#242731] border border-[#383d4c] text-[#8cb0ff] text-xs font-display font-bold tracking-[0.2em] uppercase shadow-sm">
            <Waves className="w-4 h-4 text-[#4e7cf5]" aria-hidden="true" />
            MEKONG STUDIO • DUAL-PROJECTOR STAGE CONTROLLER
          </div>
          <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight text-white">
            SURVIVE THE MEKONG
          </h1>
          <p className="text-[#98a0b3] max-w-2xl mx-auto text-sm md:text-base leading-relaxed">
            จัดวางหน้าต่างแบบ Extended Display 3 จอ: เปิด Operator Desk บนจอหลัก, ลาก Wall ไปจอโปรเจคเตอร์กำแพง
            และลาก Floor ไปจอโปรเจคเตอร์พื้น จากนั้นดับเบิลคลิกเพื่อขยาย Fullscreen
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {CARDS.map((card) => (
            <a
              key={card.href}
              href={card.href}
              target={card.href === '/operator' || card.href === '/scene-builder' ? '_self' : '_blank'}
              rel="noreferrer"
              className={`group bg-[#22252f] border ${card.accent} rounded-xl p-5 transition-all hover:bg-[#282c38] hover:shadow-xl flex flex-col justify-between`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="p-2.5 rounded-lg bg-[#181a21] border border-[#323746]">
                    {card.icon}
                  </div>
                  <span
                    className={`text-[10.5px] font-mono font-bold px-2.5 py-0.5 rounded border ${card.badgeClass}`}
                  >
                    {card.badge}
                  </span>
                </div>
                <h2 className="font-display text-lg font-bold mt-4 text-white group-hover:text-[#7da2ff] transition-colors flex items-center justify-between gap-2">
                  <span>{card.title}</span>
                  <ArrowUpRight
                    className="w-5 h-5 text-[#666f85] group-hover:text-[#7da2ff] transition-colors shrink-0"
                    aria-hidden="true"
                  />
                </h2>
                <p className="text-xs text-[#98a0b3] mt-2 leading-relaxed">{card.desc}</p>
              </div>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
};
