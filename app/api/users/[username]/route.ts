import { connection } from "next/server";
import { loadPublicProfileByUsername } from "@/lib/userService";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ username: string }> }
) {
  await connection();
  const { username } = await params;
  const res = await loadPublicProfileByUsername(username);
  if (res.status === "not_found") {
    return Response.json({ error: "Developer profile not found." }, { status: 404 });
  }
  if (res.status === "private") {
    return Response.json({ error: "This profile is private." }, { status: 403 });
  }
  if (res.status === "redirect") {
    return Response.json({ redirectTo: res.redirectTo }, { status: 308 });
  }
  return Response.json({ profile: res.profile });
}
