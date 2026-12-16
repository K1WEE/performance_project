import React from 'react';
import { Eye, RotateCcw } from 'lucide-react';
import type { FishClickResult, FloorCatchTextStyle, FloorRiverLayout } from '@shared/types';
import {
  DEFAULT_FLOOR_TEXT,
  FLOOR_TEXT_FONT_MAX,
  FLOOR_TEXT_FONT_MIN,
  resolveFloorText,
} from '@shared/fishing';
import { useDraftValue } from '../lib/useDraftValue';

const COMMIT_DELAY_MS = 250;

interface RowProps {
  kind: FishClickResult;
  label: string;
  value: FloorCatchTextStyle;
  onCommit: (next: FloorCatchTextStyle) => void;
  onPreview: (kind: FishClickResult) => void;
}

/**
 * One editable text style. Edits stay local and are sent after a short pause, so typing is
 * never overwritten by the server echoing an older value back.
 */
const FloorTextRow: React.FC<RowProps> = ({ kind, label, value, onCommit, onPreview }) => {
  const { draft, update: setDraft, flush } = useDraftValue(value, onCommit, COMMIT_DELAY_MS);
  const update = (patch: Partial<FloorCatchTextStyle>) => setDraft({ ...draft, ...patch });

  const sizeId = `floor-text-size-${kind}`;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1">
        <span
          className={`w-9 shrink-0 text-[9.5px] font-mono font-bold ${
            kind === 'catch' ? 'text-emerald-300' : 'text-rose-300'
          }`}
        >
          {label}
        </span>
        <input
          type="text"
          aria-label={`ข้อความตอน ${label}`}
          value={draft.text}
          placeholder="(ไม่แสดงข้อความ)"
          maxLength={40}
          onChange={(e) => update({ text: e.target.value })}
          onBlur={flush}
          onKeyDown={(e) => {
            if (e.key === 'Enter') flush();
          }}
          className="obs-input min-w-0 flex-1 rounded px-1.5 py-0.5 text-[10.5px]"
        />
        <input
          type="color"
          aria-label={`สีข้อความตอน ${label}`}
          value={draft.color}
          onChange={(e) => update({ color: e.target.value })}
          className="w-6 h-6 shrink-0 rounded bg-transparent cursor-pointer"
        />
        <button
          type="button"
          onClick={() => {
            flush();
            onPreview(kind);
          }}
          title="ดูตัวอย่างในจอเล็กนี้ (ไม่นับปลา ไม่ขึ้นจอพื้น)"
          aria-label={`ดูตัวอย่างข้อความตอน ${label}`}
          className="obs-btn shrink-0 p-1 rounded"
        >
          <Eye className="w-3 h-3" aria-hidden="true" />
        </button>
      </div>
      <div className="flex items-center gap-1.5 pl-10 text-[9.5px]">
        <label htmlFor={sizeId} className="text-[#98a0b3] shrink-0">
          ขนาด
        </label>
        <input
          id={sizeId}
          type="range"
          min={FLOOR_TEXT_FONT_MIN}
          max={FLOOR_TEXT_FONT_MAX}
          step={2}
          value={draft.fontSize}
          onChange={(e) => update({ fontSize: Number(e.target.value) })}
          onPointerUp={flush}
          className="flex-1 accent-[#4e7cf5]"
        />
        <span className="w-9 text-right font-mono text-sky-300 tabular-nums">{draft.fontSize}px</span>
      </div>
    </div>
  );
};

type FloorTextPatch = Partial<Pick<FloorRiverLayout, 'catchText' | 'missText'>>;

interface FloorTextStyleEditorProps {
  layout: FloorRiverLayout;
  /** One call per change, so both fields can be reset together */
  onChange: (patch: FloorTextPatch) => void;
  onPreview: (kind: FishClickResult) => void;
}

export const FloorTextStyleEditor: React.FC<FloorTextStyleEditorProps> = ({ layout, onChange, onPreview }) => {
  const isDefault = !layout.catchText && !layout.missText;
  return (
    <div className="bg-[#212530] border border-[#313646] rounded p-2 space-y-2">
      <div className="flex items-center justify-between text-[10px] font-mono font-bold text-[#b8c0d4] uppercase">
        <span>ข้อความลอยบนพื้น (Text)</span>
        {!isDefault && (
          <button
            type="button"
            onClick={() => onChange({ catchText: undefined, missText: undefined })}
            className="inline-flex items-center gap-1 normal-case font-sans font-semibold text-[9.5px] text-[#98a0b3] hover:text-white"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" /> คืนค่าเดิม
          </button>
        )}
      </div>
      <FloorTextRow
        kind="catch"
        label="+1"
        value={resolveFloorText(layout, 'catch')}
        onCommit={(next) => onChange({ catchText: next })}
        onPreview={onPreview}
      />
      <FloorTextRow
        kind="miss"
        label="MISS"
        value={resolveFloorText(layout, 'miss')}
        onCommit={(next) => onChange({ missText: next })}
        onPreview={onPreview}
      />
      <p className="text-[9px] text-[#7c8497] leading-snug">
        ค่าเดิม: “{DEFAULT_FLOOR_TEXT.catch.text}” / “{DEFAULT_FLOOR_TEXT.miss.text}” • ขนาดเป็น px บนจอพื้นจริง
        (จอเล็กนี้ย่อให้ตามสัดส่วน)
      </p>
    </div>
  );
};
