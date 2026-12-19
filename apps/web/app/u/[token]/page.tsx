"use client";

import { use, useEffect, useRef, useState } from "react";
import { uploadPhotos, type Progress } from "@/lib/photo-ledger/client-upload";

/**
 * 1회용 사진 보내기 (로그인 없음, 노인 중심: 큰 버튼 2개 + 보내기)
 *  - 한 번 보내면 링크 닫힘 → 고른 사진을 모아 두었다가 "보내기" 한 번
 */

type Info = { state: "open" | "used" | "expired" | "none"; workspaceName?: string; projectName?: string };

export default function UploadOnce({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [info, setInfo] = useState<Info | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [sender, setSender] = useState("");
  const [prog, setProg] = useState<Progress | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const camRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(`/api/photo-ledger/public/${token}`, { cache: "no-store" })
      .then((r) => r.json())
      .then(setInfo)
      .catch(() => setInfo({ state: "none" }));
  }, [token]);

  const add = (l: FileList | null) => setFiles((f) => [...f, ...Array.from(l ?? [])]);

  const send = async () => {
    setErr("");
    try {
      const p = await uploadPhotos(`/api/photo-ledger/public/${token}`, files, setProg, { senderName: sender });
      if (!p.done) throw new Error("사진을 보내지 못했습니다. 다시 눌러 주세요");
      setDone(p.done);
    } catch (e) {
      setErr((e as Error).message);
    }
    setProg(null);
  };

  const wrap: React.CSSProperties = { minHeight: "100vh", background: "#F8FAFC", fontFamily: "Pretendard, 'Noto Sans KR', sans-serif", color: "#111827", display: "flex", flexDirection: "column", alignItems: "center", padding: "24px 20px", boxSizing: "border-box" };
  const big: React.CSSProperties = { width: "100%", minHeight: 120, border: "none", borderRadius: 20, fontSize: 26, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", gap: 14, cursor: "pointer" };

  if (!info) return <div style={wrap}><p style={{ fontSize: 20 }}>잠시만요…</p></div>;
  if (done != null)
    return (
      <div style={wrap}>
        <div style={{ maxWidth: 420, width: "100%", textAlign: "center", marginTop: 80 }}>
          <svg width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="#16A34A" strokeWidth="2.4" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M7 12.5l3.2 3.2L17 9" /></svg>
          <h1 style={{ fontSize: 32, margin: "16px 0 8px" }}>보냈습니다</h1>
          <p style={{ fontSize: 20, color: "#374151" }}>사진 {done}장</p>
          <p style={{ fontSize: 17, color: "#6B7280" }}>이제 이 창을 닫으셔도 됩니다</p>
        </div>
      </div>
    );
  if (info.state !== "open")
    return (
      <div style={wrap}>
        <div style={{ maxWidth: 420, width: "100%", textAlign: "center", marginTop: 80 }}>
          <h1 style={{ fontSize: 26 }}>{info.state === "used" ? "이미 사진을 보낸 링크입니다" : info.state === "expired" ? "시간이 지나 닫힌 링크입니다" : "없는 링크입니다"}</h1>
          <p style={{ fontSize: 18, color: "#4B5563" }}>보내신 분께 새 링크를 달라고 해 주세요</p>
        </div>
      </div>
    );

  return (
    <div style={wrap}>
      <div style={{ maxWidth: 420, width: "100%", display: "flex", flexDirection: "column", gap: 16 }}>
        <div>
          <div style={{ fontSize: 15, color: "#4B5563" }}>{info.workspaceName}에 사진 보내기 · 1회용</div>
          <h1 style={{ fontSize: 24, margin: "4px 0 0", lineHeight: 1.35 }}>{info.projectName}</h1>
        </div>
        <div style={{ fontSize: 17, background: "#DCFCE7", color: "#14532D", borderRadius: 12, padding: "12px 14px" }}>휴대폰 앨범에서 고르시면 됩니다</div>

        <button onClick={() => camRef.current?.click()} disabled={!!prog} style={{ ...big, background: "#1B3A6B", color: "#fff" }}>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
          사진 찍기
        </button>
        <button onClick={() => albumRef.current?.click()} disabled={!!prog} style={{ ...big, background: "#fff", color: "#1B3A6B", border: "3px solid #1B3A6B" }}>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#1B3A6B" strokeWidth="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 17l-5-5-9 8" /></svg>
          앨범에서 고르기
        </button>
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        <input ref={albumRef} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />

        {files.length > 0 && (
          <div style={{ background: "#fff", borderRadius: 16, padding: 16, border: "1px solid #E5E7EB", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>고른 사진 {files.length}장 <button onClick={() => setFiles([])} disabled={!!prog} style={{ marginLeft: 8, fontSize: 15, border: "none", background: "none", color: "#6B7280", textDecoration: "underline", cursor: "pointer" }}>다시 고르기</button></div>
            <label style={{ fontSize: 16, color: "#374151" }}>
              보내는 분 이름 (선택)
              <input value={sender} onChange={(e) => setSender(e.target.value)} maxLength={40} style={{ display: "block", width: "100%", height: 56, marginTop: 6, fontSize: 20, border: "2px solid #CBD5E1", borderRadius: 12, padding: "0 14px", boxSizing: "border-box" }} />
            </label>
            <button onClick={send} disabled={!!prog} style={{ ...big, minHeight: 88, background: "#16A34A", color: "#fff" }}>
              {prog ? `보내는 중 ${prog.done + prog.failed} / ${prog.total}` : "보내기"}
            </button>
            <div style={{ fontSize: 15, color: "#6B7280", textAlign: "center" }}>한 번 보내면 이 링크는 닫힙니다</div>
          </div>
        )}
        {err && <div role="alert" style={{ fontSize: 18, color: "#B91C1C" }}>{err}</div>}
      </div>
    </div>
  );
}
