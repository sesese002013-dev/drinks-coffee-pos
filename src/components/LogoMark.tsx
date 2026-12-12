import { useEffect, useState } from "react";
import type { StoreSettings } from "../features/settings/storeSettings";

export function LogoMark({
  settings,
  compact = false,
  subtitle
}: {
  settings: StoreSettings;
  compact?: boolean;
  subtitle?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const shopName = settings.shopName.trim() || "كافيه المشروبات والبن";
  const subtitleText = (subtitle ?? settings.tagline ?? "").trim();
  const hasLogo = Boolean(settings.logoDataUrl) && !imageFailed;
  const monogram = shopName.slice(0, 1);

  useEffect(() => {
    setImageFailed(false);
  }, [settings.logoDataUrl]);

  return (
    <span className={compact ? "shop-brand-lockup compact" : "shop-brand-lockup"}>
      {hasLogo ? (
        <img
          className="shop-logo-image"
          src={settings.logoDataUrl}
          alt={`شعار ${shopName}`}
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span className="logo-monogram" aria-hidden="true">{monogram}</span>
      )}
      <span className="logo-text">
        <span className="logo-name">{shopName}</span>
        {subtitleText && <span className="logo-subtitle">{subtitleText}</span>}
      </span>
    </span>
  );
}
