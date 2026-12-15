import LandingPage from "./landing-page";

/**
 * 홈 = 정적 페이지 (2026-12-15 박상빈님 승인 — 홈 로딩 개선)
 *  - 로그인 확인은 proxy.ts 에서 처리 (로그인 사용자 "/" → /dashboard).
 *  - 여기서 supabase.auth.getUser() 를 부르면 매 요청 서버 렌더(no-store)가 되어 첫 접속 2초+.
 */
export const dynamic = "force-static";

export default function HomePage() {
  return <LandingPage />;
}
