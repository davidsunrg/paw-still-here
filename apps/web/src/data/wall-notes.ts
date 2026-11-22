/** 留言墙上的便签：只存在这台设备上，最多 20 张 */
export interface WallNote {
  id: string;
  text: string;
  /** 纸张颜色序号 0–5 */
  color: number;
  time: number;
}

const KEY = 'jinian:wall-notes:v1';
const CAP = 20;

function read(): WallNote[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((n): n is WallNote => !!n && typeof (n as WallNote).text === 'string')
      .map((n) => ({ id: String(n.id ?? ''), text: String(n.text).slice(0, 40), color: Math.abs(Number(n.color) || 0) % 6, time: Number(n.time) || 0 }))
      .slice(0, CAP);
  } catch {
    return [];
  }
}

let notes = read();

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(notes));
  } catch {
    // 隐私模式写不进去就算了，这一张仍会显示到关掉页面为止
  }
}

/** 最新的在前面 */
export function wallNotes(): WallNote[] {
  return notes;
}

export function addWallNote(text: string): WallNote | null {
  const t = text.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!t) return null;
  const note: WallNote = {
    id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text: t,
    color: notes.length % 6,
    time: Date.now(),
  };
  notes = [note, ...notes].slice(0, CAP);
  save();
  return note;
}
