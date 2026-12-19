import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { getMe, getProject, randomToken } from "@/lib/photo-ledger/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const LINK_HOURS = 24;

/** 1회용 업로드 링크 만들기 — 한 번 올리면 닫힘, 안 쓰면 24시간 뒤 만료 */
export async function POST(_req: NextRequest, { params }: Ctx) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { id } = await params;
  if (!(await getProject(me, id))) return NextResponse.json({ error: "공사방을 찾을 수 없습니다" }, { status: 404 });
  const admin = createAdminClient();
  const token = randomToken(12);
  const expiresAt = new Date(Date.now() + LINK_HOURS * 3600_000).toISOString();
  const { error } = await admin.from("PlUploadLink").insert({ token, projectId: id, createdBy: me.memberId, expiresAt });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ token, expiresAt });
}
