"use client";

import Image from "next/image";
import Link, { useLinkStatus } from "next/link";
import { BsBoxSeam, BsReceipt, BsGrid, BsTag, BsBoxArrowUpRight, BsPrinter, BsBoxArrowLeft } from "react-icons/bs";

const sections = [
  { id: "stock", label: "Stock", Icon: BsBoxSeam },
  { id: "pedidos", label: "Pedidos", Icon: BsReceipt },
  { id: "catalogo", label: "Catalogo", Icon: BsGrid },
  { id: "outlet", label: "Outlet", Icon: BsTag },
] as const;

function NavigationPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="admin-spinner admin-spinner-small" aria-label="Cargando" /> : null;
}

export function AdminNavigation({ active, orderDirty, onLogout }: {
  active: string; orderDirty: boolean; onLogout: () => void;
}) {
  return <aside className="admin-navigation">
    <Link href="/admin/stock" className="admin-brand" aria-label="MAVA Administracion">
      <Image src="/mava-logo.png" alt="MAVA" width={861} height={610} className="admin-logo" priority />
      <span>Administracion</span>
    </Link>
    <nav className="admin-nav-links" aria-label="Secciones del admin">
      {sections.map(({ id, label, Icon }) => <Link key={id} href={`/admin/${id}`} aria-current={active === id ? "page" : undefined}>
        <Icon aria-hidden="true" /><span>{label}</span><NavigationPending />
        {id === "stock" && orderDirty ? <span className="admin-unsaved-dot" title="Orden sin guardar" aria-label="Orden sin guardar" /> : null}
      </Link>)}
    </nav>
    <div className="admin-navigation-footer">
      <Link href="/" target="_blank" rel="noopener noreferrer"><BsBoxArrowUpRight /> Ver catalogo</Link>
      <Link href="/stock" target="_blank" rel="noopener noreferrer"><BsPrinter /> Imprimir stock</Link>
      <button type="button" onClick={onLogout}><BsBoxArrowLeft /> Cerrar sesion</button>
    </div>
  </aside>;
}
