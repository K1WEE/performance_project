import React, { useState } from 'react';
import { FolderPlus, Pencil, Plus, Replace, Save, Trash2 } from 'lucide-react';
import type { SceneFolder } from '@shared/types';
import { SceneLayersOverlay } from './SceneLayersOverlay';
import { SurfaceGuides } from './MappingEditor';

interface SceneGroupShelfProps {
  folders: SceneFolder[];
  /** How many surfaces are ticked; 0 = the whole scene is stored */
  checkedCount: number;
  canSave: boolean;
  /** Stored groups that have a copy in the current scene, so they can be updated from it */
  usedFolderIds: Set<string>;
  onSave: (name: string) => void;
  onInsert: (folder: SceneFolder) => void;
  onReplaceScene: (folder: SceneFolder) => void;
  onUpdate: (folder: SceneFolder) => void;
  onRename: (folder: SceneFolder, name: string) => void;
  onDelete: (folder: SceneFolder) => void;
}

/** Named slots of files + warps that can be put into any scene. */
export const SceneGroupShelf: React.FC<SceneGroupShelfProps> = ({
  folders,
  checkedCount,
  canSave,
  usedFolderIds,
  onSave,
  onInsert,
  onReplaceScene,
  onUpdate,
  onRename,
  onDelete,
}) => {
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const finishRename = (folder: SceneFolder) => {
    const next = renaming?.name.trim();
    setRenaming(null);
    if (next && next !== folder.name) onRename(folder, next);
  };

  return (
    <section className="space-y-2 border-t border-[#363b49] pt-3">
      <div className="text-[10px] uppercase font-mono tracking-[.18em] text-[#98a0b3]">Groups</div>
      <form
        className="space-y-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || !canSave) return;
          onSave(name.trim());
          setName('');
        }}
      >
        <div className="flex gap-1">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="ตั้งชื่อ Group" aria-label="ชื่อ Group ใหม่" className="obs-input min-w-0 flex-1 rounded px-2 py-1.5 text-[10px]" />
          <button type="submit" disabled={!name.trim() || !canSave} className="obs-btn-primary rounded px-2 text-[10px] font-bold flex items-center gap-1 disabled:opacity-40"><FolderPlus className="w-3.5 h-3.5" /> เก็บ</button>
        </div>
        <div className="text-[9.5px] text-[#98a0b3]">
          {checkedCount > 0 ? `จะเก็บ ${checkedCount} Surface ที่ติ๊กไว้` : 'จะเก็บทั้งฉาก (ติ๊ก Surface ในโหมด Map เพื่อเลือกบางชิ้น)'}
        </div>
      </form>

      {folders.length === 0 && (
        <div className="text-[10.5px] leading-relaxed text-[#98a0b3] border border-dashed border-[#3d4353] rounded p-2.5">ยังไม่มี Group — ปรับมุมภาพให้ตรงวัตถุแล้วตั้งชื่อเก็บไว้ใช้กับ Scene อื่น</div>
      )}
      <div className="space-y-2 max-h-[400px] overflow-y-auto">
        {folders.map((folder) => (
          <div key={folder.id} data-group={folder.name} className="rounded border border-[#363b49] bg-[#191c23] overflow-hidden">
            <button onClick={() => onInsert(folder)} title="ใส่ Group นี้เพิ่มใน Scene" className="relative block w-full aspect-video bg-[#0b0d12] overflow-hidden group">
              <SceneLayersOverlay containers={folder.containers} mapping={folder.mapping} still showEmptyFrames />
              <SurfaceGuides surfaces={folder.mapping.surfaces} selectedId={null} strokePx={1} />
              <span className="absolute inset-0 z-10 grid place-items-center bg-black/55 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity text-[10.5px] font-bold text-white">
                <span className="flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> ใส่ใน Scene นี้</span>
              </span>
            </button>
            <div className="p-1.5 space-y-1.5">
              {renaming?.id === folder.id ? (
                <input
                  autoFocus
                  aria-label="เปลี่ยนชื่อ Group"
                  value={renaming.name}
                  onChange={(event) => setRenaming({ id: folder.id, name: event.target.value })}
                  onBlur={() => finishRename(folder)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                    if (event.key === 'Escape') setRenaming(null);
                  }}
                  className="obs-input w-full rounded px-1.5 py-1 text-[10.5px]"
                />
              ) : (
                <button onClick={() => setRenaming({ id: folder.id, name: folder.name })} title="เปลี่ยนชื่อ" className="w-full flex items-center gap-1 text-left text-[10.5px] font-semibold">
                  <span className="truncate">{folder.name}</span>
                  <Pencil className="w-2.5 h-2.5 shrink-0 text-[#98a0b3]" />
                </button>
              )}
              <div className="grid grid-cols-[1fr_auto_auto_auto] gap-1">
                <button onClick={() => onInsert(folder)} className="obs-btn-primary rounded py-1 text-[10px] flex items-center justify-center gap-1"><Plus className="w-3 h-3" /> ใส่เพิ่ม</button>
                <button onClick={() => onReplaceScene(folder)} title="แทนที่ทั้งฉากด้วย Group นี้" aria-label={`แทนที่ทั้งฉากด้วย ${folder.name}`} className="obs-btn rounded px-1.5"><Replace className="w-3 h-3" /></button>
                <button onClick={() => onUpdate(folder)} disabled={!usedFolderIds.has(folder.id)} title={usedFolderIds.has(folder.id) ? 'บันทึกทับด้วยของที่ปรับใน Scene นี้ (Scene อื่นไม่เปลี่ยน)' : 'ใส่ Group นี้ใน Scene ก่อนจึงบันทึกทับได้'} aria-label={`บันทึกทับ ${folder.name}`} className="obs-btn rounded px-1.5 disabled:opacity-35"><Save className="w-3 h-3" /></button>
                <button onClick={() => onDelete(folder)} title="ลบ Group" aria-label={`ลบ ${folder.name}`} className="rounded px-1.5 bg-red-950/60 border border-red-800/60 text-red-200"><Trash2 className="w-3 h-3" /></button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
