import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { roleHome } from "@/lib/token";

export const dynamic = "force-dynamic";
export default async function Home() {
  const u = await getUser();
  redirect(u ? roleHome(u.role) : "/login");
}
