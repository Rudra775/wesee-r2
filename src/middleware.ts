import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  const { method, nextUrl } = request;
  const start = Date.now();

  console.log(`--> ${method} ${nextUrl.pathname}${nextUrl.search ? nextUrl.search : ""}`);

  const response = NextResponse.next();

  // Log duration via response header (readable in server console on response)
  response.headers.set("X-Response-Time", `${Date.now() - start}ms`);
  console.log(`<-- ${method} ${nextUrl.pathname} (${Date.now() - start}ms)`);

  return response;
}

export const config = {
  matcher: "/api/:path*",
};