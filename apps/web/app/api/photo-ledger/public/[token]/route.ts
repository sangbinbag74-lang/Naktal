import { NextRequest, NextResponse, after } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { cleanText } from "@/lib/photo-ledger/server";
import { registerPhotos, signUploads } from "@/lib/photo-ledger/upload";
import { runAi } from "@/lib/photo-ledger/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ token: string }> };

/** 로그인 없는 1회용 업로드 링크 (/u/<token>) */
async function load(token: string) {
  if (!/^[A-Z0-9]{12}$/.test(token)) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("PlUploadLink")
    .select("token, projectId, expiresAt, usedAt, PlProject(name, workspaceId, PlWorkspace(name))")
    .eq("token", token)
    .maybeSingle();
  if (!data) return null;
  const p = data.PlProject as unknown as { name: string; workspaceId: string; PlWorkspace: { name: string } | null } | null;
  return {
    admin,
    projectId: data.projectId as string,
    workspaceId: p?.workspaceId ?? "",
    projectName: p?.name ?? "",
    workspaceName: p?.PlWorkspace?.name ?? "",
    expired: new Date(data.expiresAt).getTime() < Date.now(),
    used: !!data.usedAt,
    expiresAt: data.expiresAt as string,
  };
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  const l = await load(token);
  if (!l) return NextResponse.json({ state: "none" }, { status: 404 });
  return NextResponse.json({
    state: l.used ? "used" : l.expired ? "expired" : "open",
    workspaceName: l.workspaceName,
    projectName: l.projectName,
    expiresAt: l.expiresAt,
  });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  const l = await load(token);
  if (!l) return NextResponse.json({ error: "없는 링크입니다" }, { status: 404 });
  if (l.used) return NextResponse.json({ error: "이미 사진을 보낸 링크입니다" }, { status: 410 });
  if (l.expired) return NextResponse.json({ error: "시간이 지나 닫힌 링크입니다" }, { status: 410 });
  const body = await req.json().catch(() => ({}));

  if (body.action === "sign") {
    if (!Array.isArray(body.files) || !body.files.length) return NextResponse.json({ error: "사진이 없습니다" }, { status: 400 });
    return NextResponse.json({ signed: await signUploads(l.projectId, body.files) });
  }

  if (body.action === "register") {
    if (!Array.isArray(body.photos) || !body.photos.length) return NextResponse.json({ error: "사진이 없습니다" }, { status: 400 });
    const now = new Date().toISOString();
    // 한 번만: 아직 안 쓴 링크일 때만 닫으면서 진행 (동시에 두 번 눌러도 한 번만 통과)
    const { data: claimed } = await l.admin
      .from("PlUploadLink")
      .update({ usedAt: now, senderName: cleanText(body.senderName, 40) })
      .eq("token", token)
      .is("usedAt", null)
      .gt("expiresAt", now)
      .select("token");
    if (!claimed?.length) return NextResponse.json({ error: "이미 사진을 보낸 링크입니다" }, { status: 410 });
    try {
      const ids = await registerPhotos(l.projectId, body.photos, { uploadToken: token });
      if (!ids.length) throw new Error("등록된 사진 없음");
      after(() => runAi(l.projectId, l.workspaceId, ids).then(() => undefined));
      return NextResponse.json({ count: ids.length });
    } catch (e) {
      await l.admin.from("PlUploadLink").update({ usedAt: null }).eq("token", token);
      console.error("[photo-ledger public]", (e as Error).message);
      return NextResponse.json({ error: "사진을 받지 못했습니다. 다시 보내 주세요" }, { status: 500 });
    }
  }
  return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });
}
