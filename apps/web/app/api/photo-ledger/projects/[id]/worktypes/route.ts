import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { cleanText, getMe, getProject } from "@/lib/photo-ledger/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** 공종(= 시트) 추가 { names: "공종1\n공종2" | string[] } */
export async function POST(req: NextRequest, { params }: Ctx) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { id } = await params;
  if (!(await getProject(me, id))) return NextResponse.json({ error: "공사방을 찾을 수 없습니다" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const raw: unknown[] = Array.isArray(body.names) ? body.names : String(body.names ?? "").split(/[\n,]/);
  const names = [...new Set(raw.map((s) => cleanText(s, 40)).filter((s): s is string => !!s))].slice(0, 60);
  if (!names.length) return NextResponse.json({ error: "공종 이름을 넣어 주세요" }, { status: 400 });

  const admin = createAdminClient();
  const { data: cur } = await admin.from("PlWorkType").select("sortOrder").eq("projectId", id).order("sortOrder", { ascending: false }).limit(1);
  const start = (cur?.[0]?.sortOrder ?? -1) + 1;
  const { error } = await admin.from("PlWorkType").upsert(
    names.map((n, i) => ({ id: crypto.randomUUID(), projectId: id, name: n, kind: /안전|환경/.test(n) ? "SAFETY" : "WORK", sortOrder: start + i })),
    { onConflict: "projectId,name", ignoreDuplicates: true },
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
