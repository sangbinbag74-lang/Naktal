"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { uploadPhotos, type Progress } from "@/lib/photo-ledger/client-upload";

/**
 * 사진대지 작업 화면 (12/15 시안 확정: 왼쪽 엑셀 사진대지 / 오른쪽 사진 목록, 넣은 사진은 시트 폴더로 접힘)
 *  - 사진을 올리면 AI가 바로 공종·내용을 채우고 시트에 넣음 → 사람은 노란 칸만 확인
 *  - 칸은 눌러서 바로 고침 (자동 저장)
 */

type WorkType = { id: string; name: string; kind: string; sortOrder: number };
type Photo = {
  id: string; thumbUrl: string | null; docUrl: string | null; origName: string | null;
  takenAt: string | null; hasExif: boolean; stage: string | null; workTypeId: string | null;
  caption: string | null; location: string | null; aiConfidence: number | null; aiAt: string | null;
  sheet: string | null; sortOrder: number; createdAt: string; lat: number | null; lng: number | null;
};
type Data = {
  project: { id: string; name: string; orderer: string | null };
  workTypes: WorkType[];
  photos: Photo[];
};

const NAVY = "#1B3A6B";
const YELLOW = "#FEF08A";
const BEFORE = "착공전", AFTER = "완공", SAFETY = "안전·환경";

const dateKo = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
};
const toInputDate = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 10) : "";

export default function Workspace({ projectId }: { projectId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<string>("");
  const [open, setOpen] = useState<Record<string, boolean>>({ __unplaced: true });
  const [prog, setProg] = useState<Progress | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [addingSheet, setAddingSheet] = useState(false);
  const [newSheet, setNewSheet] = useState("");
  const [dropHover, setDropHover] = useState(false);
  const dragId = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/photo-ledger/projects/${projectId}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.error || "불러오지 못했습니다"); return null; }
    setData(j);
    return j as Data;
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  // AI 처리 중인 사진이 있으면 4초마다 새로 고침 (최대 3분)
  const pending = data?.photos.filter((p) => !p.aiAt).length ?? 0;
  const pollUntil = useRef(0);
  useEffect(() => {
    if (!pending || Date.now() > pollUntil.current) return;
    const t = setTimeout(load, 4000);
    return () => clearTimeout(t);
  }, [data, pending, load]);

  const wtById = useMemo(() => new Map((data?.workTypes ?? []).map((w) => [w.id, w])), [data]);

  const sheets = useMemo(() => {
    if (!data) return [] as string[];
    const order = [BEFORE, ...data.workTypes.filter((w) => w.kind === "WORK").map((w) => w.name)];
    const extra = [...new Set(data.photos.map((p) => p.sheet).filter((s): s is string => !!s))].filter(
      (s) => !order.includes(s) && s !== SAFETY && s !== AFTER,
    );
    return [...order, ...extra, SAFETY, AFTER];
  }, [data]);

  useEffect(() => { if (!tab && sheets.length) setTab(sheets[0]!); }, [sheets, tab]);

  const unplaced = (data?.photos ?? []).filter((p) => !p.sheet);
  const inSheet = (s: string) =>
    (data?.photos ?? []).filter((p) => p.sheet === s).sort((a, b) => a.sortOrder - b.sortOrder || (a.takenAt ?? "").localeCompare(b.takenAt ?? ""));

  const patch = async (id: string, body: Record<string, unknown>) => {
    const edited = ["workTypeId", "caption", "location", "takenAt"].some((k) => k in body);
    setData((d) => d && { ...d, photos: d.photos.map((p) => (p.id === id ? { ...p, ...body, ...(edited ? { aiConfidence: 1 } : {}) } : p)) });
    const r = await fetch(`/api/photo-ledger/photos/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(j.error || "저장 실패"); load(); return; }
    if (j.filled?.length && typeof body.location === "string") {
      const set = new Set<string>(j.filled);
      setData((d) => d && { ...d, photos: d.photos.map((p) => (set.has(p.id) ? { ...p, location: body.location as string } : p)) });
      setMsg(`같은 곳에서 찍은 사진 ${j.filled.length}장에도 위치를 넣었습니다`);
    }
  };

  const place = (id: string, sheet: string | null) => {
    const max = Math.max(0, ...(data?.photos ?? []).filter((p) => p.sheet === sheet).map((p) => p.sortOrder));
    patch(id, { sheet, sortOrder: max + 1 });
  };

  const remove = async (id: string) => {
    setData((d) => d && { ...d, photos: d.photos.filter((p) => p.id !== id) });
    await fetch(`/api/photo-ledger/photos/${id}`, { method: "DELETE" });
  };

  const onFiles = async (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    setMsg("");
    try {
      const p = await uploadPhotos(`/api/photo-ledger/projects/${projectId}/upload`, files, setProg);
      setMsg(`${p.done}장 올림${p.failed ? ` · ${p.failed}장 실패 (사진 파일이 아니거나 열 수 없음)` : ""} · AI가 칸을 채우는 중입니다`);
    } catch (e) {
      setMsg((e as Error).message);
    }
    setProg(null);
    pollUntil.current = Date.now() + 180_000;
    load();
  };

  const runAi = async () => {
    setAiBusy(true); setMsg("");
    const r = await fetch(`/api/photo-ledger/projects/${projectId}/ai`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const j = await r.json().catch(() => ({}));
    setAiBusy(false);
    setMsg(j.error || (j.done ? `${j.done}장 채웠습니다` : "새로 채울 사진이 없습니다"));
    load();
  };

  const addSheet = async () => {
    const n = newSheet.trim();
    if (!n) { setAddingSheet(false); return; }
    const r = await fetch(`/api/photo-ledger/projects/${projectId}/worktypes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ names: [n] }) });
    if (r.ok) { setTab(n); setNewSheet(""); setAddingSheet(false); load(); }
  };

  if (err) return <div style={{ padding: 40 }}>{err} <Link href="/photo-ledger">목록으로</Link></div>;
  if (!data) return <div style={{ padding: 40, color: "#6B7280" }}>불러오는 중…</div>;

  const rows = inSheet(tab);
  const low = (p: Photo) => p.aiAt != null && (p.aiConfidence ?? 0) < 0.6;
  const cell: React.CSSProperties = { borderBottom: "1px solid #6B7280", padding: "0 10px", height: 52, fontSize: 15 };
  const th: React.CSSProperties = { ...cell, borderRight: "1px solid #6B7280", background: "#F3F4F6", fontWeight: 700, width: "28%", textAlign: "center", letterSpacing: "0.3em" };
  const input: React.CSSProperties = { width: "100%", height: 40, border: "none", background: "transparent", fontSize: 15, fontFamily: "inherit", outline: "none" };

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100%", background: "#E5E7EB" }}>
      <header style={{ background: NAVY, color: "#fff", padding: "10px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <Link href="/photo-ledger" style={{ color: "#BFDBFE", fontSize: 14, textDecoration: "none" }}>← 공사 목록</Link>
          <span style={{ fontSize: 17, fontWeight: 700 }}>{data.project.name}</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href={`/photo-ledger/${projectId}/receive`} style={{ height: 40, padding: "0 16px", borderRadius: 8, background: "#fff", color: NAVY, fontSize: 14, fontWeight: 800, display: "flex", alignItems: "center", textDecoration: "none" }}>현장 사진 받기</Link>
          <button onClick={runAi} disabled={aiBusy} style={{ height: 40, padding: "0 16px", border: "none", borderRadius: 8, background: "#FACC15", color: "#422006", fontSize: 14, fontWeight: 800, cursor: "pointer" }}>{aiBusy ? "AI가 채우는 중…" : "AI로 빈 칸 채우기"}</button>
          <a href={`/api/photo-ledger/projects/${projectId}/export`} style={{ height: 40, padding: "0 16px", borderRadius: 8, background: "#fff", color: NAVY, fontSize: 14, fontWeight: 800, display: "flex", alignItems: "center", textDecoration: "none" }}>엑셀 내려받기</a>
        </div>
      </header>

      {(msg || prog || pending > 0) && (
        <div role="status" style={{ background: "#FFFBEB", borderBottom: "1px solid #FDE68A", padding: "8px 20px", fontSize: 14, color: "#78350F" }}>
          {prog ? `사진 올리는 중 ${prog.done + prog.failed} / ${prog.total}` : msg}
          {!prog && pending > 0 && ` · AI 작성 대기 ${pending}장`}
        </div>
      )}

      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", alignItems: "stretch" }}>
        {/* 왼쪽: 엑셀 사진대지 */}
        <div style={{ flex: "999 1 600px", minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, padding: "20px 16px", overflow: "auto" }}>
            <div style={{ maxWidth: 820, margin: "0 auto", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.15)", padding: "32px 36px" }}>
              <div style={{ textAlign: "center", fontSize: 24, fontWeight: 800, letterSpacing: "0.6em" }}>사 진 대 지</div>
              <div style={{ marginTop: 12, fontSize: 15, display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span><b>공사명</b> : {data.project.name}</span>
                <span style={{ color: "#4B5563" }}>{tab} · {rows.length}장</span>
              </div>
              <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 14 }}>
                {rows.map((p) => (
                  <div key={p.id} style={{ display: "flex", border: "1px solid #6B7280", flexWrap: "wrap" }}>
                    <div style={{ flex: "0 0 52%", minWidth: 220, aspectRatio: "4 / 3", background: "#E5E7EB", borderRight: "1px solid #6B7280", position: "relative" }}>
                      {p.docUrl && <img src={p.docUrl} alt={p.caption ?? "현장 사진"} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
                      <button onClick={() => place(p.id, null)} title="대지에서 빼기" style={{ position: "absolute", right: 6, top: 6, height: 30, padding: "0 10px", border: "none", borderRadius: 6, background: "rgba(17,24,39,.75)", color: "#fff", fontSize: 12, cursor: "pointer" }}>빼기</button>
                    </div>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <table style={{ width: "100%", height: "100%", borderCollapse: "collapse" }}>
                        <tbody>
                          <tr>
                            <th scope="row" style={th}>공종</th>
                            <td style={{ ...cell, background: low(p) ? YELLOW : undefined }}>
                              <select aria-label="공종" value={p.workTypeId ?? ""} onChange={(e) => patch(p.id, { workTypeId: e.target.value || null })} style={input}>
                                <option value="">{p.workTypeId ? "" : tab}</option>
                                {data.workTypes.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                              </select>
                            </td>
                          </tr>
                          <tr>
                            <th scope="row" style={th}>위치</th>
                            <td style={cell}><input aria-label="위치" defaultValue={p.location ?? ""} key={`l${p.id}${p.location}`} onBlur={(e) => e.target.value !== (p.location ?? "") && patch(p.id, { location: e.target.value })} placeholder="한 번 적으면 같은 곳 사진에 자동" style={input} /></td>
                          </tr>
                          <tr>
                            <th scope="row" style={th}>내용</th>
                            <td style={{ ...cell, background: low(p) ? YELLOW : undefined }}><input aria-label="내용" defaultValue={p.caption ?? ""} key={`c${p.id}${p.caption}`} onBlur={(e) => e.target.value !== (p.caption ?? "") && patch(p.id, { caption: e.target.value })} placeholder={p.aiAt ? "" : "AI가 채우는 중…"} style={input} /></td>
                          </tr>
                          <tr>
                            <th scope="row" style={{ ...th, borderBottom: "none" }}>일자</th>
                            <td style={{ ...cell, borderBottom: "none", background: p.takenAt ? undefined : YELLOW }}>
                              <input aria-label="일자" type="date" defaultValue={toInputDate(p.takenAt)} key={`d${p.id}${p.takenAt}`} onChange={(e) => e.target.value && patch(p.id, { takenAt: `${e.target.value}T12:00:00+09:00` })} style={input} />
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
                <div
                  onDragOver={(e) => { e.preventDefault(); setDropHover(true); }}
                  onDragLeave={() => setDropHover(false)}
                  onDrop={(e) => {
                    e.preventDefault(); setDropHover(false);
                    if (dragId.current) { place(dragId.current, tab); dragId.current = null; }
                    else if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
                  }}
                  style={{ border: dropHover ? "3px dashed #2563EB" : "1px dashed #9CA3AF", background: dropHover ? "#EFF6FF" : "#FAFAFA", minHeight: 120, display: "flex", alignItems: "center", justifyContent: "center", color: dropHover ? "#1D4ED8" : "#6B7280", fontSize: 15, fontWeight: dropHover ? 800 : 400, textAlign: "center", padding: 16 }}
                >
                  {dropHover ? "여기에 놓기" : `오른쪽에서 사진을 끌어 오면 '${tab}' 시트에 들어갑니다`}
                </div>
              </div>
            </div>
          </div>
          <nav aria-label="시트" style={{ background: "#F3F4F6", borderTop: "1px solid #D1D5DB", padding: "0 12px", display: "flex", gap: 2, overflowX: "auto", minHeight: 46, alignItems: "flex-end" }}>
            {sheets.map((s) => (
              <button key={s} onClick={() => setTab(s)} aria-current={s === tab ? "page" : undefined}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); if (dragId.current) { place(dragId.current, s); dragId.current = null; } }}
                style={{ padding: "10px 14px", fontSize: 13, whiteSpace: "nowrap", cursor: "pointer", border: s === tab ? "1px solid #D1D5DB" : "1px solid transparent", borderBottom: s === tab ? `3px solid ${NAVY}` : "3px solid transparent", background: s === tab ? "#fff" : "transparent", color: s === tab ? NAVY : "#374151", fontWeight: s === tab ? 800 : 400 }}>
                {s} {inSheet(s).length ? `(${inSheet(s).length})` : ""}
              </button>
            ))}
            {addingSheet ? (
              <span style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 4px" }}>
                <input autoFocus aria-label="새 시트(공종) 이름" value={newSheet} onChange={(e) => setNewSheet(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addSheet()} placeholder="공종 이름" style={{ height: 32, width: 140, border: "1px solid #9CA3AF", borderRadius: 6, padding: "0 8px", fontSize: 13 }} />
                <button onClick={addSheet} style={{ height: 32, padding: "0 10px", border: "none", borderRadius: 6, background: NAVY, color: "#fff", fontSize: 13, cursor: "pointer" }}>추가</button>
              </span>
            ) : (
              <button onClick={() => setAddingSheet(true)} style={{ padding: "10px 14px", fontSize: 13, border: "none", background: "transparent", color: "#374151", cursor: "pointer" }}>+ 시트</button>
            )}
          </nav>
        </div>

        {/* 오른쪽: 사진 목록 */}
        <aside aria-label="사진 목록" style={{ flex: "1 1 300px", maxWidth: 380, background: "#fff", borderLeft: "1px solid #D1D5DB", padding: 16, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 12 }}>
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (!dragId.current) onFiles(e.dataTransfer.files); }}
            style={{ border: "2px dashed #64748B", borderRadius: 14, padding: 16, textAlign: "center" }}
          >
            <div style={{ fontSize: 17, fontWeight: 800 }}>사진 끌어다 넣기</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 10, flexWrap: "wrap" }}>
              <button onClick={() => fileRef.current?.click()} disabled={!!prog} style={{ height: 40, padding: "0 14px", border: "none", borderRadius: 8, background: NAVY, color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>사진 고르기</button>
              <button onClick={() => dirRef.current?.click()} disabled={!!prog} style={{ height: 40, padding: "0 14px", border: `1px solid ${NAVY}`, borderRadius: 8, background: "#fff", color: NAVY, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>폴더 고르기</button>
            </div>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
            <input ref={dirRef} type="file" multiple hidden {...({ webkitdirectory: "" } as Record<string, string>)} onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
          </div>
          <div style={{ fontSize: 13, lineHeight: 1.6, color: "#7C2D12", background: "#FFF7ED", borderRadius: 10, padding: "10px 12px" }}>
            카톡으로 사진을 받을 경우<br /><b>사진 크기를 &apos;원본&apos;으로 선택 후 발송</b>해 달라고 해 주세요
          </div>

          <Folder title="아직 안 넣은 사진" count={unplaced.length} color="#B45309" fill="#FDE68A" open={!!open.__unplaced} onToggle={() => setOpen((o) => ({ ...o, __unplaced: !o.__unplaced }))}>
            <Thumbs photos={unplaced} onDrag={(id) => (dragId.current = id)} onDelete={remove} />
            <div style={{ fontSize: 12, color: "#6B7280", marginTop: 6 }}>! = 날짜 정보 없음 · 끌어서 왼쪽 대지나 아래 시트 탭에 놓기</div>
          </Folder>

          <div style={{ borderTop: "1px solid #E5E7EB", paddingTop: 4 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "#6B7280", padding: "6px 0" }}>넣은 사진 (시트별로 접힘)</div>
            {sheets.filter((s) => inSheet(s).length).map((s) => (
              <Folder key={s} title={s} count={inSheet(s).length} color="#1E40AF" fill="#DBEAFE" open={!!open[s]} onToggle={() => { setOpen((o) => ({ ...o, [s]: !o[s] })); setTab(s); }}>
                <Thumbs photos={inSheet(s)} onDrag={(id) => (dragId.current = id)} />
              </Folder>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

function Folder({ title, count, color, fill, open, onToggle, children }: { title: string; count: number; color: string; fill: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div>
      <button onClick={onToggle} aria-expanded={open} style={{ width: "100%", height: 44, border: "none", background: "none", display: "flex", alignItems: "center", gap: 8, fontSize: 15, color: "#111827", padding: 0, textAlign: "left", cursor: "pointer", fontWeight: open ? 800 : 400 }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2.6" aria-hidden="true"><path d={open ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} /></svg>
        <svg width="20" height="20" viewBox="0 0 24 24" fill={fill} stroke={color} strokeWidth="1.6" aria-hidden="true"><path d="M3 6h6l2 2h10v11H3z" /></svg>
        <span style={{ flex: 1 }}>{title}</span>
        <span style={{ fontSize: 13, color }}>{count}장</span>
      </button>
      {open && children}
    </div>
  );
}

function Thumbs({ photos, onDrag, onDelete }: { photos: Photo[]; onDrag: (id: string) => void; onDelete?: (id: string) => void }) {
  if (!photos.length) return <div style={{ fontSize: 13, color: "#9CA3AF", padding: "4px 0 8px" }}>없음</div>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6, paddingLeft: 4 }}>
      {photos.map((p) => (
        <div key={p.id} draggable onDragStart={() => onDrag(p.id)} title={p.origName ?? ""} style={{ aspectRatio: "4 / 3", borderRadius: 6, background: "#E5E7EB", position: "relative", overflow: "hidden", cursor: "grab" }}>
          {p.thumbUrl && <img src={p.thumbUrl} alt="" draggable={false} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
          {!p.hasExif && <span aria-label="날짜 정보 없음" style={{ position: "absolute", right: 3, top: 3, width: 16, height: 16, borderRadius: "50%", background: "#EA580C", color: "#fff", fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>!</span>}
          {onDelete && <button onClick={() => onDelete(p.id)} aria-label="사진 지우기" style={{ position: "absolute", left: 3, top: 3, width: 20, height: 20, border: "none", borderRadius: "50%", background: "rgba(17,24,39,.7)", color: "#fff", fontSize: 12, lineHeight: "20px", padding: 0, cursor: "pointer" }}>×</button>}
        </div>
      ))}
    </div>
  );
}
