import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { rateLimit, getClientIp } from "@/lib/rate-limit";

/**
 * Naktal.me 라우트 가드 — 박상빈님 5/20 CLAUDE.md L7 명시 보호 라우트
 * /dashboard, /admin 외 추가: /folder, /history, /profile, /alerts, /realtime, /pricing, /settings,
 * /strategy, /bid-request, /bid-result
 */
const PROTECTED_PATHS = [
  "/dashboard",
  "/folder",
  "/history",
  "/profile",
  "/alerts",
  "/realtime",
  "/pricing",
  "/settings",
  "/strategy",
  "/bid-request",
  "/bid-result",
];

/**
 * 과다 조회 차단 (2026-12-15 박상빈님 지시 — 전 기능 무료 개방 + 공격성 조회만 막는다)
 *  - 대상: /api/* 만. 페이지는 제외 (검색엔진·AI 크롤러 유입 보호).
 *  - 키: 로그인 = user.id / 비로그인 = IP. 분당 + 일일 두 창.
 *  - 제외: cron·admin·auth·결제·웹훅·서버간 알림 / CRON_SECRET Bearer / 내부 ML 호출(X-API-Key)
 *  - DB 오류 시 통과시킨다 (정상 사용자 차단보다 일시 미적용이 낫다).
 */
const API_LIMIT = {
  user: { perMin: 120, perDay: 5000 },
  anon: { perMin: 60, perDay: 1500 },
};
const API_LIMIT_EXEMPT = [
  "/api/cron/",
  "/api/admin/",
  "/api/auth/",
  "/api/payment/",
  "/api/webhook",
  "/api/alerts/notify",
  "/api/alerts/bid-won",
];

function isInternalCall(request: NextRequest): boolean {
  const cron = process.env.CRON_SECRET;
  if (cron && request.headers.get("authorization") === `Bearer ${cron}`) return true;
  const mlKey = process.env.ML_API_KEY;
  if (mlKey && request.headers.get("x-api-key") === mlKey) return true;
  // ML_API_KEY 미설정 환경에서는 서버간 ML 호출을 구분할 수 없으므로 ML 경로는 제한하지 않는다
  if (!mlKey && request.nextUrl.pathname.startsWith("/api/ml-predict")) return true;
  return false;
}

async function apiOverLimit(request: NextRequest, userId: string | null): Promise<NextResponse | null> {
  const path = request.nextUrl.pathname;
  if (!path.startsWith("/api/")) return null;
  if (API_LIMIT_EXEMPT.some((p) => path.startsWith(p))) return null;
  if (isInternalCall(request)) return null;

  const who = userId ? `u:${userId}` : `ip:${getClientIp(request)}`;
  const lim = userId ? API_LIMIT.user : API_LIMIT.anon;
  try {
    const [m, d] = await Promise.all([
      rateLimit(`api-min:${who}`, lim.perMin, 60),
      rateLimit(`api-day:${who}`, lim.perDay, 86400),
    ]);
    const hit = !m.allowed ? m : !d.allowed ? d : null;
    if (!hit) return null;
    const retry = Math.max(1, Math.ceil((hit.resetAt.getTime() - Date.now()) / 1000));
    console.error(`[rate-limit] 차단 ${who} ${path} (${!m.allowed ? "분당" : "일일"})`);
    return NextResponse.json(
      { error: "요청이 너무 많습니다. 잠시 후 다시 시도해주세요.", code: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": String(retry) } },
    );
  } catch (err) {
    console.error("[rate-limit] 확인 실패 — 통과 처리", err);
    return null;
  }
}

/** 단계별 소요시간 → Server-Timing 헤더 (2026-12-15 속도 원인 측정용, 값만 노출) */
function timed(res: NextResponse, marks: [string, number][]): NextResponse {
  res.headers.set("Server-Timing", marks.map(([n, d]) => `${n};dur=${d.toFixed(0)}`).join(", "));
  return res;
}

export async function proxy(request: NextRequest) {
  const tStart = performance.now();
  const marks: [string, number][] = [];
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();
  marks.push(["px_auth", performance.now() - tStart]);

  const pathname = request.nextUrl.pathname;

  const tRl = performance.now();
  const limited = await apiOverLimit(request, user?.id ?? null);
  marks.push(["px_ratelimit", performance.now() - tRl]);
  if (limited) return limited;

  // 비로그인 사용자가 보호된 경로 접근 시 /login redirect
  // /admin 경로는 naktal_admin 쿠키가 있으면 admin layout이 자체 검증하므로 통과
  const hasAdminCookie = request.cookies.has("naktal_admin");
  const isAdminPath = pathname.startsWith("/admin") && pathname !== "/admin-login";
  const isProtectedPath = PROTECTED_PATHS.some((p) => pathname.startsWith(p));
  if (!user && (isProtectedPath || (isAdminPath && !hasAdminCookie))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // 로그인 사용자가 / · /login · /signup 접근 시 /dashboard redirect
  // ("/" 는 홈이 정적 페이지가 되면서 page.tsx 대신 여기서 처리 — 2026-12-15)
  if (user && (pathname === "/" || pathname === "/login" || pathname === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  // /admin 경로: isAdmin 여부 확인
  if (user && pathname.startsWith("/admin")) {
    const { data: dbUser } = await supabase
      .from("User")
      .select("isAdmin,isActive")
      .eq("supabaseId", user.id)
      .single();

    const u = dbUser as { isAdmin?: boolean; isActive?: boolean } | null;
    if (!u?.isAdmin || u?.isActive === false) {
      const url = request.nextUrl.clone();
      url.pathname = "/dashboard";
      return NextResponse.redirect(url);
    }
  }

  marks.push(["px_total", performance.now() - tStart]);
  return timed(supabaseResponse, marks);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
