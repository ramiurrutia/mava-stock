import Image from "next/image";
import Link from "next/link";
import { BsArrowLeft } from "react-icons/bs";
import { OutletGallery } from "@/components/OutletGallery";

export const metadata = { title: "Outlet | MAVA Cuadros" };

export default function OutletPage() {
  return <main className="min-h-screen bg-[#f6f5f2] px-3 py-5 text-neutral-950 sm:px-6">
    <div className="mx-auto max-w-7xl">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-neutral-300 pb-5">
        <div className="flex items-center gap-4"><Image src="/mava-logo.png" alt="MAVA Cuadros" width={861} height={610} className="h-auto w-20" /><h1 className="text-2xl font-semibold">Outlet</h1></div>
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#654b32]"><BsArrowLeft /> Volver al catálogo</Link>
      </header>
      <OutletGallery />
    </div>
  </main>;
}
