import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { cleanText, getMe, randomInviteCode } from "@/lib/photo-ledger/server";

export const dynamic = "force-dynamic";

/** 내 회사 공사방 목록 */
export async function GET() {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("PlProject")
    .select("id, name, orderer, status, createdAt, PlPhoto(count)")
    .eq("workspaceId", me.workspaceId)
    .order("createdAt", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const projects = (data ?? []).map((p) => ({
    id: p.id, name: p.name, orderer: p.orderer, status: p.status, createdAt: p.createdAt,
    photoCount: (p.PlPhoto as unknown as { count: number }[])?.[0]?.count ?? 0,
  }));
  return NextResponse.json({ workspaceName: me.workspaceName, projects });
}

/** 공사방 만들기 { name, orderer?, workTypes?: "공종1\n공종2" } */
export async function POST(req: NextRequest) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const name = cleanText(body.name, 120);
  if (!name) return NextResponse.json({ error: "공사명을 넣어 주세요" }, { status: 400 });

  const admin = createAdminClient();
  const id = crypto.randomUUID();
  let inserted = false;
  for (let t = 0; t < 5 && !inserted; t++) {
    const { error } = await admin.from("PlProject").insert({
      id, workspaceId: me.workspaceId, name, orderer: cleanText(body.orderer, 120), inviteCode: randomInviteCode(),
    });
    if (!error) inserted = true;
    else if (error.code !== "23505") return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!inserted) return NextResponse.json({ error: "초대 코드 생성 실패, 다시 시도해 주세요" }, { status: 500 });
  await admin.from("PlProjectMember").insert({ projectId: id, memberId: me.memberId, role: "ADMIN" });

  const names = String(body.workTypes ?? "")
    .split(/[\n,]/)
    .map((s) => cleanText(s, 40))
    .filter((s): s is string => !!s);
  const uniq = [...new Set(names)].slice(0, 60);
  if (uniq.length) {
    await admin.from("PlWorkType").insert(
      uniq.map((n, i) => ({ id: crypto.randomUUID(), projectId: id, name: n, kind: /안전|환경/.test(n) ? "SAFETY" : "WORK", sortOrder: i })),
    );
  }
  return NextResponse.json({ id });
}
