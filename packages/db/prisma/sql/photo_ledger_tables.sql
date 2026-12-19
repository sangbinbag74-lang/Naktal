-- 사진대지 전용 테이블 (2026-12-18 초안 — ⚠️ 박상빈님 승인 전 실행 금지)
-- 근거: PLAN-photo-ledger-20261215.md 13절 (기존 User 미변경 + 사진대지 전용 신규 테이블)
--       + 12/15 시안 확정: 초대 코드(6자리, 공사방별) / 1회용 업로드 링크(한 번 올리면 닫힘·24시간 만료)
-- 실행: Supabase Dashboard → SQL Editor → 붙여넣기 → RUN
-- 추가만 한다 (기존 테이블·데이터 변경 없음). 모두 IF NOT EXISTS 라 중복 실행 안전.
-- 모든 테이블 RLS 켬 + 정책 없음 = anon/로그인 키로는 접근 불가, 서버(service role)만 읽고 씀.

-- 사람 (카카오 로그인 단위). 기존 낙비 회원이면 linkedUserId 로 연결
CREATE TABLE IF NOT EXISTS "PlMember" (
  "id"            TEXT PRIMARY KEY,
  "supabaseId"    TEXT NOT NULL UNIQUE,
  "kakaoId"       TEXT UNIQUE,
  "name"          TEXT NOT NULL,
  "phone"         TEXT,
  "linkedUserId"  TEXT UNIQUE REFERENCES "User"("id") ON DELETE SET NULL,
  "locationConsentAt" TIMESTAMP(3),          -- 위치정보 수집 동의 (위치정보법)
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 회사 공간
CREATE TABLE IF NOT EXISTS "PlWorkspace" (
  "id"            TEXT PRIMARY KEY,
  "name"          TEXT NOT NULL,
  "ownerMemberId" TEXT NOT NULL REFERENCES "PlMember"("id"),
  "bizNo"         TEXT,                      -- 회사 인증 시에만, 인증된 것만 유일
  "verifiedAt"    TIMESTAMP(3),
  "plan"          TEXT NOT NULL DEFAULT 'FREE',   -- FREE(월 100장) / STANDARD(월 1,000장) / UNLIMITED(하루 3,000장)
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "PlWorkspace_bizNo_verified_key"
  ON "PlWorkspace"("bizNo") WHERE "verifiedAt" IS NOT NULL;
-- 미인증 = 카카오 계정 1개당 무료 회사 1개
CREATE UNIQUE INDEX IF NOT EXISTS "PlWorkspace_owner_unverified_key"
  ON "PlWorkspace"("ownerMemberId") WHERE "verifiedAt" IS NULL;

CREATE TABLE IF NOT EXISTS "PlWorkspaceMember" (
  "workspaceId" TEXT NOT NULL REFERENCES "PlWorkspace"("id") ON DELETE CASCADE,
  "memberId"    TEXT NOT NULL REFERENCES "PlMember"("id") ON DELETE CASCADE,
  "role"        TEXT NOT NULL DEFAULT 'ADMIN',   -- OWNER / ADMIN
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("workspaceId", "memberId")
);

-- 공사방
CREATE TABLE IF NOT EXISTS "PlProject" (
  "id"          TEXT PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "PlWorkspace"("id") ON DELETE CASCADE,
  "name"        TEXT NOT NULL,
  "orderer"     TEXT,                        -- 발주처
  "annId"       TEXT,                        -- 낙찰 공고 연동 (선택)
  "status"      TEXT NOT NULL DEFAULT 'ACTIVE',  -- ACTIVE / DONE
  "inviteCode"  TEXT UNIQUE,                 -- 6자리 초대 코드. "새 코드로 바꾸기" = 값 교체 (이미 들어온 사람은 유지)
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "PlProject_workspaceId_idx" ON "PlProject"("workspaceId");

CREATE TABLE IF NOT EXISTS "PlProjectMember" (
  "projectId" TEXT NOT NULL REFERENCES "PlProject"("id") ON DELETE CASCADE,
  "memberId"  TEXT NOT NULL REFERENCES "PlMember"("id") ON DELETE CASCADE,
  "role"      TEXT NOT NULL DEFAULT 'WORKER',   -- ADMIN / WORKER
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("projectId", "memberId")
);

-- 1회용 업로드 링크 (앱 없는 협력업체·감리용). 한 번 올리면 usedAt 기록 = 닫힘, 안 쓰면 expiresAt 만료
CREATE TABLE IF NOT EXISTS "PlUploadLink" (
  "token"       TEXT PRIMARY KEY,            -- 추측 불가 랜덤 (URL /u/<token>)
  "projectId"   TEXT NOT NULL REFERENCES "PlProject"("id") ON DELETE CASCADE,
  "createdBy"   TEXT NOT NULL REFERENCES "PlMember"("id"),
  "expiresAt"   TIMESTAMP(3) NOT NULL,
  "usedAt"      TIMESTAMP(3),
  "senderName"  TEXT,                        -- 올린 사람이 적은 이름 (선택)
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "PlUploadLink_projectId_idx" ON "PlUploadLink"("projectId");

-- 현장 (공사방 안 위치 묶음)
CREATE TABLE IF NOT EXISTS "PlSite" (
  "id"        TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES "PlProject"("id") ON DELETE CASCADE,
  "name"      TEXT NOT NULL,
  "address"   TEXT,
  "lat"       DOUBLE PRECISION,
  "lng"       DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS "PlSite_projectId_idx" ON "PlSite"("projectId");

-- 내역서에서 뽑은 공종 목록 (AI 출력 enum 후보 = 엑셀 공종 드롭다운)
CREATE TABLE IF NOT EXISTS "PlWorkType" (
  "id"        TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES "PlProject"("id") ON DELETE CASCADE,
  "name"      TEXT NOT NULL,                 -- 길이 상한은 앱에서 (플랜 15-2)
  "kind"      TEXT NOT NULL DEFAULT 'WORK',  -- WORK / SAFETY / ENV
  "sortOrder" INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS "PlWorkType_project_name_key" ON "PlWorkType"("projectId", "name");

-- 사진
CREATE TABLE IF NOT EXISTS "PlPhoto" (
  "id"            TEXT PRIMARY KEY,
  "projectId"     TEXT NOT NULL REFERENCES "PlProject"("id") ON DELETE CASCADE,
  "siteId"        TEXT REFERENCES "PlSite"("id") ON DELETE SET NULL,
  "uploaderId"    TEXT REFERENCES "PlMember"("id") ON DELETE SET NULL,   -- 앱 사용자
  "uploadToken"   TEXT REFERENCES "PlUploadLink"("token") ON DELETE SET NULL, -- 1회용 링크로 온 사진
  "storageKey"    TEXT NOT NULL,             -- 원본 (저장소 키)
  "thumbKey"      TEXT,                      -- 축소본
  "origName"      TEXT,
  "bytes"         INTEGER,
  "takenAt"       TIMESTAMP(3),              -- EXIF 촬영일 (없으면 NULL)
  "lat"           DOUBLE PRECISION,
  "lng"           DOUBLE PRECISION,
  "hasExif"       BOOLEAN NOT NULL DEFAULT false,
  "stage"         TEXT,                      -- BEFORE / DURING / AFTER
  "workTypeId"    TEXT REFERENCES "PlWorkType"("id") ON DELETE SET NULL,
  "caption"       TEXT,                      -- 내용 한 줄
  "location"      TEXT,                      -- 위치
  "aiConfidence"  REAL,                      -- 낮으면 엑셀 화면에서 노란 칸
  "aiAt"          TIMESTAMP(3),
  "editedAt"      TIMESTAMP(3),              -- 사람이 고친 시각 (다음 판단 때 예시로 씀)
  "sheet"         TEXT,                      -- 사진대지 시트(폴더) 이름. NULL = 아직 안 넣은 사진
  "sortOrder"     INTEGER NOT NULL DEFAULT 0,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "PlPhoto_project_sheet_idx" ON "PlPhoto"("projectId", "sheet", "sortOrder");
CREATE INDEX IF NOT EXISTS "PlPhoto_project_taken_idx" ON "PlPhoto"("projectId", "takenAt");

-- AI 사용량 (회사 + 날짜 단위, 원자적 증가). 월 합계는 날짜 범위 합산
CREATE TABLE IF NOT EXISTS "PlAiUsage" (
  "workspaceId" TEXT NOT NULL REFERENCES "PlWorkspace"("id") ON DELETE CASCADE,
  "day"         DATE NOT NULL,
  "photos"      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("workspaceId", "day")
);

ALTER TABLE "PlMember"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlWorkspace"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlWorkspaceMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlProject"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlProjectMember"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlUploadLink"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlSite"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlWorkType"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlPhoto"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlAiUsage"         ENABLE ROW LEVEL SECURITY;

-- AI 사용량 원자적 증가 + 한도 확인 (rate_limit_hit 와 같은 방식)
CREATE OR REPLACE FUNCTION public.pl_ai_usage_hit(p_workspace text, p_count integer, p_limit integer, p_month boolean)
RETURNS TABLE (allowed boolean, used integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  v_used integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('pl_ai_' || p_workspace));
  SELECT COALESCE(SUM(photos), 0) INTO v_used FROM "PlAiUsage"
   WHERE "workspaceId" = p_workspace
     AND day >= CASE WHEN p_month THEN date_trunc('month', v_day)::date ELSE v_day END;
  IF v_used + p_count > p_limit THEN
    RETURN QUERY SELECT false, v_used;
    RETURN;
  END IF;
  INSERT INTO "PlAiUsage" ("workspaceId", day, photos) VALUES (p_workspace, v_day, p_count)
  ON CONFLICT ("workspaceId", day) DO UPDATE SET photos = "PlAiUsage".photos + p_count;
  RETURN QUERY SELECT true, v_used + p_count;
END;
$$;
