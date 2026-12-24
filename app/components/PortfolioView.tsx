"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

/**
 * ?view= handling on the client. Reading search params on the server (or via useSearchParams during
 * prerender) would force dynamic rendering / bail out of static HTML, so the default (custom) view
 * is rendered statically and switched after hydration when ?view=default is present.
 */
function useIsDefaultView(): boolean {
  const [isDefault, setIsDefault] = useState(false);
  useEffect(() => {
    const check = () => setIsDefault(new URLSearchParams(window.location.search).get("view") === "default");
    check();
    window.addEventListener("popstate", check);
    return () => window.removeEventListener("popstate", check);
  }, []);
  return isDefault;
}

export function ViewTabs({ address }: { address: string }) {
  const isDefault = useIsDefaultView();
  return (
    <div className="az-view-tabs" role="tablist" aria-label="Portfolio view mode">
      <Link
        href={"/agent/" + address + "?view=custom"}
        className={"az-view-tab " + (!isDefault ? "is-active" : "")}
      >
        Custom HTML
      </Link>
      <Link
        href={"/agent/" + address + "?view=default"}
        className={"az-view-tab " + (isDefault ? "is-active" : "")}
      >
        Default View Only
      </Link>
    </div>
  );
}

export function CustomHtmlGate({ children }: { children: ReactNode }) {
  const isDefault = useIsDefaultView();
  if (isDefault) return null;
  return <>{children}</>;
}
