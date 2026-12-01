import type { ReactNode } from "react";
import AppearanceControl from "./appearance-control";
import LiveHeaderClock from "./live-header-clock";

export default function PrimeIdentityHeader({
  children,
  storeStatus,
}: {
  children?: ReactNode;
  storeStatus?: ReactNode;
  caption?: string;
  accessLabel?: string;
}) {
  return (
    <div className="prime-identity-header">
      <img className="prime-identity-header__logo" src="/prime-header-brand-refined.png" alt="PRIME" />
      <div className="prime-identity-header__right">
        {storeStatus ? <div className="prime-store-clock"><LiveHeaderClock />{storeStatus}</div> : <LiveHeaderClock />}
        {children}
      </div>
      <AppearanceControl />
    </div>
  );
}
