import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/admin";

export const config = { matcher: ["/dashboard/:path*"] };

export function proxy(request: NextRequest) {
  if (isAdmin(request.headers.get("authorization"))) return NextResponse.next();
  return new NextResponse("Sign in to open the dashboard.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Dashboard", charset="UTF-8"' },
  });
}
