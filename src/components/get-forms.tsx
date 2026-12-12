import { useEffect } from "react";
import { useNavigate } from "react-router";

/**
 * Filter forms on the screens are plain <form method="get"> (Show, Apply…). In the single-page app their submit
 * becomes an in-app navigation to the same address with the form's fields as the query string, so the top bar
 * stays and only the page data reloads, instead of the whole app loading again.
 */
export function GetForms() {
  const navigate = useNavigate();
  useEffect(() => {
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (e.defaultPrevented || form.method.toLowerCase() !== "get" || form.target) return;
      const url = new URL(form.action || window.location.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
      e.preventDefault();
      const data = new FormData(form, e.submitter);
      const params = new URLSearchParams();
      for (const [k, v] of data) if (typeof v === "string") params.append(k, v);
      navigate(`${url.pathname}${params.size ? `?${params}` : ""}`);
    };
    document.addEventListener("submit", onSubmit);
    return () => document.removeEventListener("submit", onSubmit);
  }, [navigate]);
  return null;
}
