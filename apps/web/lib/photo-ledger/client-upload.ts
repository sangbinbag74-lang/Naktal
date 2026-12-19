"use client";

import exifr from "exifr";
import { createClient } from "@/lib/supabase/client";

/**
 * 브라우저에서 사진 올리기 (관리자 화면·1회용 링크 공용)
 *  1) 원본 EXIF에서 촬영일·GPS 읽기 (원본 그대로여야 남아 있음 — 카톡은 '원본' 전송 필요)
 *  2) 문서용 1600px · 축소본 512px JPEG 를 브라우저에서 다시 그림 (숨은 내용 제거 효과)
 *  3) 서명 URL 로 저장소에 직접 올림 → 등록
 */

const BUCKET = "photo-ledger";
const CHUNK = 20;
const PARALLEL = 4;

export type Progress = { done: number; total: number; failed: number };

async function resize(file: File, max: number, quality: number): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("변환 실패"))), "image/jpeg", quality));
}

async function readMeta(file: File) {
  try {
    const x = await exifr.parse(file, { pick: ["DateTimeOriginal", "CreateDate", "latitude", "longitude"], gps: true });
    const t: Date | undefined = x?.DateTimeOriginal ?? x?.CreateDate;
    return {
      takenAt: t instanceof Date && !isNaN(t.getTime()) ? t.toISOString() : null,
      lat: typeof x?.latitude === "number" ? x.latitude : null,
      lng: typeof x?.longitude === "number" ? x.longitude : null,
    };
  } catch {
    return { takenAt: null, lat: null, lng: null };
  }
}

type Signed = { photoId: string; orig: { path: string; token: string }; doc: { path: string; token: string }; thumb: { path: string; token: string } };

/** endpoint: 관리자 = /api/photo-ledger/projects/<id>/upload, 링크 = /api/photo-ledger/public/<token> */
export async function uploadPhotos(
  endpoint: string,
  files: File[],
  onProgress: (p: Progress) => void,
  extra: Record<string, unknown> = {},
) {
  const images = files.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
  const supabase = createClient();
  const prog: Progress = { done: 0, total: images.length, failed: 0 };
  onProgress({ ...prog });
  const registered: Record<string, unknown>[] = [];
  const post = async (body: unknown) => {
    const r = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `요청 실패 (${r.status})`);
    return j;
  };

  for (let i = 0; i < images.length; i += CHUNK) {
    const chunk = images.slice(i, i + CHUNK);
    const { signed } = (await post({ action: "sign", files: chunk.map((f) => ({ type: f.type })) })) as { signed: Signed[] };
    const queue = chunk.map((f, k) => [f, signed[k]!] as const);
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let it = queue.shift(); it; it = queue.shift()) {
          const [f, s] = it;
          try {
            const [meta, doc, thumb] = await Promise.all([readMeta(f), resize(f, 1600, 0.85), resize(f, 512, 0.8)]);
            const st = supabase.storage.from(BUCKET);
            const ups = await Promise.all([
              st.uploadToSignedUrl(s.orig.path, s.orig.token, f, { contentType: f.type || "image/jpeg" }),
              st.uploadToSignedUrl(s.doc.path, s.doc.token, doc, { contentType: "image/jpeg" }),
              st.uploadToSignedUrl(s.thumb.path, s.thumb.token, thumb, { contentType: "image/jpeg" }),
            ]);
            const err = ups.find((u) => u.error)?.error;
            if (err) throw err;
            registered.push({ photoId: s.photoId, origPath: s.orig.path, origName: f.name, bytes: f.size, ...meta });
            prog.done++;
          } catch (e) {
            console.error("[photo-ledger upload]", f.name, e);
            prog.failed++;
          }
          onProgress({ ...prog });
        }
      }),
    );
    // 관리자 화면은 묶음마다 등록 (1회용 링크는 마지막에 한 번 — 한 번 등록하면 링크가 닫힘)
    if (!endpoint.includes("/public/") && registered.length) {
      await post({ action: "register", photos: registered.splice(0), ...extra });
    }
  }
  if (registered.length) await post({ action: "register", photos: registered, ...extra });
  return prog;
}
