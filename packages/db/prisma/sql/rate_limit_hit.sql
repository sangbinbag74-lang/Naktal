-- 원자적 속도 제한 카운터 (2026-12-15)
-- 기존 lib/rate-limit.ts 는 "읽기 → +1 쓰기" 를 따로 해서 동시 요청 시 카운트가 유실됐다
-- (실측: 동시 150건 → 56건만 집계). 한 문장 UPSERT 로 증가와 창 초기화를 함께 처리한다.
-- RateLimit.resetAt / updatedAt 은 timestamp without time zone 이며 UTC 벽시계로 저장되어 있다.
-- 추가만 하는 함수라 기존 테이블·데이터는 변경하지 않는다.

CREATE OR REPLACE FUNCTION public.rate_limit_hit(p_key text, p_limit integer, p_window_sec integer)
RETURNS TABLE (allowed boolean, hit_count integer, reset_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamp := (now() AT TIME ZONE 'utc');
  v_count integer;
  v_reset timestamp;
BEGIN
  INSERT INTO "RateLimit" (id, key, count, "resetAt", "updatedAt")
  VALUES (gen_random_uuid()::text, p_key, 1, v_now + make_interval(secs => p_window_sec), v_now)
  ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN "RateLimit"."resetAt" <= v_now THEN 1 ELSE "RateLimit".count + 1 END,
    "resetAt" = CASE WHEN "RateLimit"."resetAt" <= v_now
                     THEN v_now + make_interval(secs => p_window_sec)
                     ELSE "RateLimit"."resetAt" END,
    "updatedAt" = v_now
  RETURNING "RateLimit".count, "RateLimit"."resetAt" INTO v_count, v_reset;

  RETURN QUERY SELECT v_count <= p_limit, v_count, (v_reset AT TIME ZONE 'utc');
END;
$$;

-- 공개 anon 키로 남의 카운터를 올려 차단시키는 악용 방지: service_role 만 실행
REVOKE ALL ON FUNCTION public.rate_limit_hit(text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rate_limit_hit(text, integer, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(text, integer, integer) TO service_role;
