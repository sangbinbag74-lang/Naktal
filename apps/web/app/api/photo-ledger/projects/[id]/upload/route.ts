import { NextRequest, NextResponse, after } from "next/server";
import { getMe, getProject } from "@/lib/photo-ledger/server";
import { registerPhotos, signUploads } from "@/lib/photo-ledger/upload";
import { runAi } from "@/lib/photo-ledger/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/**
 * 관리자 사진 올리기
 *  { action: "sign", files: [{type}] }        → 서명 업로드 URL
 *  { action: "register", photos: [...] }      → 등록 후 응답 뒤 AI 자동 작성
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { id } = await params;
  if (!(await getProject(me, id))) return NextResponse.json({ error: "공사방을 찾을 수 없습니다" }, { status: 404 });
  const body = await req.json().catch(() => ({}));

  if (body.action === "sign") {
    if (!Array.isArray(body.files) || !body.files.length) return NextResponse.json({ error: "사진이 없습니다" }, { status: 400 });
    return NextResponse.json({ signed: await signUploads(id, body.files) });
  }
  if (body.action === "register") {
    if (!Array.isArray(body.photos)) return NextResponse.json({ error: "사진이 없습니다" }, { status: 400 });
    const ids = await registerPhotos(id, body.photos, { uploaderId: me.memberId });
    if (ids.length && body.autoAi !== false) after(() => runAi(id, me.workspaceId, ids).then(() => undefined));
    return NextResponse.json({ ids });
  }
  return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
}
