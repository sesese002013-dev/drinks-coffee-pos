import type { ReactNode } from "react";
import type { RouteId } from "../App";

const icons: Record<RouteId, ReactNode> = {
  sales: (
    <>
      <path d="M6.5 8.5h11l-1 9.3a2.2 2.2 0 0 1-2.2 2H9.7a2.2 2.2 0 0 1-2.2-2l-1-9.3Z" />
      <path d="M5 5.2h14" />
      <path d="M9 3c0 1-.9 1.2-.9 2.2M12 3c0 1-.9 1.2-.9 2.2M15 3c0 1-.9 1.2-.9 2.2" />
    </>
  ),
  products: (
    <>
      <path d="M3.8 8.2 12 3.7l8.2 4.5v7.6L12 20.3l-8.2-4.5V8.2Z" />
      <path d="m3.8 8.2 8.2 4.5 8.2-4.5M12 12.7v7.6" />
    </>
  ),
  recipes: (
    <>
      <path d="M9 6.5h11M9 12h11M9 17.5h11" />
      <circle cx="5" cy="6.5" r="1.2" />
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="5" cy="17.5" r="1.2" />
    </>
  ),
  inventory: (
    <>
      <path d="m12 3.5 8 4.4-8 4.4-8-4.4 8-4.4Z" />
      <path d="m4 12 8 4.4 8-4.4" />
      <path d="m4 16.2 8 4.4 8-4.4" />
    </>
  ),
  customers: (
    <>
      <circle cx="12" cy="8.2" r="3.4" />
      <path d="M5.2 20c.4-3.4 3.2-5.7 6.8-5.7s6.4 2.3 6.8 5.7" />
    </>
  ),
  suppliers: (
    <>
      <path d="M4 8.5h16v10.5H4z" />
      <path d="M8 8.5V6a4 4 0 0 1 8 0v2.5M8.5 13h7" />
    </>
  ),
  expenses: (
    <>
      <path d="M6 3.5h12v17l-3-1.8-3 1.8-3-1.8-3 1.8z" />
      <path d="M9 8h6M9 11.5h6M9 15h3.5" />
    </>
  ),
  invoices: (
    <>
      <path d="M7 3.5h6.7L18 7.8v12.7H7z" />
      <path d="M13.5 3.5v4.5H18M9.8 12h5.4M9.8 15.4h5.4M9.8 8.8h1.8" />
    </>
  ),
  reports: (
    <>
      <path d="M4.5 20h15" />
      <path d="M7.5 20v-5.2M12 20V8.5M16.5 20v-8" />
      <path d="m5.5 10 4-4 3 2.6 5.5-5" />
    </>
  ),
  audit: (
    <>
      <path d="M6.5 4.5h11a1.5 1.5 0 0 1 1.5 1.5v13.5l-3-1.8-2.3 1.8-2.4-1.8-2.3 1.8-3-1.8V6a1.5 1.5 0 0 1 1.5-1.5Z" />
      <path d="M9 8.5h6M9 12h6M9 15.5h3.5" />
    </>
  ),
  users: (
    <>
      <circle cx="9.2" cy="8" r="3.1" />
      <path d="M3.5 19.5c.3-3 2.7-5 5.7-5s5.4 2 5.7 5" />
      <path d="M15.6 5.4a3 3 0 0 1 0 5.6M17.2 14.9c2 .5 3.3 2.2 3.5 4.6" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h5.5M13.5 7H20M4 17h8.5M16.5 17H20" />
      <circle cx="11.5" cy="7" r="2" />
      <circle cx="14.5" cy="17" r="2" />
    </>
  )
};

export function RouteIcon({ name, size = 18 }: { name: RouteId; size?: number }) {
  return (
    <svg
      className="route-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name]}
    </svg>
  );
}
