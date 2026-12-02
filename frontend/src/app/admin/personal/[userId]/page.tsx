"use client";

import { useEffect, useState } from "react";
import AdminSidebar from "@/components/admin/Sidebar";
import { PersonalWorkspace } from "@/components/admin/personal/PersonalWorkspace";

export default function PersonalDetailPage({ params }: { params: Promise<{ userId: string }> }) {
  const [userId, setUserId] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [title, setTitle] = useState("Gestión personal");

  useEffect(() => {
    params.then((value) => setUserId(value.userId));
  }, [params]);

  return (
    <div className="min-h-screen bg-[#f8fafc] font-sans">
      <AdminSidebar collapsed={collapsed} setCollapsed={setCollapsed} mobileTitle={title} mobileSubtitle="Economía personal" />
      <main data-management-content className={`min-w-0 flex-1 pt-14 pb-[calc(4.5rem+env(safe-area-inset-bottom))] transition-all duration-300 lg:pt-0 lg:pb-0 ${collapsed ? "lg:ml-[80px]" : "lg:ml-[280px]"}`}>
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
          {userId && <PersonalWorkspace userId={userId} onTitle={setTitle} />}
        </div>
      </main>
    </div>
  );
}
