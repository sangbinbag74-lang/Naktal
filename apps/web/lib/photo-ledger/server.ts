import { createClient, createAdminClient } from "@/lib/supabase/server";

/**
 * 사진대지 서버 공통 (2026-12-18)
 *  - 1단계: 기존 낙비 회원 = 관리자. 첫 진입 시 PlMember + 회사 공간(PlWorkspace) 자동 생성
 *    (낙비 회원은 사업자번호 인증을 이미 거쳤으므로 verifiedAt = 생성 시각)
 *  - 카카오 로그인 현장 직원(초대 코드)은 2단계
 *  - 모든 DB 접근은 service role (Pl* 테이블은 RLS 켜짐 + 정책 없음)
 */

export const BUCKET = "photo-ledger";

export const STAGES = ["착공전", "시공중", "완공", "폐기물"] as const;
export const SHEET_BEFORE = "착공전";
export const SHEET_AFTER = "완공";
export const SHEET_SAFETY = "안전·환경";

/** 요금제별 AI 처리 한도 (플랜 10절). month=true 면 월 합계, false 면 하루 */
export const AI_LIMITS: Record<string, { limit: number; month: boolean }> = {
  FREE: { limit: 100, month: true },
  STANDARD: { limit: 1000, month: true },
  UNLIMITED: { limit: 3000, month: false },
};

export type Me = { memberId: string; workspaceId: string; workspaceName: string };

export async function getMe(): Promise<Me | null> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const sub = claims?.claims?.sub;
  if (typeof sub !== "string" || !sub) return null;

  const admin = createAdminClient();
  const { data: mem } = await admin.from("PlMember").select("id").eq("supabaseId", sub).maybeSingle();
  if (mem?.id) {
    const { data: wm } = await admin
      .from("PlWorkspaceMember")
      .select("workspaceId, PlWorkspace(name)")
      .eq("memberId", mem.id)
      .order("createdAt", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (wm) {
      const ws = wm.PlWorkspace as unknown as { name: string } | null;
      return { memberId: mem.id, workspaceId: wm.workspaceId, workspaceName: ws?.name ?? "" };
    }
  }

  // 낙비 회원만 자동 생성 (카카오 전용 가입은 2단계)
  const { data: user } = await admin
    .from("User")
    .select("id, bizNo, bizName, ownerName")
    .eq("supabaseId", sub)
    .maybeSingle();
  if (!user) return null;

  const memberId = mem?.id ?? crypto.randomUUID();
  if (!mem) {
    const { error } = await admin.from("PlMember").insert({
      id: memberId,
      supabaseId: sub,
      name: user.ownerName || user.bizName || "관리자",
      linkedUserId: user.id,
    });
    if (error) throw new Error(`PlMember 생성 실패: ${error.message}`);
  }
  const workspaceId = crypto.randomUUID();
  const name = user.bizName || "내 회사";
  const { error: wsErr } = await admin.from("PlWorkspace").insert({
    id: workspaceId,
    name,
    ownerMemberId: memberId,
    bizNo: user.bizNo,
    verifiedAt: new Date().toISOString(),
  });
  if (wsErr) throw new Error(`PlWorkspace 생성 실패: ${wsErr.message}`);
  await admin.from("PlWorkspaceMember").insert({ workspaceId, memberId, role: "OWNER" });
  return { memberId, workspaceId, workspaceName: name };
}

/** 이 회사의 공사방인지 확인. 아니면 null */
export async function getProject(me: Me, projectId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("PlProject")
    .select("id, workspaceId, name, orderer, status, inviteCode, createdAt")
    .eq("id", projectId)
    .eq("workspaceId", me.workspaceId)
    .maybeSingle();
  return data;
}

/** 사진 1장 → 시트 이름 (코드 규칙: 착공전·완공은 단계, 안전·환경은 공종 종류, 나머지는 공종 이름) */
export function sheetFor(stage: string | null, wt: { name: string; kind: string } | null): string | null {
  if (stage === "착공전") return SHEET_BEFORE;
  if (stage === "완공") return SHEET_AFTER;
  if (wt && wt.kind !== "WORK") return SHEET_SAFETY;
  return wt?.name ?? null;
}

/** 엑셀·화면에 넣을 사용자 글자 정리 (플랜 15-2: 길이 상한) */
export function cleanText(v: unknown, max = 200): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
  return s || null;
}

export function randomToken(len: number, alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export function randomInviteCode(): string {
  return randomToken(6, "0123456789");
}
