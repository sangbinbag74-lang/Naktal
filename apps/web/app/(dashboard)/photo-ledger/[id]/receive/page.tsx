"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";

/**
 * 현장 사진 받기 (12/15 시안: 초대 코드 + 1회용 링크 두 카드만)
 *  - 1회용 링크: 한 번 올리면 닫힘, 안 쓰면 24시간 뒤 만료 — 지금 동작
 *  - 초대 코드(현장 앱): 카카오 로그인 앱 입장은 2단계 → 코드만 미리 표시
 */

type Link1 = { token: string; expiresAt: string; usedAt: string | null; senderName: string | null; createdAt: string };
const NAVY = "#1B3A6B";

const left = (iso: string) => {
  const m = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분 남음` : `${m}분 남음`;
};
const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export default function ReceivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [links, setLinks] = useState<Link1[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(`/api/photo-ledger/projects/${id}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(j.error || "불러오지 못했습니다"); return; }
    setName(j.project.name); setCode(j.project.inviteCode ?? ""); setLinks(j.links);
    const c: Record<string, number> = {};
    for (const p of j.photos as { uploadToken: string | null }[]) if (p.uploadToken) c[p.uploadToken] = (c[p.uploadToken] ?? 0) + 1;
    setCounts(c);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const site = typeof window !== "undefined" ? window.location.origin : "https://naktal.me";
  const share = async (text: string, url?: string) => {
    try {
      if (navigator.share) { await navigator.share({ text, url }); return; }
    } catch { /* 공유 취소 */ return; }
    await navigator.clipboard.writeText(url ? `${text}\n${url}` : text);
    setMsg("복사했습니다. 카톡 대화창에 붙여 넣어 보내세요");
  };
  const copy = async (t: string) => { await navigator.clipboard.writeText(t); setMsg("복사했습니다"); };

  const newLink = async () => {
    setBusy(true);
    const r = await fetch(`/api/photo-ledger/projects/${id}/links`, { method: "POST" });
    setBusy(false);
    if (r.ok) load(); else setMsg("링크를 만들지 못했습니다");
  };
  const newCode = async () => {
    const r = await fetch(`/api/photo-ledger/projects/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ newInviteCode: true }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { setCode(j.inviteCode); setMsg("새 코드로 바꿨습니다. 예전 코드로는 새로 들어올 수 없습니다"); }
  };

  const open = links.find((l) => !l.usedAt && new Date(l.expiresAt).getTime() > Date.now());
  const btn: React.CSSProperties = { height: 48, padding: "0 18px", borderRadius: 10, fontSize: 15, fontWeight: 800, cursor: "pointer" };
  const card: React.CSSProperties = { flex: "1 1 360px", background: "#fff", border: "1px solid #E8ECF2", borderRadius: 14, padding: 24, display: "flex", flexDirection: "column", gap: 14 };

  return (
    <div style={{ maxWidth: 1040, margin: "0 auto", padding: "24px 20px", display: "flex", flexDirection: "column", gap: 20 }}>
      <div>
        <Link href={`/photo-ledger/${id}`} style={{ fontSize: 14, color: NAVY }}>← 사진대지로</Link>
        <h1 style={{ margin: "8px 0 0", fontSize: 24, fontWeight: 800 }}>현장 사진 받기</h1>
        <div style={{ fontSize: 14, color: "#4B5563", marginTop: 4 }}>{name}</div>
      </div>
      {msg && <div role="status" style={{ background: "#ECFDF5", color: "#065F46", borderRadius: 10, padding: "10px 14px", fontSize: 14 }}>{msg}</div>}

      <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
        <section style={card}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#6B7280" }}>앱 없는 분 · 협력업체·감리</div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>1회용 링크</h2>
          {open ? (
            <>
              <div style={{ fontSize: 18, fontWeight: 700, color: NAVY, wordBreak: "break-all" }}>{site.replace(/^https?:\/\//, "")}/u/{open.token}</div>
              <div style={{ fontSize: 13, color: "#4B5563" }}>한 번 올리면 닫힘 · {left(open.expiresAt)}</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button onClick={() => share(`[${name}] 현장 사진을 여기로 보내 주세요`, `${site}/u/${open.token}`)} style={{ ...btn, border: "none", background: "#FEE500", color: "#191919" }}>카톡으로 보내기</button>
                <button onClick={() => copy(`${site}/u/${open.token}`)} style={{ ...btn, border: `1px solid ${NAVY}`, background: "#fff", color: NAVY }}>복사</button>
              </div>
              <button onClick={newLink} disabled={busy} style={{ alignSelf: "flex-start", height: 40, border: "none", background: "none", color: NAVY, fontSize: 14, fontWeight: 700, cursor: "pointer", padding: 0 }}>+ 링크 하나 더 만들기</button>
            </>
          ) : (
            <button onClick={newLink} disabled={busy} style={{ ...btn, border: "none", background: NAVY, color: "#fff", alignSelf: "flex-start" }}>{busy ? "만드는 중…" : "1회용 링크 만들기"}</button>
          )}
        </section>

        <section style={card}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#6B7280" }}>앱 쓰는 분 · 현장 직원</div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>초대 코드</h2>
          <div aria-label={`초대 코드 ${code}`} style={{ display: "flex", gap: 8 }}>
            {code.split("").map((d, i) => (
              <span key={i} style={{ width: 48, height: 60, border: "2px solid #CBD5E1", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30, fontWeight: 800, color: "#9CA3AF" }}>{d}</span>
            ))}
          </div>
          <div style={{ fontSize: 13, color: "#92400E", background: "#FFFBEB", borderRadius: 8, padding: "8px 10px" }}>현장 앱(카카오 로그인)은 준비 중입니다. 지금은 1회용 링크를 써 주세요.</div>
          <button onClick={newCode} style={{ alignSelf: "flex-start", height: 40, border: "none", background: "none", color: "#4B5563", fontSize: 14, cursor: "pointer", padding: 0 }}>새 코드로 바꾸기 (예전 코드는 막힘)</button>
        </section>
      </div>

      <section style={{ background: "#fff", border: "1px solid #E8ECF2", borderRadius: 14, padding: 20 }}>
        <h2 style={{ margin: "0 0 12px", fontSize: 17, fontWeight: 800 }}>최근 1회용 링크</h2>
        {links.length === 0 && <div style={{ fontSize: 14, color: "#6B7280" }}>아직 없습니다</div>}
        <div style={{ display: "flex", flexDirection: "column" }}>
          {links.map((l) => {
            const state = l.usedAt ? `닫힘 · ${counts[l.token] ?? 0}장 받음` : new Date(l.expiresAt).getTime() < Date.now() ? "만료 (안 씀)" : `열림 · ${left(l.expiresAt)}`;
            return (
              <div key={l.token} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid #F3F4F6", fontSize: 14, flexWrap: "wrap" }}>
                <span>{l.senderName || "이름 없음"} · {when(l.usedAt ?? l.createdAt)}</span>
                <span style={{ color: l.usedAt ? "#065F46" : "#6B7280", fontWeight: 700 }}>{state}</span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
