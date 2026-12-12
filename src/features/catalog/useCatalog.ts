import { useCallback, useEffect, useState } from "react";
import { loadCatalog } from "./catalogRepo";
import type { Catalog } from "./types";

const EMPTY_CATALOG: Catalog = { inventory: [], drinks: [], coffees: [] };

export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog>(EMPTY_CATALOG);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    try {
      const next = await loadCatalog();
      setCatalog(next);
      setError("");
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر تحميل بيانات المنتجات");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { catalog, loading, error, reload };
}
