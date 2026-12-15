import { NextRequest, NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// 회원 탈퇴 (2026-12-15 박상빈님 확정 기준)
//  - 개인정보(사업자번호·상호·대표자·연락처·주소·마케팅동의) 즉시 파기
//  - 카카오 본인인증 데이터(회원번호·이름·휴대폰) = 약관대로 탈퇴 후 5년 보존.
//    kakaoId 는 "withdrawn:{YYYYMMDD}:{원래값}" 으로 바꿔 보존하되 unique 충돌 없이 재가입 가능하게 한다.
//  - 알림·경쟁사 추적·업체 프로필 = 삭제 (본인 데이터, 본인 요청)
//  - 분석·투찰 의뢰·열람 기록 = User 행을 익명화하는 것으로 식별 불가 처리, 통계용 보존
//  - 결제·계약 기록(Subscription·BankTransferRequest·BidRequest 계약 필드) = 전자상거래법 보존 의무로 유지
//  - User 행은 FK 보존을 위해 삭제하지 않고 isActive=false + bizNo 를 탈퇴 표식으로 교체
//  - 마지막에 Supabase Auth 계정 삭제 → 로그인 불가, 같은 사업자번호로 재가입 가능

export async function POST(request: NextRequest): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { confirm?: string };
  if ((body.confirm ?? "").trim() !== "탈퇴") {
    return NextResponse.json({ error: "확인 문구 '탈퇴'를 정확히 입력해주세요." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: dbUser, error: findErr } = await admin
    .from("User")
    .select("id,isAdmin,kakaoId")
    .eq("supabaseId", user.id)
    .maybeSingle();
  if (findErr) {
    console.error("[withdraw] User 조회 실패", findErr);
    return NextResponse.json({ error: "탈퇴 처리 중 오류가 발생했습니다." }, { status: 500 });
  }
  if (dbUser?.isAdmin) {
    return NextResponse.json({ error: "관리자 계정은 탈퇴할 수 없습니다." }, { status: 403 });
  }

  if (dbUser) {
    const ymd = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
    const userId = dbUser.id as string;

    for (const table of ["UserAlert", "CompetitorWatch", "CompanyProfile"]) {
      const { error } = await admin.from(table).delete().eq("userId", userId);
      if (error) {
        console.error(`[withdraw] ${table} 삭제 실패`, error);
        return NextResponse.json({ error: "탈퇴 처리 중 오류가 발생했습니다." }, { status: 500 });
      }
    }

    const { error: updErr } = await admin
      .from("User")
      .update({
        bizNo: `withdrawn_${ymd}_${userId}`,
        bizName: "탈퇴회원",
        ownerName: "",
        notifyEmail: null,
        notifyPhone: null,
        address: null,
        marketingConsent: false,
        marketingConsentAt: null,
        isActive: false,
        kakaoId: dbUser.kakaoId ? `withdrawn:${ymd}:${dbUser.kakaoId}` : null,
      })
      .eq("id", userId);
    if (updErr) {
      console.error("[withdraw] User 익명화 실패", updErr);
      return NextResponse.json({ error: "탈퇴 처리 중 오류가 발생했습니다." }, { status: 500 });
    }
  }

  const { error: authErr } = await admin.auth.admin.deleteUser(user.id);
  if (authErr) {
    console.error("[withdraw] Auth 계정 삭제 실패", authErr);
    return NextResponse.json({ error: "탈퇴 처리 중 오류가 발생했습니다." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
