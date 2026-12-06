"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { SidebarNav, type NavItem } from "./sidebar-nav";
import { useEffect } from "react";

export function DashboardShell({
  items,
  isAdmin,
  children,
}: {
  items: NavItem[];
  isAdmin: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Đóng drawer khi chuyển route trên mobile.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <div className="flex min-h-screen">
      {open && (
        <div
          className="fixed inset-0 bg-black/50 z-20 md:hidden"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      )}
      <aside
        className={`fixed md:relative inset-y-0 left-0 z-30 w-56 bg-slate-900 text-white p-4 flex flex-col transform transition-transform duration-200 ${
          open ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        <Link href="/dashboard" className="block mb-2">
          <div className="bg-white rounded-lg p-2 flex items-center justify-center">
            <Image
              src="/logo-pcdienbien.jpg"
              alt="Công ty Điện lực Điện Biên"
              width={200}
              height={174}
              priority
              className="h-20 w-auto"
            />
          </div>
        </Link>
        <div className="text-center text-sm font-bold italic text-red-400 mb-6">
          Thắp sáng niềm tin
        </div>
        <SidebarNav items={items} />
        <div className="mt-auto pt-4 border-t border-slate-800 text-xs">
          <span
            className={`inline-block px-1.5 py-0.5 rounded ${
              isAdmin
                ? "bg-amber-500/20 text-amber-300"
                : "bg-slate-700/40 text-slate-300"
            }`}
          >
            {isAdmin ? "admin" : "user"}
          </span>
        </div>
      </aside>
      <main className="flex-1 flex flex-col min-w-0 min-h-screen">
        <header className="relative isolate border-b-2 border-[color:var(--color-evn-blue)] shadow-sm overflow-hidden bg-white h-24 md:h-auto md:aspect-[3/1] md:max-h-[260px]">
          <Image
            src="/header-v3.png"
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-cover object-center pointer-events-none"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-white/60 via-white/10 to-white/40 pointer-events-none" />
          <Image
            src="/logo_tknl_chuan-01.png"
            alt="Tiết kiệm điện thành thói quen"
            width={255}
            height={330}
            className="absolute bottom-2 left-14 md:left-3 h-14 sm:h-20 w-auto z-10 pointer-events-none drop-shadow-[0_2px_4px_rgba(255,255,255,0.7)]"
          />
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Mở menu"
            className="absolute top-3 left-3 z-10 md:hidden bg-white/90 text-slate-900 w-10 h-10 rounded shadow flex items-center justify-center"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <div className="absolute top-3 right-4 z-10">
            <UserButton />
          </div>
        </header>
        <div className="flex-1 min-h-0 p-3 md:p-6 bg-slate-50 flex flex-col">{children}</div>
      </main>
    </div>
  );
}
