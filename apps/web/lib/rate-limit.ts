/**
 * API 속도 제한 헬퍼
 * Supabase RateLimit 테이블 기반 (Redis 없이 동작)
 *
 * 사용:
 *   const { allowed, remaining } = await rateLimit(req, "recommend", 10, 60);
 *   if (!allowed) return NextResponse.json({ error: "Too Many Requests" }, { status: 429, headers: { "Retry-After": "60" } });
 */

import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
}

/**
 * @param key     고유 키 (예: `${userId}:recommend`, `${ip}:auth`)
 * @param limit   허용 횟수
 * @param windowSec 시간 창 (초)
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowSec: number,
): Promise<RateLimitResult> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );

  // 원자적 카운터 우선 (packages/db/prisma/sql/rate_limit_hit.sql). 동시 요청에도 유실 없음.
  // 함수가 아직 없거나 오류면 아래 기존 방식으로 진행한다.
  const { data: rpcRows, error: rpcErr } = await supabase.rpc("rate_limit_hit", {
    p_key: key, p_limit: limit, p_window_sec: windowSec,
  });
  const row = Array.isArray(rpcRows) ? (rpcRows[0] as { allowed?: boolean; hit_count?: number; reset_at?: string } | undefined) : undefined;
  if (!rpcErr && row && typeof row.allowed === "boolean" && typeof row.hit_count === "number" && row.reset_at) {
    return {
      allowed: row.allowed,
      remaining: Math.max(0, limit - row.hit_count),
      resetAt: new Date(row.reset_at),
    };
  }

  const now = new Date();
  const resetAt = new Date(now.getTime() + windowSec * 1000);

  const { data: existing } = await supabase
    .from("RateLimit")
    .select("id,count,resetAt")
    .eq("key", key)
    .maybeSingle();

  // 만료된 레코드 또는 없는 경우 → 새로 시작
  // ⚠️ id, updatedAt 명시 필수 — Prisma @default(cuid()) / @updatedAt 은 client-side, Supabase JS 는 명시 필요
  if (!existing || new Date(existing.resetAt) <= now) {
    await supabase.from("RateLimit").upsert(
      { id: randomUUID(), key, count: 1, resetAt: resetAt.toISOString(), updatedAt: now.toISOString() },
      { onConflict: "key" },
    );
    return { allowed: true, remaining: limit - 1, resetAt };
  }

  // 한도 초과
  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: new Date(existing.resetAt) };
  }

  // 카운트 증가
  await supabase
    .from("RateLimit")
    .update({ count: existing.count + 1, updatedAt: now.toISOString() })
    .eq("key", key);

  return {
    allowed: true,
    remaining: limit - existing.count - 1,
    resetAt: new Date(existing.resetAt),
  };
}

/** IP 추출 (Vercel 환경) */
export function getClientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    "unknown"
  );
}
