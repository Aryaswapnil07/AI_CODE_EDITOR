import { Skeleton } from "@/components/ui/skeleton";

export default function IdeLoading() {
  return (
    <div className="flex h-dvh w-screen flex-col bg-background p-2 gap-2">
      <Skeleton className="h-12 w-full rounded-md" />
      <div className="grid flex-1 grid-cols-12 gap-2">
        <Skeleton className="col-span-2 hidden rounded-md lg:block" />
        <Skeleton className="col-span-12 rounded-md lg:col-span-6" />
        <Skeleton className="col-span-4 hidden rounded-md lg:block" />
      </div>
    </div>
  );
}
