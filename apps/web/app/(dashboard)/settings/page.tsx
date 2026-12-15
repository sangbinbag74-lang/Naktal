"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { FREE_OPEN_ALL } from "@/lib/plan-guard";

export default function SettingsPage() {
  const [notifyEmail, setNotifyEmail] = useState("");
  const [notifyPhone, setNotifyPhone] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [plan, setPlan] = useState("FREE");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawConfirm, setWithdrawConfirm] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState("");

  async function handleWithdraw() {
    setWithdrawing(true);
    setWithdrawError("");
    try {
      const res = await fetch("/api/account/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: withdrawConfirm }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setWithdrawError(d.error ?? "탈퇴 처리 중 오류가 발생했습니다.");
        return;
      }
      await createClient().auth.signOut().catch(() => {});
      window.location.href = "/";
    } catch (err) {
      console.error("[withdraw]", err);
      setWithdrawError("탈퇴 처리 중 오류가 발생했습니다.");
    } finally {
      setWithdrawing(false);
    }
  }

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      setLoginEmail(user.email ?? "");
      const meta = user.user_metadata as Record<string, string> | undefined;
      if (meta?.notifyEmail) setNotifyEmail(meta.notifyEmail);
      if (meta?.notifyPhone) setNotifyPhone(meta.notifyPhone);
    });
    fetch("/api/dashboard/stats").then(r => r.json()).then(d => {
      if (d?.core1Limit === 30) setPlan("STANDARD");
      else if (d?.core1Limit === -1) setPlan("PRO");
    }).catch(() => {});
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const supabase = createClient();
      await supabase.auth.updateUser({ data: { notifyEmail, notifyPhone } });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } finally {
      setSaving(false);
    }
  }

  const planLabels: Record<string, { label: string; color: string; bg: string }> = {
    FREE:     { label: "무료",     color: "#475569", bg: "#F1F5F9" },
    STANDARD: { label: "스탠다드", color: "#1B3A6B", bg: "#EFF6FF" },
    PRO:      { label: "프로",     color: "#059669", bg: "#F0FDF4" },
  };
  const planInfo = FREE_OPEN_ALL
    ? { label: "전 기능 무료 개방 중", color: "#059669", bg: "#F0FDF4" }
    : (planLabels[plan] ?? planLabels["FREE"]!);

  const inp: React.CSSProperties = {
    height: 44, border: "1.5px solid #E8ECF2", borderRadius: 10,
    fontSize: 13, padding: "0 12px", color: "#374151",
    background: "#fff", outline: "none", width: "100%", boxSizing: "border-box",
  };
  const card: React.CSSProperties = {
    background: "#fff", borderRadius: 14, border: "1px solid #E8ECF2", padding: "24px",
  };
  const lbl: React.CSSProperties = {
    fontSize: 12, color: "#6B7280", fontWeight: 500, display: "block", marginBottom: 6,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div>
        <h2 style={{ fontSize: 22, fontWeight: 700, color: "#0F172A", margin: 0 }}>설정</h2>
        <p style={{ fontSize: 13, color: "#64748B", marginTop: 4, marginBottom: 0 }}>
          계정 및 알림 수신 정보를 관리합니다.
        </p>
      </div>

      <div style={card}>
        <h3 style={{ fontSize: 15, fontWeight: 700, color: "#0F172A", margin: "0 0 16px" }}>계정 정보</h3>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <label style={lbl}>로그인 계정 (사업자번호)</label>
            <div style={{
              ...inp, display: "flex", alignItems: "center",
              background: "#F8FAFC", color: "#94A3B8",
            }}>
              {loginEmail.replace("biz_", "").replace("@naktal.biz", "") || "—"}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div>
              <label style={lbl}>{FREE_OPEN_ALL ? "이용 상태" : "현재 플랜"}</label>
              <span style={{
                display: "inline-block", padding: "4px 12px", borderRadius: 99,
                fontSize: 13, fontWeight: 600,
                color: planInfo.color, background: planInfo.bg,
              }}>
                {planInfo.label}
              </span>
            </div>
            {!FREE_OPEN_ALL && plan !== "PRO" && (
              <a href="/pricing" style={{
                marginTop: 18, fontSize: 12, fontWeight: 600, color: "#60A5FA", textDecoration: "none",
              }}>
                업그레이드 →
              </a>
            )}
          </div>
        </div>
      </div>

      <div style={card}>
        <h3 style={{ fontSize: 15, fontWeight: 700, color: "#0F172A", margin: "0 0 4px" }}>알림 수신 설정</h3>
        <p style={{ fontSize: 12, color: "#94A3B8", margin: "0 0 16px" }}>
          마감 임박 공고 및 입찰 결과 알림을 받을 연락처입니다.
        </p>
        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <label style={lbl}>알림 이메일 <span style={{ color: "#CBD5E1" }}>(선택)</span></label>
            <input
              type="email"
              value={notifyEmail}
              onChange={e => setNotifyEmail(e.target.value)}
              placeholder="example@email.com"
              style={inp}
              onFocus={e => { (e.target as HTMLInputElement).style.borderColor = "#1B3A6B"; }}
              onBlur={e => { (e.target as HTMLInputElement).style.borderColor = "#E8ECF2"; }}
            />
          </div>
          <div>
            <label style={lbl}>알림 전화번호 <span style={{ color: "#CBD5E1" }}>(선택)</span></label>
            <input
              type="tel"
              value={notifyPhone}
              onChange={e => setNotifyPhone(e.target.value)}
              placeholder="010-0000-0000"
              style={inp}
              onFocus={e => { (e.target as HTMLInputElement).style.borderColor = "#1B3A6B"; }}
              onBlur={e => { (e.target as HTMLInputElement).style.borderColor = "#E8ECF2"; }}
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            style={{
              height: 44, background: saving ? "#94A3B8" : "#1B3A6B",
              color: "#fff", borderRadius: 10, fontSize: 14, fontWeight: 600,
              border: "none", cursor: saving ? "not-allowed" : "pointer",
              alignSelf: "flex-start", padding: "0 24px",
            }}
          >
            {saved ? "✓ 저장 완료" : saving ? "저장 중..." : "저장"}
          </button>
        </form>
      </div>

      <div style={card}>
        <h3 style={{ fontSize: 15, fontWeight: 700, color: "#0F172A", margin: "0 0 4px" }}>회원 탈퇴</h3>
        <p style={{ fontSize: 12, color: "#94A3B8", margin: "0 0 14px", lineHeight: 1.7 }}>
          탈퇴 시 사업자 정보·연락처·알림·경쟁사 추적 설정이 즉시 삭제되며 되돌릴 수 없습니다.<br />
          카카오 본인인증 정보는 부정 가입 방지·분쟁 대비 목적으로 5년간 보존되고, 결제·계약 기록은 관계 법령에 따라 보존됩니다.
        </p>
        {!withdrawOpen ? (
          <button
            type="button"
            onClick={() => setWithdrawOpen(true)}
            style={{ height: 40, padding: "0 18px", borderRadius: 10, border: "1px solid #FECACA", background: "#fff", color: "#DC2626", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
          >
            회원 탈퇴
          </button>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <label style={lbl}>확인을 위해 <strong style={{ color: "#DC2626" }}>탈퇴</strong>를 입력해주세요</label>
            <input
              value={withdrawConfirm}
              onChange={e => setWithdrawConfirm(e.target.value)}
              placeholder="탈퇴"
              style={inp}
            />
            {withdrawError && <div style={{ fontSize: 12.5, color: "#DC2626" }}>{withdrawError}</div>}
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                disabled={withdrawing || withdrawConfirm.trim() !== "탈퇴"}
                onClick={handleWithdraw}
                style={{
                  height: 40, padding: "0 18px", borderRadius: 10, border: "none", fontSize: 13, fontWeight: 700,
                  background: withdrawing || withdrawConfirm.trim() !== "탈퇴" ? "#FCA5A5" : "#DC2626", color: "#fff",
                  cursor: withdrawing || withdrawConfirm.trim() !== "탈퇴" ? "not-allowed" : "pointer",
                }}
              >
                {withdrawing ? "처리 중..." : "탈퇴하기"}
              </button>
              <button
                type="button"
                onClick={() => { setWithdrawOpen(false); setWithdrawConfirm(""); setWithdrawError(""); }}
                style={{ height: 40, padding: "0 18px", borderRadius: 10, border: "1px solid #E2E8F0", background: "#fff", color: "#64748B", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
              >
                취소
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
