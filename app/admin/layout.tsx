import { Suspense, type ReactNode } from "react";
import { AdminClient } from "./AdminClient";
import AdminLoading from "./loading";
import "./admin.css";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<AdminLoading />}><AdminClient>{children}</AdminClient></Suspense>;
}
