import { NextResponse } from "next/server";
import { PRIVATE_HEADERS } from "../../../../lib/auth/access";
import { linkTeacherAccount } from "../../../../lib/teacher-planning/service";

export async function POST(request: Request) {
  const result = await linkTeacherAccount(await request.json().catch(() => null));
  return NextResponse.json(result.ok ? { user_id: result.user_id } : { error: result.error }, {
    status: result.ok ? 200 : result.status, headers: PRIVATE_HEADERS,
  });
}
