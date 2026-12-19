import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { BUCKET, STAGES, cleanText, getMe, getProject } from "@/lib/photo-ledger/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const NEAR_M = 30;

async function own(id: string) {
  const me = await getMe();
  if (!me) return { error: NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 }) };
  const admin = createAdminClient();
  const { data: photo } = await admin.from("PlPhoto").select("id, projectId, lat, lng, storageKey, thumbKey").eq("id", id).maybeSingle();
  if (!photo || !(await getProject(me, photo.projectId))) return { error: NextResponse.json({ error: "사진을 찾을 수 없습니다" }, { status: 404 }) };
  return { admin, photo };
}

/**
 * 칸 고치기 { stage?, workTypeId?, caption?, location?, sheet?, sortOrder?, takenAt? }
 *  - 고친 칸은 노란색 해제 (aiConfidence = 1)
 *  - 위치를 적으면 30m 안에서 찍힌, 위치가 빈 사진에도 같이 채움 (같은 곳을 매번 적지 않게)
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const r = await own(id);
  if ("error" in r) return r.error;
  const { admin, photo } = r;
  const body = await req.json().catch(() => ({}));
  const patch: Record<string, unknown> = {};
  if (body.stage !== undefined) patch.stage = (STAGES as readonly string[]).includes(body.stage) ? body.stage : null;
  if (body.workTypeId !== undefined) {
    if (body.workTypeId === null) patch.workTypeId = null;
    else {
      const { data: wt } = await admin.from("PlWorkType").select("id").eq("id", body.workTypeId).eq("projectId", photo.projectId).maybeSingle();
      if (!wt) return NextResponse.json({ error: "공종을 찾을 수 없습니다" }, { status: 400 });
      patch.workTypeId = wt.id;
    }
  }
  if (body.caption !== undefined) patch.caption = cleanText(body.caption, 100);
  if (body.location !== undefined) patch.location = cleanText(body.location, 100);
  if (body.sheet !== undefined) patch.sheet = body.sheet === null ? null : cleanText(body.sheet, 40);
  if (typeof body.sortOrder === "number") patch.sortOrder = Math.round(body.sortOrder);
  if (body.takenAt !== undefined) {
    const d = body.takenAt ? new Date(body.takenAt) : null;
    patch.takenAt = d && !isNaN(d.getTime()) ? d.toISOString() : null;
  }
  const edited = ["stage", "workTypeId", "caption", "location", "takenAt"].some((k) => k in patch);
  if (edited) { patch.editedAt = new Date().toISOString(); patch.aiConfidence = 1; }
  if (!Object.keys(patch).length) return NextResponse.json({ ok: true, filled: [] });

  const { error } = await admin.from("PlPhoto").update(patch).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let filled: string[] = [];
  if (typeof patch.location === "string" && photo.lat != null && photo.lng != null) {
    const dLat = NEAR_M / 111_000, dLng = NEAR_M / (111_000 * Math.cos((photo.lat * Math.PI) / 180));
    const { data: near } = await admin
      .from("PlPhoto")
      .select("id")
      .eq("projectId", photo.projectId)
      .is("location", null)
      .gte("lat", photo.lat - dLat).lte("lat", photo.lat + dLat)
      .gte("lng", photo.lng - dLng).lte("lng", photo.lng + dLng);
    filled = (near ?? []).map((n) => n.id).filter((x) => x !== id);
    if (filled.length) await admin.from("PlPhoto").update({ location: patch.location }).in("id", filled);
  }
  return NextResponse.json({ ok: true, filled });
}

/** 사진 지우기 (잘못 올린 사진) — 저장소 파일 3개도 같이 지움 */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const r = await own(id);
  if ("error" in r) return r.error;
  const { admin, photo } = r;
  const keys = [photo.storageKey, photo.thumbKey, photo.thumbKey?.replace(/thumb\.jpg$/, "doc.jpg")].filter((k): k is string => !!k);
  await admin.storage.from(BUCKET).remove(keys);
  const { error } = await admin.from("PlPhoto").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
