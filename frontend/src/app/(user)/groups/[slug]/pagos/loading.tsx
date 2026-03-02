import Skeleton from "@/components/ui/LoadingSkeleton";

export default function Loading() {
    return (
        <div className="p-4 md:p-8 max-w-[1200px] mx-auto min-h-screen">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
                <div className="flex items-center gap-4">
                    <Skeleton className="w-10 h-10 rounded-2xl" />
                    <div>
                        <Skeleton className="h-8 w-48 mb-2" />
                        <Skeleton className="h-4 w-32" />
                    </div>
                </div>
                <Skeleton className="h-12 w-40 rounded-2xl" />
            </div>

            {/* Stats Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
                <Skeleton className="h-40 rounded-3xl" />
                <Skeleton className="h-40 rounded-3xl" />
                <Skeleton className="h-40 rounded-3xl" />
            </div>

            {/* Month Selector */}
            <div className="mb-8">
                <div className="flex justify-between mb-4">
                    <Skeleton className="h-6 w-32" />
                    <div className="flex gap-2">
                        <Skeleton className="w-10 h-10 rounded-xl" />
                        <Skeleton className="w-10 h-10 rounded-xl" />
                    </div>
                </div>
                <div className="flex gap-3 overflow-hidden">
                    <Skeleton className="w-24 h-20 rounded-2xl shrink-0" />
                    <Skeleton className="w-24 h-20 rounded-2xl shrink-0" />
                    <Skeleton className="w-24 h-20 rounded-2xl shrink-0" />
                    <Skeleton className="w-24 h-20 rounded-2xl shrink-0" />
                </div>
            </div>

            {/* List */}
            <Skeleton className="h-96 rounded-[2rem]" />
        </div>
    );
}
