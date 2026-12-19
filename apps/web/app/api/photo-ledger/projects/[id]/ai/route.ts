import { NextRequest, NextResponse } from "next/server";
import { getMe, getProject } from "@/lib/photo-ledger/server";
import { runAi } from "@/lib/photo-ledger/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/** AI로 빈 칸 채우기 { ids?: string[] } — ids 없으면 아직 AI 안 거친 사진 전부 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { id } = await params;
  if (!(await getProject(me, id))) return NextResponse.json({ error: "공사방을 찾을 수 없습니다" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === "string").slice(0, 300) : undefined;
  const r = await runAi(id, me.workspaceId, ids);
  return NextResponse.json(r, { status: r.error ? 429 : 200 });
}
