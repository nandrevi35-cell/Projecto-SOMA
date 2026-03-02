export default function Skeleton({ className = "" }: { className?: string }) {
    return (
        <div className={`animate-pulse bg-slate-200/80 rounded-2xl ${className}`} />
    );
}

export function PageSkeleton() {
    return (
        <div className="p-4 md:p-8 max-w-[1200px] mx-auto min-h-screen space-y-8">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div className="space-y-3">
                    <Skeleton className="h-8 w-48" />
                    <Skeleton className="h-4 w-32" />
                </div>
                <Skeleton className="h-10 w-40 hidden md:block" />
            </div>

            {/* Stats Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <Skeleton className="h-40 w-full" />
                <Skeleton className="h-40 w-full" />
                <Skeleton className="h-40 w-full" />
            </div>

            {/* Main Content */}
            <div className="space-y-4">
                <div className="flex items-center justify-between">
                    <Skeleton className="h-6 w-32" />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    <Skeleton className="h-64 w-full" />
                    <Skeleton className="h-64 w-full" />
                    <Skeleton className="h-64 w-full" />
                </div>
            </div>
        </div>
    );
}
