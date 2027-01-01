import { Skeleton } from "@/components/ui/skeleton";

export default function OnboardingLoading() {
  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 py-16">
      <Skeleton className="h-8 w-48 rounded-md" />
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  );
}
