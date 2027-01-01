import { useState } from "react";
import { Clipboard, RotateCcw, RotateCw, Save, Undo2, Upload } from "lucide-react";
import type { AssetListItem } from "../../../shared/types";
import { ZONE_IDS, parseHouseConfig } from "../config";
import type { HouseConfig, Side } from "../config";
import { getSpace } from "../layout";
import { OBJECT_SPECS } from "../placement";
import type { ResolvedAsset } from "../placement";

export interface EditPanelProps {
  cfg: HouseConfig;
  dirty: boolean;
  hasSaved: boolean;
  canSave: boolean;
  /** An older layout is still in this browser and differs from the synced one. */
  deviceCopy: boolean;
  canUndo: boolean;
  selected: AssetListItem | null;
  placed: ResolvedAsset | null;
  roomId: string;
  pendingRooms: Array<{ id: string; name: string; from: string | null; to: string }>;
  savingRooms: boolean;
  onRoom: (id: string) => void;
  onNudgeWall: (side: Side, outward: number) => void;
  onMoveAsset: (dx: number, dz: number) => void;
  onLift: (dy: number) => void;
  onRotate: () => void;
  onSendTo: (spaceId: string) => void;
  onResetAsset: () => void;
  onUndo: () => void;
  onSaveLayout: () => void;
  onOpenDeviceCopy: () => void;
  onSaveRooms: () => void;
  onResetAll: () => void;
  onCopy: () => void;
  onImport: (cfg: HouseConfig) => void;
}

export function EditPanel(p: EditPanelProps) {
  const [importing, setImporting] = useState(false);
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const room = p.cfg.rooms.find((r) => r.id === p.roomId);
  const inst = p.placed?.instances[0];
  const mount = inst ? (OBJECT_SPECS[inst.kind] ?? OBJECT_SPECS.generic).mount : null;

  function applyImport() {
    let json: unknown;
    try { json = JSON.parse(text); } catch { setErrors(["That is not valid JSON."]); return; }
    const r = parseHouseConfig(json);
    if (!r.ok) { setErrors(r.errors.slice(0, 6)); return; }
    setErrors([]); setImporting(false); setText("");
    p.onImport(r.config);
  }

  return (
    <div className="stack-md">
      <section className="stack-sm">
        <h3>Move an asset</h3>
        {!p.selected && <p className="row-sub">Drag any asset in the scene, or click one to fine-tune it here.</p>}
        {p.selected && p.placed?.structure && (
          <p className="row-sub">{p.selected.name} is part of the building. Resize the room or edit the config to change it.</p>
        )}
        {p.selected && p.placed && !p.placed.structure && (
          <>
            <p className="row-title">{p.selected.name}</p>
            <div className="field">
              <label htmlFor="h3d-send">Room</label>
              <select id="h3d-send" value={p.placed.spaceId ?? ""} onChange={(e) => p.onSendTo(e.target.value)}>
                {p.cfg.levels.map((l, i) => (
                  <optgroup key={l.id} label={l.name}>
                    {p.cfg.rooms.filter((r) => r.level === i + 1).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </optgroup>
                ))}
                <optgroup label="Outside and attic">
                  {ZONE_IDS.map((z) => <option key={z} value={z}>{getSpace(p.cfg, z)?.name}</option>)}
                </optgroup>
              </select>
            </div>
            <div className="h3d-pad" role="group" aria-label="Nudge by half a foot">
              <button type="button" className="btn btn-sm" onClick={() => p.onMoveAsset(-0.5, 0)}>Left</button>
              <button type="button" className="btn btn-sm" onClick={() => p.onMoveAsset(0.5, 0)}>Right</button>
              <button type="button" className="btn btn-sm" onClick={() => p.onMoveAsset(0, -0.5)}>Back</button>
              <button type="button" className="btn btn-sm" onClick={() => p.onMoveAsset(0, 0.5)}>Front</button>
              {mount === "wall" && <button type="button" className="btn btn-sm" onClick={() => p.onLift(0.5)}>Up</button>}
              {mount === "wall" && <button type="button" className="btn btn-sm" onClick={() => p.onLift(-0.5)}>Down</button>}
              {mount === "floor" && <button type="button" className="btn btn-sm" onClick={p.onRotate}><RotateCw size={13} aria-hidden="true" />Turn</button>}
              <button type="button" className="btn btn-sm" onClick={p.onResetAsset}>Default</button>
            </div>
          </>
        )}
      </section>

      <section className="stack-sm">
        <h3>Resize a room</h3>
        <div className="field">
          <label htmlFor="h3d-room">Room</label>
          <select id="h3d-room" value={p.roomId} onChange={(e) => p.onRoom(e.target.value)}>
            <option value="">Choose a room</option>
            {p.cfg.levels.map((l, i) => (
              <optgroup key={l.id} label={l.name}>
                {p.cfg.rooms.filter((r) => r.level === i + 1).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        {room && (
          <>
            <p className="row-sub tabular">{room.w} ft wide × {room.d} ft deep. Rooms sharing a wall move with it.</p>
            <div className="h3d-walls">
              {(["back", "front", "left", "right"] as Side[]).map((side) => (
                <div key={side}>
                  <span>{side} wall</span>
                  <button type="button" className="btn btn-sm" aria-label={`Move ${side} wall in 1 foot`} onClick={() => p.onNudgeWall(side, -1)}>− 1 ft</button>
                  <button type="button" className="btn btn-sm" aria-label={`Move ${side} wall out 1 foot`} onClick={() => p.onNudgeWall(side, 1)}>+ 1 ft</button>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="stack-sm">
        <h3>Save</h3>
        <div className="actions-row">
          <button type="button" className="btn btn-sm btn-primary" disabled={!p.dirty || !p.canSave} onClick={p.onSaveLayout}><Save size={14} aria-hidden="true" />Save layout</button>
          <button type="button" className="btn btn-sm" disabled={!p.canUndo} onClick={p.onUndo}><Undo2 size={14} aria-hidden="true" />Undo</button>
        </div>
        {p.pendingRooms.length > 0 && (
          <div className="h3d-pending stack-xs">
            <p className="row-title">Tracker rooms not saved yet</p>
            <ul className="list-reset">
              {p.pendingRooms.map((r) => <li key={r.id} className="row-sub">{r.name}: {r.from ?? "no room"} → {r.to}</li>)}
            </ul>
            <button type="button" className="btn btn-sm" disabled={p.savingRooms} onClick={p.onSaveRooms}>Update tracker rooms</button>
          </div>
        )}
        <p className="row-sub">Saved privately in the tracker's database, behind your sign-in, and used on all your devices.</p>
        <div className="actions-row">
          <button type="button" className="btn btn-sm" onClick={p.onCopy}><Clipboard size={14} aria-hidden="true" />Copy config</button>
          <button type="button" className="btn btn-sm" onClick={() => setImporting((v) => !v)}><Upload size={14} aria-hidden="true" />Paste config</button>
          {(p.hasSaved || p.dirty) && p.canSave && <button type="button" className="btn btn-sm" onClick={p.onResetAll}><RotateCcw size={14} aria-hidden="true" />Reset to built-in</button>}
        </div>
        {p.deviceCopy && <button type="button" className="btn btn-sm" onClick={p.onOpenDeviceCopy}>Open the older copy saved in this browser</button>}
        {importing && (
          <div className="field">
            <label htmlFor="h3d-import">House config JSON</label>
            <textarea id="h3d-import" rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
            {errors.length > 0 && <ul className="h3d-errors" role="alert">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
            <button type="button" className="btn btn-sm" onClick={applyImport}>Apply</button>
          </div>
        )}
      </section>
    </div>
  );
}
