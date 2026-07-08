import { NextResponse } from "next/server";

/**
 * Wraps an API route handler with consistent error handling and logging.
 * Eliminates the copy-pasted try/catch in every route.
 *
 * Usage:
 *   export function GET(req: NextRequest) {
 *     return withHandler(async () => {
 *       // your logic — throw on error, return NextResponse on success
 *     });
 *   }
 */
export async function withHandler(
  fn: () => Promise<NextResponse>
): Promise<NextResponse> {
  try {
    return await fn();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[API Error]", message, err);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 }
    );
  }
}