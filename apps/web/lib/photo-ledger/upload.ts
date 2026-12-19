import { createAdminClient } from "@/lib/supabase/server";
import { BUCKET, cleanText } from "./server";

/**
 * 사진 올리기 공통 (관리자 화면 + 1회용 링크)
 *  1) sign: 사진마다 저장 위치 3개(원본·문서용 1600px·축소본 512px) 서명 업로드 URL 발급
 *  2) 브라우저가 저장소로 직접 올림 (웹 서버 거치지 않음)
 *  3) register: 촬영일·GPS(브라우저에서 원본 EXIF로 읽은 값)와 함께 사진 등록
 * 원본은 비공개 버킷에만 두고 화면·엑셀에는 브라우저가 다시 그린(재인코딩) 축소본·문서용만 쓴다.
 */

const ORIG_EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/heif": "heif", "image/webp": "webp",
};
export const MAX_FILES_PER_CALL = 100;

export type SignedPhoto = {
  photoId: string;
  orig: { path: string; token: string };
  doc: { path: string; token: string };
  thumb: { path: string; token: string };
};

export async function signUploads(projectId: string, files: { type?: string }[]): Promise<SignedPhoto[]> {
  const admin = createAdminClient();
  const st = admin.storage.from(BUCKET);
  return Promise.all(
    files.slice(0, MAX_FILES_PER_CALL).map(async (f) => {
      const photoId = crypto.randomUUID();
      const ext = ORIG_EXT[f.type ?? ""] ?? "jpg";
      const base = `${projectId}/${photoId}`;
      const mk = async (name: string) => {
        const { data, error } = await st.createSignedUploadUrl(`${base}/${name}`);
        if (error || !data) throw new Error(`서명 실패: ${error?.message}`);
        return { path: data.path, token: data.token };
      };
      const [orig, doc, thumb] = await Promise.all([mk(`orig.${ext}`), mk("doc.jpg"), mk("thumb.jpg")]);
      return { photoId, orig, doc, thumb };
    }),
  );
}

export type RegisterItem = {
  photoId: string;
  origPath: string;
  origName?: string;
  bytes?: number;
  takenAt?: string | null;
  lat?: number | null;
  lng?: number | null;
};

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export async function registerPhotos(
  projectId: string,
  items: RegisterItem[],
  who: { uploaderId?: string; uploadToken?: string },
) {
  const admin = createAdminClient();
  const st = admin.storage.from(BUCKET);
  const one = async (it: RegisterItem): Promise<Record<string, unknown> | null> => {
    if (typeof it.photoId !== "string" || !/^[0-9a-f-]{36}$/.test(it.photoId)) return null;
    const base = `${projectId}/${it.photoId}`;
    if (typeof it.origPath !== "string" || !it.origPath.startsWith(`${base}/orig.`)) return null;
    // 축소본이 실제 JPEG 인지 파일 앞부분으로 확인 (플랜 15-1 매직 바이트)
    const { data: blob } = await st.download(`${base}/thumb.jpg`);
    if (!blob || !isJpeg(new Uint8Array(await blob.slice(0, 3).arrayBuffer()))) return null;

    const taken = it.takenAt ? new Date(it.takenAt) : null;
    const okNum = (v: unknown, lo: number, hi: number) => (typeof v === "number" && v >= lo && v <= hi ? v : null);
    const lat = okNum(it.lat, -90, 90), lng = okNum(it.lng, -180, 180);
    return {
      id: it.photoId,
      projectId,
      uploaderId: who.uploaderId ?? null,
      uploadToken: who.uploadToken ?? null,
      storageKey: it.origPath,
      thumbKey: `${base}/thumb.jpg`,
      origName: cleanText(it.origName, 120),
      bytes: typeof it.bytes === "number" ? Math.round(it.bytes) : null,
      takenAt: taken && !isNaN(taken.getTime()) ? taken.toISOString() : null,
      lat,
      lng,
      hasExif: !!taken,
    };
  };
  const rows = (await Promise.all(items.slice(0, MAX_FILES_PER_CALL).map(one))).filter(
    (r): r is Record<string, unknown> => !!r,
  );
  if (!rows.length) return [];
  const { error } = await admin.from("PlPhoto").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new Error(`사진 등록 실패: ${error.message}`);
  return rows.map((r) => r.id as string);
}
