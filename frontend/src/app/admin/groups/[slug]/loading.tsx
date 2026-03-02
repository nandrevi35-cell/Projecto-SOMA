import Skeleton from "@/components/ui/LoadingSkeleton";

export default function Loading() {
    return (
        <div className="space-y-8 animate-in fade-in duration-500">
            {/* Header Skeleton */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex items-center gap-5">
                    <Skeleton className="w-16 h-16 rounded-2xl" />
                    <div className="space-y-3">
                        <Skeleton className="h-8 w-64" />
                        <div className="flex gap-3">
                            <Skeleton className="h-6 w-24 rounded-full" />
                            <Skeleton className="h-6 w-32 rounded-full" />
                        </div>
                    </div>
                </div>
                <Skeleton className="h-12 w-48 rounded-2xl hidden md:block" />
            </div>

            {/* Tabs Skeleton */}
            <div className="flex gap-2 border-b border-slate-200 pb-1">
                <Skeleton className="h-10 w-32 rounded-t-xl" />
                <Skeleton className="h-10 w-32 rounded-t-xl" />
                <Skeleton className="h-10 w-32 rounded-t-xl" />
            </div>

            {/* Content Skeleton */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-2 space-y-6">
                    <Skeleton className="h-64 rounded-3xl" />
                    <Skeleton className="h-64 rounded-3xl" />
                </div>
                <div className="space-y-6">
                    <Skeleton className="h-48 rounded-3xl" />
                    <Skeleton className="h-96 rounded-3xl" />
                </div>
            </div>
        </div>
    );
}
