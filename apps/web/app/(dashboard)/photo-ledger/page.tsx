"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

/** 사진대지 — 공사방 목록 + 새 공사 만들기 */

type P = { id: string; name: string; orderer: string | null; status: string; photoCount: number; createdAt: string };
const NAVY = "#1B3A6B";

export default function PhotoLedgerHome() {
  const router = useRouter();
  const [list, setList] = useState<P[] | null>(null);
  const [err, setErr] = useState("");
  const [name, setName] = useState("");
  const [orderer, setOrderer] = useState("");
  const [workTypes, setWorkTypes] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/photo-ledger/projects", { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setList(j.projects); })
      .catch((e) => setErr(e.message || "불러오지 못했습니다"));
  }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/photo-ledger/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, orderer, workTypes }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.error || "만들지 못했습니다"); return; }
    router.push(`/photo-ledger/${j.id}`);
  };

  const label: React.CSSProperties = { fontSize: 14, fontWeight: 700, color: "#374151", display: "block", marginBottom: 6 };
  const input: React.CSSProperties = { width: "100%", height: 48, border: "1.5px solid #D1D5DB", borderRadius: 10, padding: "0 14px", fontSize: 15, boxSizing: "border-box", fontFamily: "inherit" };

  return (
    <div style={{ maxWidth: 960, margin: "0 auto", padding: "28px 20px", display: "flex", flexDirection: "column", gap: 24 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: "#111827" }}>사진대지</h1>
        <p style={{ margin: "6px 0 0", fontSize: 14, color: "#4B5563" }}>사진을 올리면 AI가 공종·내용을 채웁니다. 노란 칸만 확인하고 엑셀로 내려받으세요.</p>
      </div>

      <section style={{ background: "#fff", border: "1px solid #E8ECF2", borderRadius: 14, padding: 20 }}>
        <h2 style={{ margin: "0 0 14px", fontSize: 17, fontWeight: 800 }}>내 공사</h2>
        {list === null && !err && <div style={{ color: "#6B7280", fontSize: 14 }}>불러오는 중…</div>}
        {list?.length === 0 && <div style={{ color: "#6B7280", fontSize: 14 }}>아직 공사가 없습니다. 아래에서 만들어 주세요.</div>}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {list?.map((p) => (
            <Link key={p.id} href={`/photo-ledger/${p.id}`} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 56, padding: "10px 14px", border: "1px solid #E5E7EB", borderRadius: 10, textDecoration: "none", color: "#111827", flexWrap: "wrap" }}>
              <span style={{ fontSize: 16, fontWeight: 700 }}>{p.name}{p.orderer && <span style={{ fontWeight: 400, color: "#6B7280", fontSize: 13 }}> · {p.orderer}</span>}</span>
              <span style={{ fontSize: 13, color: "#4B5563" }}>사진 {p.photoCount}장 →</span>
            </Link>
          ))}
        </div>
      </section>

      <form onSubmit={create} style={{ background: "#fff", border: "1px solid #E8ECF2", borderRadius: 14, padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>새 공사 만들기</h2>
        <div>
          <label htmlFor="pl-name" style={label}>공사명</label>
          <input id="pl-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} placeholder="예: 익산가온초등학교 소규모체육시설 설치공사" style={input} />
        </div>
        <div>
          <label htmlFor="pl-org" style={label}>발주처 (선택)</label>
          <input id="pl-org" value={orderer} onChange={(e) => setOrderer(e.target.value)} maxLength={120} style={input} />
        </div>
        <div>
          <label htmlFor="pl-wt" style={label}>공종 (선택 · 한 줄에 하나, 엑셀 시트가 됩니다)</label>
          <textarea id="pl-wt" value={workTypes} onChange={(e) => setWorkTypes(e.target.value)} rows={5} placeholder={"철거공사\n기초 및 토공사\n철근콘크리트공사\n조경공사"} style={{ ...input, height: "auto", padding: "10px 14px", lineHeight: 1.6 }} />
          <div style={{ fontSize: 12, color: "#6B7280", marginTop: 6 }}>비워 두면 AI가 사진을 보고 공종을 정합니다. 착공전·완공·안전·환경 시트는 자동으로 있습니다.</div>
        </div>
        {err && <div role="alert" style={{ color: "#B91C1C", fontSize: 14 }}>{err}</div>}
        <button type="submit" disabled={busy || !name.trim()} style={{ height: 50, border: "none", borderRadius: 12, background: NAVY, color: "#fff", fontSize: 16, fontWeight: 800, cursor: "pointer", opacity: busy || !name.trim() ? 0.6 : 1 }}>{busy ? "만드는 중…" : "공사 만들기"}</button>
      </form>
    </div>
  );
}
