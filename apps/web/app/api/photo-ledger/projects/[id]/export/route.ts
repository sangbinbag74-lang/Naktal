import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { createAdminClient } from "@/lib/supabase/server";
import { BUCKET, SHEET_AFTER, SHEET_BEFORE, SHEET_SAFETY, getMe, getProject } from "@/lib/photo-ledger/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

const PER_PAGE = 3;
const ROWS_PER_PHOTO = 4;

const dateKo = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(new Date(iso).toLocaleString("en-US", { timeZone: "Asia/Seoul" }));
  return `${d.getFullYear()}. ${String(d.getMonth() + 1).padStart(2, "0")}. ${String(d.getDate()).padStart(2, "0")}.`;
};

/** 엑셀 시트 이름 규칙: 31자, []:*?/\ 금지, 중복 금지 */
function sheetName(raw: string, used: Set<string>) {
  let s = raw.replace(/[\[\]:*?/\\]/g, " ").trim().slice(0, 28) || "시트";
  let n = 2, out = s;
  while (used.has(out)) out = `${s}(${n++})`;
  used.add(out);
  return out;
}

/** 낙비 기본 양식 엑셀 (시트 = 공종, 쪽당 3장, 사진 + 공종·위치·내용·일자) */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const me = await getMe();
  if (!me) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const { id } = await params;
  const project = await getProject(me, id);
  if (!project) return NextResponse.json({ error: "공사방을 찾을 수 없습니다" }, { status: 404 });

  const admin = createAdminClient();
  const [{ data: wts }, { data: photos }] = await Promise.all([
    admin.from("PlWorkType").select("id, name, kind, sortOrder").eq("projectId", id).order("sortOrder"),
    admin
      .from("PlPhoto")
      .select("id, thumbKey, takenAt, workTypeId, caption, location, sheet, sortOrder")
      .eq("projectId", id)
      .not("sheet", "is", null)
      .order("sortOrder")
      .order("takenAt", { ascending: true, nullsFirst: false }),
  ]);
  const wtName = new Map((wts ?? []).map((w) => [w.id, w.name]));
  const list = photos ?? [];

  // 시트 순서: 착공전 → 공종 순서 → 그 밖 → 안전·환경 → 완공
  const order = [SHEET_BEFORE, ...(wts ?? []).filter((w) => w.kind === "WORK").map((w) => w.name)];
  const extra = [...new Set(list.map((p) => p.sheet as string))].filter((s) => !order.includes(s) && s !== SHEET_SAFETY && s !== SHEET_AFTER);
  const sheets = [...order, ...extra, SHEET_SAFETY, SHEET_AFTER].filter((s) => list.some((p) => p.sheet === s));

  // 문서용 사진(1600px) 받아 오기
  const imgs = new Map<string, Buffer>();
  const queue = list.filter((p) => p.thumbKey);
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const { data } = await admin.storage.from(BUCKET).download(p.thumbKey!.replace(/thumb\.jpg$/, "doc.jpg"));
        if (data) imgs.set(p.id, Buffer.from(await data.arrayBuffer()));
      }
    }),
  );

  const wb = new ExcelJS.Workbook();
  wb.creator = "낙비 naktal.me";
  const used = new Set<string>();
  const thin = { style: "thin" as const, color: { argb: "FF6B7280" } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };

  for (const s of sheets.length ? sheets : ["사진대지"]) {
    const ws = wb.addWorksheet(sheetName(s, used), {
      pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true },
    });
    ws.columns = [{ width: 58 }, { width: 10 }, { width: 32 }];
    const items = list.filter((p) => p.sheet === s);
    let r = 1;
    for (let i = 0; i < Math.max(items.length, 1); i += PER_PAGE) {
      ws.mergeCells(r, 1, r, 3);
      Object.assign(ws.getCell(r, 1), { value: "사 진 대 지" });
      ws.getCell(r, 1).font = { size: 18, bold: true };
      ws.getCell(r, 1).alignment = { horizontal: "center", vertical: "middle" };
      ws.getRow(r).height = 34;
      r++;
      ws.mergeCells(r, 1, r, 3);
      ws.getCell(r, 1).value = `공사명 : ${project.name}`;
      ws.getCell(r, 1).font = { size: 11, bold: true };
      ws.getRow(r).height = 22;
      r++;
      for (const p of items.slice(i, i + PER_PAGE)) {
        const top = r;
        ws.mergeCells(top, 1, top + ROWS_PER_PHOTO - 1, 1);
        ws.getCell(top, 1).border = box;
        const rows: [string, string][] = [
          ["공 종", p.workTypeId ? wtName.get(p.workTypeId) ?? "" : s],
          ["위 치", p.location ?? ""],
          ["내 용", p.caption ?? ""],
          ["일 자", dateKo(p.takenAt)],
        ];
        rows.forEach(([k, v], j) => {
          const row = ws.getRow(top + j);
          row.height = 57;
          const kc = row.getCell(2), vc = row.getCell(3);
          kc.value = k; vc.value = String(v); // 문자열로만 저장 (수식으로 해석되지 않음, 플랜 15-2)
          kc.font = { bold: true }; kc.alignment = { horizontal: "center", vertical: "middle" };
          kc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
          vc.alignment = { vertical: "middle", wrapText: true };
          kc.border = box; vc.border = box;
        });
        const buf = imgs.get(p.id);
        if (buf) {
          const imageId = wb.addImage({ buffer: buf as unknown as ExcelJS.Buffer, extension: "jpeg" });
          ws.addImage(imageId, { tl: { col: 0.08, row: top - 1 + 0.08 }, ext: { width: 400, height: 300 } });
        }
        r += ROWS_PER_PHOTO;
        ws.getRow(r).height = 10;
        r++;
      }
      ws.getRow(r - 1).addPageBreak();
    }
  }

  const out = await wb.xlsx.writeBuffer();
  const fname = encodeURIComponent(`${project.name}_사진대지.xlsx`);
  return new NextResponse(out as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${fname}`,
    },
  });
}
