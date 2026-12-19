import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { BUCKET, cleanText, getMe, getProject, randomInviteCode } from "@/lib/photo-ledger/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** 작업 화면 데이터: 공사방 + 공종 + 사진(축소본·문서용 서명 URL) + 1회용 링크 */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { id } = await params;
  const project = await getProject(me, id);
  if (!project) return NextResponse.json({ error: "공사방을 찾을 수 없습니다" }, { status: 404 });

  const admin = createAdminClient();
  const [{ data: workTypes }, { data: photos }, { data: links }] = await Promise.all([
    admin.from("PlWorkType").select("id, name, kind, sortOrder").eq("projectId", id).order("sortOrder"),
    admin
      .from("PlPhoto")
      .select("id, thumbKey, origName, takenAt, lat, lng, hasExif, stage, workTypeId, caption, location, aiConfidence, aiAt, editedAt, sheet, sortOrder, uploadToken, createdAt")
      .eq("projectId", id)
      .order("sortOrder")
      .order("takenAt", { ascending: true, nullsFirst: false }),
    admin
      .from("PlUploadLink")
      .select("token, expiresAt, usedAt, senderName, createdAt")
      .eq("projectId", id)
      .order("createdAt", { ascending: false })
      .limit(20),
  ]);

  const list = photos ?? [];
  const paths = list.flatMap((p) => (p.thumbKey ? [p.thumbKey, p.thumbKey.replace(/thumb\.jpg$/, "doc.jpg")] : []));
  const urls = new Map<string, string>();
  for (let i = 0; i < paths.length; i += 500) {
    const { data } = await admin.storage.from(BUCKET).createSignedUrls(paths.slice(i, i + 500), 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return NextResponse.json({
    project,
    workspaceName: me.workspaceName,
    workTypes: workTypes ?? [],
    photos: list.map((p) => ({
      ...p,
      thumbUrl: p.thumbKey ? urls.get(p.thumbKey) ?? null : null,
      docUrl: p.thumbKey ? urls.get(p.thumbKey.replace(/thumb\.jpg$/, "doc.jpg")) ?? null : null,
    })),
    links: links ?? [],
  });
}

/** 공사방 수정 { name?, orderer?, status?, newInviteCode?: true } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { id } = await params;
  if (!(await getProject(me, id))) return NextResponse.json({ error: "공사방을 찾을 수 없습니다" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const n = cleanText(body.name, 120);
    if (!n) return NextResponse.json({ error: "공사명을 넣어 주세요" }, { status: 400 });
    patch.name = n;
  }
  if (body.orderer !== undefined) patch.orderer = cleanText(body.orderer, 120);
  if (body.status === "ACTIVE" || body.status === "DONE") patch.status = body.status;

  const admin = createAdminClient();
  if (body.newInviteCode) {
    for (let t = 0; t < 5; t++) {
      const code = randomInviteCode();
      const { error } = await admin.from("PlProject").update({ ...patch, inviteCode: code }).eq("id", id);
      if (!error) return NextResponse.json({ inviteCode: code });
      if (error.code !== "23505") return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ error: "코드 생성 실패, 다시 시도해 주세요" }, { status: 500 });
  }
  if (Object.keys(patch).length) {
    const { error } = await admin.from("PlProject").update(patch).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
