import { proxyToBackend } from "@/lib/backendFetch";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ userId: string; recurrenceId: string }> },
) {
  const { userId, recurrenceId } = await params;
  return proxyToBackend(
    `/personal-management/${userId}/recurrences/${recurrenceId}/deactivate`,
    { method: "POST" },
  );
}
