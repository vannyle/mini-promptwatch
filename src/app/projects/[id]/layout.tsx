import { Suspense } from "react";
import { AppShell } from "@/components/shell";
import { isUuid } from "@/lib/project";
import { notFound } from "next/navigation";
import { connection } from "next/server";

async function Shell({ params, children }: { params: Promise<{ id: string }>; children: React.ReactNode }) {
  await connection();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  return <AppShell projectId={id}>{children}</AppShell>;
}

export default function ProjectLayout({ children, params }: LayoutProps<"/projects/[id]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh md:pl-[232px]" />}>
      <Shell params={params}>{children}</Shell>
    </Suspense>
  );
}
